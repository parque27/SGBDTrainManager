"""Unit tests for the cache-aside helper (no real Redis needed)."""

import asyncio
import time

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError

from app import cache


def make_error(cls: type[Exception]) -> Exception:
    """An instance of any redis exception class (AskError & co. parse their message in __init__)."""
    exc = Exception.__new__(cls)
    exc.args = ("test",)
    return exc


class FakeRedis:
    def __init__(self, fail: bool = False, error: type[Exception] = RedisConnectionError, fail_on: set | None = None):
        self.store: dict[str, str] = {}
        self.ttls: dict[str, int] = {}
        self.fail = fail
        self.error = error
        self.fail_on = fail_on or set()  # only these operations fail: "write" (cache SET), "delex"

    async def get(self, key):
        if self.fail:
            raise make_error(self.error)
        return self.store.get(key)

    async def set(self, key, value, ex=None, nx=False, px=None):
        if self.fail or ("write" in self.fail_on and not nx):
            raise make_error(self.error)
        if nx and key in self.store:
            return None
        self.store[key] = value
        self.ttls[key] = ex if ex is not None else px
        return True

    async def execute_command(self, *args):
        if self.fail or "delex" in self.fail_on:
            raise make_error(self.error)
        if args[0] == "DELEX" and args[2] == "IFEQ":  # DELEX key IFEQ value
            if self.store.get(args[1]) == args[3]:
                del self.store[args[1]]
                return 1
            return 0
        raise NotImplementedError(args)


@pytest.fixture
def fake(monkeypatch):
    def _install(**kwargs):
        redis = FakeRedis(**kwargs)
        monkeypatch.setattr(cache, "_redis", redis)
        monkeypatch.setattr(cache, "_default_ttl", 300)
        return redis

    return _install


def counting_loader(value):
    calls = {"n": 0}

    async def loader():
        calls["n"] += 1
        return value

    return loader, calls


def test_miss_then_hit(fake):
    redis = fake()
    loader, calls = counting_loader([{"route_id": "renfe:R1"}])

    first = asyncio.run(cache.get_or_set("k", loader, ttl=60))
    second = asyncio.run(cache.get_or_set("k", loader, ttl=60))

    assert first == ([{"route_id": "renfe:R1"}], "database")
    assert second == ([{"route_id": "renfe:R1"}], "cache")
    assert calls["n"] == 1  # PostgreSQL queried only once
    assert redis.ttls["k"] == 60


def test_default_ttl(fake):
    redis = fake()
    loader, _ = counting_loader({"a": 1})
    asyncio.run(cache.get_or_set("k", loader))
    assert redis.ttls["k"] == 300


def test_redis_down_falls_back_to_loader(fake):
    fake(fail=True)
    loader, calls = counting_loader({"a": 1})

    value, source = asyncio.run(cache.get_or_set("k", loader))

    assert (value, source) == ({"a": 1}, "database")
    assert calls["n"] == 1


def test_miss_and_hit_return_the_same_json(fake):
    """Dates and Decimals from PostgreSQL must look the same whether they come from the DB or from Redis."""
    from datetime import datetime, timezone
    from decimal import Decimal

    fake()
    row = {"time": datetime(2026, 11, 5, 7, 0, tzinfo=timezone.utc), "pct": Decimal("97.50")}
    loader, _ = counting_loader([row])

    miss, _ = asyncio.run(cache.get_or_set("k", loader))
    hit, source = asyncio.run(cache.get_or_set("k", loader))

    assert source == "cache"
    assert miss == hit == [{"time": "2026-11-05T07:00:00+00:00", "pct": 97.5}]


def test_text_cache_stores_the_text_as_is(fake):
    redis = fake()
    loader, calls = counting_loader('{"type" : "FeatureCollection", "features" : []}')

    miss = asyncio.run(cache.get_or_set_text("t", loader, ttl=60))
    hit = asyncio.run(cache.get_or_set_text("t", loader, ttl=60))

    assert miss == (redis.store["t"], "database")
    assert hit == (redis.store["t"], "cache")
    assert calls["n"] == 1 and redis.ttls["t"] == 60


def test_text_cache_redis_down_falls_back_to_loader(fake):
    fake(fail=True)
    loader, calls = counting_loader("{}")
    assert asyncio.run(cache.get_or_set_text("t", loader)) == ("{}", "database")
    assert calls["n"] == 1


def test_lock_is_released_and_cache_filled(fake):
    redis = fake()
    loader, _ = counting_loader({"a": 1})
    asyncio.run(cache.get_or_set("k", loader))
    assert "lock:k" not in redis.store and "k" in redis.store


def test_concurrent_misses_run_the_loader_once(fake):
    """20 requests at once on an empty cache: one query, 19 answers from the cache (recipe 11)."""
    fake()
    calls = {"n": 0}

    async def slow_loader():
        calls["n"] += 1
        await asyncio.sleep(0.2)
        return {"a": 1}

    async def burst():
        return await asyncio.gather(*(cache.get_or_set("k", slow_loader) for _ in range(20)))

    results = asyncio.run(burst())
    assert calls["n"] == 1
    assert all(value == {"a": 1} for value, _ in results)
    assert sorted(source for _, source in results).count("database") == 1


def test_breaker_skips_redis_after_a_failure(fake):
    redis = fake(fail=True)
    loader, calls = counting_loader({"a": 1})
    asyncio.run(cache.get_or_set("k", loader))
    assert cache.breaker_open()

    redis.fail = False  # Redis is back, but the breaker is still open: no Redis call, straight to the loader
    value, source = asyncio.run(cache.get_or_set("k", loader))
    assert (value, source) == ({"a": 1}, "database") and "k" not in redis.store
    assert calls["n"] == 2

    cache.reset_breaker()
    asyncio.run(cache.get_or_set("k", loader))
    assert "k" in redis.store


def test_rejected_command_does_not_open_the_breaker(fake):
    """A ResponseError means Redis is up but rejected that command: fall back to PostgreSQL for this request only."""
    from redis.exceptions import ResponseError

    fake(fail=True, error=ResponseError)
    loader, calls = counting_loader({"a": 1})
    assert asyncio.run(cache.get_or_set("k", loader)) == ({"a": 1}, "database")
    assert calls["n"] == 1
    assert not cache.breaker_open()


def test_timeout_opens_the_breaker(fake):
    from redis.exceptions import TimeoutError as RedisTimeoutError

    fake(fail=True, error=RedisTimeoutError)
    loader, _ = counting_loader({"a": 1})
    asyncio.run(cache.get_or_set("k", loader))
    assert cache.breaker_open()


# --- which Redis errors open the circuit breaker ------------------------------------------------------------

import inspect

import pytest
import redis.exceptions as redis_exc

# The only errors that mean "Redis cannot be used by anybody right now"
DOWN = {"ConnectionError", "TimeoutError", "AuthenticationError", "AuthorizationError", "BusyLoadingError",
        "ExternalAuthProviderError"}
ALL_REDIS_ERRORS = sorted(
    (cls for _, cls in inspect.getmembers(redis_exc, inspect.isclass) if issubclass(cls, redis_exc.RedisError)),
    key=lambda c: c.__name__,
)


@pytest.mark.parametrize("cls", ALL_REDIS_ERRORS, ids=lambda c: c.__name__)
def test_every_redis_error_is_classified(cls):
    """Every class in redis.exceptions (also future ones): only real unavailability opens the breaker.
    A new class is "down" only if it is a ConnectionError/TimeoutError other than MaxConnectionsError."""
    expected = cls.__name__ in DOWN or (
        issubclass(cls, (redis_exc.ConnectionError, redis_exc.TimeoutError))
        and not issubclass(cls, redis_exc.MaxConnectionsError)
    )
    assert cache.redis_is_down(make_error(cls)) is expected


REQUEST_ERRORS = [redis_exc.ResponseError, redis_exc.OutOfMemoryError, redis_exc.NoPermissionError,
                  redis_exc.DataError, redis_exc.InvalidResponse, redis_exc.MaxConnectionsError,
                  redis_exc.ModuleError, redis_exc.ReadOnlyError]
DOWN_ERRORS = [redis_exc.ConnectionError, redis_exc.TimeoutError, redis_exc.BusyLoadingError,
               redis_exc.AuthenticationError]


@pytest.mark.parametrize("error", REQUEST_ERRORS, ids=lambda c: c.__name__)
def test_request_errors_fall_back_without_opening_the_breaker(fake, error):
    fake(fail=True, error=error)
    loader, calls = counting_loader({"a": 1})
    assert asyncio.run(cache.get_or_set("k", loader)) == ({"a": 1}, "database")
    assert calls["n"] == 1 and not cache.breaker_open()


@pytest.mark.parametrize("error", DOWN_ERRORS, ids=lambda c: c.__name__)
def test_unavailable_errors_open_the_breaker(fake, error):
    fake(fail=True, error=error)
    loader, calls = counting_loader({"a": 1})
    assert asyncio.run(cache.get_or_set("k", loader)) == ({"a": 1}, "database")
    assert calls["n"] == 1 and cache.breaker_open()


@pytest.mark.parametrize("fail_on", [{"write"}, {"delex"}, {"write", "delex"}])
def test_redis_error_after_the_query_does_not_repeat_it(fake, fail_on):
    """e.g. OutOfMemoryError when storing the answer: return it, run the SQL once, keep the breaker closed."""
    fake(error=redis_exc.OutOfMemoryError, fail_on=fail_on)
    loader, calls = counting_loader({"a": 1})
    assert asyncio.run(cache.get_or_set("k", loader)) == ({"a": 1}, "database")
    assert calls["n"] == 1 and not cache.breaker_open()


# --- the lock never outlives a failed query (review of #18) --------------------------------------------------


@pytest.mark.parametrize("error", [RuntimeError, asyncio.CancelledError], ids=["query fails", "request cancelled"])
def test_failing_loader_releases_the_lock(fake, error):
    """A failed query (PostgreSQL down, old schema) or a cancelled request must not leave lock:{key}: otherwise
    every request for that key waits LOCK_MS (5 s) for the same error."""
    redis = fake()

    async def failing():
        raise error("relation public.alerts does not exist")

    for _ in range(3):
        started = time.perf_counter()
        with pytest.raises(error):
            asyncio.run(cache.get_or_set("k", failing))
        assert time.perf_counter() - started < 0.5  # no waiting on a stale lock
        assert "lock:k" not in redis.store
    assert "k" not in redis.store and not cache.breaker_open()
