"""Requests per IP and minute, counted in Redis with one atomic command (recipe 12):

    INCREX ratelimit:api:{ip} BYINT 1 UBOUND {limit} EX 60 ENX   ->  [count, 1] accepted | [count, 0] rejected

`INCREX` (Redis 8.8) increments only below the upper bound and sets the 60 s expiry on the first request of the
window. Without Redis (or with the breaker open) nothing is limited: the API must keep working.
"""

import logging

from fastapi import Request
from fastapi.responses import JSONResponse
from redis.exceptions import RedisError
from starlette.middleware.base import BaseHTTPMiddleware

from app import cache

log = logging.getLogger(__name__)

EXEMPT = ("/health", "/docs", "/openapi.json", "/redoc", "/live/events")  # SSE: one long connection


async def allow(client_ip: str, per_minute: int) -> bool:
    if cache.breaker_open():
        return True
    try:
        _count, accepted = await cache.get_redis().execute_command(
            "INCREX", f"ratelimit:api:{client_ip}", "BYINT", 1, "UBOUND", per_minute, "EX", 60, "ENX"
        )
    except RedisError as exc:
        cache.note_redis_error(exc)  # breaker only if Redis is unreachable
        return True
    return bool(accepted)


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, per_minute: int):
        super().__init__(app)
        self.per_minute = per_minute

    async def dispatch(self, request: Request, call_next):
        if self.per_minute <= 0 or request.url.path.startswith(EXEMPT) or request.method == "OPTIONS":
            return await call_next(request)
        ip = request.client.host if request.client else "unknown"
        if not await allow(ip, self.per_minute):
            return JSONResponse(
                {"detail": f"Too many requests: at most {self.per_minute} per minute."},
                status_code=429,
                headers={"Retry-After": "60"},
            )
        return await call_next(request)
