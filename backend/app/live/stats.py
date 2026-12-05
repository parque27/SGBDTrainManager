"""Live incidents, trails and statistics written by the replay: sim:incidents (JSON), events:trains (Stream),
trail:{id} (List), ts:delay* (TimeSeries), hll:trains:{day} (HyperLogLog), idx:trains (FT.AGGREGATE)."""

from datetime import datetime, time, timezone

from redis.commands.search import reducers
from redis.commands.search.aggregation import AggregateRequest, Desc
from redis.exceptions import ResponseError

from app.live.client import live_redis as get_redis
from app.live.search import is_missing_index, missing_index
from app.timeutil import MADRID, as_dt, iso


def day_start(now: datetime) -> datetime:
    """Madrid midnight of the simulated day, in UTC: the charts and counters cover "today" in Barcelona."""
    return datetime.combine(now.astimezone(MADRID).date(), time.min, MADRID).astimezone(timezone.utc)


async def active_incidents(type_: str | None = None) -> dict | None:
    doc = await get_redis().json().get("sim:incidents")
    if doc is None:
        return None
    incidents = doc.get("incidents", [])
    if type_:
        incidents = [i for i in incidents if i.get("type") == type_]
    return {"simulated_at": doc.get("simulated_at"), "count": len(incidents), "incidents": incidents}


async def detected_events(now: datetime, limit: int) -> list[dict]:
    """Delay events detected by the replay today up to the simulated now (after a backward jump the stream has
    events "from the future", recipe 8)."""
    entries = await get_redis().xrevrange("events:trains", count=2000)
    since, now_iso = iso(day_start(now)), iso(now)
    out = []
    for entry_id, fields in entries:
        t = fields.get("time", "")
        if since <= t <= now_iso:
            out.append({"id": entry_id, **fields, "delay_s": int(fields["delay_s"]) if fields.get("delay_s") else None})
            if len(out) >= limit:
                break
    return out


async def trail(train_id: str) -> tuple[bool, list[dict]]:
    """(train running now?, points oldest first)."""
    async with get_redis().pipeline(transaction=True) as pipe:
        pipe.exists(f"train:{train_id}")
        pipe.lrange(f"trail:{train_id}", 0, -1)
        running, points = await pipe.execute()
    parsed = []
    for p in reversed(points):
        lon, lat, t = p.split(",", 2)
        parsed.append({"lon": float(lon), "lat": float(lat), "time": t})
    return bool(running), parsed


def _points(raw) -> list[dict]:
    return [{"time": iso(datetime.fromtimestamp(ms / 1000, timezone.utc)), "delay_s": round(float(v))} for ms, v in raw]


async def delay_series(now: datetime, bucket_min: int, *, service: str | None = None, operator: str | None = None,
                       line: str | None = None) -> dict:
    """Average and maximum delay from Madrid midnight up to `now` (never `+`: after a second lap the series hold
    points "from the future"). One line → TS.RANGE of its two series; otherwise TS.MRANGE … GROUPBY metric."""
    r = get_redis()
    start, bucket = int(day_start(now).timestamp() * 1000), bucket_min * 60_000
    end = int(now.timestamp() * 1000)
    out = {}
    if line and operator and not service:
        for metric, key, agg in (("avg_delay", "ts:delay", "avg"), ("max_delay", "ts:delay_max", "max")):
            try:
                raw = await r.ts().range(f"{key}:line:{operator}:{line}", start, end,
                                         aggregation_type=agg, bucket_size_msec=bucket)
            except ResponseError:  # the line has not run yet in this replay
                raw = []
            out[metric] = _points(raw)
        return out
    labels = [f"{k}={v}" for k, v in (("service", service), ("operator", operator), ("line", line)) if v]
    for metric, agg in (("avg_delay", "avg"), ("max_delay", "max")):
        res = await r.ts().mrange(start, end, filters=[f"metric={metric}", *labels], aggregation_type=agg,
                                  bucket_size_msec=bucket, groupby="metric", reduce=agg)
        raw = next(iter(res[0].values()))[1] if res else []
        out[metric] = _points(raw)
    return out


async def lines_now() -> list[dict]:
    """Average and maximum delay of each line in the current minute (FT.AGGREGATE over idx:trains)."""
    req = (AggregateRequest("@delay_s:[-inf +inf]")
           .group_by(["@operator", "@line"],
                     reducers.count().alias("trains"),
                     reducers.avg("@delay_s").alias("avg_delay_s"),
                     reducers.max("@delay_s").alias("max_delay_s"))
           .sort_by(Desc("@avg_delay_s"), max=500))
    try:
        res = await get_redis().ft("idx:trains").aggregate(req)
    except ResponseError as exc:
        if is_missing_index(exc):
            raise missing_index(exc, "idx:trains") from exc
        raise
    rows = [dict(zip(row[::2], row[1::2])) for row in res.rows]
    return [{"operator": r["operator"], "line": r["line"], "trains": int(r["trains"]),
             "avg_delay_s": round(float(r["avg_delay_s"]), 1), "max_delay_s": int(float(r["max_delay_s"]))}
            for r in rows if r.get("line")]


async def today_counters(now: datetime) -> dict:
    r = get_redis()
    day = now.astimezone(MADRID).date().isoformat()
    async with r.pipeline(transaction=True) as pipe:  # all from the same minute
        pipe.json().get("sim:snapshot", "$.count")
        pipe.zcount("trains:by_delay", 900, "+inf")
        pipe.pfcount(f"hll:trains:{day}")
        pipe.json().get("sim:incidents", "$.count")
        count, over_15, distinct, incidents = await pipe.execute()

    def first(res) -> int:
        return int(res[0]) if res else 0

    return {"day": day, "trains_now": first(count), "over_15_min_now": over_15, "distinct_trains_today": distinct,
            "active_incidents": first(incidents)}
