"""Call every endpoint once and check the answer. Prints a Markdown table; exit code 1 if any check fails.

    docker compose exec backend python -m scripts.smoke

Read only: it never writes sim:control (POST /clock is called without a token and must answer 403).
"""

import sys
import time

import httpx

API = "http://localhost:8000"
TRIP = "renfe:5108J77500R4@2026-11-05"
TRAIN = "renfe:5108J77500R4"
AT = "2026-11-05T07:00:00Z"


def checks(c: httpx.Client) -> list[tuple[str, str, int, callable]]:
    """(name, path, expected status, check(json or response) -> bool)."""
    live_train = c.get("/trains/delayed?limit=1").json()["trains"][0]["train_id"]
    return [
        ("Health", "/health", 200, lambda j: j["status"] == "ok"),
        ("Meta", "/meta", 200, lambda j: len(j["credits"]) == 3),
        ("Lines", "/routes", 200, lambda j: len(j) == 219),
        ("Line shape", "/routes/fgc:L6/shape", 200, lambda j: j["features"][0]["geometry"]["type"] == "LineString"),
        ("Unknown line", "/routes/nope/shape", 404, None),
        ("Stations", "/stations", 200, lambda j: len(j["features"]) == 412),
        ("Stations in bbox", "/stations?bbox=2.10,41.30,2.25,41.45", 200, lambda j: 0 < len(j["features"]) < 412),
        ("Bad bbox", "/stations?bbox=1,2,3", 422, None),
        ("Autocomplete", "/stations/autocomplete?q=barc%20sants", 200, lambda j: j[0]["name"] == "Barcelona-Sants"),
        ("Tracks", "/tracks?bbox=2.10,41.30,2.25,41.45", 200, lambda r: r.headers["content-type"].startswith("application/geo+json")),
        ("Tracks without bbox", "/tracks", 422, None),
        ("Clock", "/clock", 200, lambda j: j["status"] in ("playing", "paused")),
        ("Clock control without token", "POST /clock", 403, None),
        ("Live map", "/live/positions", 200, lambda j: j["count"] == j["total"] > 0),
        ("Live map, rodalies", "/live/positions?service=rodalies", 200,
         lambda j: all(f["properties"]["service"] == "rodalies" for f in j["features"])),
        ("Train now", f"/trains/{live_train}", 200, lambda j: j["train_id"] == live_train),
        ("Train not running", "/trains/renfe:nope", 404, None),
        ("Trail", f"/trains/{live_train}/trail", 200, lambda j: j["count"] <= 30),
        ("Trains near", "/trains/near?lon=2.17&lat=41.387&radius_km=3", 200,
         lambda j: [t["distance_km"] for t in j["trains"]] == sorted(t["distance_km"] for t in j["trains"])),
        ("Most delayed", "/trains/delayed", 200,
         lambda j: [t["delay_s"] for t in j["trains"]] == sorted((t["delay_s"] for t in j["trains"]), reverse=True)),
        ("Search", "/trains/search?min_delay_s=300", 200, lambda j: all(t["delay_s"] >= 300 for t in j["trains"])),
        ("Map at a past minute", f"/history/positions?at={AT}", 200, lambda j: j["total"] > 100),
        ("Past minute outside data", "/history/positions?at=2026-11-08T07:00:00Z", 422, None),
        ("Train path", f"/history/trains/{TRAIN}/path?from=2026-11-05T05:00:00Z", 200, lambda j: j["count"] > 100),
        ("Trip", f"/trips/{TRIP}", 200, lambda j: len(j["stops"]) == 33),
        ("Trip delays", f"/trips/{TRIP}/delays", 200, lambda j: j["count"] > 100),
        ("Departures live", "/stations/renfe:71801/departures", 200, lambda j: j["mode"] == "live"),
        ("Departures at a minute", f"/stations/renfe:71801/departures?at={AT}", 200, lambda j: j["mode"] == "history"),
        ("Reliability 03062", "/trains/by-number/03062/reliability?ref_date=2026-11-04", 200,
         lambda j: (j["viatges"], j["viatges_amb_retard"]) == (9, 6)),
        ("Active incidents", "/incidents/active", 200, lambda j: j["count"] == len(j["incidents"])),
        ("Detected incidents", "/incidents/detected", 200, lambda j: all(e["delay_s"] >= 900 for e in j["events"])),
        ("Unexpected stops, 5 days", "/incidents?from=2026-11-01T23:00:00Z&to=2026-11-06T23:00:00Z&type=unexpected_stop&limit=1000",
         200, lambda j: j["count"] == 21),
        ("Alerts now", "/alerts", 200, lambda j: j["mode"] == "live"),
        ("Delay chart", "/stats/delay?service=rodalies", 200, lambda j: "avg_delay" in j and "max_delay" in j),
        ("Line delay chart", "/stats/lines/renfe/R1/delay", 200, lambda j: j["filters"]["line"] == "R1"),
        ("Delay per line now", "/stats/lines", 200, lambda j: len(j["lines"]) > 0),
        ("Counters of the day", "/stats/today", 200, lambda j: j["distinct_trains_today"] > 0),
    ]


def main() -> int:
    c = httpx.Client(base_url=API, timeout=30)
    failures = 0
    print("| # | Check | Request | Status | Time | X-Cache | Result |")
    print("|---|---|---|---|---|---|---|")
    for i, (name, path, expected, check) in enumerate(checks(c), 1):
        t0 = time.perf_counter()
        if path.startswith("POST "):
            r = c.post(path[5:], json={"status": "paused"})
        else:
            r = c.get(path)
        ms = (time.perf_counter() - t0) * 1000
        ok = r.status_code == expected
        if ok and check is not None:
            try:
                ok = bool(check(r if "geo+json" in r.headers.get("content-type", "") else r.json()))
            except Exception:  # noqa: BLE001 - any error in the check is a failure
                ok = False
        failures += not ok
        print(f"| {i} | {name} | `{path.split('?')[0]}` | {r.status_code} | {ms:.0f} ms | "
              f"{r.headers.get('X-Cache', '')} | {'OK' if ok else 'FAIL'} |")
    print(f"\n{'All checks passed' if not failures else f'{failures} checks FAILED'}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
