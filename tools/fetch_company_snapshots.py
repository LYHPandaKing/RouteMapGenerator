#!/usr/bin/env python3
"""Daily snapshots for NLB, MTR Bus, Citybus, GMB and TD GTFS.

The browser reads these files first and only falls back to an operator API
when a route is absent from the snapshot.  ETA is never snapshotted.

Safety rules shared by every part:
* low concurrency and a global request-rate limit;
* HTTP 429 stops that part immediately;
* 403/5xx are retried with backoff;
* a part is written only after count/shape validation, so a failed part
  keeps its previous snapshot (stale) instead of publishing a partial one;
* unchanged payloads are not rewritten (only the manifest check time moves).
"""
import argparse
import csv
import gzip
import hashlib
import io
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")
UA = "Waypost daily snapshot fetcher (non-official, throttled)"
NOW = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class RateLimited(RuntimeError):
    pass


class Fetcher:
    """Thread-safe rate-limited HTTP reader. 429 is a hard stop."""

    def __init__(self, rate=5.0):
        self.interval = 1.0 / rate if rate > 0 else 0
        self.lock = threading.Lock()
        self.next_at = 0.0
        self.stopped = False
        self.requests = 0

    def _wait_turn(self):
        with self.lock:
            if self.stopped:
                raise RateLimited("stopped after HTTP 429")
            now = time.monotonic()
            start = max(now, self.next_at)
            self.next_at = start + self.interval
            self.requests += 1
        delay = start - now
        if delay > 0:
            time.sleep(delay)

    def get(self, url, timeout=60, attempts=4, allow_404=False):
        last = None
        for attempt in range(attempts):
            self._wait_turn()
            req = urllib.request.Request(url, headers={
                "User-Agent": UA, "Accept-Encoding": "gzip"})
            try:
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    raw = r.read()
                    if r.headers.get("Content-Encoding") == "gzip":
                        raw = gzip.decompress(raw)
                    return raw
            except urllib.error.HTTPError as e:
                if e.code == 429:
                    with self.lock:
                        self.stopped = True
                    raise RateLimited(f"HTTP 429 from {url}")
                if allow_404 and e.code in (404, 422):
                    return None
                last = e
                if e.code != 403 and e.code < 500:
                    raise
                time.sleep((5, 20, 60)[min(attempt, 2)])
            except Exception as e:  # transient network/truncation
                last = e
                time.sleep(2 * (attempt + 1))
        raise last

    def json(self, url, **kw):
        raw = self.get(url, **kw)
        return None if raw is None else json.loads(raw.decode("utf-8-sig"))

    def text(self, url, **kw):
        raw = self.get(url, **kw)
        return None if raw is None else raw.decode("utf-8-sig")


FETCH = Fetcher(rate=float(os.environ.get("SNAPSHOT_RATE", "2")))


def parallel(items, fn, workers=4):
    """Map fn over items; first hard failure cancels the rest."""
    out = [None] * len(items)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(fn, item): i
                   for i, item in enumerate(items)}
        for fut in as_completed(futures):
            out[futures[fut]] = fut.result()  # raises on failure/429
    return out


def load_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def payload_hash(obj):
    return hashlib.sha256(json.dumps(
        obj, ensure_ascii=False, sort_keys=True,
        separators=(",", ":")).encode()).hexdigest()


def write_snapshot(path, payload, source, counts):
    """Write only when the payload (excluding generatedAt) changed."""
    old = load_json(path)
    digest = payload_hash(payload)
    if old and old.get("contentHash") == digest:
        print(f"{os.path.relpath(path, ROOT)} unchanged ({counts})")
        return False
    doc = {"generatedAt": NOW, "source": source, "counts": counts,
           "contentHash": digest, **payload}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)
    print(f"wrote {os.path.relpath(path, ROOT)} "
          f"({os.path.getsize(path)} bytes, {counts})")
    return True


def update_manifest(part, counts, changed):
    path = os.path.join(ASSETS, "snapshot-manifest.json")
    manifest = load_json(path, {"parts": {}}) or {"parts": {}}
    entry = manifest["parts"].get(part, {})
    entry.update({"checkedAt": NOW, "counts": counts})
    if changed or "generatedAt" not in entry:
        entry["generatedAt"] = NOW
    manifest["parts"][part] = entry
    manifest["generatedAt"] = NOW
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def require(cond, message):
    if not cond:
        raise RuntimeError(message + "; keeping previous snapshot")


# ---------------------------------------------------------------- NLB / MTR

def fetch_nlb():
    routes = FETCH.json(
        "https://rt.data.gov.hk/v2/transport/nlb/route.php?action=list"
    ).get("routes") or []
    require(len(routes) >= 40, f"NLB route count {len(routes)} below gate")

    def stops_for(route):
        data = FETCH.json(
            "https://rt.data.gov.hk/v2/transport/nlb/stop.php"
            f"?action=list&routeId={route['routeId']}")
        return [[str(s.get("stopId")), s.get("stopName_c") or "",
                 s.get("stopName_e") or "", s.get("latitude") or "",
                 s.get("longitude") or ""]
                for s in (data.get("stops") or [])]

    by_id = parallel(routes, stops_for)
    route_stops = {str(r["routeId"]): by_id[i] for i, r in enumerate(routes)}
    empty = [k for k, v in route_stops.items() if len(v) < 2]
    require(not empty, f"NLB directions with <2 stops: {empty[:8]}")
    counts = {"routes": len(routes),
              "routeStops": sum(len(v) for v in route_stops.values())}
    changed = write_snapshot(
        os.path.join(ASSETS, "nlb-data.json"),
        {"routes": routes, "routeStops": route_stops},
        "rt.data.gov.hk NLB open data (daily snapshot)", counts)
    update_manifest("nlb", counts, changed)


def fetch_mtr():
    files = {"mtr-bus-routes.csv": ("mtr_bus_routes.csv", "ROUTE_ID", 25),
             "mtr-bus-stops.csv": ("mtr_bus_stops.csv", "STATION_ID", 500)}
    counts, changed = {}, False
    for name, (remote, field, minimum) in files.items():
        text = FETCH.text(f"https://opendata.mtr.com.hk/data/{remote}")
        rows = list(csv.DictReader(io.StringIO(text)))
        require(rows and field in rows[0] and len(rows) >= minimum,
                f"MTR {name} rows={len(rows)} below gate")
        counts[name] = len(rows)
        path = os.path.join(ASSETS, name)
        old = ""
        if os.path.exists(path):
            old = open(path, encoding="utf-8-sig").read()
        if old.strip() != text.strip():
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                f.write(text)
            os.replace(tmp, path)
            changed = True
            print(f"wrote assets/{name} ({len(rows)} rows)")
        else:
            print(f"assets/{name} unchanged ({len(rows)} rows)")
    update_manifest("mtr", counts, changed)


# ------------------------------------------------------------------- Citybus

CTB_STOP_OVERRIDES = {
    "002265": ["赤柱正灘, 赤柱灘道",
               "Stanley Main Beach, Stanley Beach Road",
               "22.21964", "114.21318"],
}


def gtfs_circular_ctb():
    """Circular variants from TD GTFS routes.txt (one request), so the
    browser no longer downloads routes.txt on every Citybus search."""
    text = FETCH.text("https://static.data.gov.hk/td/pt-headway-tc/routes.txt",
                      timeout=120)
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        if r.get("agency_id") not in ("CTB", "KMB+CTB", "LWB+CTB"):
            continue
        long_name = r.get("route_long_name") or ""
        if not re.search(r"[（(]循環線[）)]", long_name):
            continue
        clean = re.sub(r"[（(]循環線[）)]", "", long_name).strip()
        parts = clean.split(" - ")
        dest = re.sub(
            r"[（(][^）)]*(?:經|不經|以[^）)]*為終點站|星期|繁忙|特別|"
            r"班次|早上|傍晚|深夜)[^）)]*[）)]\s*$", "",
            (parts[-1] if parts else "").strip()).strip()
        out.setdefault((r.get("route_short_name") or "").upper(), []).append({
            "routeId": r.get("route_id"), "agency": r.get("agency_id"),
            "longName": long_name,
            "orig_tc": (parts[0] if parts else "").strip(),
            "dest_tc": dest})
    return out


def fetch_ctb():
    routes = FETCH.json(
        "https://rt.data.gov.hk/v2/transport/citybus/route/CTB"
    ).get("data") or []
    require(len(routes) >= 300, f"CTB route count {len(routes)} below gate")
    circular = gtfs_circular_ctb()
    # 314-type routes exist in route-stop/GTFS but not the route list.
    route_nos = sorted({str(r["route"]).upper() for r in routes} |
                       set(circular))

    def route_stops(key):
        route, bound = key
        direction = "outbound" if bound == "O" else "inbound"
        data = FETCH.json(
            "https://rt.data.gov.hk/v2/transport/citybus/route-stop/CTB/"
            f"{urllib.parse.quote(route)}/{direction}", allow_404=True)
        rows = (data or {}).get("data") or []
        return [r["stop"] for r in sorted(rows, key=lambda x: int(x["seq"]))]

    keys = [(route, bound) for route in route_nos for bound in ("O", "I")]
    fetched = parallel(keys, route_stops)
    # Empty array = probed, direction does not exist; missing key would
    # mean unknown and force a live query in the browser.
    route_stops = {f"{route}|{bound}": fetched[i]
                   for i, (route, bound) in enumerate(keys)}
    require(sum(1 for v in route_stops.values() if v) >= 500,
            f"CTB directions {len(route_stops)} below gate")

    path = os.path.join(ASSETS, "ctb-data.json")
    old = load_json(path, {}) or {}
    stops = dict(old.get("stops") or {})
    needed = {sid for ids in route_stops.values() for sid in ids}
    # Refresh a rotating slice weekly so renamed stops eventually update
    # without refetching every stop daily.
    refresh = set()
    if datetime.now(timezone.utc).weekday() == 0:
        refresh = {sid for sid in needed
                   if int(hashlib.md5(sid.encode()).hexdigest(), 16) % 7 == 0}
    missing = sorted((needed - set(stops)) | refresh)
    print(f"CTB stops needed={len(needed)} cached={len(stops)} "
          f"fetching={len(missing)}")

    def stop_detail(sid):
        data = FETCH.json(
            f"https://rt.data.gov.hk/v2/transport/citybus/stop/{sid}",
            allow_404=True)
        d = (data or {}).get("data") or {}
        override = CTB_STOP_OVERRIDES.get(sid, ["", "", "", ""])
        return [d.get("name_tc") or override[0],
                d.get("name_en") or override[1],
                d.get("lat") or override[2],
                d.get("long") or override[3]]

    if missing:
        stops.update(zip(missing, parallel(missing, stop_detail)))
    stops = {sid: stops[sid] for sid in sorted(needed) if sid in stops}
    unnamed = [sid for sid, s in stops.items() if not s[0]]
    require(len(stops) >= len(needed) * 0.98,
            f"CTB stop details {len(stops)}/{len(needed)} below gate")
    counts = {"routes": len(routes), "directions": sum(1 for v in route_stops.values() if v),
              "routeStops": sum(len(v) for v in route_stops.values()),
              "stops": len(stops), "unnamedStops": len(unnamed),
              "circularRoutes": len(circular)}
    changed = write_snapshot(
        path, {"routes": routes, "routeStops": route_stops,
               "stops": stops, "circular": circular},
        "rt.data.gov.hk Citybus open data + TD GTFS circular list "
        "(daily snapshot)", counts)
    update_manifest("ctb", counts, changed)


# ----------------------------------------------------------------------- GMB

GMB_REGIONS = ("HKI", "KLN", "NT")


_GMB_ROUTE_LIST = None


def fetch_gmb_region(region):
    global _GMB_ROUTE_LIST
    if _GMB_ROUTE_LIST is None:
        _GMB_ROUTE_LIST = (FETCH.json("https://data.etagmb.gov.hk/route")
                           .get("data") or {}).get("routes", {})
    route_nos = _GMB_ROUTE_LIST.get(region) or []
    require(len(route_nos) >= 50,
            f"GMB {region} route count {len(route_nos)} below gate")

    def variants(route_no):
        data = FETCH.json(
            f"https://data.etagmb.gov.hk/route/{region}/"
            f"{urllib.parse.quote(str(route_no))}", allow_404=True)
        out = []
        for r in (data or {}).get("data") or []:
            for d in r.get("directions") or []:
                out.append({
                    "route": str(route_no).upper(),
                    "route_id": r.get("route_id"),
                    "route_seq": d.get("route_seq"),
                    "description_tc": (r.get("description_tc") or "").strip(),
                    "orig_tc": d.get("orig_tc") or "",
                    "orig_en": d.get("orig_en") or "",
                    "dest_tc": d.get("dest_tc") or "",
                    "dest_en": d.get("dest_en") or ""})
        return out

    grouped = parallel(route_nos, variants)
    directions = [d for rows in grouped for d in rows]
    require(len(directions) >= 100,
            f"GMB {region} directions {len(directions)} below gate")

    def route_stops(direction):
        data = FETCH.json(
            "https://data.etagmb.gov.hk/route-stop/"
            f"{direction['route_id']}/{direction['route_seq']}",
            allow_404=True)
        rows = ((data or {}).get("data") or {}).get("route_stops") or []
        return [[str(s["stop_id"]), s.get("name_tc") or "",
                 s.get("name_en") or ""]
                for s in sorted(rows, key=lambda x: x["stop_seq"])]

    fetched = parallel(directions, route_stops)
    stops_by_key = {}
    for d, rows in zip(directions, fetched):
        key = f"{d['route_id']}-{d['route_seq']}"
        stops_by_key[key] = rows
    empty = [k for k, v in stops_by_key.items() if len(v) < 2]
    require(len(empty) <= max(2, len(directions) // 100),
            f"GMB {region} directions with <2 stops: {empty[:8]}")

    path = os.path.join(ASSETS, f"gmb-{region.lower()}-data.json")
    old = load_json(path, {}) or {}
    coords = dict(old.get("stopCoords") or {})
    needed = {s[0] for rows in stops_by_key.values() for s in rows}
    refresh = set()
    if datetime.now(timezone.utc).weekday() == 1:
        refresh = {sid for sid in needed
                   if int(hashlib.md5(sid.encode()).hexdigest(), 16) % 7 == 1}
    missing = sorted((needed - set(coords)) | refresh)
    print(f"GMB {region} stops needed={len(needed)} cached={len(coords)} "
          f"fetching={len(missing)}")

    def stop_coord(sid):
        data = FETCH.json(f"https://data.etagmb.gov.hk/stop/{sid}",
                          allow_404=True)
        wgs = ((data or {}).get("data") or {}).get(
            "coordinates", {}).get("wgs84", {})
        return [wgs.get("latitude"), wgs.get("longitude")]

    if missing:
        coords.update(zip(missing, parallel(missing, stop_coord)))
    coords = {sid: coords[sid] for sid in sorted(needed) if sid in coords}
    with_coord = sum(1 for v in coords.values() if v and v[0] is not None)
    require(with_coord >= len(needed) * 0.9,
            f"GMB {region} coords {with_coord}/{len(needed)} below gate")
    counts = {"routes": len(route_nos), "directions": len(directions),
              "routeStops": sum(len(v) for v in stops_by_key.values()),
              "stops": len(needed), "stopsWithCoords": with_coord}
    changed = write_snapshot(
        path, {"region": region, "routeNos": [str(x).upper()
                                              for x in route_nos],
               "directions": directions, "routeStops": stops_by_key,
               "stopCoords": coords},
        "data.etagmb.gov.hk GMB open data (daily snapshot)", counts)
    update_manifest(f"gmb-{region.lower()}", counts, changed)


# ---------------------------------------------------------------------- GTFS

GTFS_BASE = "https://static.data.gov.hk/td/pt-headway-tc/"
GTFS_FILES = ("routes.txt", "trips.txt", "frequencies.txt",
              "calendar.txt", "fare_attributes.txt")


def fetch_gtfs():
    texts, hashes = {}, {}
    for name in GTFS_FILES:
        texts[name] = FETCH.text(GTFS_BASE + name, timeout=180)
        hashes[name] = hashlib.sha256(texts[name].encode()).hexdigest()
        print(f"GTFS {name}: {len(texts[name])} chars")
    manifest_path = os.path.join(ASSETS, "gtfs", "manifest.json")
    old_manifest = load_json(manifest_path, {}) or {}
    if old_manifest.get("sourceHashes") == hashes:
        print("GTFS source unchanged; keeping split files")
        update_manifest("gtfs", old_manifest.get("counts", {}), False)
        return

    routes = list(csv.DictReader(io.StringIO(texts["routes.txt"])))
    trips = list(csv.DictReader(io.StringIO(texts["trips.txt"])))
    frequencies = {r["trip_id"]: r for r in csv.DictReader(
        io.StringIO(texts["frequencies.txt"]))}
    calendar = {r["service_id"]: r for r in csv.DictReader(
        io.StringIO(texts["calendar.txt"]))}
    require(len(routes) >= 1500 and len(trips) >= 5000,
            f"GTFS routes={len(routes)} trips={len(trips)} below gate")

    trips_by_route, service_ids = {}, set()
    for t in trips:
        trips_by_route.setdefault(t["route_id"], []).append(t)
        service_ids.add(t["service_id"])
    # fare_attributes: fare_id = routeId-seg-fromSeq-toSeq
    fares_by_route = {}
    fare_rows = 0
    for line in texts["fare_attributes.txt"].splitlines()[1:]:
        parts = line.split(",")
        if len(parts) < 2:
            continue
        bits = parts[0].split("-")
        if len(bits) != 4:
            continue
        try:
            seg, frm, to = int(bits[1]), int(bits[2]), int(bits[3])
            price = float(parts[1])
        except ValueError:
            continue
        fares_by_route.setdefault(bits[0], []).append([seg, frm, to, price])
        fare_rows += 1
    require(fare_rows >= 500000, f"GTFS fare rows {fare_rows} below gate")

    effective = ""
    try:
        date_text = FETCH.text(
            "https://static.data.gov.hk/td/routes-fares-geojson/"
            "DATA_LAST_UPDATED_DATE.csv", timeout=60)
        m = re.search(r"(\d{4})-(\d{2})-(\d{2})", date_text or "")
        if m:
            effective = f"{int(m[3])} / {int(m[2])} / {m[1]}"
    except Exception as e:
        print(f"GTFS effective date unavailable: {e}", file=sys.stderr)

    by_route_no = {}
    for r in routes:
        by_route_no.setdefault(
            (r.get("route_short_name") or "").upper(), []).append(r)

    out_dir = os.path.join(ASSETS, "gtfs")
    os.makedirs(out_dir, exist_ok=True)
    written = 0
    for route_no, candidates in by_route_no.items():
        if not route_no:
            continue
        route_ids = [r["route_id"] for r in candidates]
        trip_rows = [t for rid in route_ids
                     for t in trips_by_route.get(rid, [])]
        doc = {
            "generatedAt": NOW, "route": route_no,
            "effectiveDate": effective,
            "routes": candidates,
            "trips": trip_rows,
            "frequencies": {t["trip_id"]: frequencies[t["trip_id"]]
                            for t in trip_rows
                            if t["trip_id"] in frequencies},
            "calendar": {t["service_id"]: calendar[t["service_id"]]
                         for t in trip_rows
                         if t["service_id"] in calendar},
            "fares": {rid: fares_by_route.get(rid, [])
                      for rid in route_ids},
            # Segment coverage lets the matcher tell a both-direction
            # route_id from a Citybus split-direction route_id.
            "segs": {rid: sorted(
                {int(t["trip_id"].split("-")[1])
                 for t in trips_by_route.get(rid, [])
                 if len(t["trip_id"].split("-")) > 1 and
                 t["trip_id"].split("-")[1] in ("1", "2")} |
                {row[0] for row in fares_by_route.get(rid, [])})
                for rid in route_ids},
        }
        safe = re.sub(r"[^A-Za-z0-9_-]", "_", route_no)
        path = os.path.join(out_dir, safe + ".json")
        old = load_json(path)
        # Compare without generatedAt to avoid daily churn.
        if old and {k: v for k, v in old.items() if k != "generatedAt"} == \
                {k: v for k, v in doc.items() if k != "generatedAt"}:
            continue
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, path)
        written += 1
    # Remove split files for routes that no longer exist.
    valid = {re.sub(r"[^A-Za-z0-9_-]", "_", n) + ".json"
             for n in by_route_no if n} | {"manifest.json"}
    for name in os.listdir(out_dir):
        if name.endswith(".json") and name not in valid:
            os.unlink(os.path.join(out_dir, name))

    counts = {"routes": len(routes), "routeNumbers": len(by_route_no),
              "trips": len(trips), "fareRows": fare_rows,
              "filesWritten": written}
    manifest = {"generatedAt": NOW, "sourceHashes": hashes,
                "effectiveDate": effective, "counts": counts}
    tmp = manifest_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, manifest_path)
    print(f"GTFS split done: {counts}")
    update_manifest("gtfs", counts, True)


PARTS = {
    "nlb": fetch_nlb,
    "mtr": fetch_mtr,
    "ctb": fetch_ctb,
    "gmb-hki": lambda: fetch_gmb_region("HKI"),
    "gmb-kln": lambda: fetch_gmb_region("KLN"),
    "gmb-nt": lambda: fetch_gmb_region("NT"),
    "gtfs": fetch_gtfs,
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("parts", nargs="+", choices=[*PARTS, "all"])
    args = parser.parse_args()
    parts = list(PARTS) if "all" in args.parts else args.parts
    failed = []
    for part in parts:
        print(f"== snapshot part: {part} ==")
        try:
            PARTS[part]()
        except Exception as e:
            failed.append(part)
            print(f"::error::snapshot part {part} failed: {e} "
                  "(previous snapshot kept)", file=sys.stderr)
            if isinstance(e, RateLimited):
                break
    print(f"requests made: {FETCH.requests}")
    if failed:
        print(f"failed parts: {', '.join(failed)}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
