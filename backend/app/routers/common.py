"""Small helpers shared by the routers."""

from fastapi import Response

from app.cache import CacheSource


def mark_cache(response: Response, source: CacheSource) -> None:
    """`X-Cache: HIT` (Redis) or `MISS` (PostgreSQL): shows the cache working, in /docs and in the browser."""
    response.headers["X-Cache"] = "HIT" if source == "cache" else "MISS"
