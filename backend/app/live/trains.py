"""Trains of the current minute: `train:{id}` hashes, `trains:geo`, `trains:by_delay`, `idx:trains`."""

import re

from redis.commands.search.query import Query
from redis.exceptions import ResponseError

from app.live.client import live_redis as get_redis
from app.live.search import is_missing_index, missing_index, tag

FLOAT_FIELDS = ("lat", "lon", "speed_kmh")
INT_FIELDS = ("delay_s",)
HIDDEN_FIELDS = ("location", "id", "payload")


def from_hash(train_id: str, fields: dict) -> dict:
    """Hash fields are text ("1500"): give them their real types. Empty fields are not stored."""
    train = {k: v for k, v in fields.items() if k not in HIDDEN_FIELDS}
    for key in FLOAT_FIELDS:
        if train.get(key) not in (None, ""):
            train[key] = float(train[key])
    for key in INT_FIELDS:
        if train.get(key) not in (None, ""):
            train[key] = int(float(train[key]))
    return {"train_id": train_id, **train}


async def get_train(train_id: str) -> dict | None:
    fields = await get_redis().hgetall(f"train:{train_id}")
    return from_hash(train_id, fields) if fields else None


async def with_details(train_ids: list[str]) -> tuple[str | None, list[dict]]:
    """Clock + HGETALL of several trains in one transaction (same minute, one network round trip).
    An empty hash = the train has just disappeared: skipped."""
    async with get_redis().pipeline(transaction=True) as pipe:
        pipe.get("sim:clock")
        for train in train_ids:
            pipe.hgetall(f"train:{train}")
        now, *rows = await pipe.execute()
    return now, [from_hash(t, h) for t, h in zip(train_ids, rows) if h]


async def near(lon: float, lat: float, radius_km: float, limit: int) -> tuple[str | None, list[dict]]:
    found = await get_redis().geosearch(
        "trains:geo", longitude=lon, latitude=lat, radius=radius_km, unit="km",
        sort="ASC", count=limit, withdist=True,
    )
    distance = {train: float(dist) for train, dist in found}
    now, trains = await with_details(list(distance))
    return now, [{**t, "distance_km": round(distance[t["train_id"]], 3)} for t in trains]


async def most_delayed(limit: int) -> tuple[str | None, int, list[dict]]:
    r = get_redis()
    async with r.pipeline(transaction=True) as pipe:  # clock, ranking and details of the same minute
        pipe.get("sim:clock")
        pipe.zrange("trains:by_delay", 0, limit - 1, desc=True)
        pipe.zcount("trains:by_delay", 900, "+inf")
        now, top, over_15_min = await pipe.execute()
    _, trains = await with_details(top)
    return now, over_15_min, trains


def build_query(
    *,
    q: str | None = None,
    line: str | None = None,
    operator: str | None = None,
    service: str | None = None,
    province: str | None = None,
    movement: str | None = None,
    next_station: str | None = None,
    train_number: str | None = None,
    trip_id: str | None = None,
    min_delay_s: int | None = None,
) -> str:
    """Query text for idx:trains. TAG values are escaped; `q` searches the destination by word prefix."""
    parts = []
    tags = (("line", line), ("operator", operator), ("service", service), ("province", province),
            ("movement", movement), ("next_station", next_station), ("train_number", train_number),
            ("trip_id", trip_id))
    for field, value in tags:
        values = [v.strip() for v in (value or "").split(",") if v.strip()]  # "R1,R2" = R1 or R2
        if values:  # "", " " or "," = no filter (an empty @field:{} is a syntax error in Redis)
            parts.append(f"@{field}:{{{' | '.join(tag(v) for v in values)}}}")
    if min_delay_s is not None:
        parts.append(f"@delay_s:[{int(min_delay_s)} +inf]")
    if q:
        words = re.findall(r"\w{2,}", q)
        if words:
            parts.append(f"@headsign:({' '.join(w + '*' for w in words)})")
    return " ".join(parts) or "*"


async def search(query_text: str, limit: int, offset: int = 0) -> tuple[str | None, int, list[dict]]:
    r = get_redis()
    query = Query(query_text).sort_by("delay_s", asc=False).paging(offset, limit)
    try:
        res = await r.ft("idx:trains").search(query)
    except ResponseError as exc:
        if is_missing_index(exc):
            raise missing_index(exc, "idx:trains") from exc
        raise
    now = await r.get("sim:clock")
    trains = [from_hash(d.id.removeprefix("train:"), vars(d)) for d in res.docs]
    return now, res.total, trains
