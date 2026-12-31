#!/usr/bin/env python3
"""Fetch KMB/LWB company data snapshot for RouteMapGenerator.

Pilot: instead of every visitor's browser querying the KMB open-data API
(route list, per-route stop sequences, per-stop names), a daily GitHub
Action fetches three bulk endpoints once and commits a compact snapshot
(assets/kmb-data.json). The site reads the snapshot first and only falls
back to the live API when the snapshot is missing or unusable.

Safety: throttled, HTTP 429 stops immediately, snapshot is only replaced
when counts look sane; on any failure the old snapshot is kept.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

BASE = "https://data.etabus.gov.hk/v1/transport/kmb"
OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "kmb-data.json")
UA = "RouteMapGenerator snapshot fetcher (daily, 3 bulk requests)"


def fetch(path):
    last = None
    for attempt in range(3):
        req = urllib.request.Request(BASE + path, headers={
            "User-Agent": UA, "Accept-Encoding": "gzip"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                raw = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    import gzip as gz
                    raw = gz.decompress(raw)
                return json.loads(raw.decode("utf-8")).get("data") or []
        except urllib.error.HTTPError as e:
            if e.code == 429:
                print(f"::error::HTTP 429 from {path}: stopping, keeping old snapshot",
                      file=sys.stderr)
                sys.exit(2)
            last = e
            if e.code != 403 and e.code < 500:
                print(f"::error::HTTP {e.code} from {path}: keeping old snapshot",
                      file=sys.stderr)
                raise
            # 403/5xx (suspected cause of the 2026-12-30 instant failure):
            # back off and retry instead of dying on the first request.
            wait = (60, 180, 300)[attempt]
            print(f"HTTP {e.code} from {path}, retry in {wait}s", file=sys.stderr)
            time.sleep(wait)
        except Exception as e:  # transient truncation etc: retry slowly
            last = e
            time.sleep(3 * (attempt + 1))
    raise last


def main():
    routes = fetch("/route/")
    time.sleep(1)
    stops = fetch("/stop")
    time.sleep(1)
    route_stops = fetch("/route-stop")
    print(f"routes={len(routes)} stops={len(stops)} routeStops={len(route_stops)}")
    # Sanity gates: never replace a good snapshot with a truncated one.
    if len(routes) < 1000 or len(stops) < 5000 or len(route_stops) < 20000:
        print("counts below sanity gate, keeping old snapshot", file=sys.stderr)
        sys.exit(1)
    stop_map = {}
    for s in stops:
        sid = s.get("stop")
        if sid:
            stop_map[sid] = [s.get("name_tc") or "", s.get("name_en") or "",
                             s.get("lat") or "", s.get("long") or ""]
    # route-stop rows grouped: "route|bound|service_type" -> [stopId, ...] by seq
    grouped = {}
    for row in sorted(route_stops, key=lambda r: int(r.get("seq") or 0)):
        key = f"{row.get('route')}|{row.get('bound')}|{row.get('service_type')}"
        grouped.setdefault(key, []).append(row.get("stop"))
    snapshot = {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "data.etabus.gov.hk KMB open data (daily snapshot)",
        "routes": routes,
        "stops": stop_map,
        "routeStops": grouped,
    }
    tmp = OUT + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(snapshot, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, OUT)
    print(f"wrote {OUT} ({os.path.getsize(OUT)} bytes)")


if __name__ == "__main__":
    main()
