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
UA = "Waypost-Fares/1.0 (+https://he8072.github.io/waypost/)"
RATE_INTERVAL = float(os.environ.get("FARES_RATE_INTERVAL", "0.5"))
WORKERS = int(os.environ.get("FARES_WORKERS", "2"))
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
        _RATE_NEXT[0] = start + RATE_INTERVAL
    delay = start - now
    if delay > 0:
        time.sleep(delay)

def fetch(url, timeout=60, attempts=2):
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

def fetch_json(url, attempts=1):
    return json.loads(fetch(url, attempts=attempts).decode("utf-8", "replace"))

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
        data = fetch_json(f"https://www.kmb.hk/storage/BBI_route{name}.js", attempts=3)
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
            url = ("http://search.kmb.hk/KMBWebSite/Function/FunctionRequest.ashx"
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
                    if stats["fail"] >= 20 and stats["ok"] == 0:
                        stats["abort"] = True
                    elif (stats["ok"] + stats["fail"] >= 60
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
                    doc_url = f"http://search.kmb.hk/kmbwebsite/AnnouncementPicture.ashx?url={fname}"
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
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        list(ex.map(scan, routes))
    return out, failed

class _SkipBbi(Exception): pass

def citybus(routes, bbi=True):
    inter, section = {}, {}
    bbi_failed, fare_failed = set(), set()
    stats = {"ok": 0, "fail": 0, "abort": False}
    def note(ok):
        stats["ok" if ok else "fail"] += 1
        if stats["fail"] >= 20 and stats["ok"] == 0:
            stats["abort"] = True
        elif stats["ok"] + stats["fail"] >= 40 and stats["fail"] > (stats["ok"] + stats["fail"]) * 0.8:
            stats["abort"] = True
    def one(route):
            if STOP["flag"] or stats["abort"]:
                bbi_failed.add(route); fare_failed.add(route); return
            try:
                if not bbi:
                    raise _SkipBbi()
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
            except _SkipBbi:
                pass
            except Exception as e:
                print("ctb bbi fail", route, e, file=sys.stderr)
                bbi_failed.add(route); note(False)
            else:
                note(True)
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
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        list(ex.map(one, routes))
    return inter, section, bbi_failed, fare_failed

def main():
    only = os.environ.get("FARES_ONLY", "")  # comma list for testing, e.g. kmb:58X,ctb:1
    operators = {x.strip() for x in os.environ.get("FARES_OPERATORS", "kmb").split(",") if x.strip()}
    index = {"retrievedAt": NOW, "operators": sorted(operators)}
    kmb_routes, ctb_routes = [], []
    if "kmb" in operators:
        try:
            data = fetch_json("https://data.etabus.gov.hk/v1/transport/kmb/route/", attempts=3)
            kmb_routes = sorted({r["route"] for r in data.get("data", [])})
        except Exception as e:
            print("kmb route list fail", e, file=sys.stderr)
    if "ctb" in operators:
        try:
            data = fetch_json("https://rt.data.gov.hk/v2/transport/citybus/route/CTB", attempts=3)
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


# --- Matrix sharding modes (plan / shard / merge) ---
# Aggregate rate stays ~2 req/s (max-parallel 5 x 0.4/s per shard);
# sharding only spreads requests across runner IPs, each source is
# still fetched once per day. 429 in any shard cancels the run.
import glob, hashlib
SHARDS = int(os.environ.get("FARES_SHARDS", "20"))

def route_lists():
    kmb = sorted({r["route"] for r in fetch_json(
        "https://data.etabus.gov.hk/v1/transport/kmb/route/", attempts=3).get("data", [])})
    ctb = sorted({r["route"] for r in fetch_json(
        "https://rt.data.gov.hk/v2/transport/citybus/route/CTB", attempts=3).get("data", [])})
    return kmb, ctb

def mode_plan():
    outdir = os.environ.get("FARES_OUTDIR", "fares-plan")
    os.makedirs(outdir, exist_ok=True)
    # Daily-once guard: skip if today (HKT) already published complete.
    idx_path = os.path.join(OUT, "index.json")
    if os.environ.get("FARES_FORCE") != "1" and os.path.exists(idx_path):
        try:
            idx = json.load(open(idx_path, encoding="utf-8"))
            from datetime import timedelta
            hkt = datetime.now(timezone.utc) + timedelta(hours=8)
            got = idx.get("retrievedAt", "")
            if idx.get("complete") and got[:10] == (hkt - timedelta(hours=8)).date().isoformat():
                print("already published today, skipping"); 
                write_json(os.path.join(outdir, "plan.json"), {"skip": True}); return
        except Exception:
            pass
    kmb_routes, ctb_routes = route_lists()
    if len(kmb_routes) < 500 or len(ctb_routes) < 300:
        print("route list too small", len(kmb_routes), len(ctb_routes), file=sys.stderr); sys.exit(1)
    kmb_inter = kmb_interchanges()
    if not kmb_inter:
        print("kmb BBI empty", file=sys.stderr); sys.exit(1)
    try:
        packages = [str(x["packageId"]) for x in fetch_json(
            "https://www.citybus.com.hk/concessionApi/public/bbi/api/v1/scheme/tc")]
    except Exception as e:
        print("ctb scheme list fail, shards fall back to per-route BBI", e, file=sys.stderr)
        packages = []
    shards = [{"kmb": [], "ctb": [], "packages": []} for _ in range(SHARDS)]
    for i, pkg in enumerate(packages): shards[i % SHARDS]["packages"].append(pkg)
    for i, r in enumerate(kmb_routes): shards[i % SHARDS]["kmb"].append(r)
    for i, r in enumerate(ctb_routes): shards[i % SHARDS]["ctb"].append(r)
    plan = {"schema": 1, "retrievedAt": NOW, "shards": shards,
            "kmbRoutes": kmb_routes, "ctbRoutes": ctb_routes, "ctbPackages": packages}
    plan["hash"] = hashlib.sha256(json.dumps(shards, sort_keys=True).encode()).hexdigest()[:16]
    write_json(os.path.join(outdir, "plan.json"), plan)
    write_json(os.path.join(outdir, "kmb-bbi.json"), kmb_inter)
    print("plan", len(kmb_routes), len(ctb_routes), "shards", SHARDS, plan["hash"])

def mode_shard():
    sid = int(os.environ["FARES_SHARD_ID"])
    plan = json.load(open(os.path.join(os.environ.get("FARES_PLANDIR", "fares-plan"), "plan.json"), encoding="utf-8"))
    if plan.get("skip"):
        print("skip"); return
    mine = plan["shards"][sid]
    time.sleep((sid * 7) % 60)  # deterministic jitter
    section, sec_failed = kmb_section_notices(mine["kmb"]) if mine["kmb"] else ({}, set())
    scheme_records, pkg_failed = [], []
    for pkg in mine.get("packages", []):
        if STOP["flag"]: break
        try:
            scheme_records += fetch_json(
                f"https://www.citybus.com.hk/concessionApi/public/bbi/api/v1/scheme/tc/{pkg}")
        except Exception as e:
            print("ctb scheme fail", pkg, e, file=sys.stderr); pkg_failed.append(pkg)
    inter, ctb_section, bbi_failed, fare_failed = citybus(mine["ctb"], bbi=not plan.get("ctbPackages")) if mine["ctb"] else ({}, {}, set(), set())
    outdir = os.environ.get("FARES_OUTDIR", f"fares-shard-{sid}")
    os.makedirs(outdir, exist_ok=True)
    write_json(os.path.join(outdir, "shard.json"), {
        "schema": 1, "shard": sid, "planHash": plan["hash"], "retrievedAt": NOW,
        "kmbSection": section, "kmbSectionFailed": sorted(sec_failed),
        "ctbInter": inter, "ctbSection": ctb_section,
        "ctbBbiFailed": sorted(bbi_failed), "ctbFareFailed": sorted(fare_failed),
        "schemeRecords": scheme_records, "schemeFailedPackages": pkg_failed,
        "stoppedAfter429": STOP["flag"]})
    print("shard", sid, "kmbSec", len(section), "secFail", len(sec_failed),
          "ctbInter", len(inter), "bbiFail", len(bbi_failed), "fareFail", len(fare_failed))
    if STOP["flag"]:
        sys.exit(3)

def mode_merge():
    plandir = os.environ.get("FARES_PLANDIR", "fares-plan")
    plan = json.load(open(os.path.join(plandir, "plan.json"), encoding="utf-8"))
    if plan.get("skip"):
        print("skip"); return
    kmb_inter = json.load(open(os.path.join(plandir, "kmb-bbi.json"), encoding="utf-8"))
    shards = []
    for path in sorted(glob.glob(os.path.join(os.environ.get("FARES_SHARDDIR", "fares-shards"), "**", "shard.json"), recursive=True)):
        shards.append(json.load(open(path, encoding="utf-8")))
    shards = [s for s in shards if s.get("planHash") == plan["hash"]]
    if any(s.get("stoppedAfter429") for s in shards):
        print("429 in shard, not publishing", file=sys.stderr); sys.exit(1)
    if len(shards) < SHARDS - 2:
        print(f"missing shards {len(shards)}/{SHARDS}, not publishing", file=sys.stderr); sys.exit(1)
    kmb_section, sec_failed = {}, set()
    ctb_inter, ctb_section, bbi_failed, fare_failed = {}, {}, set(), set()
    for s in shards:
        kmb_section.update(s["kmbSection"]); sec_failed.update(s["kmbSectionFailed"])
        ctb_inter.update(s["ctbInter"]); ctb_section.update(s["ctbSection"])
        for r in s.get("schemeRecords", []):
            route = (r.get("firstRoute") or "").strip()
            if not route: continue
            amt = (r.get("discountAmount") or {}).get("adult")
            total = (r.get("totalFare") or {}).get("adult")
            rec = {"operator": "ctb", "firstDest": r.get("firstDirection", ""),
                   "secondRoute": (r.get("secondRoute") or "").strip(),
                   "secondDest": r.get("secondDirection", ""),
                   "interchangeStop": r.get("stopName", ""),
                   "timeLimitMinutes": int(r["timeLimit"]) if str(r.get("timeLimit", "")).isdigit() else None,
                   "discountText": ("減 $" + str(amt)) if amt else (("兩程合共 $" + str(total)) if total else r.get("discount", "")),
                   "remarks": [r["remark"]] if r.get("remark") else []}
            if rec not in ctb_inter.setdefault(route, []):
                ctb_inter[route].append(rec)
        bbi_failed.update(s["ctbBbiFailed"]); fare_failed.update(s["ctbFareFailed"])
    kmb_routes, ctb_routes = plan["kmbRoutes"], plan["ctbRoutes"]
    # Hard gates: per-source success >=90%, record totals not collapsed.
    def prev_total(op, key):
        total = 0
        for p in glob.glob(os.path.join(OUT, op, "*.json")):
            try: total += len(json.load(open(p, encoding="utf-8")).get(key, []))
            except Exception: pass
        return total
    gates = []
    if len(sec_failed) > len(kmb_routes) // 10: gates.append("kmb section failures >10%")
    if len(bbi_failed | fare_failed) > len(ctb_routes) // 10: gates.append("ctb failures >10%")
    pkg_failed = sum(len(s.get("schemeFailedPackages", [])) for s in shards)
    if plan.get("ctbPackages") and pkg_failed > len(plan["ctbPackages"]) // 10:
        gates.append(f"ctb scheme packages failed {pkg_failed}/{len(plan['ctbPackages'])}")
    new_ctb = sum(len(v) for v in ctb_inter.values()); old_ctb = prev_total("ctb", "interchanges")
    if old_ctb and new_ctb < old_ctb * 0.7: gates.append(f"ctb interchange total collapsed {old_ctb}->{new_ctb}")
    new_sec = sum(len(v) for v in kmb_section.values()); old_sec = prev_total("kmb", "sectionFares")
    if old_sec and new_sec < old_sec * 0.7: gates.append(f"kmb section total collapsed {old_sec}->{new_sec}")
    if gates:
        print("hard gate failed, keeping previous snapshot: " + "; ".join(gates), file=sys.stderr); sys.exit(1)
    stale, written = [], {"kmb": 0, "ctb": 0, "joint": 0, "nlb": 0}
    for route in sorted(set(kmb_routes) | set(kmb_inter)):
        prev = old_file("kmb", route)
        section_fares = kmb_section.get(route, [])
        if prev and route in sec_failed:
            section_fares = prev.get("sectionFares", [])
        obj = {"route": route, "operator": "kmb", "retrievedAt": NOW,
               "interchanges": kmb_inter.get(route, []), "sectionFares": section_fares,
               "source": "九巴官網轉乘資料及路線通告（本網站每日整理）"}
        if route in sec_failed:
            obj["stale"] = {"attemptedAt": NOW}; stale.append("kmb/" + route)
        if not obj["interchanges"] and not obj["sectionFares"] and prev and (prev.get("interchanges") or prev.get("sectionFares")):
            prev["stale"] = {"attemptedAt": NOW}
            write_json(os.path.join(OUT, "kmb", safe(route) + ".json"), prev)
            stale.append("kmb/" + route); continue
        write_json(os.path.join(OUT, "kmb", safe(route) + ".json"), obj); written["kmb"] += 1
    for route in ctb_routes:
        prev = old_file("ctb", route)
        interchanges = ctb_inter.get(route, []); section_fares = ctb_section.get(route, [])
        if prev and route in bbi_failed: interchanges = prev.get("interchanges", [])
        if prev and route in fare_failed: section_fares = prev.get("sectionFares", [])
        obj = {"route": route, "operator": "ctb", "retrievedAt": NOW,
               "interchanges": interchanges, "sectionFares": section_fares,
               "source": "城巴官網轉乘及車費資料（本網站每日整理）"}
        if route in bbi_failed or route in fare_failed:
            obj["stale"] = {"attemptedAt": NOW}; stale.append("ctb/" + route)
        if not obj["interchanges"] and not obj["sectionFares"] and prev and (prev.get("interchanges") or prev.get("sectionFares")):
            prev["stale"] = {"attemptedAt": NOW}
            write_json(os.path.join(OUT, "ctb", safe(route) + ".json"), prev)
            stale.append("ctb/" + route); continue
        write_json(os.path.join(OUT, "ctb", safe(route) + ".json"), obj); written["ctb"] += 1
        if route in kmb_inter or route in kmb_routes:
            joint = {"route": route, "operator": "joint", "retrievedAt": NOW,
                     "reports": [
                         {"operator": "kmb", "interchanges": kmb_inter.get(route, []),
                          "sectionFares": kmb_section.get(route, []) if route not in sec_failed else (old_file("kmb", route) or {}).get("sectionFares", [])},
                         {"operator": "ctb", "interchanges": interchanges, "sectionFares": section_fares}],
                     "source": "九巴及城巴各自公布（本網站每日整理，資格以各公司報告為準）"}
            write_json(os.path.join(OUT, "joint", safe(route) + ".json"), joint); written["joint"] += 1
    complete = not stale
    index = {"retrievedAt": NOW, "operators": ["ctb", "kmb"], "complete": complete,
             "kmbBbiOk": True, "written": written, "stale": sorted(set(stale)),
             "kmbSectionFailedRoutes": sorted(sec_failed),
             "ctbBbiFailedRoutes": sorted(bbi_failed), "ctbFareFailedRoutes": sorted(fare_failed),
             "stoppedAfter429": False, "shards": len(shards),
             "totals": {"kmbInterchanges": sum(len(v) for v in kmb_inter.values()),
                        "kmbSectionFares": new_sec, "ctbInterchanges": new_ctb,
                        "ctbSectionFares": sum(len(v) for v in ctb_section.values())}}
    write_json(os.path.join(OUT, "index.json"), index)
    print(json.dumps(index, ensure_ascii=False))
    if stale:
        print("published with stale components: " + ",".join(sorted(set(stale))), file=sys.stderr); sys.exit(2)

if __name__ == "__main__":
    _mode = os.environ.get("FARES_MODE", "")
    if _mode == "plan": mode_plan()
    elif _mode == "shard": mode_shard()
    elif _mode == "merge": mode_merge()
    else: main()
