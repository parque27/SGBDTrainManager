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


import pytest
import redis.exceptions as redis_exc

LIVE_REQUEST_ERRORS = [redis_exc.ResponseError, redis_exc.DataError, redis_exc.InvalidResponse,
                       redis_exc.MaxConnectionsError, redis_exc.NoPermissionError, redis_exc.ModuleError]


@pytest.mark.parametrize("error", LIVE_REQUEST_ERRORS, ids=lambda c: c.__name__)
def test_live_request_errors_fail_only_that_request(client, monkeypatch, error):
    from app.live import trains
    from tests.test_cache import make_error

    if client.get("/clock").status_code == 503:
        pytest.skip("replay not running")

    async def failing(*args, **kwargs):
        raise make_error(error)

    monkeypatch.setattr(trains, "search", failing)
    assert client.get("/trains/search").status_code == 503
    assert not cache.breaker_open()
    assert client.get("/clock").status_code == 200  # everybody else keeps working


@pytest.mark.parametrize("error", [redis_exc.ConnectionError, redis_exc.TimeoutError, redis_exc.BusyLoadingError],
                         ids=lambda c: c.__name__)
def test_live_unavailable_errors_open_the_breaker(client, monkeypatch, error):
    from app.live import trains
    from tests.test_cache import make_error

    if client.get("/clock").status_code == 503:
        pytest.skip("replay not running")

    async def failing(*args, **kwargs):
        raise make_error(error)

    monkeypatch.setattr(trains, "search", failing)
    r = client.get("/trains/search")
    assert r.status_code == 503 and "not available" in r.json()["detail"]
    assert cache.breaker_open()


@pytest.mark.parametrize("error", [redis_exc.ResponseError, redis_exc.OutOfMemoryError, redis_exc.MaxConnectionsError],
                         ids=lambda c: c.__name__)
def test_rate_limit_request_errors_do_not_open_the_breaker(client, monkeypatch, error):
    from tests.test_cache import make_error

    class Failing:
        async def execute_command(self, *args):
            raise make_error(error)

    monkeypatch.setattr(cache, "get_redis", lambda: Failing())
    assert client.portal.call(ratelimit.allow, "test-errors", 1)
    assert not cache.breaker_open()


def test_failing_query_answers_fast_every_time(client, monkeypatch, flush_cache):
    """Review of #18 (Adrián): with public.alerts missing, the 2nd and 3rd /alerts waited 5 s on the stale lock."""
    import time

    from psycopg.errors import UndefinedTable

    from app.repositories import events as events_repo

    async def missing_table():
        raise UndefinedTable('relation "public.alerts" does not exist')

    flush_cache("cache:v1:alerts:all")
    monkeypatch.setattr(events_repo, "all_alerts", missing_table)
    for _ in range(3):
        started = time.perf_counter()
        r = client.get("/alerts", params={"at": "2026-11-05T07:00:00Z"})
        assert r.status_code == 503 and "public.alerts" in r.json()["detail"]
        assert time.perf_counter() - started < 1.0
    keys = client.portal.call(lambda: cache.get_redis().exists("lock:cache:v1:alerts:all"))
    assert keys == 0 and not cache.breaker_open()
