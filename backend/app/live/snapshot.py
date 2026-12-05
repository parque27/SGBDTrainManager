"""`sim:snapshot`: the whole map of the current minute in one RedisJSON document (modelo-de-claves.md).

Read with `r.json().get()` only: once `r.json()` is used, redis-py parses every JSON.GET reply anyway.
"""

import logging

from app.live.client import live_redis as get_redis
from app.errors import LiveUnavailable
from app.geo import BBox

log = logging.getLogger(__name__)

SNAPSHOT_KEY = "sim:snapshot"
SUPPORTED_VERSION = 1
CLOCK_FIELDS = ("version", "simulated_at", "status", "speed", "range", "snapshot_id", "published_at")


def _check_version(version) -> None:
    if version != SUPPORTED_VERSION:
        log.error("sim:snapshot has version %r, this server reads version %s", version, SUPPORTED_VERSION)
        raise LiveUnavailable(
            f"sim:snapshot has format version {version!r}; this server reads version {SUPPORTED_VERSION}."
        )


async def get_snapshot() -> dict:
    snapshot = await get_redis().json().get(SNAPSHOT_KEY)
    if snapshot is None:
        raise LiveUnavailable()
    _check_version(snapshot.get("version"))
    return snapshot


async def get_clock() -> dict:
    """Only the clock fields of the snapshot, not the ~87 KB of positions."""
    res = await get_redis().json().get(SNAPSHOT_KEY, *(f"$.{f}" for f in CLOCK_FIELDS))
    if not res:
        raise LiveUnavailable()
    clock = {path[2:]: (values[0] if values else None) for path, values in res.items()}
    if clock.get("simulated_at") is None:
        raise LiveUnavailable()
    _check_version(clock.pop("version", None))
    return clock


def filter_positions(
    positions: list[dict],
    *,
    bbox: BBox | None = None,
    lines: set[str] | None = None,
    services: set[str] | None = None,
    provinces: set[str] | None = None,
    operators: set[str] | None = None,
) -> list[dict]:
    """Filters of the user stories (route selection, service, province), done in Python on ~200 trains."""

    def keep(p: dict) -> bool:
        if bbox and not bbox.contains(p.get("lon"), p.get("lat")):
            return False
        if lines and p.get("line") not in lines:
            return False
        if services and p.get("service") not in services:
            return False
        if provinces and (p.get("province") or "").upper() not in provinces:
            return False
        if operators and p.get("operator") not in operators:
            return False
        return True

    return [p for p in positions if keep(p)]
