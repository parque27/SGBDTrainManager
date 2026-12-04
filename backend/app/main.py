"""OCEMT API entry point.

Run locally:   uvicorn app.main:app --reload   (from backend/)
Run in Docker: docker compose up -d --build    (from the repository root)
"""

import asyncio
import logging
import socket
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import cache, db, errors
from app.config import get_settings
from app.ratelimit import RateLimitMiddleware
from app.validation import RejectControlCharsMiddleware
from app.routers import (
    clock, departures, events, health, history, live, meta, routes, stations, stats, tracks, trains, trips,
)

logging.basicConfig(level=logging.INFO)
log = logging.getLogger(__name__)

DESCRIPTION = """
API of the OCEMT train map: five recorded weekdays (2026-11-02 to 2026-11-06) of RENFE and FGC trains in Catalonia.

- **Live** endpoints read the shared simulated clock that the replay publishes in Redis (503 if it is not running).
- **History** and reference endpoints read PostgreSQL/PostGIS through a Redis query cache (`X-Cache: HIT|MISS`).
- All times are UTC ISO-8601. Errors are `{"detail": ...}`.
"""

TAGS = [
    {"name": "live", "description": "Shared simulated clock and the trains of the current minute (Redis, replay). "
     "503 if the replay is not running"},
    {"name": "history", "description": "Time travel and trips: any minute of the recorded days, departures, "
     "reliability (PostgreSQL + cache)"},
    {"name": "events", "description": "Incidents (official and detected) and service alerts"},
    {"name": "stats", "description": "Delay charts and counters of the simulated day (Redis TimeSeries, HyperLogLog)"},
    {"name": "network", "description": "Lines, stations, line shapes and rail tracks (PostgreSQL + cache)"},
    {"name": "meta", "description": "Data window and credits"},
    {"name": "health", "description": "Are PostgreSQL and Redis answering?"},
]


def _quiet_dns_errors(loop: asyncio.AbstractEventLoop, context: dict) -> None:
    """When the redis container is stopped, Docker's DNS stops resolving `redis`. redis-py gives up
    after its timeout (already logged by app.cache) but the DNS lookup finishes later, and asyncio
    logs that unread result as an ERROR. Downgrade only that case to DEBUG."""
    if isinstance(context.get("exception"), socket.gaierror):
        log.debug("Ignored late DNS failure: %s", context["exception"])
        return
    loop.default_exception_handler(context)


@asynccontextmanager
async def lifespan(_: FastAPI):
    asyncio.get_running_loop().set_exception_handler(_quiet_dns_errors)
    settings = get_settings()
    await db.open_pool(settings)
    await cache.open_redis(settings)
    yield
    await cache.close_redis()
    await db.close_pool()


app = FastAPI(
    title="OCEMT API",
    version=get_settings().api_version,
    description=DESCRIPTION,
    openapi_tags=TAGS,
    lifespan=lifespan,
)

# Last added = outermost: CORS wraps the rate limit, so a 429 still carries the CORS headers.
app.add_middleware(RateLimitMiddleware, per_minute=get_settings().rate_limit_per_minute)
app.add_middleware(RejectControlCharsMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origins,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
    expose_headers=["X-Cache"],
)

errors.register(app)

app.include_router(health.router)
app.include_router(meta.router)
app.include_router(routes.router)
app.include_router(stations.router)
app.include_router(tracks.router)
app.include_router(clock.router)
app.include_router(live.router)
app.include_router(trains.router)
app.include_router(history.router)
app.include_router(trips.router)
app.include_router(departures.router)
app.include_router(events.router)
app.include_router(stats.router)
