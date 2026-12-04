"""Measure the API: cache MISS vs HIT per endpoint, live endpoints, and EXPLAIN ANALYZE of the main queries.
Prints Markdown (results in backend/docs/performance.md).

    docker compose exec backend python -m scripts.measure

It deletes the query cache keys it measures (`cache:v1:*` of those endpoints) so the first call is a MISS. It never
touches the replay's keys or sim:control.
"""

import statistics
import time

import httpx
import psycopg
import redis

from app.config import get_settings
from app.repositories.history import POSITIONS_AT_SQL

API = "http://localhost:8000"
HITS = 30

CACHED = [
    ("Lines", "/routes", "cache:v1:routes:all"),
    ("Stations (GeoJSON)", "/stations", "cache:v1:stations:all"),
    ("Line shape", "/routes/fgc:L6/shape", "cache:v1:route_shape:fgc:L6"),
    ("Tracks, central Barcelona", "/tracks?bbox=2.10,41.30,2.25,41.45", "cache:v1:tracks:*"),
    ("Map at a past minute", "/history/positions?at=2026-11-05T07:00:00Z", "cache:v1:positions:2026-11-05T07:00:00Z"),
    ("Train path, 3 h", "/history/trains/renfe:5108J77500R4/path?from=2026-11-05T05:00:00Z", "cache:v1:path:*"),
    ("Trip with stops", "/trips/renfe:5108J77500R4@2026-11-05", "cache:v1:trip:*"),
    ("Departures board (history)", "/stations/renfe:71801/departures?at=2026-11-05T07:00:00Z",
     "cache:v1:departures:renfe:71801:*"),
    ("Reliability of a train", "/trains/by-number/03062/reliability?ref_date=2026-11-04", "cache:v1:reliability:*"),
    ("Incidents of a day", "/incidents?from=2026-11-04T23:00:00Z", "cache:v1:incidents:*"),
    ("Alerts at a minute", "/alerts?at=2026-11-05T07:00:00Z", "cache:v1:alerts:all"),
]

LIVE = [
    ("Clock", "/clock"),
    ("Live map (all trains)", "/live/positions"),
    ("Live map, one line", "/live/positions?line=R2S"),
    ("Train detail", None),  # filled with a running train
    ("Trains near Pl. Catalunya", "/trains/near?lon=2.17&lat=41.387&radius_km=3"),
    ("Most delayed", "/trains/delayed"),
    ("Search: rodalies > 10 min", "/trains/search?service=rodalies&min_delay_s=600"),
    ("Station autocomplete", "/stations/autocomplete?q=barc%20sants"),
    ("Delay chart of the day", "/stats/delay"),
    ("Delay per line now", "/stats/lines"),
    ("Counters of the day", "/stats/today"),
    ("Active incidents", "/incidents/active"),
]

EXPLAINS = [
    ("Map at a minute (`/history/positions`)", POSITIONS_AT_SQL, {"at": "2026-11-05T07:00:00Z"}),
    ("Train path (`/history/trains/{id}/path`)",
     "SELECT time, ST_X(geom), ST_Y(geom), delay_s FROM public.positions "
     "WHERE train_id = %(id)s AND time BETWEEN %(a)s AND %(b)s ORDER BY time",
     {"id": "renfe:5108J77500R4", "a": "2026-11-05T05:00:00Z", "b": "2026-11-05T08:00:00Z"}),
    ("Departures of a station and day (`/stations/{id}/departures`)",
     "SELECT st.trip_id, st.departure_time FROM public.stop_times st "
     "WHERE st.station_id = %(s)s AND st.departure_time >= %(a)s AND st.departure_time < %(b)s "
     "AND EXISTS (SELECT 1 FROM public.stop_times n WHERE n.trip_id = st.trip_id AND n.stop_sequence > st.stop_sequence) "
     "ORDER BY st.departure_time",
     {"s": "renfe:71801", "a": "2026-11-04T23:00:00Z", "b": "2026-11-05T23:00:00Z"}),
    ("Reliability (`train_reliability()`)", "SELECT * FROM public.train_reliability(%(n)s, 4, %(d)s)",
     {"n": "03062", "d": "2026-11-04"}),
]


def ms(seconds: float) -> str:
    return f"{seconds * 1000:.1f} ms"


def timed(client: httpx.Client, path: str) -> tuple[float, httpx.Response]:
    t0 = time.perf_counter()
    r = client.get(path)
    return time.perf_counter() - t0, r


def flush(r: redis.Redis, pattern: str) -> None:
    keys = list(r.scan_iter(match=pattern, count=1000))
    if keys:
        r.delete(*keys)


def main() -> None:
    s = get_settings()
    r = redis.Redis(host=s.redis_host, port=s.redis_port, username=s.redis_username or None,
                    password=s.redis_password or None, decode_responses=True)
    client = httpx.Client(base_url=API, timeout=30)

    print("## Query cache: first call (PostgreSQL) vs cached (Redis)\n")
    print(f"Median of {HITS} cached calls. Times measured from inside the backend container (HTTP included).\n")
    print("| Endpoint | Size | MISS (PostgreSQL) | HIT (Redis) | Faster |")
    print("|---|---|---|---|---|")
    for name, path, pattern in CACHED:
        flush(r, "ratelimit:api:*")  # this script sends hundreds of requests a minute from one IP
        flush(r, pattern)
        miss, resp = timed(client, path)
        assert resp.headers.get("X-Cache") == "MISS", (path, resp.status_code, resp.text[:200])
        hits = [timed(client, path)[0] for _ in range(HITS)]
        hit = statistics.median(hits)
        print(f"| {name} `{path.split('?')[0]}` | {len(resp.content) / 1024:.0f} KB | {ms(miss)} | {ms(hit)} "
              f"| ×{miss / hit:.0f} |")

    print("\n## Live endpoints (Redis only)\n")
    print("| Endpoint | Size | Median | p95 |")
    print("|---|---|---|---|")
    train = client.get("/trains/delayed?limit=1").json()["trains"][0]["train_id"]
    for name, path in LIVE:
        path = path or f"/trains/{train}"
        flush(r, "ratelimit:api:*")
        times = [timed(client, path)[0] for _ in range(HITS)]
        size = len(client.get(path).content)
        print(f"| {name} `{path.split('?')[0]}` | {size / 1024:.1f} KB | {ms(statistics.median(times))} "
              f"| {ms(statistics.quantiles(times, n=20)[18])} |")

    print("\n## Query plans (EXPLAIN ANALYZE)\n")
    with psycopg.connect(s.postgres_conninfo) as conn:
        for name, sql, params in EXPLAINS:
            conn.execute(sql, params).fetchall()  # warm up
            plan = conn.execute("EXPLAIN (ANALYZE, COSTS OFF, BUFFERS OFF) " + sql, params).fetchall()
            lines = [row[0] for row in plan]
            print(f"### {name}\n\n```")
            print("\n".join(lines))
            print("```\n")

    flush(r, "ratelimit:api:*")


if __name__ == "__main__":
    main()
