"""Time travel, trips, departures and reliability against the real PostgreSQL (and Redis for the live board)."""

import pytest

TRIP = "renfe:5108J77500R4@2026-11-05"  # R4 Terrassa → Sant Vicenç de Calders, 5-nov (used in the Redis recipes)
TRAIN = "renfe:5108J77500R4"
AT = "2026-11-05T07:00:00Z"


def test_history_positions_minute(client, flush_cache):
    flush_cache(f"cache:v1:positions:{AT}")
    first = client.get("/history/positions", params={"at": AT})
    second = client.get("/history/positions", params={"at": "2026-11-05T07:00:42Z"})  # same minute, same key
    assert (first.headers["X-Cache"], second.headers["X-Cache"]) == ("MISS", "HIT")
    body = first.json()
    assert body["at"] == AT and body["count"] == body["total"] > 100
    props = body["features"][0]["properties"]
    for field in ("train_id", "line", "service", "delay_s", "movement", "province"):
        assert field in props


def test_history_positions_filters_and_window(client):
    rodalies = client.get("/history/positions", params={"at": AT, "service": "rodalies,fgc"}).json()
    assert {f["properties"]["service"] for f in rodalies["features"]} <= {"rodalies", "fgc"}
    assert rodalies["count"] < rodalies["total"]
    for outside in ("2026-11-01T22:59:00Z", "2026-11-06T23:00:00Z", "2025-01-01T00:00:00Z"):
        assert client.get("/history/positions", params={"at": outside}).status_code == 422


def test_train_path(client):
    body = client.get(f"/history/trains/{TRAIN}/path",
                      params={"from": "2026-11-05T06:00:00Z", "to": "2026-11-05T07:00:00Z"}).json()
    times = [p["time"] for p in body["points"]]
    assert body["count"] == len(times) > 30 and times == sorted(times)
    assert body["path"]["geometry"]["type"] == "LineString"
    assert len(body["path"]["geometry"]["coordinates"]) == body["count"]


def test_train_path_validation(client):
    assert client.get("/history/trains/nope/path", params={"from": AT}).status_code == 404
    params = {"from": "2026-11-05T07:00:00Z", "to": "2026-11-05T06:00:00Z"}
    assert client.get(f"/history/trains/{TRAIN}/path", params=params).status_code == 422
    params = {"from": "2026-11-02T07:00:00Z", "to": "2026-11-04T07:00:00Z"}
    assert client.get(f"/history/trains/{TRAIN}/path", params=params).status_code == 422


def test_trip_timetable_vs_reality(client):
    body = client.get(f"/trips/{TRIP}").json()
    assert body["line"] == "R4" and body["train_number"] == "77500" and body["service_date"] == "2026-11-05"
    sequences = [s["stop_sequence"] for s in body["stops"]]
    assert sequences == sorted(sequences) and len(sequences) == 33
    observed = [s for s in body["stops"] if s["observed_arrival"]]
    assert body["stops_observed"] == len(observed) > 0
    assert observed[0]["delay_s"] is not None


def test_trip_delays_and_404(client):
    body = client.get(f"/trips/{TRIP}/delays").json()
    assert body["count"] == len(body["delays"]) > 100
    assert body["delays"][0]["source"] == "renfe_trip"
    assert client.get("/trips/nope").status_code == 404
    assert client.get("/trips/nope/delays").status_code == 404


def test_departures_history_board(client):
    body = client.get("/stations/renfe:71801/departures", params={"at": AT, "limit": 20}).json()
    assert body["mode"] == "history" and body["station_name"] == "Barcelona-Sants"
    estimated = [d["estimated"] for d in body["departures"]]
    assert estimated == sorted(estimated) and all(e >= AT for e in estimated)
    assert 0 < len(estimated) <= 20


def test_departures_live_board(client):
    if client.get("/clock").status_code == 503:
        pytest.skip("replay not running")
    body = client.get("/stations/renfe:71801/departures").json()
    assert body["mode"] == "live"
    assert all(d["estimated"] >= body["at"] for d in body["departures"])


def test_departures_unknown_station(client):
    assert client.get("/stations/nope/departures", params={"at": AT}).status_code == 404


def test_reliability_with_reference_day(client):
    body = client.get("/trains/by-number/03062/reliability", params={"ref_date": "2026-11-04"}).json()
    # Same numbers as redis/docs/recetario-backend.md recipe 19 and the review of PR #12
    assert (body["viatges"], body["viatges_amb_retard"], body["percentatge_retard"]) == (9, 6, 66.67)
    assert body["ref_date"] == "2026-11-04"


def test_reliability_unknown_number_and_validation(client):
    body = client.get("/trains/by-number/99999/reliability", params={"ref_date": "2026-11-06"}).json()
    assert body["viatges"] == 0 and body["percentatge_retard"] is None
    assert client.get("/trains/by-number/03062/reliability", params={"days": 5}).status_code == 422
    assert client.get("/trains/by-number/03062/reliability", params={"ref_date": "2026-11-07"}).status_code == 422
