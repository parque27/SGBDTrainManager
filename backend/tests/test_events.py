"""Incidents, alerts, trails and statistics."""

from datetime import datetime, timezone

import pytest

from app.services.events import alert_kind, in_force


@pytest.fixture
def live(client):
    r = client.get("/clock")
    if r.status_code == 503:
        pytest.skip("replay not running")
    return r.json()


# --- PostgreSQL ----------------------------------------------------------------------------------------------


def test_incidents_window_and_filters(client):
    params = {"from": "2026-11-05T06:00:00Z", "to": "2026-11-05T10:00:00Z"}
    body = client.get("/incidents", params=params).json()
    assert body["from"] == params["from"] and body["count"] == len(body["incidents"]) > 0
    for i in body["incidents"]:
        assert i["start"] < params["to"] and (i["end"] is None or i["end"] > params["from"])
    cancellations = client.get("/incidents", params={**params, "type": "cancellation"}).json()["incidents"]
    assert cancellations and all(i["type"] == "cancellation" for i in cancellations)
    assert {i["evidence"] for i in cancellations} <= {"feed_canceled", "stops_skipped"}


def test_incidents_whole_data_counts(client):
    # data/README: 21 unexpected stops, 514 cancellations, 113 alerts in the five days
    params = {"from": "2026-11-01T23:00:00Z", "to": "2026-11-06T23:00:00Z", "limit": 1000}
    for type_, expected in (("unexpected_stop", 21), ("cancellation", 514), ("alert", 113)):
        body = client.get("/incidents", params={**params, "type": type_}).json()
        assert body["count"] == expected, type_


def test_incidents_validation(client):
    assert client.get("/incidents", params={"from": "2026-11-09T00:00:00Z"}).status_code == 422
    assert client.get("/incidents", params={"from": "2026-11-05T10:00:00Z", "to": "2026-11-05T09:00:00Z"}).status_code == 422
    assert client.get("/incidents", params={"from": "2026-11-05T10:00:00Z", "type": "fire"}).status_code == 422


def test_alerts_history(client):
    body = client.get("/alerts", params={"at": "2026-11-05T07:00:00Z"}).json()
    assert body["mode"] == "history"
    assert all(a["kind"] == "incidence" and a["live"] is not False for a in body["alerts"])
    with_notes = client.get("/alerts", params={"at": "2026-11-05T07:00:00Z", "include_notes": True}).json()
    assert with_notes["count"] >= body["count"]
    renfe = client.get("/alerts", params={"at": "2026-11-05T07:00:00Z", "operator": "renfe"}).json()
    assert all(a["operator"] == "renfe" for a in renfe["alerts"])


def test_frozen_renfe_alerts_hidden_by_default(client):
    # Before 2026-11-04T16:49Z the RENFE alerts feed was frozen (live = false)
    hidden = client.get("/alerts", params={"at": "2026-11-03T07:00:00Z", "operator": "renfe"}).json()
    shown = client.get("/alerts", params={"at": "2026-11-03T07:00:00Z", "operator": "renfe",
                                          "include_not_live": True}).json()
    assert shown["count"] > hidden["count"]


def test_alert_rules():
    at = datetime(2026, 11, 5, 7, tzinfo=timezone.utc)
    base = {"first_seen": "2026-11-05T06:00:00Z", "last_seen": "2026-11-05T08:00:00Z",
            "active_start": "2026-11-05T06:30:00Z", "active_end": None}
    assert in_force(base, at)
    assert not in_force({**base, "last_seen": "2026-11-05T06:59:00Z"}, at)  # no longer in the feed
    assert not in_force({**base, "active_start": "2026-11-05T07:30:00Z"}, at)  # announced ahead
    assert not in_force({**base, "active_end": "2026-11-05T07:00:00Z"}, at)  # end is exclusive
    assert alert_kind("fgc:OBSERVATIONS_12") == "note" and alert_kind("fgc:INCIDENCE_AB_1") == "incidence"


# --- Redis (replay) ------------------------------------------------------------------------------------------


def test_active_incidents(client, live):
    body = client.get("/incidents/active").json()
    assert body["simulated_at"] == live["simulated_at"] or body["simulated_at"] > live["simulated_at"]
    assert body["count"] == len(body["incidents"])
    cancellations = client.get("/incidents/active", params={"type": "cancellation"}).json()
    assert all(i["type"] == "cancellation" for i in cancellations["incidents"])


def test_detected_events_are_today_until_now(client, live):
    body = client.get("/incidents/detected", params={"limit": 50}).json()
    for e in body["events"]:
        assert e["time"] <= body["simulated_at"] and e["delay_s"] >= 900


def test_trail(client, live):
    trains = client.get("/live/positions").json()["features"]
    train_id = trains[0]["id"]
    body = client.get(f"/trains/{train_id}/trail").json()
    times = [p["time"] for p in body["points"]]
    assert times == sorted(times) and body["count"] <= 30
    assert client.get("/trains/renfe:not-running/trail").status_code == 404


def test_delay_chart(client, live):
    body = client.get("/stats/delay", params={"service": "rodalies", "bucket_min": 60}).json()
    assert body["since"].endswith("T23:00:00Z")  # Barcelona midnight in UTC
    for metric in ("avg_delay", "max_delay"):
        times = [p["time"] for p in body[metric]]
        assert times == sorted(times) and all(t <= body["simulated_at"] for t in times)
    line = client.get("/stats/lines/renfe/R1/delay", params={"bucket_min": 60}).json()
    assert line["filters"] == {"operator": "renfe", "line": "R1"}
    unknown = client.get("/stats/lines/renfe/NOPE/delay").json()
    assert unknown["avg_delay"] == [] and unknown["max_delay"] == []


def test_lines_now_and_today(client, live):
    lines = client.get("/stats/lines").json()["lines"]
    averages = [entry["avg_delay_s"] for entry in lines]
    assert averages == sorted(averages, reverse=True)
    today = client.get("/stats/today").json()
    assert today["trains_now"] > 0 and today["distinct_trains_today"] > 0
    assert today["over_15_min_now"] <= today["trains_now"]
