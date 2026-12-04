"""Unit tests for the cache-aside helper (no real Redis needed)."""

import asyncio

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError

from app import cache


class FakeRedis:
    def __init__(self, fail: bool = False, error: type[Exception] = RedisConnectionError):
        self.store: dict[str, str] = {}
        self.ttls: dict[str, int] = {}
        self.fail = fail
        self.error = error

    async def get(self, key):
        if self.fail:
            raise self.error("down")
        return self.store.get(key)

    async def set(self, key, value, ex=None, nx=False, px=None):
        if self.fail:
            raise self.error("down")
        if nx and key in self.store:
            return None
        self.store[key] = value
        self.ttls[key] = ex if ex is not None else px
        return True

    async def execute_command(self, *args):
        if self.fail:
            raise self.error("down")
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
