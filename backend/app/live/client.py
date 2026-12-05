"""Redis client for live reads: 503 at once while the circuit breaker is open (no 2 s timeout per request)."""

from redis.asyncio import Redis

from app import cache
from app.errors import LiveUnavailable


def live_redis() -> Redis:
    if cache.breaker_open():
        raise LiveUnavailable("Redis is not available: live data cannot be read right now.")
    return cache.get_redis()
