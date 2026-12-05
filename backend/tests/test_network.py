"""Reference data endpoints against the real databases (PostgreSQL public schema, Redis indexes)."""

import json


def test_meta(client):
    body = client.get("/meta").json()
    assert body["data_window"]["start"] == "2026-11-01T23:00:00Z"
    assert body["data_window"]["end"] == "2026-11-06T23:00:00Z"
    assert body["data_window"]["days"] == ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"]
    assert {c["source"] for c in body["credits"]} == {"RENFE", "FGC", "OpenStreetMap"}


def test_route_shape_geojson(client, flush_cache):
    flush_cache("cache:v1:route_shape:fgc:L6")
    first = client.get("/routes/fgc:L6/shape")
    second = client.get("/routes/fgc:L6/shape")
    assert first.status_code == 200
    assert (first.headers["X-Cache"], second.headers["X-Cache"]) == ("MISS", "HIT")
    assert first.json() == second.json()
    features = first.json()["features"]
    assert features and all(f["geometry"]["type"] in ("LineString", "MultiLineString") for f in features)
    assert all(f["properties"]["route_id"] == "fgc:L6" for f in features)


def test_unknown_route_is_404(client):
    assert client.get("/routes/nope:XX/shape").status_code == 404


def test_stations_all_and_bbox(client):
    every = client.get("/stations").json()["features"]
    assert len(every) == 412  # rows in data/manifest.csv
    centre = client.get("/stations", params={"bbox": "2.10,41.30,2.25,41.45"}).json()["features"]
    assert 0 < len(centre) < len(every)
    for f in centre:
        lon, lat = f["geometry"]["coordinates"]
        assert 2.10 <= lon <= 2.25 and 41.30 <= lat <= 41.45
    assert any(f["properties"]["name"] == "Barcelona-Sants" for f in centre)


def test_bad_bbox_is_422(client):
    assert client.get("/stations", params={"bbox": "2.25,41.30,2.10,41.45"}).status_code == 422


def test_autocomplete(client):
    names = [s["name"] for s in client.get("/stations/autocomplete", params={"q": "barc sants"}).json()]
    assert "Barcelona-Sants" in names
    assert len(client.get("/stations/autocomplete", params={"q": "pl cat"}).json()) >= 2
    assert client.get("/stations/autocomplete", params={"q": "x"}).status_code == 422


def test_tracks_need_bbox_and_return_geojson(client, flush_cache):
    assert client.get("/tracks").status_code == 422
    flush_cache("cache:v1:tracks:*")
    params = {"bbox": "2.10,41.30,2.25,41.45"}
    first = client.get("/tracks", params=params)
    second = client.get("/tracks", params=params)
    assert first.status_code == 200
    assert first.headers["content-type"].startswith("application/geo+json")
    assert (first.headers["X-Cache"], second.headers["X-Cache"]) == ("MISS", "HIT")
    assert first.content == second.content
    body = json.loads(first.content)
    assert body["type"] == "FeatureCollection" and body["features"]
    assert body["features"][0]["geometry"]["type"] == "LineString"


def test_openapi_documents_endpoints(client):
    paths = client.get("/openapi.json").json()["paths"]
    for path in ("/meta", "/routes", "/routes/{route_id}/shape", "/stations", "/stations/autocomplete", "/tracks"):
        assert path in paths
