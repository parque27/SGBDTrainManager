"""Live endpoints. Integration tests need the replay running (`docker compose up -d`); they are skipped otherwise.
Unit tests at the end use fakes and never touch the shared clock."""

import asyncio
import json

import pytest

from app import errors
from app.config import get_settings
from app.live import control, events, snapshot


@pytest.fixture
def live(client):
    r = client.get("/clock")
    if r.status_code == 503:
        pytest.skip("replay not running: " + r.json()["detail"])
    return r.json()


def test_clock(live):
    assert live["status"] in ("playing", "paused", "finished")
    assert live["range"] == {"first": "2026-11-01T23:00:00Z", "last": "2026-11-06T22:59:00Z"}
    assert live["simulated_at"].endswith(":00Z")


def test_live_positions_all_and_filtered(client, live):
    every = client.get("/live/positions").json()
    assert every["count"] == every["total"] == len(every["features"]) > 0
    first = every["features"][0]
    assert first["geometry"]["type"] == "Point"
    assert first["geometry"]["coordinates"] == [first["properties"]["lon"], first["properties"]["lat"]]

    rodalies = client.get("/live/positions", params={"service": "rodalies"}).json()
    assert 0 < rodalies["count"] <= every["count"]
    assert all(f["properties"]["service"] == "rodalies" for f in rodalies["features"])

    barcelona = client.get("/live/positions", params={"province": "barcelona"}).json()
    assert all(f["properties"]["province"] == "BARCELONA" for f in barcelona["features"])

    box = client.get("/live/positions", params={"bbox": "2.10,41.30,2.25,41.45"}).json()
    for f in box["features"]:
        lon, lat = f["geometry"]["coordinates"]
        assert 2.10 <= lon <= 2.25 and 41.30 <= lat <= 41.45


def test_one_train_and_unknown(client, live):
    trains = client.get("/trains/delayed", params={"limit": 1}).json()["trains"]
    if not trains:
        pytest.skip("no train with a delay right now")
    train_id = trains[0]["train_id"]
    one = client.get(f"/trains/{train_id}")
    assert one.status_code == 200 and one.json()["train_id"] == train_id
    assert isinstance(one.json()["lat"], float)
    assert client.get("/trains/renfe:does-not-exist").status_code == 404


def test_near_sorted_by_distance(client, live):
    body = client.get("/trains/near", params={"lon": 2.17, "lat": 41.387, "radius_km": 10, "limit": 20}).json()
    distances = [t["distance_km"] for t in body["trains"]]
    assert distances == sorted(distances)
    assert all(d <= 10 for d in distances)


def test_delayed_sorted(client, live):
    body = client.get("/trains/delayed", params={"limit": 10}).json()
    delays = [t["delay_s"] for t in body["trains"]]
    assert delays == sorted(delays, reverse=True)
    assert body["over_15_min"] >= sum(1 for d in delays if d >= 900)


def test_search_by_number_and_filters(client, live):
    renfe = client.get("/trains/search", params={"operator": "renfe", "limit": 50}).json()["trains"]
    numbered = next((t for t in renfe if t.get("train_number")), None)
    if numbered is None:
        pytest.skip("no RENFE train with a number right now")
    found = client.get("/trains/search", params={"train_number": numbered["train_number"]}).json()
    assert found["total"] >= 1
    assert all(t["train_number"] == numbered["train_number"] for t in found["trains"])

    late = client.get("/trains/search", params={"min_delay_s": 300}).json()["trains"]
    assert all(t["delay_s"] >= 300 for t in late)


def test_clock_control_needs_admin(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "admin_token", "secret")
    assert client.post("/clock", json={"status": "paused"}).status_code == 403
    assert client.post("/clock", json={"status": "paused"}, headers={"X-Admin-Token": "nope"}).status_code == 403
    monkeypatch.setattr(get_settings(), "admin_token", "")
    assert client.post("/clock", json={"status": "paused"}, headers={"X-Admin-Token": ""}).status_code == 403


def test_clock_control_validates_and_writes(client, monkeypatch):
    written = {}

    async def fake_write(status, speed, seek):
        written.update(status=status, speed=speed, seek=seek)
        return {k: v for k, v in written.items() if v is not None}

    monkeypatch.setattr(get_settings(), "admin_token", "secret")
    monkeypatch.setattr(control, "write_control", fake_write)  # never touch the shared replay in tests
    admin = {"X-Admin-Token": "secret"}

    assert client.post("/clock", json={}, headers=admin).status_code == 422
    assert client.post("/clock", json={"speed": 601}, headers=admin).status_code == 422
    assert client.post("/clock", json={"status": "stopped"}, headers=admin).status_code == 422
    assert client.post("/clock", json={"seek": "2026-11-05T07:00:30Z"}, headers=admin).status_code == 422
    assert client.post("/clock", json={"seek": "2026-11-10T07:00:00Z"}, headers=admin).status_code == 422
    assert not written

    r = client.post("/clock", json={"status": "paused", "seek": "2026-11-05T08:00:00+01:00"}, headers=admin)
    assert r.status_code == 202
    assert written == {"status": "paused", "speed": None, "seek": "2026-11-05T07:00:00Z"}


# --- unit tests with fakes ---------------------------------------------------------------------------------


class FakeJSON:
    def __init__(self, doc):
        self.doc = doc

    async def get(self, key, *paths):
        if self.doc is None:
            return None
        if not paths:
            return self.doc
        return {p: ([self.doc[p[2:]]] if p[2:] in self.doc else []) for p in paths}


class FakeRedisJSON:
    def __init__(self, doc):
        self._json = FakeJSON(doc)

    def json(self):
        return self._json


def test_missing_snapshot_is_503(monkeypatch):
    monkeypatch.setattr(snapshot, "get_redis", lambda: FakeRedisJSON(None))
    with pytest.raises(errors.LiveUnavailable):
        asyncio.run(snapshot.get_snapshot())
    with pytest.raises(errors.LiveUnavailable):
        asyncio.run(snapshot.get_clock())


def test_unknown_snapshot_version_is_503(monkeypatch):
    doc = {"version": 2, "simulated_at": "2026-11-05T07:00:00Z", "positions": []}
    monkeypatch.setattr(snapshot, "get_redis", lambda: FakeRedisJSON(doc))
    with pytest.raises(errors.LiveUnavailable, match="version 2"):
        asyncio.run(snapshot.get_snapshot())


def test_live_endpoint_answers_503_without_replay(client, monkeypatch):
    monkeypatch.setattr(snapshot, "get_redis", lambda: FakeRedisJSON(None))
    for path in ("/clock", "/live/positions", "/trains/delayed", "/trains/search", "/trains/x"):
        r = client.get(path)
        assert r.status_code == 503, path
        assert "replay" in r.json()["detail"]


def test_filter_positions():
    positions = [
        {"line": "R1", "service": "rodalies", "province": "BARCELONA", "operator": "renfe", "lon": 2.1, "lat": 41.4},
        {"line": "S1", "service": "fgc", "province": "BARCELONA", "operator": "fgc", "lon": 2.0, "lat": 41.5},
        {"line": "R11", "service": "regional", "province": None, "operator": "renfe", "lon": 2.8, "lat": 42.0},
    ]
    assert len(snapshot.filter_positions(positions, lines={"R1", "S1"})) == 2
    assert len(snapshot.filter_positions(positions, provinces={"BARCELONA"})) == 2
    assert len(snapshot.filter_positions(positions, services={"regional"}, operators={"renfe"})) == 1


class FakePubSub:
    def __init__(self, messages):
        self.messages = list(messages)
        self.closed = False

    async def subscribe(self, channel):
        pass

    async def get_message(self, ignore_subscribe_messages, timeout):
        return {"data": self.messages.pop(0)} if self.messages else None

    async def unsubscribe(self, channel):
        pass

    async def aclose(self):
        self.closed = True


def test_sse_sends_current_clock_then_messages():
    msg = json.dumps({"simulated_at": "2026-11-05T07:01:00Z", "status": "playing", "speed": 30, "snapshot_id": 2})
    pubsub = FakePubSub([msg])

    class R:
        def pubsub(self):
            return pubsub

    calls = {"n": 0}

    async def disconnected():
        calls["n"] += 1
        return calls["n"] > 2

    async def collect():
        first = {"simulated_at": "2026-11-05T07:00:00Z", "status": "playing", "speed": 30, "snapshot_id": 1,
                 "range": {}}
        return [line async for line in events.clock_events(R(), disconnected, first)]

    lines = asyncio.run(collect())
    assert lines[0].startswith("data: ") and '"snapshot_id": 1' in lines[0] and "range" not in lines[0]
    assert lines[1] == f"data: {msg}\n\n"
    assert pubsub.closed
