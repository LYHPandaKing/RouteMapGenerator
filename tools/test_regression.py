#!/usr/bin/env python3
"""Offline representative regression corpus for Waypost.

No network. This guards data counts, preserved special records, notice
links, Discovery Bay variants, stop-sign grids, hidden sticker entry and
other invariants that previously regressed between neighbouring features.
Visual/device behaviour still requires Lo's phone test.
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as f:
        return json.load(f)


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as f:
        return f.read()


def check(condition, message):
    if not condition:
        raise AssertionError(message)


def test_pages_and_hidden_stickers():
    pages = ["index.html", "routemap.html", "stops.html", "special.html",
             "credits.html", "display.html"]
    for page in pages:
        html = read(page)
        check("js/stickers.js" not in html, f"{page} loads hidden stickers")
        check("加入貼圖籃" not in html, f"{page} exposes sticker basket")
    check(os.path.getsize(os.path.join(ROOT, "js/stickers.js")) > 10000,
          "sticker code must be retained, not deleted")


def test_snapshot_counts():
    kmb = load("assets/kmb-data.json")
    check(len(kmb["routes"]) >= 1500, "KMB variants collapsed")
    check(len(kmb["stops"]) >= 6500, "KMB stops collapsed")
    ctb = load("assets/ctb-data.json")
    check(ctb["counts"]["routes"] >= 400, "Citybus routes collapsed")
    check(ctb["counts"]["routeStops"] >= 17000, "Citybus stops collapsed")
    check(len(ctb["circular"]) >= 52, "Citybus circular set collapsed")
    manifest = load("assets/snapshot-manifest.json")["parts"]
    for part in ("nlb", "mtr", "ctb", "gtfs", "gmb-hki", "gmb-kln", "gmb-nt"):
        check(part in manifest and manifest[part].get("checkedAt"),
              f"manifest missing {part}")
    fares = load("assets/fares/index.json")
    check("stale" in fares and "retrievedAt" in fares,
          "fares index must expose stale state")
    if fares.get("totals"):
        check(fares["totals"].get("kmbInterchanges", 0) > 50000,
              "KMB interchange total collapsed")
        check(fares["totals"].get("ctbInterchanges", 0) > 10000,
              "Citybus interchange total collapsed")


def notice_filename(ref):
    """Mirror js/special.js archived-notice filename normalisation."""
    m = re.search(r"[A-Z]{3}\d{4}---?\d{3}|[A-Z]{3}\d{4}-\d{3}", ref or "")
    if not m:
        return None
    name = m.group(0)
    archive = os.path.join(
        ROOT, "assets/diversion-archive/2026-nye/kmb-notices")
    for candidate in (name, re.sub(r"^([A-Z]{3}\d{4})-(\d{3})$", r"\1---\2", name)):
        if os.path.exists(os.path.join(archive, candidate + ".pdf")):
            return candidate
    return name


def test_special_preservation_and_links():
    special = load("assets/special-routes.json")["routes"]
    diversion = load("assets/diversion-routes.json")["routes"]
    check(len(special) == 15, f"special routes {len(special)} != 15")
    check(sum(len(r["directions"]) for r in special) == 17,
          "special directions changed")
    check(len(diversion) == 134, f"diversion routes {len(diversion)} != 134")
    check(sum(len(r["directions"]) for r in diversion) == 176,
          "diversion directions changed")
    refs = []
    for route in special + diversion:
        for direction in route["directions"]:
            notice = direction.get("notice") or {}
            check(notice.get("service") and notice.get("fare") is not None,
                  f"missing notice time/fare {route.get('route')}")
            if notice.get("ref"):
                refs.append(notice["ref"])
    for ref in refs:
        name = notice_filename(ref)
        if name:
            path = os.path.join(
                ROOT, "assets/diversion-archive/2026-nye/kmb-notices",
                name + ".pdf")
            check(os.path.exists(path), f"notice link would 404: {ref} -> {name}")
    # Regression: N600/N603 refs use one hyphen, archived files use three.
    check(notice_filename("九巴通告 KBD2701-002") == "KBD2701---002",
          "N600 notice filename regression")
    check(notice_filename("九巴通告 KBD2701-001") == "KBD2701---001",
          "N603 notice filename regression")
    special_js = read("js/special.js")
    check("KBD2701---001" in special_js or "---" in special_js,
          "special.js must normalise archived KBD filenames")


def test_discovery_bay_current_official_variants():
    """TD DB02R sheet dated 2026-11-29: DB02RP/Siena special no longer
    listed; DB02RA is Marina Drive <-> HZMB Port, not a circular via
    Community Hall. Existing 16 records are the current variant set."""
    rows = load("assets/db-routes.json")
    got = [(r["route"], r["dir"], r["long"]) for r in rows]
    expected_routes = {
        "DB01R": 2, "DB01RA": 2, "DB01RP": 2,
        "DB02R": 2, "DB02RA": 2,
        "DB03R": 2, "DB03RP": 2, "DB08R": 2,
    }
    from collections import Counter
    check(Counter(r["route"] for r in rows) == expected_routes,
          f"Discovery Bay variants changed: {got}")
    check(not any(r["route"] == "DB02RP" for r in rows),
          "abolished DB02RP must not be re-added from old data")
    db02 = [r for r in rows if r["route"] == "DB02R"]
    check(all("循環線" in r["long"] for r in db02), "DB02R must be circular")
    check(any("經東涌" in r["long"] for r in db02),
          "DB02R via Tung Chung variant missing")
    for row in db02:
        names = [s["tc"] for s in row["stops"]]
        check("愉景灣道海燕徑 17 號對面" in names, "DB02R Seabird Lane 17")
        check("愉景灣道聖公會偉倫小學對面" in names, "DB02R SKH Wei Lun")
        check(not any("海燕徑第 15 座" in n for n in names),
              "stale DB02R Seabird Lane 15 name")
    db02ra = [r for r in rows if r["route"] == "DB02RA"]
    check(all("遊艇徑" in r["long"] and "港珠澳" in r["long"]
              for r in db02ra), "DB02RA termini changed")
    outbound = next(r for r in db02ra if r["dir"] == "1")
    names = [s["tc"] for s in outbound["stops"]]
    check("海澄湖畔路海澄湖畔一段 20 號外" in names,
          "DB02RA Siena Avenue Block 20")
    check(not any("第 22 座" in n for n in names),
          "stale DB02RA Siena Avenue Block 22")


def test_stop_sign_grid_and_crystal_rules():
    js = read("js/stopsign.js")
    body = re.search(r"function gridForCount\(count\) \{(.+?)\n    \}",
                     js, re.S).group(1)
    rules = [(op, int(a), int(b), int(c)) for op, a, b, c in re.findall(
        r"count (<=|===) (\d+)\) return \[(\d+), (\d+)\]", body)]

    def grid(count):
        for op, limit, cols, rows in rules:
            if (op == "<=" and count <= limit) or (op == "===" and count == limit):
                return cols, rows
        return 6, 5

    expected = {1: (2, 2), 4: (2, 2), 5: (3, 3), 6: (3, 2),
                9: (3, 3), 11: (3, 4), 13: (4, 4), 20: (4, 5),
                24: (4, 6), 30: (6, 5)}
    for count, want in expected.items():
        check(grid(count) == want, f"grid {count}: {grid(count)} != {want}")
    check('fillText("Alighting Only"' in js, "crystal alighting text missing")
    check("Liberation Sans" in js, "crystal English font missing")


def test_route_map_invariants():
    draw = read("js/draw.js")
    check("const NC_H = 2726" in draw, "night-crystal height changed")
    check("width: 954" in draw, "night-crystal width changed")
    api = read("js/api.js")
    check("sessionStorage" in api and "liveRouteSearch" in api,
          "session live search missing")
    check("assets/db-routes.json" in api, "Discovery Bay data not loaded")


def main():
    tests = [v for k, v in sorted(globals().items())
             if k.startswith("test_") and callable(v)]
    for test in tests:
        test()
        print("ok", test.__name__)
    print(f"regression corpus OK ({len(tests)} groups)")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("REGRESSION FAILED:", e, file=sys.stderr)
        raise SystemExit(1)
