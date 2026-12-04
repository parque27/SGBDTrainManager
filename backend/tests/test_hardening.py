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


def test_bad_search_offset_is_422_and_does_not_cut_redis(client):
    """Review of #18: /trains/search?offset=2000000 used to answer 503 and open the breaker for everybody."""
    if client.get("/clock").status_code == 503:
        import pytest

        pytest.skip("replay not running")
    assert client.get("/trains/search", params={"offset": 2_000_000}).status_code == 422
    assert not cache.breaker_open()
    assert client.get("/clock").status_code == 200


def test_live_response_error_is_503_for_that_request_only(client, monkeypatch):
    from redis.exceptions import ResponseError

    from app.live import trains

    async def rejected(*args, **kwargs):
        raise ResponseError("OFFSET exceeds maximum")

    if client.get("/clock").status_code == 503:
        import pytest

        pytest.skip("replay not running")
    monkeypatch.setattr(trains, "search", rejected)
    r = client.get("/trains/search")
    assert r.status_code == 503 and "could not answer" in r.json()["detail"]
    assert not cache.breaker_open()
    assert client.get("/clock").status_code == 200


def test_rate_limit_rejected_command_does_not_open_the_breaker(client, monkeypatch):
    from redis.exceptions import ResponseError

    class Rejecting:
        async def execute_command(self, *args):
            raise ResponseError("unknown command")

    monkeypatch.setattr(cache, "get_redis", lambda: Rejecting())
    assert client.portal.call(ratelimit.allow, "test-rejected", 1)
    assert not cache.breaker_open()
