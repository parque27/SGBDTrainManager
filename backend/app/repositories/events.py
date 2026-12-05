"""SQL for incidents and alerts. No Redis, no HTTP."""

from datetime import datetime
from typing import Any

from app import db


async def incidents(
    start: datetime, end: datetime, type_: str | None, route_id: str | None, operator: str | None, limit: int
) -> list[dict[str, Any]]:
    """Incidents whose period overlaps [start, end). `"end"` is a reserved word: quoted."""
    return await db.fetch_all(
        """
        SELECT i.incident_id, i.type, i.operator, i.route_id, r.short_name AS line, i.trip_id, i.train_id,
               i.station_id, s.name AS station_name, i.start, i."end", i.details, i.evidence, i.related_alert_id,
               ST_X(i.geom) AS lon, ST_Y(i.geom) AS lat
        FROM public.incidents i
        LEFT JOIN public.routes r ON r.route_id = i.route_id
        LEFT JOIN public.stations s ON s.station_id = i.station_id
        WHERE i.start < %(end)s AND coalesce(i."end", 'infinity') > %(start)s
          AND (%(type)s::text IS NULL OR i.type = %(type)s)
          AND (%(route)s::text IS NULL OR i.route_id = %(route)s)
          AND (%(operator)s::text IS NULL OR i.operator = %(operator)s)
        ORDER BY i.start, i.incident_id
        LIMIT %(limit)s
        """,
        {"start": start, "end": end, "type": type_, "route": route_id, "operator": operator, "limit": limit},
    )


async def all_alerts() -> list[dict[str, Any]]:
    """The 494 alerts with their targets (one query, json_agg). Small: filtered by time in Python after the cache."""
    return await db.fetch_all(
        """
        SELECT a.alert_id, a.operator, a.header, a.description, a.language, a.active_start, a.active_end,
               a.first_seen, a.last_seen, a.live,
               coalesce(json_agg(json_build_object(
                   'route_id', t.route_id, 'line', r.short_name, 'station_id', t.station_id,
                   'station_name', s.name, 'trip_id', t.trip_id)
                   ORDER BY t.route_id, t.station_id, t.trip_id) FILTER (WHERE t.target_id IS NOT NULL),
                   '[]') AS targets
        FROM public.alerts a
        LEFT JOIN public.alert_targets t ON t.alert_id = a.alert_id
        LEFT JOIN public.routes r ON r.route_id = t.route_id
        LEFT JOIN public.stations s ON s.station_id = t.station_id
        GROUP BY a.alert_id
        ORDER BY a.first_seen, a.alert_id
        """
    )
