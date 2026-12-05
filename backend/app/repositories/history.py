"""SQL for time travel, trips, departures and reliability. No Redis, no HTTP."""

from datetime import date, datetime
from typing import Any

from app import db

# Same fields as a live train (sim:snapshot), so the web draws both maps with the same code. Province as the replay
# does it: the province polygon that contains the train, else the province of its station.
POSITIONS_AT_SQL = """
    SELECT p.train_id, p.trip_id, t.train_number, t.headsign, r.short_name AS line, p.operator, r.service, r.color,
           ST_Y(p.geom) AS lat, ST_X(p.geom) AS lon, p.delay_s, p.speed_kmh, p.movement,
           p.station_id AS station, s.name AS station_name,
           p.next_station_id AS next_station, ns.name AS next_station_name,
           coalesce(pv.name, s.province, ns.province) AS province, p.carried_forward
    FROM public.positions p
    LEFT JOIN public.routes r ON r.route_id = p.route_id
    LEFT JOIN public.trips t ON t.trip_id = p.trip_id
    LEFT JOIN public.stations s ON s.station_id = p.station_id
    LEFT JOIN public.stations ns ON ns.station_id = p.next_station_id
    LEFT JOIN LATERAL (
        SELECT pr.name FROM public.provinces pr WHERE ST_Contains(pr.geom, p.geom) LIMIT 1
    ) pv ON true
    WHERE p.time = %(at)s
    ORDER BY p.train_id
"""


async def positions_at(at: datetime) -> list[dict[str, Any]]:
    """Every train in one minute: primary key (time, train_id) → index scan of ~200 rows."""
    return await db.fetch_all(POSITIONS_AT_SQL, {"at": at})


async def train_path(train_id: str, start: datetime, end: datetime) -> list[dict[str, Any]]:
    """Index idx_positions_train_time (train_id, time), PR #12."""
    return await db.fetch_all(
        """
        SELECT time, trip_id, ST_X(geom) AS lon, ST_Y(geom) AS lat, delay_s, speed_kmh, movement,
               station_id, carried_forward
        FROM public.positions
        WHERE train_id = %(id)s AND time >= %(start)s AND time <= %(end)s
        ORDER BY time
        """,
        {"id": train_id, "start": start, "end": end},
    )


async def train_exists(train_id: str) -> bool:
    row = await db.fetch_one("SELECT 1 AS ok FROM public.positions WHERE train_id = %(id)s LIMIT 1", {"id": train_id})
    return row is not None


async def get_trip(trip_id: str) -> dict[str, Any] | None:
    return await db.fetch_one(
        """
        SELECT t.trip_id, t.operator, t.route_id, r.short_name AS line, r.service, r.color, t.service_date,
               t.train_number, t.headsign, t.direction_id, t.shape_id
        FROM public.trips t
        LEFT JOIN public.routes r ON r.route_id = t.route_id
        WHERE t.trip_id = %(id)s
        """,
        {"id": trip_id},
    )


async def trip_stops(trip_id: str) -> list[dict[str, Any]]:
    """Timetable vs reality: stop_times joined with the observed arrivals (stop_arrivals, PR #12)."""
    return await db.fetch_all(
        """
        SELECT st.stop_sequence, st.station_id, s.name AS station_name, ST_X(s.geom) AS lon, ST_Y(s.geom) AS lat,
               st.arrival_time, st.departure_time, sa.observed_arrival, sa.delay_s, sa.skipped
        FROM public.stop_times st
        LEFT JOIN public.stations s ON s.station_id = st.station_id
        LEFT JOIN public.stop_arrivals sa ON sa.trip_id = st.trip_id AND sa.stop_sequence = st.stop_sequence
        WHERE st.trip_id = %(id)s
        ORDER BY st.stop_sequence
        """,
        {"id": trip_id},
    )


async def trip_delays(trip_id: str) -> list[dict[str, Any]]:
    return await db.fetch_all(
        "SELECT time, delay_s, source, on_time FROM public.trip_delays WHERE trip_id = %(id)s ORDER BY time",
        {"id": trip_id},
    )


async def station_departures(station_id: str, start: datetime, end: datetime) -> list[dict[str, Any]]:
    """Timetabled departures of a station in [start, end). Index (station_id, departure_time), PR #8.
    The trip's final stop is not a departure: only stops with a later stop in the same trip."""
    return await db.fetch_all(
        """
        SELECT st.trip_id, st.stop_sequence, st.departure_time, t.train_number, t.headsign,
               r.short_name AS line, r.color, r.operator, r.service
        FROM public.stop_times st
        JOIN public.trips t ON t.trip_id = st.trip_id
        JOIN public.routes r ON r.route_id = t.route_id
        WHERE st.station_id = %(station)s
          AND st.departure_time >= %(start)s AND st.departure_time < %(end)s
          AND EXISTS (SELECT 1 FROM public.stop_times n
                      WHERE n.trip_id = st.trip_id AND n.stop_sequence > st.stop_sequence)
        ORDER BY st.departure_time, st.trip_id
        """,
        {"station": station_id, "start": start, "end": end},
    )


async def delays_at(trip_ids: list[str], at: datetime) -> dict[str, int]:
    """Last delay of each trip reported in the 2 hours before `at` (time travel version of live:delays)."""
    if not trip_ids:
        return {}
    rows = await db.fetch_all(
        """
        SELECT DISTINCT ON (trip_id) trip_id, delay_s
        FROM public.trip_delays
        WHERE trip_id = ANY(%(ids)s) AND time <= %(at)s AND time > %(at)s - interval '2 hours'
          AND delay_s IS NOT NULL
        ORDER BY trip_id, time DESC
        """,
        {"ids": trip_ids, "at": at},
    )
    return {r["trip_id"]: r["delay_s"] for r in rows}


async def reliability(train_number: str, days: int, ref_date: date | None) -> dict[str, Any] | None:
    """Joan's function (PR #8 / #12): share of trips whose last reported delay is over 5 min."""
    return await db.fetch_one(
        "SELECT * FROM public.train_reliability(%(num)s, %(days)s, %(ref)s)",
        {"num": train_number, "days": days, "ref": ref_date},
    )
