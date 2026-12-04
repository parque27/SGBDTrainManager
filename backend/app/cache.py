"""Redis cache with the cache-aside pattern, an anti-stampede lock and a circuit breaker.

Read path for every cached endpoint:
    1. look the key up in Redis      -> hit: return it
    2. miss: take a short lock so only one request runs the loader (PostgreSQL); the others wait for the cache
    3. store the result in Redis with a TTL and return it

PostgreSQL is the source of truth. Redis only keeps copies that may expire or be flushed,
so if Redis is empty or down the loader is used and the API keeps working (just slower).

Circuit breaker: after a connection error or timeout the server skips Redis for `BREAKER_SECONDS`, so a stopped Redis costs one
timeout, not one per request. Live endpoints answer 503 at once while it is open.
"""

import asyncio
import contextlib
import json
import logging
import secrets
import time
from collections.abc import Awaitable, Callable
from typing import Any, Literal

from fastapi.encoders import jsonable_encoder
from redis.asyncio import Redis
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import MaxConnectionsError
from redis.exceptions import RedisError
from redis.exceptions import TimeoutError as RedisTimeoutError

from app.config import Settings

log = logging.getLogger(__name__)

CacheSource = Literal["cache", "database"]

BREAKER_SECONDS = 5.0
LOCK_MS = 5000  # the lock expires alone if the process dies holding it
LOCK_WAIT_S = 0.05
LOCK_TRIES = 100  # at most ~5 s waiting for another request to fill the cache

_redis: Redis | None = None
_default_ttl: int = 300
_open_until: float = 0.0


async def open_redis(settings: Settings) -> None:
    global _redis, _default_ttl
    _redis = Redis.from_url(
        settings.redis_url,
        # Redis ACL user (redis/docs/tecnicas.md §6). Empty = no ACL yet: connect without a user.
        username=settings.redis_username or None,
        password=settings.redis_password or None,
        decode_responses=True,
        socket_connect_timeout=2,
        socket_timeout=2,
    )
    _default_ttl = settings.cache_default_ttl


async def close_redis() -> None:
    global _redis
    if _redis is not None:
        await _redis.aclose()
        _redis = None


def get_redis() -> Redis:
    if _redis is None:
        raise RuntimeError("Redis client is not open")
    return _redis


# --- circuit breaker -------------------------------------------------------------------------------------------


def breaker_open() -> bool:
    return time.monotonic() < _open_until


def trip_breaker(exc: Exception) -> None:
    global _open_until
    if not breaker_open():
        log.warning("Redis failed (%s): skipping Redis for %.0f s", exc, BREAKER_SECONDS)
    _open_until = time.monotonic() + BREAKER_SECONDS


def redis_is_down(exc: Exception) -> bool:
    """True only when Redis cannot be used by anybody right now, so skipping it for a few seconds helps:
    connection refused/lost, timeout, still loading its data (BusyLoadingError), wrong credentials.

    Everything else is a problem of that one request and must not cut Redis off for everybody:
    a command Redis rejected (ResponseError and its subclasses: bad argument, search offset too large,
    OutOfMemoryError on a write, NoPermissionError), a client-side DataError, an InvalidResponse, and
    MaxConnectionsError (our own pool is full under load: Redis itself is fine). Checked against every
    class of redis.exceptions in tests/test_cache.py."""
    if isinstance(exc, MaxConnectionsError):
        return False
    return isinstance(exc, (RedisConnectionError, RedisTimeoutError))


def note_redis_error(exc: Exception) -> None:
    """Trip the breaker if Redis is unreachable; otherwise just log it."""
    if redis_is_down(exc):
        trip_breaker(exc)
    else:
        log.error("Redis rejected a command: %s", exc)


def reset_breaker() -> None:
    global _open_until
    _open_until = 0.0


# --- cache-aside -----------------------------------------------------------------------------------------------


async def _cached(
    key: str,
    loader: Callable[[], Awaitable[Any]],
    ttl: int | None,
    encode: Callable[[Any], tuple[Any, str]],
    decode: Callable[[str], Any],
) -> tuple[Any, CacheSource]:
    """Shared path. `encode(raw)` -> (value to return, text to store); `decode(text)` -> value."""

    async def from_database() -> tuple[Any, CacheSource]:
        value, _ = encode(await loader())
        return value, "database"

    if breaker_open():
        return await from_database()

    redis = get_redis()
    lock, token = f"lock:{key}", secrets.token_hex(8)
    try:
        for _ in range(LOCK_TRIES):
            cached = await redis.get(key)
            if cached is not None:
                return decode(cached), "cache"
            if await redis.set(lock, token, nx=True, px=LOCK_MS):
                try:
                    value, text = encode(await loader())
                except BaseException:
                    # The query failed (PostgreSQL down, old schema...) or the request was cancelled: release the
                    # lock now, or every request for this key would wait LOCK_MS for the same error.
                    with contextlib.suppress(RedisError):
                        await redis.execute_command("DELEX", lock, "IFEQ", token)
                    raise
                # From here the answer is ready: a Redis error while storing it or releasing the lock (e.g.
                # OutOfMemoryError on the write) must not run the SQL a second time.
                await _store_and_release(redis, key, text, ttl, lock, token)
                return value, "database"
            await asyncio.sleep(LOCK_WAIT_S)  # someone else is filling it
        log.warning("Waited too long for the cache lock of %s: querying PostgreSQL", key)
    except RedisError as exc:
        note_redis_error(exc)
    return await from_database()


async def _store_and_release(redis: Redis, key: str, text: str, ttl: int | None, lock: str, token: str) -> None:
    try:
        await redis.set(key, text, ex=ttl or _default_ttl)
    except RedisError as exc:
        note_redis_error(exc)
    try:
        # DELEX … IFEQ (Redis 8.4): delete the lock only if it is still ours (it may have expired and been taken
        # by another request if the query took more than LOCK_MS). If this fails the lock expires alone (LOCK_MS).
        await redis.execute_command("DELEX", lock, "IFEQ", token)
    except RedisError as exc:
        note_redis_error(exc)


def _encode_json(raw: Any) -> tuple[Any, str]:
    # Encode once, the same way FastAPI does, and return that same value: otherwise a MISS returns
    # datetime/Decimal objects (FastAPI writes "2026-11-05T07:00:00+00:00", numbers) while a HIT returns
    # whatever json.dumps stored, and the two responses differ.
    value = jsonable_encoder(raw)
    return value, json.dumps(value)


async def get_or_set(
    key: str,
    loader: Callable[[], Awaitable[Any]],
    ttl: int | None = None,
) -> tuple[Any, CacheSource]:
    """Return (value, source). `loader` must return something JSON-serialisable."""
    return await _cached(key, loader, ttl, _encode_json, json.loads)


async def get_or_set_text(
    key: str,
    loader: Callable[[], Awaitable[str]],
    ttl: int | None = None,
) -> tuple[str, CacheSource]:
    """Like get_or_set for a text that is already JSON (big GeoJSON built by PostGIS): stored and returned
    as is, without parsing it into Python objects and encoding it again."""
    return await _cached(key, loader, ttl, lambda text: (text, text), lambda text: text)


async def invalidate(*keys: str) -> None:
    if keys:
        await get_redis().delete(*keys)
