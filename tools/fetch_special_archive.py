#!/usr/bin/env python3
"""Observe-only special-route archive capture.

Every run compares KMB/CTB/NLB route lists with the previous state and
checks the government press-release RSS for transport-event keywords.
New/changed routes and press-mentioned routes are captured immediately
into assets/special-archive/pending/ for human confirmation; nothing is
added to the site's confirmed special-route index automatically, and
disappeared routes are only marked lastSeen -- never deleted, because
disappearance is exactly why they must be preserved.
HTTP 429 stops the run and keeps the previous state untouched.
"""
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

ROOT = os.path.join(os.path.dirname(__file__), "..")
ARCHIVE = os.path.join(ROOT, "assets", "special-archive")
STATE = os.path.join(ARCHIVE, "state.json")
PENDING = os.path.join(ARCHIVE, "pending")
UA = "Waypost special-route archive (observe-only, throttled)"
NOW = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
KEYWORDS = ("特別巴士", "散場", "特別交通", "特別運輸", "公共運輸服務調整")
ROUTE_RE = re.compile(r"第\s*([A-Z]{0,2}\d{1,3}[A-Z]{0,2})\s*號線|(?<![A-Z0-9])((?:SP|NB)\d{1,3}[A-Z]?)(?![A-Z0-9])")


def fetch(url, binary=False):
    last = None
    for attempt in range(3):
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
                return raw if binary else json.loads(raw.decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 429:
                print(f"::error::HTTP 429 from {url}; stopping, state kept")
                sys.exit(2)
            if e.code in (404, 422):
                return None
            last = e
            if e.code < 500 and e.code != 403:
                raise
        except Exception as e:
            last = e
        time.sleep(5 * (attempt + 1))
    raise last


def route_lists():
    out = {}
    kmb = fetch("https://data.etabus.gov.hk/v1/transport/kmb/route/").get("data") or []
    for r in kmb:
        key = f"KMB|{r['route']}|{r['bound']}|{r['service_type']}"
        out[key] = {"company": "KMB", "route": str(r["route"]),
                    "bound": r["bound"], "serviceType": str(r["service_type"]),
                    "orig_tc": r.get("orig_tc", ""), "orig_en": r.get("orig_en", ""),
                    "dest_tc": r.get("dest_tc", ""), "dest_en": r.get("dest_en", "")}
    time.sleep(1)
    ctb = fetch("https://rt.data.gov.hk/v2/transport/citybus/route/CTB").get("data") or []
    for r in ctb:
        key = f"CTB|{r['route']}"
        out[key] = {"company": "CTB", "route": str(r["route"]),
                    "orig_tc": r.get("orig_tc", ""), "orig_en": r.get("orig_en", ""),
                    "dest_tc": r.get("dest_tc", ""), "dest_en": r.get("dest_en", "")}
    time.sleep(1)
    nlb = fetch("https://rt.data.gov.hk/v2/transport/nlb/route.php?action=list").get("routes") or []
    for r in nlb:
        key = f"NLB|{r['routeId']}|{r.get('routeNo', '')}"
        out[key] = {"company": "NLB", "route": str(r.get("routeNo", "")),
                    "routeId": str(r["routeId"]),
                    "name_tc": r.get("routeName_c", ""), "name_en": r.get("routeName_e", ""),
                    "overnightRoute": bool(r.get("overnightRoute")),
                    "specialRoute": bool(r.get("specialRoute"))}
    if len(out) < 1500:
        raise RuntimeError(f"route lists suspiciously small: {len(out)}")
    return out


def press_hits(seen_urls):
    try:
        raw = fetch("https://www.info.gov.hk/gia/rss/general_zh.xml", binary=True)
        root = ET.fromstring(raw)
    except Exception as e:
        print(f"press RSS unavailable ({e}); API diff continues")
        return []
    hits = []
    for item in root.iter("item"):
        title = item.findtext("title") or ""
        link = item.findtext("link") or ""
        desc = re.sub(r"<[^>]+>", " ", item.findtext("description") or "")
        text = title + " " + desc
        if link in seen_urls or not any(k in text for k in KEYWORDS):
            continue
        routes = {a or b for a, b in ROUTE_RE.findall(text.upper())}
        for seg in re.findall(r"特別巴士路線[^。]{0,300}", text.upper()):
            routes.update(re.findall(r"(?<![A-Z0-9])([A-Z]{0,2}\d{1,3}[A-Z]{0,2})(?![A-Z0-9])", seg))
        routes = sorted(routes)
        if routes:
            hits.append({"title": title.strip(), "url": link,
                         "routes": routes, "seenAt": NOW})
    return hits


def capture(entry):
    """Capture stop sequence for one candidate; failures keep raw entry."""
    company, route = entry["company"], entry["route"]
    directions = []
    try:
        if company == "KMB":
            bound = "outbound" if entry["bound"] == "O" else "inbound"
            rows = fetch("https://data.etabus.gov.hk/v1/transport/kmb/route-stop/"
                         f"{urllib.parse.quote(route)}/{bound}/{entry['serviceType']}").get("data") or []
            stops = fetch("https://data.etabus.gov.hk/v1/transport/kmb/stop").get("data") or []
            smap = {s["stop"]: s for s in stops}
            directions.append({"bound": entry["bound"], "stops": [
                [r["stop"], smap.get(r["stop"], {}).get("name_tc", ""),
                 smap.get(r["stop"], {}).get("name_en", ""),
                 smap.get(r["stop"], {}).get("lat", ""),
                 smap.get(r["stop"], {}).get("long", "")]
                for r in sorted(rows, key=lambda x: int(x.get("seq") or 0))]})
        elif company == "CTB":
            for bound, name in (("O", "outbound"), ("I", "inbound")):
                rows = fetch("https://rt.data.gov.hk/v2/transport/citybus/route-stop/CTB/"
                             f"{urllib.parse.quote(route)}/{name}")
                rows = (rows or {}).get("data") or []
                stops = []
                for r in sorted(rows, key=lambda x: int(x.get("seq") or 0)):
                    d = fetch(f"https://rt.data.gov.hk/v2/transport/citybus/stop/{r['stop']}")
                    d = (d or {}).get("data") or {}
                    stops.append([r["stop"], d.get("name_tc", ""), d.get("name_en", ""),
                                  d.get("lat", ""), d.get("long", "")])
                    time.sleep(0.3)
                if stops:
                    directions.append({"bound": bound, "stops": stops})
        elif company == "NLB":
            data = fetch("https://rt.data.gov.hk/v2/transport/nlb/stop.php"
                         f"?action=list&routeId={entry['routeId']}")
            stops = [[str(s.get("stopId", "")), s.get("stopName_c", ""),
                      s.get("stopName_e", ""), s.get("latitude", ""),
                      s.get("longitude", "")] for s in (data or {}).get("stops") or []]
            if stops:
                directions.append({"bound": "O", "stops": stops})
    except SystemExit:
        raise
    except Exception as e:
        entry = dict(entry, captureError=str(e)[:200])
    return dict(entry, directions=directions, capturedAt=NOW, status="pending")


def score(key, entry, press_routes):
    s, why = 0, []
    if entry["route"] in press_routes:
        s += 50; why.append("press-release mention")
    if entry.get("specialRoute"):
        s += 40; why.append("NLB specialRoute flag")
    if re.match(r"^(SP|NB|R\d|.*[RS]$)", entry["route"]):
        s += 15; why.append("special-looking route number")
    if entry["company"] == "KMB" and entry.get("serviceType") not in (None, "1"):
        s += 10; why.append("service_type>1")
    return s, why


def main():
    os.makedirs(PENDING, exist_ok=True)
    state = {"routes": {}, "pressSeen": [], "candidates": {}}
    if os.path.exists(STATE):
        state = json.load(open(STATE, encoding="utf-8"))
    current = route_lists()
    hits = press_hits(set(state.get("pressSeen", [])))
    press_routes = {r for h in hits for r in h["routes"]}
    old = state.get("routes", {})
    baseline = not old
    changed = bool(hits)
    new_candidates = []
    for key, entry in current.items():
        prev = old.get(key)
        if prev is None:
            old[key] = dict(entry, firstSeen=NOW, lastSeen=NOW)
            changed = True
            if not baseline:
                new_candidates.append((key, entry, "new route"))
        else:
            if any(prev.get(f) != entry.get(f) for f in entry):
                prev.update(entry); changed = True
                if not baseline:
                    new_candidates.append((key, entry, "termini changed"))
            if prev.get("disappearedAt"):
                prev.pop("disappearedAt", None); changed = True
    for key, prev in old.items():
        if key not in current and not prev.get("disappearedAt"):
            prev["disappearedAt"] = NOW; changed = True
            print(f"disappeared (kept, never deleted): {key}")
    # Press-mentioned routes already in lists: capture current sequence too,
    # because event routes may sit in the API permanently (SP/R series).
    if not baseline:
        for key, entry in current.items():
            if entry["route"] in press_routes and key not in state.get("candidates", {}):
                if all(k != key for k, _, _ in new_candidates):
                    new_candidates.append((key, entry, "press mention"))
    for key, entry, reason in new_candidates:
        if key in state.setdefault("candidates", {}):
            continue
        cap = capture(entry)
        cap["reason"] = reason
        cap["score"], cap["scoreWhy"] = score(key, entry, press_routes)
        cap["press"] = [h for h in hits if entry["route"] in h["routes"]]
        name = hashlib.sha1(key.encode()).hexdigest()[:12] + ".json"
        with open(os.path.join(PENDING, name), "w", encoding="utf-8") as f:
            json.dump(cap, f, ensure_ascii=False, indent=1)
        state["candidates"][key] = {"file": name, "firstSeen": NOW,
                                    "reason": reason, "score": cap["score"]}
        print(f"candidate captured: {key} ({reason}, score {cap['score']})")
        changed = True
    state["pressSeen"] = (state.get("pressSeen", []) +
                          [h["url"] for h in hits])[-500:]
    state["routes"] = old
    if baseline:
        state["baselineAt"] = NOW
    if changed:
        # lastSeen churn alone must not commit every 3 hours: only write
        # state when something material changed (handled above).
        with open(STATE, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False, separators=(",", ":"))
        print(f"state updated: {len(current)} routes, {len(hits)} press hits, "
              f"{len(new_candidates)} candidates")
    else:
        print(f"no material change: {len(current)} routes checked")
    # Machine-readable summary for the workflow issue step.
    with open(os.environ.get("SPECIAL_ARCHIVE_SUMMARY", "/tmp/special-archive-last-run.json"), "w", encoding="utf-8") as f:
        json.dump({"at": NOW, "candidates": [k for k, _, _ in new_candidates],
                   "pressHits": hits}, f, ensure_ascii=False)


if __name__ == "__main__":
    main()
