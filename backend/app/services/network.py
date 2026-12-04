"""Reference data: picks cache keys and TTLs, turns rows into GeoJSON."""

from app import cache
from app.cache import CacheSource
from app.geo import BBox, feature, feature_collection, point
from app.repositories import network as repo

# Recorded data never changes: TTLs only limit Redis memory (maxmemory 256mb, volatile-lru).
STATIC_TTL = 3600

ROUTES_KEY = "cache:v1:routes:all"


async def routes() -> tuple[list[dict], CacheSource]:
    return await cache.get_or_set(ROUTES_KEY, repo.list_routes, ttl=STATIC_TTL)


async def route_shape(route_id: str) -> tuple[dict | None, CacheSource]:
    """FeatureCollection with the shapes of a line; None if the line does not exist."""

    async def load() -> dict | None:
        route = await repo.get_route(route_id)
        if route is None:
            return None
        rows = await repo.route_shapes(route_id)
        features = [
            feature(
                r["geometry"],
                {"shape_id": r["shape_id"], "route_id": route_id, "trips": r["trips"],
                 "direction_ids": sorted(r["direction_ids"])},
                r["shape_id"],
            )
            for r in rows
        ]
        return feature_collection(features)

    return await cache.get_or_set(f"cache:v1:route_shape:{route_id}", load, ttl=STATIC_TTL)


def station_feature(row: dict) -> dict:
    props = {k: row[k] for k in ("station_id", "operator", "code", "name", "municipality", "province", "interchange_id")}
    return feature(point(row["lon"], row["lat"]), props, row["station_id"])


async def stations(bbox: BBox | None) -> tuple[dict, CacheSource]:
    async def load() -> dict:
        return feature_collection([station_feature(r) for r in await repo.stations(bbox)])

    return await cache.get_or_set(f"cache:v1:stations:{bbox.key if bbox else 'all'}", load, ttl=STATIC_TTL)


async def tracks(bbox: BBox, tolerance: float) -> tuple[str, CacheSource]:
    return await cache.get_or_set_text(
        f"cache:v1:tracks:{bbox.key}:{tolerance:g}",
        lambda: repo.tracks_geojson(bbox, tolerance),
        ttl=24 * 3600,
    )
