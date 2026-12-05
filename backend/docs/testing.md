# How to test the API (and the evidence)

Six ways to check that the backend works, from the quickest to the most visual. Every result below was recorded on
2026-12-04 on the compose stack (replay running at x30). Repeat them any time: the commands are read only unless
noted.

| # | Method | Command | What it proves |
|---|---|---|---|
| 1 | Automated tests | `docker compose exec backend pytest -v` | 72 tests: unit (cache, lock, breaker, time, bbox) and every endpoint against the real databases |
| 2 | Smoke test of every endpoint | `docker compose exec backend python -m scripts.smoke` | Each endpoint answers with the right status and content (37 checks, includes 404/422/403 cases) |
| 3 | Cross-check with the databases | `psql` / `redis-cli` vs the API (table below) | The API returns exactly what is stored: nothing lost or invented |
| 4 | Behaviour by hand | `curl` (commands below) | Cache MISS → HIT, admin clock control, live stream, Redis down and back |
| 5 | Interactive docs | http://localhost:8080/docs → *Try it out* | Any endpoint from the browser, with the response models |
| 6 | Measurements | `docker compose exec backend python -m scripts.measure` | Cache speed-up, live latencies, query plans: [performance.md](performance.md) (deletes only the cache keys it measures) |

You can also watch the replay's keys change in Redis Insight (http://localhost:5540) while you call the live
endpoints.

## 1. Automated tests

```
tests/test_cache.py::test_miss_then_hit PASSED
tests/test_cache.py::test_default_ttl PASSED
tests/test_cache.py::test_redis_down_falls_back_to_loader PASSED
tests/test_cache.py::test_miss_and_hit_return_the_same_json PASSED
tests/test_cache.py::test_text_cache_stores_the_text_as_is PASSED
tests/test_cache.py::test_text_cache_redis_down_falls_back_to_loader PASSED
tests/test_cache.py::test_lock_is_released_and_cache_filled PASSED
tests/test_cache.py::test_concurrent_misses_run_the_loader_once PASSED
tests/test_cache.py::test_breaker_skips_redis_after_a_failure PASSED
tests/test_events.py::test_incidents_window_and_filters PASSED
tests/test_events.py::test_incidents_whole_data_counts PASSED
tests/test_events.py::test_incidents_validation PASSED
tests/test_events.py::test_alerts_history PASSED
tests/test_events.py::test_frozen_renfe_alerts_hidden_by_default PASSED
tests/test_events.py::test_alert_rules PASSED
tests/test_events.py::test_active_incidents PASSED
tests/test_events.py::test_detected_events_are_today_until_now PASSED
tests/test_events.py::test_trail PASSED
tests/test_events.py::test_delay_chart PASSED
tests/test_events.py::test_lines_now_and_today PASSED
tests/test_hardening.py::test_rate_limit_counts_per_ip PASSED
tests/test_hardening.py::test_rate_limit_does_not_block_without_redis PASSED
tests/test_hardening.py::test_open_breaker_live_is_503_and_cache_uses_postgres PASSED
tests/test_helpers.py::test_bbox_rounds_out_to_hundredths PASSED
tests/test_helpers.py::test_bbox_without_rounding_keeps_values PASSED
tests/test_helpers.py::test_bad_bbox_is_422[] PASSED
tests/test_helpers.py::test_bad_bbox_is_422[1,2,3] PASSED
tests/test_helpers.py::test_bad_bbox_is_422[a,b,c,d] PASSED
tests/test_helpers.py::test_bad_bbox_is_422[2.2,41,2.1,42] PASSED
tests/test_helpers.py::test_bad_bbox_is_422[2.1,42,2.2,41] PASSED
tests/test_helpers.py::test_bad_bbox_is_422[2,41,200,42] PASSED
tests/test_helpers.py::test_bad_bbox_is_422[nan,1,2,3] PASSED
tests/test_helpers.py::test_bad_bbox_is_422[1,2,3,4,5] PASSED
tests/test_helpers.py::test_bbox_contains PASSED
tests/test_helpers.py::test_to_minute_truncates_and_assumes_utc PASSED
tests/test_helpers.py::test_check_window_bounds PASSED
tests/test_helpers.py::test_madrid_date_is_local_day PASSED
tests/test_history.py::test_history_positions_minute PASSED
tests/test_history.py::test_history_positions_filters_and_window PASSED
tests/test_history.py::test_train_path PASSED
tests/test_history.py::test_train_path_validation PASSED
tests/test_history.py::test_trip_timetable_vs_reality PASSED
tests/test_history.py::test_trip_delays_and_404 PASSED
tests/test_history.py::test_departures_history_board PASSED
tests/test_history.py::test_departures_live_board PASSED
tests/test_history.py::test_departures_unknown_station PASSED
tests/test_history.py::test_reliability_with_reference_day PASSED
tests/test_history.py::test_reliability_unknown_number_and_validation PASSED
tests/test_integration.py::test_health_both_databases_ok PASSED
tests/test_integration.py::test_routes_miss_then_hit PASSED
tests/test_integration.py::test_database_unavailable_returns_503 PASSED
tests/test_live.py::test_clock PASSED
tests/test_live.py::test_live_positions_all_and_filtered PASSED
tests/test_live.py::test_one_train_and_unknown PASSED
tests/test_live.py::test_near_sorted_by_distance PASSED
tests/test_live.py::test_delayed_sorted PASSED
tests/test_live.py::test_search_by_number_and_filters PASSED
tests/test_live.py::test_clock_control_needs_admin PASSED
tests/test_live.py::test_clock_control_validates_and_writes PASSED
tests/test_live.py::test_missing_snapshot_is_503 PASSED
tests/test_live.py::test_unknown_snapshot_version_is_503 PASSED
tests/test_live.py::test_live_endpoint_answers_503_without_replay PASSED
tests/test_live.py::test_filter_positions PASSED
tests/test_live.py::test_sse_sends_current_clock_then_messages PASSED
tests/test_network.py::test_meta PASSED
tests/test_network.py::test_route_shape_geojson PASSED
tests/test_network.py::test_unknown_route_is_404 PASSED
tests/test_network.py::test_stations_all_and_bbox PASSED
tests/test_network.py::test_bad_bbox_is_422 PASSED
tests/test_network.py::test_autocomplete PASSED
tests/test_network.py::test_tracks_need_bbox_and_return_geojson PASSED
tests/test_network.py::test_openapi_documents_endpoints PASSED
============================== 72 passed in 1.75s ==============================
```

Live tests are skipped if the replay is stopped; tests never pause or move the shared clock (the clock writer is
replaced by a fake).

## 2. Smoke test of every endpoint

| # | Check | Request | Status | Time | X-Cache | Result |
|---|---|---|---|---|---|---|
| 1 | Health | `/health` | 200 | 16 ms |  | OK |
| 2 | Meta | `/meta` | 200 | 2 ms |  | OK |
| 3 | Lines | `/routes` | 200 | 10 ms | MISS | OK |
| 4 | Line shape | `/routes/fgc:L6/shape` | 200 | 2 ms | HIT | OK |
| 5 | Unknown line | `/routes/nope/shape` | 404 | 2 ms |  | OK |
| 6 | Stations | `/stations` | 200 | 9 ms | HIT | OK |
| 7 | Stations in bbox | `/stations` | 200 | 3 ms | HIT | OK |
| 8 | Bad bbox | `/stations` | 422 | 2 ms |  | OK |
| 9 | Autocomplete | `/stations/autocomplete` | 200 | 3 ms |  | OK |
| 10 | Tracks | `/tracks` | 200 | 4 ms | HIT | OK |
| 11 | Tracks without bbox | `/tracks` | 422 | 2 ms |  | OK |
| 12 | Clock | `/clock` | 200 | 2 ms |  | OK |
| 13 | Clock control without token | `POST /clock` | 403 | 2 ms |  | OK |
| 14 | Live map | `/live/positions` | 200 | 8 ms |  | OK |
| 15 | Live map, rodalies | `/live/positions` | 200 | 6 ms |  | OK |
| 16 | Train now | `/trains/renfe:5108J77554R4` | 200 | 4 ms |  | OK |
| 17 | Train not running | `/trains/renfe:nope` | 404 | 3 ms |  | OK |
| 18 | Trail | `/trains/renfe:5108J77554R4/trail` | 200 | 3 ms |  | OK |
| 19 | Trains near | `/trains/near` | 200 | 6 ms |  | OK |
| 20 | Most delayed | `/trains/delayed` | 200 | 5 ms |  | OK |
| 21 | Search | `/trains/search` | 200 | 7 ms |  | OK |
| 22 | Map at a past minute | `/history/positions` | 200 | 11 ms | HIT | OK |
| 23 | Past minute outside data | `/history/positions` | 422 | 6 ms |  | OK |
| 24 | Train path | `/history/trains/renfe:5108J77500R4/path` | 200 | 12 ms | MISS | OK |
| 25 | Trip | `/trips/renfe:5108J77500R4@2026-11-05` | 200 | 2 ms | HIT | OK |
| 26 | Trip delays | `/trips/renfe:5108J77500R4@2026-11-05/delays` | 200 | 3 ms | HIT | OK |
| 27 | Departures live | `/stations/renfe:71801/departures` | 200 | 8 ms | HIT | OK |
| 28 | Departures at a minute | `/stations/renfe:71801/departures` | 200 | 30 ms | HIT | OK |
| 29 | Reliability 03062 | `/trains/by-number/03062/reliability` | 200 | 2 ms | HIT | OK |
| 30 | Active incidents | `/incidents/active` | 200 | 3 ms |  | OK |
| 31 | Detected incidents | `/incidents/detected` | 200 | 113 ms |  | OK |
| 32 | Unexpected stops, 5 days | `/incidents` | 200 | 3 ms | HIT | OK |
| 33 | Alerts now | `/alerts` | 200 | 8 ms | HIT | OK |
| 34 | Delay chart | `/stats/delay` | 200 | 7 ms |  | OK |
| 35 | Line delay chart | `/stats/lines/renfe/R1/delay` | 200 | 5 ms |  | OK |
| 36 | Delay per line now | `/stats/lines` | 200 | 5 ms |  | OK |
| 37 | Counters of the day | `/stats/today` | 200 | 3 ms |  | OK |

All checks passed

`X-Cache` empty = the endpoint reads Redis live state or computes nothing worth caching; `MISS`/`HIT` = query cache.

## 3. Cross-check with the databases

| What | PostgreSQL / Redis directly | API |
|---|---|---|
| Lines | 219 | 219 |
| Stations | 412 | 412 |
| Trains at 2026-11-05 07:00Z | 219 | 219 |
| Incidents: unexpected_stop (5 days) | 21 | 21 |
| Incidents: cancellation (5 days) | 514 | 514 |
| Incidents: alert (5 days) | 113 | 113 |
| Stops of trip R4 77500 (5-nov) | 33 | 33 |
| Reliability 03062 (ref 4-nov) | 9 trips, 6 late | 9 trips, 6 late |
| Trains in the live snapshot (Redis) | 191 | 191 |

The incident counts are also the ones in `data/README.md` (21 unexpected stops, 514 cancellations, 113 alerts), and
the reliability of 03062 is the one in recipe 19 and in the review of #12.

## 4. Behaviour by hand

Commands (from the repository root; the clock commands need `ADMIN_TOKEN` in `.env` and **change the shared clock**):

```bash
curl -s -D - -o /dev/null localhost:8080/routes | grep -i x-cache          # run twice: MISS, then HIT
curl -X POST localhost:8080/clock -H 'Content-Type: application/json' -d '{"status":"paused"}'          # 403
curl -X POST localhost:8080/clock -H 'X-Admin-Token: change-me' -H 'Content-Type: application/json' \
     -d '{"seek":"2026-11-05T07:00:00Z","speed":60,"status":"playing"}'                                  # 202
curl -N localhost:8080/live/events                                          # one line per simulated minute
docker compose stop redis   # then call /routes, /clock, /health; afterwards: docker compose start redis
docker compose exec redis redis-cli del sim:control                        # back to the .env clock settings
```

Recorded output:

```
## Cache: same request twice
x-cache: MISS time 0.015786s
x-cache: HIT time 0.005820s

## Clock control (admin only)
- no token:
{"detail":"Clock controls are for the admin: missing or wrong X-Admin-Token header."} [403]
- pause:
{"accepted":{"status":"paused"},"detail":"The replay applies it within 0.5 s and announces it on /live/events."} [202]
- GET /clock:
{"simulated_at":"2026-11-05T20:13:00Z","status":"paused","speed":30.0,"range":{"first":"2026-11-01T23:00:00Z","last":"2026-11-06T22:59:00Z"},"snapshot_id":1796405334408,"published_at":"2026-12-04T17:28:54Z"}
- jump to 08:00 Barcelona (07:00Z) at x60 and play:
{"accepted":{"status":"playing","speed":60.0,"seek":"2026-11-05T07:00:00Z"},"detail":"The replay applies it within 0.5 s and announces it on /live/events."} [202]

## /live/events (SSE, 4 s)
data: {"simulated_at": "2026-11-05T20:13:00Z", "status": "paused", "speed": 30, "snapshot_id": 1796405334408}
data: {"simulated_at":"2026-11-05T07:00:00Z","status":"playing","speed":60,"snapshot_id":1796405335466}
data: {"simulated_at":"2026-11-05T07:01:00Z","status":"playing","speed":60,"snapshot_id":1796405336463}
data: {"simulated_at":"2026-11-05T07:02:00Z","status":"playing","speed":60,"snapshot_id":1796405337463}
data: {"simulated_at":"2026-11-05T07:03:00Z","status":"playing","speed":60,"snapshot_id":1796405338466}

## Redis stopped
/routes  200 2.016672s
/clock   503 0.027938s
/health  503 2.016234s
/routes  200 0.021883s
/clock   503 0.008567s
/health  503 2.014185s
/routes  200 0.027545s
/clock   503 0.005685s
/health  503 3.796037s

## Redis back
/routes  200 0.005382s
/clock   200 0.004763s
/health  200 0.022724s
```

- Cache: the second call is served by Redis.
- Clock: without the token 403; with it 202, and `/live/events` shows the jump to 07:00Z and one minute per second
  at x60.
- Redis down: `/routes` pays one 2 s timeout and then answers from PostgreSQL in ~20 ms (circuit breaker); live
  endpoints answer 503 at once; `/health` always really checks Redis, so it reports 503 until Redis is back.
- Replay stopped: live endpoints answer 503 once `sim:snapshot` expires (180 s); covered by
  `test_live_endpoint_answers_503_without_replay`.

## 5. Interactive docs

http://localhost:8080/docs lists the 29 endpoints grouped by tag (live, history, events, stats, network, meta,
health) with their parameters, response models and error codes. *Try it out* → *Execute* sends the request and
shows the `curl`, the status and the body. Recorded: `GET /trains/delayed` → 200, the most delayed train was a
EUROMED to Alacant 42 min late (2520 s) at 08:21 in Barcelona.
