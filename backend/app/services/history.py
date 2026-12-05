"""Time travel, trips, departures and reliability: cache keys, source choice, shaping."""

from datetime import date, datetime, timedelta

from app import cache
from app.cache import CacheSource
from app.live.client import live_redis as get_redis
from app.geo import feature
from app.live import snapshot
from app.repositories import history as repo
from app.timeutil import DATA_START, LAST_MINUTE, MADRID, as_dt, iso, madrid_date

HISTORY_TTL = 300  # design §5: 5 min for time travel (many distinct minutes, keep memory low)
STATIC_TTL = 3600


async def positions_at(at: datetime) -> tuple[list[dict], CacheSource]:
    """All trains of one minute, cached per minute; bbox and filters are applied afterwards in Python,
    so one key serves every viewport and filter combination."""
    return await cache.get_or_set(f"cache:v1:positions:{iso(at)}", lambda: repo.positions_at(at), ttl=HISTORY_TTL)


async def train_path(train_id: str, start: datetime, end: datetime) -> tuple[dict | None, CacheSource]:
    async def load() -> dict | None:
        points = await repo.train_path(train_id, start, end)
        if not points and not await repo.train_exists(train_id):
            return None
        line = None
        if len(points) >= 2:
            line = feature({"type": "LineString", "coordinates": [[p["lon"], p["lat"]] for p in points]},
                           {"train_id": train_id}, train_id)
        return {"train_id": train_id, "from": start, "to": end, "count": len(points), "path": line, "points": points}

    return await cache.get_or_set(
        f"cache:v1:path:{train_id}:{iso(start)}:{iso(end)}", load, ttl=HISTORY_TTL
    )


async def trip(trip_id: str) -> tuple[dict | None, CacheSource]:
    async def load() -> dict | None:
        head = await repo.get_trip(trip_id)
        if head is None:
            return None
        stops = await repo.trip_stops(trip_id)
        observed = [s for s in stops if s["observed_arrival"] is not None]
        last_delay = next((s["delay_s"] for s in reversed(observed) if s["delay_s"] is not None), None)
        return {**head, "stops": stops, "stops_observed": len(observed), "last_delay_s": last_delay}

    return await cache.get_or_set(f"cache:v1:trip:{trip_id}", load, ttl=STATIC_TTL)


async def trip_delays(trip_id: str) -> tuple[dict | None, CacheSource]:
    async def load() -> dict | None:
        if await repo.get_trip(trip_id) is None:
            return None
        rows = await repo.trip_delays(trip_id)
        return {"trip_id": trip_id, "count": len(rows), "delays": rows}

    return await cache.get_or_set(f"cache:v1:trip_delays:{trip_id}", load, ttl=STATIC_TTL)


async def _day_schedule(station_id: str, day: date) -> tuple[list[dict], CacheSource]:
    """Timetable of one Madrid day at a station: never changes, cached 1 h (recipe 13)."""
    start = datetime.combine(day, datetime.min.time(), MADRID)
    return await cache.get_or_set(
        f"cache:v1:departures:{station_id}:{day.isoformat()}",
        lambda: repo.station_departures(station_id, start, start + timedelta(days=1)),
        ttl=STATIC_TTL,
    )


async def departures(station_id: str, at: datetime | None, limit: int) -> tuple[dict, CacheSource]:
    """Board from 1 h before `at` (a late train may not have left yet) to 3 h after, sorted by estimated time.
    `at` None = live: the shared simulated clock and the current delays from Redis (`HMGET live:delays`)."""
    mode = "history" if at is not None else "live"
    now = at if at is not None else as_dt((await snapshot.get_clock())["simulated_at"])
    lo, hi = now - timedelta(hours=1), now + timedelta(hours=3)

    schedule: list[dict] = []
    source: CacheSource = "cache"
    for day in sorted({madrid_date(lo), madrid_date(hi)}):  # the window can cross midnight
        rows, day_source = await _day_schedule(station_id, day)
        schedule += rows
        source = "database" if day_source == "database" else source
    upcoming = [s for s in schedule if lo <= as_dt(s["departure_time"]) <= hi]
    trip_ids = [s["trip_id"] for s in upcoming]

    if mode == "live":
        values = await get_redis().hmget("live:delays", trip_ids) if trip_ids else []
        delays = {t: int(v) for t, v in zip(trip_ids, values) if v not in (None, "")}
    else:
        delays = await repo.delays_at(trip_ids, now)

    board = []
    for s in upcoming:
        planned = as_dt(s["departure_time"])
        delay = delays.get(s["trip_id"])
        estimated = planned + timedelta(seconds=delay or 0)
        if estimated >= now:
            board.append({**s, "departure_time": planned, "delay_s": delay, "estimated": estimated})
    board.sort(key=lambda d: (d["estimated"], d["trip_id"]))
    return {"at": now, "mode": mode, "departures": board[:limit]}, source  # source of the timetable


async def default_reliability_ref() -> date | None:
    """The days before the simulated today (today has not finished yet). Without the replay: None = the last days
    of the data. Clamped to the recorded days."""
    try:
        now = as_dt((await snapshot.get_clock())["simulated_at"])
    except Exception:  # noqa: BLE001 - replay stopped or Redis down: fall back to the last days of the data
        return None
    ref = madrid_date(now) - timedelta(days=1)
    first, last = madrid_date(DATA_START), madrid_date(LAST_MINUTE)
    return min(max(ref, first), last)


async def reliability(train_number: str, days: int, ref_date: date | None) -> tuple[dict, CacheSource]:
    async def load() -> dict:
        row = await repo.reliability(train_number, days, ref_date)
        return {**row, "train_number": train_number, "ref_date": ref_date}

    key = f"cache:v1:reliability:{train_number}:{days}:{ref_date.isoformat() if ref_date else 'last'}"
    return await cache.get_or_set(key, load, ttl=STATIC_TTL)
