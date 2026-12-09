"""Rate limit (INCREX) and the circuit breaker against the real Redis."""

import uuid

import pytest
import redis.exceptions as redis_exc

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


# --- found by fuzzing every endpoint ---------------------------------------------------------------------------


@pytest.mark.parametrize("path", [
    "/trips/%00", "/trips/a%00b/delays", "/routes/%00/shape", "/stations/%00/departures?at=2026-11-05T07:00:00Z",
    "/trains/by-number/%00/reliability", "/history/trains/%00/path?from=2026-11-05T05:00:00Z",
    "/incidents?from=2026-11-05T06:00:00Z&route_id=%00", "/trains/search?line=%00", "/trains/search?q=a%0Ab",
    "/live/positions?line=%1F",
])
def test_control_characters_are_422_not_500(client, path):
    """A NUL byte reached PostgreSQL (500: text cannot contain NUL) or the Redis search syntax (503)."""
    r = client.get(path)
    assert r.status_code == 422 and "control characters" in r.json()["detail"]


def test_normal_text_with_accents_and_spaces_still_works(client):
    assert client.get("/stations/autocomplete", params={"q": "Sant Adrià"}).status_code == 200


@pytest.mark.parametrize("value", ["", " ", ",", ",,", " , "])
def test_empty_search_filters_mean_no_filter(client, value):
    """`line=,` used to build `@line:{}`, a Redis syntax error (503)."""
    if client.get("/clock").status_code == 503:
        pytest.skip("replay not running")
    unfiltered = client.get("/trains/search").json()["total"]
    for field in ("line", "service", "province", "train_number", "trip_id", "next_station"):
        r = client.get("/trains/search", params={field: value})
        assert r.status_code == 200, (field, r.text)
        assert abs(r.json()["total"] - unfiltered) <= 30  # same minute or the next one


def test_map_bbox_is_exact(client):
    """The live/history maps filter in Python: a bbox must not be rounded out (it returned trains at 2.101 for a box
    starting at 2.105)."""
    box = (2.105, 41.30, 2.137, 41.45)
    params = {"bbox": ",".join(map(str, box))}
    history = client.get("/history/positions", params={**params, "at": "2026-11-05T07:00:00Z"}).json()["features"]
    trains = history
    if client.get("/clock").status_code == 200:
        trains = trains + client.get("/live/positions", params=params).json()["features"]
    for f in trains:
        lon, lat = f["geometry"]["coordinates"]
        assert box[0] <= lon <= box[2] and box[1] <= lat <= box[3]


def test_missing_search_index_message():
    from redis.exceptions import ResponseError

    from app.live.search import is_missing_index

    assert is_missing_index(ResponseError("SEARCH_INDEX_NOT_FOUND Index not found: idx:trains"))  # Redis 8
    assert is_missing_index(ResponseError("idx:trains: no such index"))  # older RediSearch
    assert not is_missing_index(ResponseError("Syntax error at offset 7"))
