# OCEMT backend (FastAPI)

Python server between the web app and the databases. Design and endpoint plan: [docs/design.md](docs/design.md).

```
Web ──► FastAPI ──► Redis (cache, read first)
                 └► PostgreSQL + PostGIS (source of truth, read on a cache miss)
```

**Cache-aside:** every cached endpoint calls `cache.get_or_set(key, loader, ttl)`.
It returns the value from Redis if it is there (`X-Cache: HIT`); otherwise it runs the loader
against PostgreSQL, stores the result in Redis with a TTL and returns it (`X-Cache: MISS`).
If Redis is down the loader is used, so the API keeps working (only slower) and `/health` returns 503.

## Run it

From the repository root (Docker Desktop running):

```bash
cp .env.example .env          # first time only
docker compose up -d --build
docker compose ps             # backend, postgres and redis: running (healthy)
```

- API: http://localhost:8080 (`BACKEND_PORT`), interactive docs at http://localhost:8080/docs
- The code in `backend/` is mounted in the container and uvicorn reloads on every change.

### Data

PostgreSQL loads the data by itself the first time it starts with an empty volume
(`db/init/`: PostGIS, the `import` schema, then the `public` schema). The API reads `public.*`.

If your `pg-data` volume was created before `db/init/` existed, recreate it once:

```bash
docker compose down -v
docker compose up -d --build
```

## Endpoints

Full contract (parameters, response models, errors) at http://localhost:8080/docs. Cached endpoints send
`X-Cache: HIT` (Redis) or `MISS` (PostgreSQL). All times are UTC ISO-8601.

| Endpoint | Source | What it does |
|---|---|---|
| `GET /health` | both | Checks PostgreSQL (with PostGIS version) and Redis. 200 if both answer, 503 otherwise. |
| `GET /meta` | – | Data window (2026-11-01T23:00Z → 2026-11-06T23:00Z), data source, credits the web must show. |
| `GET /routes` | PostgreSQL + cache | Every line with its colour. |
| `GET /routes/{route_id}/shape` | PostgreSQL + cache | GeoJSON of the line's shapes (one per direction). 404 if unknown. |
| `GET /stations?bbox=` | PostgreSQL + cache | The 412 stations as GeoJSON points, optionally inside a bbox. |
| `GET /stations/autocomplete?q=` | Redis (`idx:stations`) | Prefix search on station names: `barc sants` → Barcelona-Sants. |
| `GET /tracks?bbox=&tolerance=` | PostgreSQL + cache | OSM rail tracks inside the bbox (required), simplified, as GeoJSON text. |
| `GET /clock` | Redis (`sim:snapshot`) | Simulated time, status, speed, range. |
| `POST /clock` | Redis (`sim:control`) | **Admin only** (`X-Admin-Token` = `ADMIN_TOKEN`): `{status?, speed?, seek?}` → 202. |
| `GET /live/events` | Redis Pub/Sub `ocemt:clock` | Server-Sent Events: one message per new minute / pause / speed change. |
| `GET /live/positions?bbox=&line=&service=&province=&operator=` | Redis (`sim:snapshot`) | GeoJSON of the trains running now, filtered. |
| `GET /trains/{train_id}` | Redis (`train:{id}`) | One train now. 404 if it is not running in this minute. |
| `GET /trains/near?lon=&lat=&radius_km=` | Redis (`trains:geo`) | Trains near a point, nearest first. |
| `GET /trains/delayed?limit=` | Redis (`trains:by_delay`) | Most delayed trains and how many run over 15 min late. |
| `GET /trains/search?q=&line=&service=&province=&next_station=&train_number=&trip_id=…` | Redis (`idx:trains`) | Search and filters over the trains running now. |
| `GET /history/positions?at=&bbox=&line=&service=&province=` | PostgreSQL + cache | The map at a past minute (same fields as live). |
| `GET /history/trains/{train_id}/path?from=&to=` | PostgreSQL + cache | Positions of one train in a window (≤ 24 h) + LineString. |
| `GET /trips/{trip_id}` | PostgreSQL + cache | Trip, line and every stop: timetable vs observed arrival and delay. |
| `GET /trips/{trip_id}/delays` | PostgreSQL + cache | Delay reported each minute (chart). |
| `GET /stations/{station_id}/departures?at=` | PostgreSQL + cache + Redis | Departures board. Live: simulated clock + `live:delays`; with `at`: time travel. |
| `GET /trains/by-number/{train_number}/reliability?days=&ref_date=` | PostgreSQL + cache | % of trips over 5 min late (`train_reliability()`). |
| `GET /trains/{train_id}/trail` | Redis (`trail:{id}`) | Last 30 positions of a train, oldest first. |
| `GET /incidents/active?type=` | Redis (`sim:incidents`) | Official incidents active in the simulated minute. |
| `GET /incidents/detected?limit=` | Redis (`events:trains`) | Trips that went over 15 min late today, newest first. |
| `GET /incidents?from=&to=&type=&route_id=&operator=` | PostgreSQL + cache | Incidents overlapping a window, with their `evidence`. |
| `GET /alerts?at=&operator=&route_id=&station_id=&include_notes=&include_not_live=` | PostgreSQL + cache | Alerts in force at a minute (default: simulated now) with their targets. |
| `GET /stats/delay?service=&operator=&line=&bucket_min=` | Redis TimeSeries | Average and max delay of the simulated day, up to the simulated now. |
| `GET /stats/lines/{operator}/{line}/delay` | Redis TimeSeries | The same for one line. |
| `GET /stats/lines` | Redis (`FT.AGGREGATE`) | Delay of each line in the current minute, worst first. |
| `GET /stats/today` | Redis (HyperLogLog, …) | Trains now, over 15 min now, distinct trains today, active incidents. |

Live endpoints answer **503** when the replay is not running (no `sim:snapshot`): the API never shows a frozen or
invented map. Clock controls need `ADMIN_TOKEN` in `.env` (empty = disabled).

`bbox` is always `min_lon,min_lat,max_lon,max_lat` (e.g. `2.10,41.30,2.25,41.45`); a malformed one is 422.

## Robustness

- **Circuit breaker** (`cache.py`): only when Redis is unusable for everybody (connection lost, timeout, still
  loading, wrong credentials) the server skips it for 5 s. Any other Redis error (a rejected command, out of memory on
  a write, a full local pool…) fails only that request. Every class of `redis.exceptions` is checked in the tests. Cached endpoints go straight
  to PostgreSQL and live endpoints answer 503 at once, instead of a 2 s timeout per request.
- **Anti-stampede lock**: on a cache miss only one request runs the SQL (`SET lock:{key} NX PX 5000`); the others
  wait for the cache. The lock is released with `DELEX … IFEQ token` (Redis 8.4), so a slow query never deletes
  somebody else's lock.
- **Rate limit** (`ratelimit.py`): `RATE_LIMIT_PER_MINUTE` requests per IP and minute (default 600, 0 = off) with one
  `INCREX` (Redis 8.8). 429 + `Retry-After` when exceeded; never blocks when Redis is down. Behind Docker every
  browser request arrives from the network gateway (`172.x.0.1`), so it is one counter for the whole machine: for a
  demo with the clock above x60 set `RATE_LIMIT_PER_MINUTE=0` in `.env`.
- **Errors**: PostgreSQL down or still loading, schema out of date, Redis down, replay stopped → 503 with what to
  do. Bad parameters → 422 (also control characters such as NUL in the path or query, which PostgreSQL text cannot
  hold). Unknown ids → 404. Empty search filters (`line=,`) mean no filter.

Measurements (cache MISS vs HIT, live endpoints, `EXPLAIN ANALYZE`): [docs/performance.md](docs/performance.md),
regenerated with `docker compose exec backend python -m scripts.measure`.

## Tests

```bash
docker compose exec backend pytest                    # 72 tests
docker compose exec backend python -m scripts.smoke   # every endpoint once (37 checks)
```

All the ways to check the API, with recorded results: [docs/testing.md](docs/testing.md).

- `tests/test_cache.py`, `tests/test_helpers.py`: cache-aside helper, time and bbox helpers. No databases needed.
- `tests/test_integration.py`, `tests/test_network.py`: endpoints against the real PostgreSQL and Redis.
- `tests/test_history.py`: time travel, trips, departures (live and history) and reliability.
- `tests/test_events.py`: incidents (counts match data/README), alerts rules, trail, charts, counters.
- `tests/test_hardening.py`: rate limit and circuit breaker against the real Redis.
- `tests/test_live.py`: live endpoints against the running replay (skipped if it is stopped), plus fakes for the
  503 cases, the clock validation (never writes the shared `sim:control`) and the SSE stream.

## Layout

```
backend/
├── app/
│   ├── main.py         FastAPI app, opens/closes the connections (lifespan), CORS, OpenAPI text
│   ├── config.py       settings from environment variables / .env
│   ├── db.py           PostgreSQL async connection pool (psycopg 3)
│   ├── cache.py        Redis client + get_or_set / get_or_set_text (cache-aside)
│   ├── errors.py       data source failures -> 503 with a clear message
│   ├── timeutil.py     UTC minutes, recorded window checks (422), Madrid dates
│   ├── geo.py          bbox parsing (422) and GeoJSON helpers
│   ├── live/           reads the replay's Redis keys (read only, except sim:control)
│   ├── repositories/   SQL only, one file per area (no Redis, no HTTP)
│   ├── services/       picks the source, builds cache keys and GeoJSON
│   ├── schemas/        Pydantic response models (the contract shown in /docs)
│   └── routers/        HTTP only: parameters, status codes, response models
└── tests/
```

To add a cached endpoint: SQL in `repositories/`, the cache key and TTL in `services/` (`cache.get_or_set`),
the HTTP part in `routers/` (see `routes.py`). Queries read the `public` schema (KAN-9).
Cache keys follow the Redis contract in [`redis/docs/modelo-de-claves.md`](../redis/docs/modelo-de-claves.md):
`cache:v1:{query}:{parameters}`.
