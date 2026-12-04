# Backend performance (KAN-19)

Measured on 2026-12-04 with `docker compose exec backend python -m scripts.measure` (Windows 10, Docker Desktop,
PostgreSQL 18 + PostGIS 3.7 (amd64, native on this PC), Redis 8.10, replay at x30). Times include HTTP inside the
container. Run it again to refresh the numbers; it only deletes the query cache keys it measures.

## What it shows

- **Query cache (cache-aside, `cache:v1:*`)**: the first call runs the SQL (`X-Cache: MISS`), the next ones are a
  `GET` in Redis (`HIT`): 3–10 times faster, and PostgreSQL does no work. The data never changes, so TTLs only limit
  memory. The departures board stays at ~27 ms on a HIT because only the timetable is cached; the delays at that
  minute are read fresh every time (in live mode from `live:delays` in Redis).
- **Live endpoints** read what the replay already computed for the current minute (snapshot, GEO, sorted set,
  search index, TimeSeries): 2–7 ms, the whole map (~200 trains, 100 KB) included.
- **Query plans**: every heavy query uses an index:
  `positions_pkey (time, train_id)` for a minute, `idx_positions_train_time` (#12) for a train's path,
  `idx_stop_times_station_departure` (#8) + an index-only `stop_times_pkey` probe for the departures board,
  `idx_trips_train_number` (#8) + `idx_trip_delays_trip` for reliability. The map at a minute spends most of its
  30 ms in the point-in-polygon province lookup (219 GiST probes): the live map avoids it because the replay
  stores the province once per minute.
- **Redis down**: with the circuit breaker the first request pays one 2 s timeout and the next ones answer in
  ~20 ms from PostgreSQL (live endpoints: 503 at once); before, every request waited ~6 s.

## Query cache: first call (PostgreSQL) vs cached (Redis)

Median of 30 cached calls. Times measured from inside the backend container (HTTP included).

| Endpoint | Size | MISS (PostgreSQL) | HIT (Redis) | Faster |
|---|---|---|---|---|
| Lines `/routes` | 35 KB | 10.2 ms | 2.5 ms | ×4 |
| Stations (GeoJSON) `/stations` | 108 KB | 26.6 ms | 6.9 ms | ×4 |
| Line shape `/routes/fgc:L6/shape` | 3 KB | 7.8 ms | 1.7 ms | ×5 |
| Tracks, central Barcelona `/tracks` | 523 KB | 36.5 ms | 4.3 ms | ×9 |
| Map at a past minute `/history/positions` | 126 KB | 58.4 ms | 6.9 ms | ×9 |
| Train path, 3 h `/history/trains/renfe:5108J77500R4/path` | 32 KB | 11.4 ms | 3.0 ms | ×4 |
| Trip with stops `/trips/renfe:5108J77500R4@2026-11-05` | 9 KB | 8.2 ms | 2.0 ms | ×4 |
| Departures board (history) `/stations/renfe:71801/departures` | 4 KB | 69.5 ms | 27.2 ms | ×3 |
| Reliability of a train `/trains/by-number/03062/reliability` | 0 KB | 9.6 ms | 1.7 ms | ×6 |
| Incidents of a day `/incidents` | 50 KB | 11.3 ms | 3.6 ms | ×3 |
| Alerts at a minute `/alerts` | 9 KB | 78.6 ms | 7.6 ms | ×10 |

## Live endpoints (Redis only)

| Endpoint | Size | Median | p95 |
|---|---|---|---|
| Clock `/clock` | 0.2 KB | 1.5 ms | 1.8 ms |
| Live map (all trains) `/live/positions` | 103.7 KB | 6.7 ms | 7.2 ms |
| Live map, one line `/live/positions` | 10.7 KB | 3.6 ms | 4.4 ms |
| Train detail `/trains/renfe:5108J77630R4` | 0.5 KB | 2.5 ms | 3.4 ms |
| Trains near Pl. Catalunya `/trains/near` | 4.7 KB | 4.9 ms | 5.3 ms |
| Most delayed `/trains/delayed` | 4.3 KB | 4.4 ms | 10.5 ms |
| Search: rodalies > 10 min `/trains/search` | 8.5 KB | 6.1 ms | 7.7 ms |
| Station autocomplete `/stations/autocomplete` | 0.1 KB | 2.2 ms | 2.6 ms |
| Delay chart of the day `/stats/delay` | 4.1 KB | 5.9 ms | 7.6 ms |
| Delay per line now `/stats/lines` | 2.6 KB | 4.3 ms | 4.9 ms |
| Counters of the day `/stats/today` | 0.1 KB | 2.0 ms | 2.6 ms |
| Active incidents `/incidents/active` | 5.8 KB | 1.9 ms | 2.7 ms |

## Query plans (EXPLAIN ANALYZE)

### Map at a minute (`/history/positions`)

```
Sort (actual time=30.769..30.780 rows=219.00 loops=1)
  Sort Key: p.train_id
  Sort Method: quicksort  Memory: 74kB
  ->  Nested Loop Left Join (actual time=5.470..30.591 rows=219.00 loops=1)
        ->  Hash Left Join (actual time=5.083..5.505 rows=219.00 loops=1)
              Hash Cond: ((p.next_station_id)::text = (ns.station_id)::text)
              ->  Hash Left Join (actual time=4.966..5.311 rows=219.00 loops=1)
                    Hash Cond: ((p.station_id)::text = (s.station_id)::text)
                    ->  Hash Left Join (actual time=4.837..5.126 rows=219.00 loops=1)
                          Hash Cond: ((p.trip_id)::text = (t.trip_id)::text)
                          ->  Hash Left Join (actual time=0.074..0.250 rows=219.00 loops=1)
                                Hash Cond: ((p.route_id)::text = (r.route_id)::text)
                                ->  Index Scan using positions_pkey on positions p (actual time=0.009..0.081 rows=219.00 loops=1)
                                      Index Cond: ("time" = '2026-11-05 07:00:00+00'::timestamp with time zone)
                                      Index Searches: 1
                                ->  Hash (actual time=0.062..0.063 rows=219.00 loops=1)
                                      Buckets: 1024  Batches: 1  Memory Usage: 24kB
                                      ->  Seq Scan on routes r (actual time=0.007..0.027 rows=219.00 loops=1)
                          ->  Hash (actual time=4.748..4.748 rows=19667.00 loops=1)
                                Buckets: 32768  Batches: 1  Memory Usage: 2078kB
                                ->  Seq Scan on trips t (actual time=0.003..1.798 rows=19667.00 loops=1)
                    ->  Hash (actual time=0.119..0.119 rows=412.00 loops=1)
                          Buckets: 1024  Batches: 1  Memory Usage: 36kB
                          ->  Seq Scan on stations s (actual time=0.006..0.048 rows=412.00 loops=1)
              ->  Hash (actual time=0.108..0.108 rows=412.00 loops=1)
                    Buckets: 1024  Batches: 1  Memory Usage: 36kB
                    ->  Seq Scan on stations ns (actual time=0.002..0.037 rows=412.00 loops=1)
        ->  Limit (actual time=0.114..0.114 rows=0.99 loops=219)
              ->  Index Scan using idx_provinces_geom on provinces pr (actual time=0.113..0.113 rows=0.99 loops=219)
                    Index Cond: (geom ~ p.geom)
                    Filter: st_contains(geom, p.geom)
                    Rows Removed by Filter: 0
                    Index Searches: 219
Planning Time: 0.821 ms
Execution Time: 30.838 ms
```

### Train path (`/history/trains/{id}/path`)

```
Index Scan using idx_positions_train_time on positions (actual time=0.018..0.122 rows=142.00 loops=1)
  Index Cond: (((train_id)::text = 'renfe:5108J77500R4'::text) AND ("time" >= '2026-11-05 05:00:00+00'::timestamp with time zone) AND ("time" <= '2026-11-05 08:00:00+00'::timestamp with time zone))
  Index Searches: 1
Planning Time: 0.062 ms
Execution Time: 0.135 ms
```

### Departures of a station and day (`/stations/{id}/departures`)

```
Sort (actual time=5.817..5.850 rows=895.00 loops=1)
  Sort Key: st.departure_time
  Sort Method: quicksort  Memory: 75kB
  ->  Nested Loop Semi Join (actual time=0.107..5.649 rows=895.00 loops=1)
        ->  Bitmap Heap Scan on stop_times st (actual time=0.087..0.417 rows=1012.00 loops=1)
              Recheck Cond: (((station_id)::text = 'renfe:71801'::text) AND (departure_time >= '2026-11-04 23:00:00+00'::timestamp with time zone) AND (departure_time < '2026-11-05 23:00:00+00'::timestamp with time zone))
              Heap Blocks: exact=332
              ->  Bitmap Index Scan on idx_stop_times_station_departure (actual time=0.057..0.057 rows=1012.00 loops=1)
                    Index Cond: (((station_id)::text = 'renfe:71801'::text) AND (departure_time >= '2026-11-04 23:00:00+00'::timestamp with time zone) AND (departure_time < '2026-11-05 23:00:00+00'::timestamp with time zone))
                    Index Searches: 1
        ->  Index Only Scan using stop_times_pkey on stop_times n (actual time=0.005..0.005 rows=0.88 loops=1012)
              Index Cond: ((trip_id = (st.trip_id)::text) AND (stop_sequence > st.stop_sequence))
              Heap Fetches: 0
              Index Searches: 1012
Planning Time: 0.327 ms
Execution Time: 5.885 ms
```

### Reliability (`train_reliability()`)

```
GroupAggregate (actual time=3.072..3.074 rows=1.00 loops=1)
  Group Key: p.dies
  CTE params
    ->  Result (actual time=0.000..0.001 rows=1.00 loops=1)
  ->  Sort (actual time=3.065..3.067 rows=9.00 loops=1)
        Sort Key: p.dies
        Sort Method: quicksort  Memory: 25kB
        ->  Nested Loop Left Join (actual time=2.869..3.064 rows=9.00 loops=1)
              ->  CTE Scan on params p (actual time=0.001..0.002 rows=1.00 loops=1)
                    Storage: Memory  Maximum Storage: 17kB
              ->  Unique (actual time=2.866..3.059 rows=9.00 loops=1)
                    ->  Sort (actual time=2.866..2.942 rows=2187.00 loops=1)
                          Sort Key: td.trip_id, td."time" DESC
                          Sort Method: quicksort  Memory: 233kB
                          ->  Nested Loop (actual time=0.046..1.342 rows=2187.00 loops=1)
                                ->  Nested Loop (actual time=0.012..0.017 rows=9.00 loops=1)
                                      ->  CTE Scan on params p_1 (actual time=0.000..0.001 rows=1.00 loops=1)
                                            Storage: Memory  Maximum Storage: 17kB
                                      ->  Index Scan using idx_trips_train_number on trips t (actual time=0.010..0.013 rows=9.00 loops=1)
                                            Index Cond: (((train_number)::text = '03062'::text) AND (service_date <= p_1.ref_date) AND (service_date > (p_1.ref_date - p_1.dies)))
                                            Index Searches: 1
                                ->  Bitmap Heap Scan on trip_delays td (actual time=0.033..0.130 rows=243.00 loops=9)
                                      Recheck Cond: ((t.trip_id)::text = (trip_id)::text)
                                      Filter: (delay_s IS NOT NULL)
                                      Heap Blocks: exact=2187
                                      ->  Bitmap Index Scan on idx_trip_delays_trip (actual time=0.015..0.015 rows=243.00 loops=9)
                                            Index Cond: ((trip_id)::text = (t.trip_id)::text)
                                            Index Searches: 9
Planning Time: 0.444 ms
Execution Time: 3.100 ms
```

