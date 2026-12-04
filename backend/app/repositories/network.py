"""SQL for the reference data (public.routes, stations, shapes, tracks). No Redis, no HTTP."""

from typing import Any

from app import db
from app.geo import BBox

ENVELOPE = "ST_MakeEnvelope(%(min_lon)s, %(min_lat)s, %(max_lon)s, %(max_lat)s, 4326)"


async def list_routes() -> list[dict[str, Any]]:
    return await db.fetch_all(
        """
        SELECT route_id, operator, service, short_name, long_name, color
        FROM public.routes
        ORDER BY operator, short_name, route_id
        """
    )


async def get_route(route_id: str) -> dict[str, Any] | None:
    return await db.fetch_one(
        "SELECT route_id, operator, service, short_name, long_name, color FROM public.routes WHERE route_id = %(id)s",
        {"id": route_id},
    )


async def route_shapes(route_id: str) -> list[dict[str, Any]]:
    """Distinct shapes followed by the trips of a line (usually one per direction). RENFE lines may have none."""
    return await db.fetch_all(
        """
        WITH used AS (
            SELECT shape_id, count(*) AS trips,
                   array_agg(DISTINCT direction_id) FILTER (WHERE direction_id IS NOT NULL) AS direction_ids
            FROM public.trips
            WHERE route_id = %(id)s AND shape_id IS NOT NULL
            GROUP BY shape_id
        )
        SELECT u.shape_id, u.trips, coalesce(u.direction_ids, '{}') AS direction_ids,
               ST_AsGeoJSON(s.geom, 6)::json AS geometry
        FROM used u
        JOIN public.shapes s ON s.shape_id = u.shape_id
        ORDER BY u.trips DESC, u.shape_id
        """,
        {"id": route_id},
    )


async def stations(bbox: BBox | None) -> list[dict[str, Any]]:
    where = f"WHERE geom && {ENVELOPE}" if bbox else ""
    return await db.fetch_all(
        f"""
        SELECT station_id, operator, code, name, municipality, province, interchange_id,
               ST_X(geom) AS lon, ST_Y(geom) AS lat
        FROM public.stations
        {where}
        ORDER BY name, station_id
        """,
        bbox.as_params() if bbox else None,
    )


async def get_station(station_id: str) -> dict[str, Any] | None:
    return await db.fetch_one(
        """
        SELECT station_id, operator, code, name, municipality, province, interchange_id,
               ST_X(geom) AS lon, ST_Y(geom) AS lat
        FROM public.stations WHERE station_id = %(id)s
        """,
        {"id": station_id},
    )


async def tracks_geojson(bbox: BBox, tolerance: float) -> str:
    """The OSM tracks inside the box as one GeoJSON text, built by PostGIS (it can be MBs: no Python objects)."""
    row = await db.fetch_one(
        f"""
        SELECT json_build_object(
            'type', 'FeatureCollection',
            'features', coalesce(json_agg(json_build_object(
                'type', 'Feature',
                'id', way_id,
                'geometry', ST_AsGeoJSON(ST_Simplify(geom, %(tolerance)s), 5)::json,
                'properties', json_build_object(
                    'way_id', way_id, 'name', name, 'railway', railway, 'usage', usage,
                    'gauge', gauge, 'electrified', electrified, 'maxspeed_kmh', maxspeed_kmh)
            )), '[]'::json)
        )::text AS geojson
        FROM public.tracks
        WHERE geom && {ENVELOPE}
        """,
        {**bbox.as_params(), "tolerance": tolerance},
    )
    return row["geojson"]
