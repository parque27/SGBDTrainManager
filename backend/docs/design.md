# Backend design (KAN-14)

How the FastAPI server works inside and where it meets the work of the rest of the team.
Status: **implemented** (PRs listed in §9). What each person should read is listed in PR #9.

## 1. Who owns what

| Part | Owner | What the server gets from it |
|---|---|---|
| `public` schema, `db/init/` (KAN-9) | Joan | Tables, geometry, indexes, `train_reliability()` |
| Replay + Redis (KAN-11) | Luchaco | Live state of the trains, key contract [`redis/docs/modelo-de-claves.md`](../../redis/docs/modelo-de-claves.md), read recipes [`redis/docs/recetario-backend.md`](../../redis/docs/recetario-backend.md) |
| Docker compose (KAN-7) | Pau | Services, healthchecks, production compose |
| **FastAPI server** | Oriol | Reads both databases and exposes the API the web uses |

The server **never writes the live state** and **does not own the clock**. The replay (its own container) owns the
simulated clock in memory and publishes every minute to Redis. The only thing the server writes for the replay
is `sim:control` (pause / speed / seek).

## 2. Two kinds of time

| | Live view | Time travel |
|---|---|---|
| What | "Now" of the simulation, like a real live app | Any minute of the 5 recorded days |
| Shared? | Yes, one clock for everybody | No, each user picks their own moment |
| Source | Redis (`sim:snapshot` and the other live keys) | PostgreSQL (`public.positions`, ...) |
| If the source is missing | **503**, never a frozen or invented map | 503 only if PostgreSQL is down |

Time travel never touches the replay. "Back to live" = stop sending `at` and follow `/live/events` again.

**Decided: clock controls are admin only.** Pause / speed / seek change the clock for everybody, so only whoever
presents the demo can use them. MVP protection (there is no login): `POST /clock` requires the header
`X-Admin-Token` equal to `ADMIN_TOKEN` from `.env` and answers 403 otherwise. The web shows the buttons only in an
admin panel; visitors only see the clock (`GET /clock`, `/live/events`).

**Decided: the replay loops** (already how `redis/replay/replay.py` works):

- After the last minute (2026-11-06T22:59Z) it jumps back to the first (2026-11-01T23:00Z). At the default speed
  (x30, one minute every 2 s) a lap of the 5 days takes 4 real hours.
- On every (re)start it begins at `REPLAY_START` (`.env`, default 2026-11-05T05:00Z, a weekday rush hour); it does
  not resume the previous minute. Pause and speed in `sim:control` are kept across restarts.
- Frontend: always show the **simulated** date and time (it is not today). When `simulated_at` goes backwards
  (start of a new lap, or an admin seek), clear what is accumulated over time: trails, live charts, counters.
- Users in time travel are not affected by the loop: they read PostgreSQL.

## 3. Request flow

```
                    ┌──────────────── FastAPI ────────────────┐
 web ──HTTP──► routers/ ──► services/ ─┬─► live/ ─────────────┼──► Redis  (replay keys: read only,
   ▲                                   │                      │           sim:control: write)
   │                                   ├─► cache.get_or_set ──┼──► Redis  (cache:v1:*)
   │                                   │        │ miss        │
   │                                   │        ▼             │
   │                                   └─► repositories/ ─────┼──► PostgreSQL / PostGIS (public.*)
   └──── SSE /live/events ◄── live/events ◄── SUBSCRIBE ocemt:clock ◄── replay
```

## 4. Code layout

```
backend/app/
├── main.py            app, lifespan (pool + Redis), CORS, error handlers
├── config.py          settings (.env / environment)
├── db.py              PostgreSQL pool, fetch_all / fetch_one
├── cache.py           query cache: get_or_set, invalidate              (Redis keys cache:v1:*)
├── live/              read module for the replay's keys                (Redis, read only + sim:control)
│   ├── snapshot.py    sim:snapshot → typed model, version check, filters (bbox, line, service, province)
│   ├── trains.py      train:{id}, trail:{id}, trains:geo, trains:by_delay, idx:trains, sim:incidents
│   ├── control.py     validate + HSET sim:control
│   └── events.py      SUBSCRIBE ocemt:clock → SSE
├── repositories/      SQL only, one file per area, returns dicts       (no Redis, no HTTP)
├── services/          logic: picks the source, builds cache keys, GeoJSON
├── schemas/           Pydantic response models (= the contract with the web, visible in /docs)
└── routers/           HTTP only: parameters, status codes, response_model
```

Rules: routers never run SQL or Redis commands; repositories never know about Redis; `cache.py` (query cache) and
`live/` (replay state) share the Redis connection but not their code or keys.

## 5. Endpoints and data source

Prefixes say where the answer comes from: `/live/...` = the shared clock (Redis), `/history/...` = a minute the user picks (PostgreSQL). `track` is only used for rail tracks (`/tracks`); the route a train follows is its `trail` (live, last 30 positions) or its `path` (history). TTL = query cache (`cache:v1:{query}:{params}`).

### Live (Redis, 503 if `sim:snapshot` does not exist)

| Endpoint | Redis | Notes |
|---|---|---|
| `GET /clock` | `JSON.GET sim:snapshot $.simulated_at $.status $.speed $.range $.snapshot_id $.published_at` | |
| `POST /clock` `{status?, speed?, seek?}` | `HSET sim:control` | **Admin only** (`X-Admin-Token`, 403 otherwise). **202**: the replay applies it within 0.5 s and announces it on `ocemt:clock`. Validation: status `playing`/`paused`, speed 1–600, seek = whole minute in UTC inside `range` (422 otherwise) |
| `GET /live/events` (SSE) | `SUBSCRIBE ocemt:clock` | Forwards the JSON message (`simulated_at`, `status`, `speed`, `snapshot_id`). The web fetches the map only when `simulated_at` changes |
| `GET /live/positions?bbox=&line=&service=&province=` | `JSON.GET sim:snapshot` | GeoJSON FeatureCollection, filtered in Python (≈200 trains, ~87 KB). Each train has `line`, `operator`, `service`, `province`, `train_number`, `headsign` |
| `GET /trains/{train_id}` | `HGETALL train:{id}` | "El meu tren". 404 if it is not running this minute |
| `GET /trains/{train_id}/trail` | `LRANGE trail:{id} 0 -1` | Last 30 positions, newest first (`"lon,lat,time"`). Empty after a jump (seek, loop, Redis down) |
| `GET /trains/near?lon=&lat=&radius_km=` | `GEOSEARCH trains:geo` | |
| `GET /trains/delayed?limit=` | `ZRANGE trains:by_delay … REV` | |
| `GET /trains/search?q=&service=&province=&line=&next_station=&train_number=&trip_id=` | `FT.SEARCH idx:trains` | `q` searches `headsign` (TEXT); the rest are TAG filters. Also "trains approaching a station" (`next_station`). FGC trains have no number: search them by `trip_id` |
| `GET /incidents/active` | `JSON.GET sim:incidents` | Official incidents active in the current minute (written in the same MULTI/EXEC as the snapshot) |
| `GET /incidents/detected` | `XREVRANGE events:trains` | Trips over 15 min late, today (Barcelona day) up to `simulated_at` |
| `GET /trains/{train_id}/trail` | `EXISTS train:{id}` + `LRANGE trail:{id}` (one MULTI) | 404 if the train is not running |
| `GET /stats/delay?service=&operator=&line=` | `TS.MRANGE … GROUPBY metric REDUCE avg/max` | Recipe 17. Up to `simulated_at` |
| `GET /stats/lines`, `GET /stats/today` | `FT.AGGREGATE idx:trains`, `PFCOUNT hll:trains:{day}` + counts in one MULTI | |
| `GET /stats/lines/{op}/{line}/delay?service=` | `TS.RANGE ts:delay:line:…` + `ts:delay_max:…` (`TS.MRANGE … FILTER service=…` for a service) | Average and max. Always **up to `simulated_at`**, never `+` (see §8, second lap). Only the minutes already replayed; full days come from PostgreSQL |

When several live keys are read for one answer: `pipeline(transaction=True)` so they all belong to the same minute.
If `sim:snapshot.version` is not `1`: log it and answer 503 instead of reading fields wrongly.
RedisJSON keys (`sim:snapshot`, `sim:incidents`) are read with `r.json().get(...)` and returned as parsed objects:
once `r.json()` has been used, redis-py also parses raw `execute_command("JSON.GET", …)` replies, so passing the
raw text through is not possible.

### Time travel and reference data (PostgreSQL + query cache)

| Endpoint | PostgreSQL | TTL |
|---|---|---|
| `GET /meta` | data window, credits, `DATA_SOURCE` | 1 h |
| `GET /routes` (exists) | `public.routes` | 1 h |
| `GET /routes/{route_id}/shape` | `public.trips` → `public.shapes` (GeoJSON) | 1 h |
| `GET /stations?bbox=` | `public.stations` (GeoJSON, `province`) | 1 h |
| `GET /stations/autocomplete?q=` | Redis `FT.SEARCH idx:stations` (no cache needed) | – |
| `GET /tracks?bbox=` | `public.tracks` (bbox **required**, simplified geometry) | 1 h |
| `GET /history/positions?at=&bbox=&line=&service=&province=` | `public.positions WHERE time = :minute` (PK), one cache key per minute; bbox and filters applied after the cache | 5 min |
| `GET /history/trains/{train_id}/path?from=&to=` | `public.positions` | 5 min |
| `GET /trips/{trip_id}` | `public.trips` + `stop_times` + observed arrivals | 1 h |
| `GET /trips/{trip_id}/delays` | `public.trip_delays` | 1 h |
| `GET /stations/{station_id}/departures?at=` | day timetable (`stop_times`, index `(station_id, departure_time)`, PR #8) cached, + live delays `HMGET live:delays`; with `at` (time travel) the delays come from `trip_delays` | 1 h (timetable) |
| `GET /trains/by-number/{train_number}/reliability?days=&ref_date=` | `public.train_reliability(train_number, days, ref_date)` (PR #8, #12), days 1–4; default `ref_date` = day before the simulated today | 1 h |
| `GET /incidents?from=&to=&route_id=` | `public.incidents` | 1 h |
| `GET /alerts?at=` | `public.alerts` + `public.alert_targets` (PR #12), all 494 cached in one key and filtered in Python: in force = in the feed at `at` and inside its own period; without FGC `OBSERVATIONS_*` notes and RENFE `live = false` unless asked | 1 h |

The recorded data never changes, so TTLs only limit memory (`maxmemory 256mb`, `volatile-lru`), not freshness.

## 6. Cache keys

`cache:v1:{query}:{normalised params}`, e.g. `cache:v1:positions:2026-11-05T07:00Z:2.10,41.30,2.25,41.45`.

- Times: UTC, truncated to the minute (the data is minute by minute).
- bbox: `min_lon,min_lat,max_lon,max_lat`, checked and rounded to 2 decimals (~1 km) to limit the number of keys.
- Results are encoded once with `jsonable_encoder`, so a MISS and a HIT return the same JSON.
- Empty results are cached too (`[]`); errors are not.
- Anti-stampede lock (`lock:{key}`, recipe 11): `SET NX PX 5000`, released with `DELEX … IFEQ`; 20 concurrent misses
  → 1 query (unit test).
- `v1` goes to `v2` when a response format changes: the old keys expire alone.

## 7. Errors and degradation

| Situation | Answer |
|---|---|
| Bad parameter (bbox order, time outside 2026-11-01T23:00Z → 2026-11-06T23:00Z, speed) | 422 |
| Unknown id | 404 |
| Live key missing / replay stopped / unknown snapshot version | 503 |
| PostgreSQL down or still running `db/init` | 503 (after 5 s, pool timeout) |
| Redis down | query cache → PostgreSQL directly; live endpoints → 503 |

Redis down used to cost ~6 s per request (connect timeouts). Now a circuit breaker (`cache.py`, `live/client.py`)
skips Redis for 5 s after a connection error or timeout (not after a `ResponseError`, which only fails that request): one timeout, then cached endpoints go straight to PostgreSQL (~20 ms) and live
endpoints answer 503 at once. Measured in [performance.md](performance.md).

All times in responses are UTC ISO-8601. Error body: FastAPI's `{"detail": ...}`.

## 8. Decisions and open points

Decided:

- **Clock controls admin only**, **replay loops**: see §2.
- **Tables in `public`**: since PR #12 alerts, alert_targets (empty = `NULL`, `UNIQUE NULLS NOT DISTINCT`) and
  stop_arrivals are in `public` too, so the API reads only `public.*`. Occupancy (FGC only) and cancellations stay in
  `import` and are not used (cancellations are already in `public.incidents`).
- **Second lap of the replay** (answered by Luchaco in PR #10, «La segunda vuelta» in `modelo-de-claves.md`):
  - `ts:delay:*` / `ts:delay_max:*`: the same minutes are overwritten with the same values (`ON_DUPLICATE LAST`),
    no duplicates or errors, but the rest of the day from the previous lap is still there → the backend always
    queries up to `simulated_at`, never up to `+`.
  - `hll:trains:{day}`: the replay resets that day and the following ones on start, on loop and on a backward
    seek, so `PFCOUNT` = trains seen so far (from the start/seek minute if it began mid-day).
  - `trail:{id}` starts empty after any jump; `events:trains` gets the detected incidents again with new ids
    (correct for a live feed). Current-minute keys (`train:*`, `trains:geo`, `sim:*`, ...) are simply replaced.
- **`ocemt:clock` message** is JSON (`simulated_at`, `status`, `speed`, `snapshot_id`), published on every new
  minute, immediately when pause/speed change, and every 30 s while paused. `/live/events` forwards it as is.

Open:

- **ACL**: the backend connects as user `backend` when `REDIS_BACKEND_PASSWORD` is set in `.env` (already optional
  in this PR); Luchaco enables it in a later PR.
- **Provinces**: the replay takes each train's `province` from `public.provinces` (PR #8) when it exists, otherwise
  from its station. With #8 loaded (and the replay restarted) 222 of 223 trains get one; the remaining train (in
  Castellón) keeps its station's province.

## 9. Implementation plan (one ticket per PR)

| PR | Scope | Depends on |
|---|---|---|
| 1 (KAN-15, #14) | API foundations (layers, schemas, validation, errors, `/meta`) + reference data: routes, shapes, stations, autocomplete, tracks | this design |
| 2 (KAN-16, #15) | Live: `/clock` GET/POST (+ `ADMIN_TOKEN`), `/live/events`, `/live/positions`, `/trains/{id}`, near, delayed, search | 1, PR #10 (new fields and filters) |
| 3 (KAN-17, #16) | Time travel + trips: `/history/positions?at=`, `/history/trains/{id}/path`, `/trips/*`, departures, reliability | 1, PR #8 |
| 4 (KAN-18, #17) | Events + stats: incidents (active + history), alerts, delay charts, trail | 2, PR #10 (`trail:*`, `sim:incidents`, `ts:delay_max:*`) |
| 5 (KAN-19) | Hardening: Redis circuit breaker, rate limit, cache lock, measurements and `EXPLAIN ANALYZE` (production compose stays with KAN-7) | 2, 3 |
