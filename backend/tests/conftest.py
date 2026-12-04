"""Shared fixtures. Integration tests run against the real PostgreSQL and Redis of docker compose:

    docker compose exec backend pytest
"""

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(autouse=True)
def closed_breaker():
    """A test that fakes a Redis failure opens the circuit breaker: close it again so the next test sees Redis."""
    from app import cache

    cache.reset_breaker()
    yield
    cache.reset_breaker()


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:  # runs the lifespan: opens the pool and the Redis client
        yield c


@pytest.fixture
def flush_cache(client):
    """Delete the query cache keys matching a pattern, so the next request is a MISS."""
    from app import cache

    async def _flush(pattern: str) -> None:
        r = cache.get_redis()
        keys = [k async for k in r.scan_iter(match=pattern, count=500)]
        if keys:
            await r.delete(*keys)

    return lambda pattern: client.portal.call(_flush, pattern)
