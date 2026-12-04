"""Error handlers: failures of a data source become 503 with a clear message, never a 500 (design §7)."""

import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from psycopg import OperationalError
from psycopg.errors import UndefinedColumn, UndefinedFunction, UndefinedTable
from psycopg_pool import PoolTimeout
from redis.exceptions import RedisError

from app.cache import note_redis_error, redis_is_down

log = logging.getLogger(__name__)

SCHEMA_HINT = (
    "The database was created with an older db/init: recreate it with "
    "`docker compose down -v && docker compose up -d --build`."
)


class LiveUnavailable(Exception):
    """The replay is not publishing (no `sim:snapshot`, unknown version...): live endpoints answer 503."""

    def __init__(self, detail: str = "The replay is not running: there is no live data (sim:snapshot)."):
        super().__init__(detail)
        self.detail = detail


def _unavailable(detail: str) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": detail})


def register(app: FastAPI) -> None:
    @app.exception_handler(PoolTimeout)
    @app.exception_handler(OperationalError)
    async def database_unavailable(_: Request, exc: Exception) -> JSONResponse:
        """PostgreSQL down or still loading the data (db/init runs on first start)."""
        log.warning("PostgreSQL unavailable: %s", exc)
        return _unavailable("PostgreSQL is not available yet, try again.")

    @app.exception_handler(UndefinedTable)
    @app.exception_handler(UndefinedFunction)
    @app.exception_handler(UndefinedColumn)
    async def schema_out_of_date(_: Request, exc: Exception) -> JSONResponse:
        log.warning("Schema out of date: %s", exc)
        first_line = str(exc).splitlines()[0]
        return _unavailable(f"{first_line}. {SCHEMA_HINT}")

    @app.exception_handler(RedisError)
    async def redis_unavailable(_: Request, exc: RedisError) -> JSONResponse:
        """Only live reads get here: the query cache falls back to PostgreSQL by itself. The breaker opens only when
        Redis is unreachable, not when it rejects one command."""
        note_redis_error(exc)
        if redis_is_down(exc):
            return _unavailable("Redis is not available: live data cannot be read right now.")
        return _unavailable("Redis could not answer this request.")

    @app.exception_handler(LiveUnavailable)
    async def live_unavailable(_: Request, exc: LiveUnavailable) -> JSONResponse:
        return _unavailable(exc.detail)
