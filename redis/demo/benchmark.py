"""Benchmark: la misma pregunta a Redis y a PostgreSQL, sobre el mismo minuto (docs/tecnicas.md §8).

Desde la raíz del repo, con el docker-compose en marcha y el replay reconstruido (la foto del minuto
necesita `train_number`, PR #10):

    docker compose up -d --build replay
    docker compose run --rm --no-deps -v "$PWD/redis/demo:/demo:ro" replay python /demo/benchmark.py

Pausa el replay mientras mide (para que el "ahora" no cambie a mitad) y al acabar deja `sim:control`
como estaba. Mide:
- Latencia con 1 cliente: p50 y p95 de REPS repeticiones seguidas.
- Rendimiento con CLIENTS clientes a la vez (hilos, una conexión cada uno): peticiones por segundo.

El cliente es Python, como el backend: lo medido es lo que vería el backend, no el máximo de Redis.
"""

import json
import os
import statistics
import time
from concurrent.futures import ThreadPoolExecutor

import psycopg
import redis

REPS = int(os.getenv("BENCH_REPS", "300"))
CLIENTS = int(os.getenv("BENCH_CLIENTS", "20"))
PER_CLIENT = int(os.getenv("BENCH_PER_CLIENT", "100"))
CENTER = (2.1700, 41.3870)  # Plaça de Catalunya
RADIUS_KM = 3

REDIS_URL = os.environ.get("REDIS_URL", "redis://localhost:6379/0")
DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql://root:root@localhost:5432/ocemt")

# Lo mismo que hay en la foto de Redis: cada tren con su línea, número, destino, estaciones y provincia
MAP_SQL = """
    SELECT p.train_id, p.operator, r.short_name AS line, r.service, p.trip_id, t.train_number, t.headsign,
           ST_Y(p.geom) AS lat, ST_X(p.geom) AS lon, p.delay_s, p.speed_kmh, p.movement,
           p.station_id, s.name AS station_name, p.next_station_id, ns.name AS next_station_name,
           pv.name AS province
    FROM public.positions p
    LEFT JOIN public.routes r ON r.route_id = p.route_id
    LEFT JOIN public.trips t ON t.trip_id = p.trip_id
    LEFT JOIN public.stations s ON s.station_id = p.station_id
    LEFT JOIN public.stations ns ON ns.station_id = p.next_station_id
    LEFT JOIN LATERAL (SELECT pr.name FROM public.provinces pr WHERE ST_Contains(pr.geom, p.geom) LIMIT 1) pv ON true
    WHERE p.time = %(t)s"""

NEAR_SQL = """
    SELECT train_id, ST_Distance(geom::geography, ST_MakePoint(%(lon)s, %(lat)s)::geography) AS dist_m
    FROM public.positions
    WHERE time = %(t)s AND ST_DWithin(geom::geography, ST_MakePoint(%(lon)s, %(lat)s)::geography, %(m)s)
    ORDER BY dist_m"""

TOP_SQL = """
    SELECT train_id, delay_s FROM public.positions
    WHERE time = %(t)s AND delay_s IS NOT NULL ORDER BY delay_s DESC LIMIT 10"""

FIND_SQL = """
    SELECT p.train_id, p.delay_s, t.headsign FROM public.positions p JOIN public.trips t ON t.trip_id = p.trip_id
    WHERE p.time = %(t)s AND t.train_number = %(num)s"""

LINES_SQL = """
    SELECT p.operator, r.short_name, avg(p.delay_s) AS avg_delay
    FROM public.positions p JOIN public.routes r ON r.route_id = p.route_id
    WHERE p.time = %(t)s AND p.delay_s IS NOT NULL GROUP BY 1, 2"""

RELIABILITY_SQL = "SELECT * FROM public.train_reliability(%(num)s, 4)"


def questions(t: str, train_number: str, cache_key: str):
    """(nombre, función Redis, función Postgres). Cada función recibe su conexión."""
    lon, lat = CENTER
    pg = {"t": t, "num": train_number, "lon": lon, "lat": lat, "m": RADIUS_KM * 1000}
    return [
        ("Mapa entero del minuto (≈200 trenes con todos sus datos)",
         lambda r: r.execute_command("JSON.GET", "sim:snapshot"),
         lambda c: c.execute(MAP_SQL, pg).fetchall()),
        (f"Trenes a menos de {RADIUS_KM} km de Plaça Catalunya",
         lambda r: r.geosearch("trains:geo", longitude=lon, latitude=lat, radius=RADIUS_KM, unit="km",
                               withdist=True, sort="ASC"),
         lambda c: c.execute(NEAR_SQL, pg).fetchall()),
        ("Los 10 trenes más retrasados",
         lambda r: r.zrange("trains:by_delay", 0, 9, desc=True, withscores=True),
         lambda c: c.execute(TOP_SQL, pg).fetchall()),
        ("Buscar un tren por su número",
         lambda r: r.execute_command("FT.SEARCH", "idx:trains", f"@train_number:{{{train_number}}}", "LIMIT", 0, 1),
         lambda c: c.execute(FIND_SQL, pg).fetchall()),
        ("Retraso medio de cada línea ahora",
         lambda r: r.execute_command("FT.AGGREGATE", "idx:trains", "@delay_s:[-inf +inf]", "GROUPBY", 2,
                                     "@operator", "@line", "REDUCE", "AVG", 1, "@delay_s", "AS", "avg_delay"),
         lambda c: c.execute(LINES_SQL, pg).fetchall()),
        ("Fiabilidad de un tren, últimos 4 días (caché vs función SQL)",
         lambda r: r.get(cache_key),
         lambda c: c.execute(RELIABILITY_SQL, pg).fetchall()),
    ]


def latency(fn, conn) -> tuple[float, float]:
    for _ in range(10):  # calentar
        fn(conn)
    samples = []
    for _ in range(REPS):
        t0 = time.perf_counter()
        fn(conn)
        samples.append((time.perf_counter() - t0) * 1000)
    q = statistics.quantiles(samples, n=100)
    return q[49], q[94]


def throughput(fn, connect) -> float:
    conns = [connect() for _ in range(CLIENTS)]

    def worker(conn):
        for _ in range(PER_CLIENT):
            fn(conn)

    t0 = time.perf_counter()
    with ThreadPoolExecutor(CLIENTS) as pool:
        list(pool.map(worker, conns))
    elapsed = time.perf_counter() - t0
    for conn in conns:
        conn.close()
    return CLIENTS * PER_CLIENT / elapsed


def restore_control(r: redis.Redis, before: dict) -> None:
    """Deja `sim:control` como estaba, en una sola transacción: el replay nunca lo ve a medias."""
    restore = {k: v for k, v in before.items() if k != "seek"}  # un salto pendiente no se repite
    with r.pipeline(transaction=True) as tx:
        tx.delete("sim:control")
        if restore:
            tx.hset("sim:control", mapping=restore)
        tx.execute()


def main() -> None:
    def redis_connect():
        return redis.Redis.from_url(REDIS_URL, decode_responses=True)

    def pg_connect():
        return psycopg.connect(DATABASE_URL, autocommit=True)

    r = redis_connect()
    control_before = r.hgetall("sim:control")
    r.hset("sim:control", "status", "paused")
    time.sleep(1)  # el replay lo aplica en menos de 0,5 s
    try:
        t = r.get("sim:clock")
        raw = r.execute_command("JSON.GET", "sim:snapshot")
        if raw is None:
            raise SystemExit("No hay sim:snapshot en Redis: arranca el replay (docker compose up -d replay).")
        snapshot = json.loads(raw)
        positions = snapshot.get("positions") or []
        jump = "Espera o salta a otra hora: HSET sim:control seek 2026-11-05T06:46:00Z"
        if not positions:
            raise SystemExit(f"El minuto simulado ({t}) no tiene trenes: de madrugada no circula ninguno. {jump}")
        if not any("train_number" in p for p in positions):
            raise SystemExit("La foto del minuto no trae train_number: el replay es anterior al PR #10. "
                             "Reconstrúyelo con: docker compose up -d --build replay")
        train_number = next((p["train_number"] for p in positions if p.get("train_number")), None)
        if train_number is None:
            raise SystemExit(f"En el minuto {t} solo hay trenes de FGC, que no tienen número. {jump}")
        try:
            with pg_connect() as c:
                row = c.execute(RELIABILITY_SQL, {"num": train_number}).fetchone()
        except psycopg.errors.UndefinedFunction:
            raise SystemExit("No existe public.train_reliability(): el volumen de Postgres es anterior al PR #8. "
                             "Vuelve a ejecutar db/init/03-public-schema.sql o recrea el volumen.") from None
        cache_key = "cache:v1:bench:reliability"
        r.set(cache_key, json.dumps(row, default=str), ex=600)

        info = r.info("memory")
        with pg_connect() as c:
            db_size = c.execute("SELECT pg_size_pretty(pg_database_size(current_database()))").fetchone()[0]
            positions = c.execute("SELECT count(*) FROM public.positions").fetchone()[0]
        print(f"Minuto: {t} ({snapshot['count']} trenes). Tren buscado: {train_number}.")
        print(f"Redis: {info['used_memory_human']} en RAM, {r.dbsize()} claves. "
              f"PostgreSQL: {db_size} en disco, {positions:,} posiciones (5 días).")
        print(f"Latencia: {REPS} repeticiones con 1 cliente. Rendimiento: {CLIENTS} clientes × {PER_CLIENT} peticiones.\n")

        print("| Pregunta | Redis p50 | Postgres p50 | Redis p95 | Postgres p95 | Redis pet/s | Postgres pet/s |")
        print("|---|---|---|---|---|---|---|")
        results = []
        for name, redis_fn, pg_fn in questions(t, train_number, cache_key):
            with pg_connect() as c:
                pg_p50, pg_p95 = latency(pg_fn, c)
            r_p50, r_p95 = latency(redis_fn, r)
            r_tput = throughput(redis_fn, redis_connect)
            pg_tput = throughput(pg_fn, pg_connect)
            results.append({"question": name, "redis_p50": r_p50, "pg_p50": pg_p50, "redis_p95": r_p95,
                            "pg_p95": pg_p95, "redis_rps": r_tput, "pg_rps": pg_tput})
            print(f"| {name} | {r_p50:.2f} ms | {pg_p50:.2f} ms | {r_p95:.2f} ms | {pg_p95:.2f} ms "
                  f"| {r_tput:,.0f} | {pg_tput:,.0f} |", flush=True)
        r.delete(cache_key)
        print("\nJSON:", json.dumps(results))
    finally:
        restore_control(r, control_before)


if __name__ == "__main__":
    main()
