#!/usr/bin/env python3
"""Self-built interchange / two-way section fare exporter (clean-room).

Sources (public operator pages/APIs, fetched once daily, throttled):
- KMB interchange: www.kmb.hk/storage/BBI_routeF1.js / BBI_routeB1.js (2 requests)
- KMB two-way section: search.kmb.hk announcement list per route/bound,
  only notices whose title mentions sectional fare; 0.6s apart, 429 = stop.
- Citybus: concessionApi BBI (tc) + app/newfare JSON per route, 0.8s apart,
  429 = stop whole run section, keep previous snapshot (stale).
- NLB: route list from rt.data.gov.hk; interchange notices only from the
  manually maintained tools/nlb-notices.txt (no auto-discovery).
Output: assets/fares/{kmb,ctb,joint,nlb}/<route>.json + assets/fares/index.json
Empty arrays mean "no record found in source", never "no concession".
"""
import json, os, re, sys, threading, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "fares")
UA = "RouteMapGenerator-Fares/1.0 (+https://lyhpandaking.github.io/RouteMapGenerator/)"
NOW = datetime.now(timezone.utc).isoformat(timespec="seconds")
STOP = {"flag": False}
# Global request rate cap (2/s) with a few parallel workers: sequential
# fetching of KMB notices + Citybus fares exceeded the 4h job timeout.
_RATE_LOCK = threading.Lock()
_RATE_NEXT = [0.0]
def _rate_wait():
    with _RATE_LOCK:
        now = time.monotonic()
        start = max(now, _RATE_NEXT[0])
        _RATE_NEXT[0] = start + 0.5
    delay = start - now
    if delay > 0:
        time.sleep(delay)

def fetch(url, timeout=60, attempts=8):
    if STOP["flag"]:
        raise RuntimeError("stopped after 429")
    import subprocess, tempfile
    fd, path = tempfile.mkstemp()
    os.close(fd); os.unlink(path)
    try:
        for attempt in range(attempts):
            _rate_wait()
            r = subprocess.run(["curl", "-sS", "-L", "-C", "-", "--max-time", str(timeout),
                                "-A", UA, "-o", path, "-w", "%{http_code}", url],
                               capture_output=True)
            code = r.stdout.decode().strip()
            if code == "429":
                STOP["flag"] = True
                print("HTTP 429, stopping all further requests:", url, file=sys.stderr)
                raise RuntimeError("429")
            if r.returncode == 0 and code.startswith("2"):
                return open(path, "rb").read()
            if code.startswith("4") and code != "416":
                raise RuntimeError(f"fetch failed {code}")
            time.sleep(2)
        raise RuntimeError("fetch incomplete after retries: " + url)
    finally:
        if os.path.exists(path): os.unlink(path)

def fetch_json(url):
    return json.loads(fetch(url).decode("utf-8", "replace"))

def safe(route):
    return re.sub(r"[^A-Za-z0-9_-]", "_", str(route))

def write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))

def old_file(op, route):
    p = os.path.join(OUT, op, safe(route) + ".json")
    if os.path.exists(p):
        try:
            return json.load(open(p, encoding="utf-8"))
        except Exception:
            return None
    return None

VALIDITY = {"^": 30, "#": 60, "*": 90, "@": 120, "": 150}

def kmb_interchanges():
    """Returns {route: [records]} from the two full BBI files."""
    out = {}
    for bound, name in ((1, "F1"), (2, "B1")):
        data = fetch_json(f"https://www.kmb.hk/storage/BBI_route{name}.js")
        for route, entry in data.items():
            dests = [b.get("dest", "") for b in entry.get("bus_arr", [])]
            for rec in entry.get("Records", []):
                remarks = [rec.get(k, "").strip() for k in
                           ("spec_remark_chi", "detail") if rec.get(k, "").strip() not in ("", "--")]
                out.setdefault(route, []).append({
                    "operator": "kmb", "bound": bound,
                    "firstDest": dests[0] if dests else "",
                    "secondRoute": rec.get("sec_routeno", ""),
                    "secondDest": rec.get("sec_dest", ""),
                    "interchangeStop": rec.get("xchange", ""),
                    "timeLimitMinutes": VALIDITY.get((rec.get("validity") or "").strip()),
                    "discountText": rec.get("discount_max", ""),
                    "remarks": remarks,
                })
        time.sleep(1)
    return out

class TextGrab(HTMLParser):
    def __init__(self):
        super().__init__(); self.parts = []
    def handle_data(self, d):
        d = d.strip()
        if d: self.parts.append(d)
    def handle_endtag(self, tag):
        if tag in ("td", "th", "tr", "li", "p", "div"):
            self.parts.append("\n")

def kmb_section_notices(routes):
    """Per route/bound announcement scan; returns {route: [notices]}."""
    out, seen_docs, failed = {}, {}, set()
    lock = threading.Lock()
    stats = {"ok": 0, "fail": 0, "abort": False}
    def scan(route):
        if stats["abort"]:
            failed.add(route); return
        for bound in (1, 2):
            if STOP["flag"]:
                break
            url = ("https://search.kmb.hk/KMBWebSite/Function/FunctionRequest.ashx"
                   f"?action=getAnnounce&route={route}&bound={bound}")
            try:
                raw = fetch(url, timeout=10, attempts=1).decode("utf-8", "replace")
                with lock: stats["ok"] += 1
            except Exception as e:
                print("notice list fail", route, bound, e, file=sys.stderr)
                failed.add(route)
                with lock:
                    stats["fail"] += 1
                    # Circuit breaker: endpoint unreachable from the
                    # runner must not burn hours; previous section
                    # fares are preserved and the run fails visibly.
                    if stats["fail"] >= 60 and stats["ok"] == 0:
                        stats["abort"] = True
                    elif (stats["ok"] + stats["fail"] >= 200
                          and stats["fail"] > (stats["ok"] + stats["fail"]) * 0.8):
                        stats["abort"] = True
                continue
            try:
                notices = json.loads(raw).get("data", [])
            except Exception:
                notices = []
            for notice in notices:
                title = " ".join(str(notice.get(k, "")) for k in
                                 ("kpi_title_chi", "kpi_title", "kpi_referenceno"))
                if not re.search(r"分段收費|section\s*fare|SECTIONFARE", title, re.I):
                    continue
                fname = str(notice.get("kpi_noticeimageurl", "")).strip()
                if not re.fullmatch(r"[\w.\-]+", fname):
                    continue
                if fname not in seen_docs:
                    doc_url = f"https://search.kmb.hk/kmbwebsite/AnnouncementPicture.ashx?url={fname}"
                    try:
                        body = fetch(doc_url, timeout=20, attempts=2)
                    except Exception as e:
                        print("notice doc fail", fname, e, file=sys.stderr); failed.add(route); continue
                    if body[:4] == b"%PDF":
                        seen_docs[fname] = ("", doc_url)
                    else:
                        g = TextGrab(); g.feed(body.decode("utf-8", "replace"))
                        seen_docs[fname] = (" ".join(g.parts), doc_url)
                text, doc_url = seen_docs[fname]
                if text and not re.search(r"落車.{0,30}(重新確認|再次|再拍|確認)|re-?validate|tap again|confirm.*alight", text, re.I):
                    continue
                fares = sorted(set(re.findall(r"\$\s?(\d+\.\d)", text))) if text else []
                readers = []
                if text:
                    mm = re.search(r"拍卡機位置\s*(.{0,1200}?)(?:\$\s?\d|乘客須|Passengers)", text, re.S)
                    if mm:
                        readers = [x.strip() for x in re.split(r"[\n、，,；;]", mm.group(1))
                                   if 2 < len(x.strip()) < 60 and "分段收費" not in x][:20]
                record = {
                    "operator": "kmb", "bound": bound, "kind": "twoWaySectionFare",
                    "fareText": ("$" + "/$".join(fares)) if fares else "",
                    "from": None, "to": None,
                    "readerLocations": readers, "sourceUrl": doc_url,
                }
                if record not in out.setdefault(route, []):
                    out[route].append(record)
    with ThreadPoolExecutor(max_workers=6) as ex:
        list(ex.map(scan, routes))
    return out, failed

def citybus(routes):
    inter, section = {}, {}
    bbi_failed, fare_failed = set(), set()
    def one(route):
            if STOP["flag"]:
                return
            try:
                data = fetch_json(f"https://www.citybus.com.hk/concessionApi/public/bbi/api/v1/route/tc/{route}")
                groups = data.values() if isinstance(data, dict) else data
                for g in groups:
                    if not isinstance(g, dict):
                        continue
                    for r in g.get("ir", []):
                        inter.setdefault(route, []).append({
                            "operator": "ctb",
                            "firstDest": g.get("direction", ""),
                            "secondRoute": (r.get("route") or "").strip(),
                            "secondDest": r.get("direction", ""),
                            "interchangeStop": r.get("stopName", ""),
                            "timeLimitMinutes": int(r["timeLimit"]) if str(r.get("timeLimit", "")).isdigit() else None,
                            "discountText": ("減 $" + str(r["discountAmount"]["adult"]))
                                if (r.get("discountAmount") or {}).get("adult") else r.get("discount", ""),
                            "remarks": [r["remark"]] if r.get("remark") else [],
                        })
            except Exception as e:
                print("ctb bbi fail", route, e, file=sys.stderr)
                bbi_failed.add(route)
            if STOP["flag"]:
                return
            try:
                data = fetch_json(f"https://www.citybus.com.hk/app/newfare/data/{route}.json")
                rows = data if isinstance(data, list) else data.get(route, data.get("data", []))
                for r in rows if isinstance(rows, list) else []:
                    if str(r.get("two_way", "")).lower() == "true":
                        section.setdefault(route, []).append({
                            "operator": "ctb", "kind": "twoWaySectionFare", "fareText": "$" + str(r.get("fare", "")), "desc": r.get("route_desc_zh", ""), "from": None, "to": None})
            except Exception as e:
                if "404" in str(e):
                    pass  # no fare file for this route; not a failure
                else:
                    print("ctb fare fail", route, e, file=sys.stderr)
                    fare_failed.add(route)
    with ThreadPoolExecutor(max_workers=6) as ex:
        list(ex.map(one, routes))
    return inter, section, bbi_failed, fare_failed

def main():
    only = os.environ.get("FARES_ONLY", "")  # comma list for testing, e.g. kmb:58X,ctb:1
    operators = {x.strip() for x in os.environ.get("FARES_OPERATORS", "kmb").split(",") if x.strip()}
    index = {"retrievedAt": NOW, "operators": sorted(operators)}
    kmb_routes, ctb_routes = [], []
    if "kmb" in operators:
        try:
            data = fetch_json("https://data.etabus.gov.hk/v1/transport/kmb/route/")
            kmb_routes = sorted({r["route"] for r in data.get("data", [])})
        except Exception as e:
            print("kmb route list fail", e, file=sys.stderr)
    if "ctb" in operators:
        try:
            data = fetch_json("https://rt.data.gov.hk/v2/transport/citybus/route/CTB")
            ctb_routes = sorted({r["route"] for r in data.get("data", [])})
        except Exception as e:
            print("ctb route list fail", e, file=sys.stderr)
    if only:
        want = {}
        for item in only.split(","):
            op, rt = item.split(":"); want.setdefault(op, []).append(rt)
        kmb_routes = want.get("kmb", []); ctb_routes = want.get("ctb", [])

    kmb_inter, kmb_bbi_ok = {}, False
    try:
        if "kmb" in operators and (not only or kmb_routes):
            kmb_inter = kmb_interchanges(); kmb_bbi_ok = bool(kmb_inter)
    except Exception as e:
        print("kmb BBI fail, keeping stale", e, file=sys.stderr)
    kmb_section, kmb_section_failed = kmb_section_notices(kmb_routes) if kmb_routes else ({}, set())
    # A scan that never ran (no successes, no records) must not be
    # treated as complete: that would wipe previous section fares.
    kmb_section_complete = (bool(kmb_routes) and not STOP["flag"]
                            and not kmb_section_failed and bool(kmb_section))

    written = {"kmb": 0, "ctb": 0, "joint": 0, "nlb": 0}
    stale = []
    all_kmb = sorted(set(kmb_routes) | set(kmb_inter))
    for route in all_kmb:
        if only and route not in kmb_routes:
            continue
        prev = old_file("kmb", route)
        interchanges = kmb_inter.get(route, [])
        section_fares = kmb_section.get(route, [])
        if prev and not kmb_bbi_ok:
            interchanges = prev.get("interchanges", [])
        if prev and not section_fares and (route in kmb_section_failed
                                           or not kmb_section_complete):
            section_fares = prev.get("sectionFares", [])
        obj = {"route": route, "operator": "kmb", "retrievedAt": NOW,
               "interchanges": interchanges,
               "sectionFares": section_fares,
               "source": "九巴官網轉乘資料及路線通告（本網站每日整理）"}
        if not obj["interchanges"] and not obj["sectionFares"]:
            if prev and (prev.get("interchanges") or prev.get("sectionFares")):
                prev["stale"] = {"attemptedAt": NOW}
                write_json(os.path.join(OUT, "kmb", safe(route) + ".json"), prev)
                stale.append("kmb/" + route); continue
        write_json(os.path.join(OUT, "kmb", safe(route) + ".json"), obj)
        written["kmb"] += 1

    if ctb_routes:
        ctb_inter, ctb_section, ctb_bbi_failed, ctb_fare_failed = citybus(ctb_routes)
    else:
        ctb_inter, ctb_section, ctb_bbi_failed, ctb_fare_failed = {}, {}, set(), set()
    ctb_massive_failure = bool(ctb_routes) and len(
        ctb_bbi_failed | ctb_fare_failed) > len(ctb_routes) // 10
    if ctb_massive_failure:
        print("ctb massive failure; keeping previous ctb/joint files",
              file=sys.stderr)
    for route in ([] if ctb_massive_failure else ctb_routes):
        prev = old_file("ctb", route)
        interchanges = ctb_inter.get(route, [])
        section_fares = ctb_section.get(route, [])
        # A failed source must not erase the previous component.
        if prev and route in ctb_bbi_failed:
            interchanges = prev.get("interchanges", [])
        if prev and route in ctb_fare_failed:
            section_fares = prev.get("sectionFares", [])
        obj = {"route": route, "operator": "ctb", "retrievedAt": NOW,
               "interchanges": interchanges,
               "sectionFares": section_fares,
               "source": "城巴官網轉乘及車費資料（本網站每日整理）"}
        if route in ctb_bbi_failed or route in ctb_fare_failed:
            obj["stale"] = {"attemptedAt": NOW}
            stale.append("ctb/" + route)
        if not obj["interchanges"] and not obj["sectionFares"]:
            if prev and (prev.get("interchanges") or prev.get("sectionFares")):
                prev["stale"] = {"attemptedAt": NOW}
                write_json(os.path.join(OUT, "ctb", safe(route) + ".json"), prev)
                stale.append("ctb/" + route); continue
        write_json(os.path.join(OUT, "ctb", safe(route) + ".json"), obj)
        written["ctb"] += 1
        if "kmb" in operators and (route in kmb_inter or route in all_kmb):
            joint = {"route": route, "operator": "joint", "retrievedAt": NOW,
                     "reports": [
                         {"operator": "kmb", "interchanges": kmb_inter.get(route, []),
                          "sectionFares": kmb_section.get(route, [])},
                         {"operator": "ctb", "interchanges": interchanges,
                          "sectionFares": section_fares}],
                     "source": "九巴及城巴各自公布（本網站每日整理，資格以各公司報告為準）"}
            write_json(os.path.join(OUT, "joint", safe(route) + ".json"), joint)
            written["joint"] += 1

    # NLB: manual notice ids only
    notices_file = os.path.join(ROOT, "tools", "nlb-notices.txt")
    nlb_ids = []
    if os.path.exists(notices_file):
        nlb_ids = [l.strip() for l in open(notices_file, encoding="utf-8")
                   if l.strip() and not l.startswith("#")]
    index["nlbManualNotices"] = nlb_ids
    index["kmbBbiOk"] = kmb_bbi_ok
    index["kmbSectionFailedRoutes"] = sorted(kmb_section_failed)
    index["written"] = written
    index["stale"] = stale
    index["ctbBbiFailedRoutes"] = sorted(ctb_bbi_failed)
    index["ctbFareFailedRoutes"] = sorted(ctb_fare_failed)
    index["stoppedAfter429"] = STOP["flag"]
    write_json(os.path.join(OUT, "index.json"), index)
    print(json.dumps(index, ensure_ascii=False))
    # Visible failure (old components kept above): route list missing,
    # 429, or a large share of Citybus routes failed either source.
    failures = []
    if "kmb" in operators and not only and len(kmb_routes) < 500:
        failures.append("kmb route list")
    if "ctb" in operators and not only and len(ctb_routes) < 300:
        failures.append("ctb route list")
    if STOP["flag"]:
        failures.append("429")
    if kmb_routes and not kmb_section:
        failures.append("kmb section scan produced no records")
    if kmb_routes and len(kmb_section_failed) > len(kmb_routes) // 10:
        failures.append("kmb section failures >10%")
    if ctb_routes and len(ctb_bbi_failed | ctb_fare_failed) > len(ctb_routes) // 10:
        failures.append("ctb failures >10%")
    if failures:
        print("fares snapshot incomplete: " + ", ".join(failures), file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()
