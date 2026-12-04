"""Rate limit (INCREX) and the circuit breaker against the real Redis."""

import uuid

from app import cache, ratelimit


def test_rate_limit_counts_per_ip(client):
    ip = f"test-{uuid.uuid4().hex[:8]}"
    results = [client.portal.call(ratelimit.allow, ip, 3) for _ in range(5)]
    assert results == [True, True, True, False, False]
    client.portal.call(cache.invalidate, f"ratelimit:api:{ip}")


def test_rate_limit_does_not_block_without_redis(client):
    cache.trip_breaker(RuntimeError("test"))
    assert client.portal.call(ratelimit.allow, "test-no-redis", 1)
    assert client.portal.call(ratelimit.allow, "test-no-redis", 1)


def test_open_breaker_live_is_503_and_cache_uses_postgres(client):
    cache.trip_breaker(RuntimeError("test"))
    assert client.get("/clock").status_code == 503
    r = client.get("/routes")
    assert r.status_code == 200 and r.headers["X-Cache"] == "MISS"
