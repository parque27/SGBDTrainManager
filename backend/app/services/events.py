"""Incidents and alerts: PostgreSQL history through the cache, filtered for the requested moment."""

from datetime import datetime

from app import cache
from app.cache import CacheSource
from app.repositories import events as repo
from app.timeutil import as_dt, iso

STATIC_TTL = 3600
ALERTS_KEY = "cache:v1:alerts:all"


async def incidents(start: datetime, end: datetime, type_: str | None, route_id: str | None,
                    operator: str | None, limit: int) -> tuple[list[dict], CacheSource]:
    key = f"cache:v1:incidents:{iso(start)}:{iso(end)}:{type_ or '-'}:{route_id or '-'}:{operator or '-'}:{limit}"
    return await cache.get_or_set(
        key, lambda: repo.incidents(start, end, type_, route_id, operator, limit), ttl=STATIC_TTL
    )


def alert_kind(alert_id: str) -> str:
    """FGC `OBSERVATIONS_*` alerts are timetable notes (connections, reserved cars), not disruptions (data README)."""
    return "note" if alert_id.startswith("fgc:OBSERVATIONS_") else "incidence"


def in_force(alert: dict, at: datetime) -> bool:
    """Published in the feed at that minute and inside the period it says it applies to."""
    if not as_dt(alert["first_seen"]) <= at <= as_dt(alert["last_seen"]):
        return False
    if alert["active_start"] and as_dt(alert["active_start"]) > at:
        return False
    return not (alert["active_end"] and as_dt(alert["active_end"]) <= at)


async def alerts_at(at: datetime, *, operator: str | None, route_id: str | None, station_id: str | None,
                    include_notes: bool, include_not_live: bool) -> tuple[list[dict], CacheSource]:
    rows, source = await cache.get_or_set(ALERTS_KEY, repo.all_alerts, ttl=STATIC_TTL)
    out = []
    for a in rows:
        kind = alert_kind(a["alert_id"])
        if not in_force(a, at):
            continue
        if kind == "note" and not include_notes:
            continue
        if a["live"] is False and not include_not_live:
            continue
        if operator and a["operator"] != operator:
            continue
        targets = a["targets"]
        if route_id and not any(t["route_id"] == route_id for t in targets):
            continue
        if station_id and not any(t["station_id"] == station_id for t in targets):
            continue
        out.append({**a, "kind": kind})
    return out, source
