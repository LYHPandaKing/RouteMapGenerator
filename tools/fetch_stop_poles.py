#!/usr/bin/env python3
"""KMB/LWB stop pole + platform code exporter (clean-room, self-built).

Sources (official KMB only, no HKBus wiki):
- Open data route / route-stop / stop lists (data.etabus.gov.hk):
  variant list, stop sequence and hex stop IDs.
- KMB website route search JSON (search.kmb.hk FunctionRequest.ashx
  action=getstops): per-stop BSICode (pole code, e.g. MU03-S-1050-0),
  platform code appended to the stop name (e.g. KA522), street location
  and fare. This endpoint is HTTP-only, so the browser cannot call it
  from the HTTPS site; it is fetched here once daily instead.

Alignment: open-data variant (route, bound O/I, service_type) maps to
getstops bound 1/2 + serviceType; stops are zipped by sequence order.
Hex IDs are only attached when both sequences have the same length;
mismatched variants still contribute pole->route records (from the
website data itself) but no hex mapping, and are counted in stats.

Output: assets/stop-poles.json
  {retrievedAt, source, stats, poles: {BSICode: {
     p: platform code or "", tc: [name variants], en: name,
     loc: street location, hex: open-data stop id or "",
     r: [[route, bound, serviceType, seq, totalStops, destTc, fare, destEn], ...]}}}

Safety: throttled (2 workers, spaced requests), HTTP 429 stops the whole run, and the
previous snapshot is kept (not overwritten) unless at least 90% of
variants and 6000 poles were fetched successfully.
"""
import json, os, re, sys, time, urllib.request, urllib.error, urllib.parse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "stop-poles.json")
COLOR_OUT = os.path.join(ROOT, "assets", "route-sign-colors.json")
UA = "RouteMapGenerator-StopPoles/1.0 (+https://lyhpandaking.github.io/RouteMapGenerator/)"
OPEN = "https://data.etabus.gov.hk/v1/transport/kmb"
SEARCH = "http://search.kmb.hk/KMBWebSite/Function/FunctionRequest.ashx"
STOP = {"flag": False}
PLATFORM_RE = re.compile(r"\(([A-Z]{2}\d{3}[a-z]?)\)\s*$")


def fetch_json(url, attempts=3):
    if STOP["flag"]:
        raise RuntimeError("stopped after 429")
    last = None
    for attempt in range(attempts):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=45) as resp:
                return json.loads(resp.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as e:
            if e.code == 429:
                STOP["flag"] = True
                print("HTTP 429, stopping all further requests:", url, file=sys.stderr)
                raise RuntimeError("429")
            last = e
            if e.code == 403:
                time.sleep(15 * (attempt + 1))
                continue
        except Exception as e:  # network / JSON errors: retry with backoff
            last = e
        time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"fetch failed {url}: {last}")


def split_platform(name):
    """'啟德(啟晴邨) (KA522)' -> ('啟德(啟晴邨)', 'KA522')."""
    name = (name or "").strip()
    m = PLATFORM_RE.search(name)
    if m:
        return name[: m.start()].strip(), m.group(1)
    return name, ""


def fetch_variant(variant):
    route, bound, st = variant
    time.sleep(0.25)  # space requests; parallel bursts trigger 429
    url = (f"{SEARCH}?action=getstops&route={urllib.parse.quote(route)}"
           f"&bound={1 if bound == 'O' else 2}&serviceType={st}")
    data = (fetch_json(url).get("data") or {})
    stops = data.get("routeStops") or []
    info = data.get("basicInfo") or {}
    return variant, info, stops


def main():
    routes = fetch_json(f"{OPEN}/route")["data"]
    # route-stop/stop sometimes return 403 to datacenter IPs while
    # /route works. Hex alignment is then skipped for this run and
    # hex IDs are carried over from the previous snapshot by pole
    # code (pole identity is stable); routes/platform codes still
    # refresh from the KMB website. Never fail the whole update.
    alignment_available = True
    try:
        time.sleep(3)
        route_stops = fetch_json(f"{OPEN}/route-stop")["data"]
        time.sleep(3)
        open_stops = {s["stop"]: s for s in fetch_json(f"{OPEN}/stop")["data"]}
    except Exception as e:
        print("open-data alignment unavailable, carrying hex over:", e,
              file=sys.stderr)
        alignment_available = False
        route_stops, open_stops = [], {}
    prev_hex = {}
    if os.path.exists(OUT):
        try:
            prev = json.load(open(OUT, encoding="utf-8"))
            prev_hex = {code: e.get("hex", "")
                        for code, e in prev.get("poles", {}).items()
                        if e.get("hex")}
        except Exception:
            prev_hex = {}

    variants = [(r["route"], r["bound"], str(r["service_type"])) for r in routes]
    # 官網搜尋英文名上限約 50 字元會截斷（2026-12-30 全面測試
    # 發現 62 支站柱英文殘缺）；開放數據英文名完整，優先採用。
    open_dest_en = {(r["route"], r["bound"], str(r["service_type"])):
                    (r.get("dest_en") or "").strip() for r in routes}
    seq_by_variant = defaultdict(list)
    for rs in sorted(route_stops, key=lambda x: int(x["seq"])):
        seq_by_variant[(rs["route"], rs["bound"], str(rs["service_type"]))].append(rs["stop"])

    poles = {}
    route_colors = {"green": set(), "red": set()}
    stats = Counter()
    platform_conflicts = set()
    hex_conflicts = set()
    failed = []

    def pole_entry(code):
        return poles.setdefault(code, {
            "p": "", "tc": [], "en": "", "loc": "", "hex": "", "r": [],
            "_tc_count": Counter(),
        })

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {pool.submit(fetch_variant, v): v for v in variants}
        done = 0
        for fut in as_completed(futures):
            variant = futures[fut]
            done += 1
            if done % 200 == 0:
                print(f"{done}/{len(variants)} variants, {len(poles)} poles", flush=True)
            try:
                _, info, stops = fut.result()
            except Exception as e:
                stats["variant_failed"] += 1
                failed.append([*variant, str(e)[:120]])
                continue
            if not stops:
                stats["variant_empty"] += 1
                failed.append([*variant, "empty routeStops"])
                continue
            stats["variant_ok"] += 1
            route, bound, st = variant
            hex_seq = seq_by_variant.get(variant, [])
            aligned = len(hex_seq) == len(stops)
            if aligned:
                stats["variant_aligned"] += 1
            else:
                stats["variant_count_mismatch"] += 1
            dest_tc = (info.get("DestCName") or "").strip()
            dest_en = (open_dest_en.get(variant)
                       or (info.get("DestEName") or "").strip())
            total = len(stops)
            for i, s in enumerate(stops):
                code = (s.get("BSICode") or "").strip()
                if not code:
                    stats["stop_no_pole_code"] += 1
                    continue
                name_tc, platform = split_platform(s.get("CName"))
                # 站牌格底色：按實際停靠隧道轉車站判定。
                # 「西隧轉車站 - 雅翔道」及「紅隧轉車站 - 紅磡站」
                # 位於九龍側、路線未過海，必須排除，不能只看前綴。
                if name_tc == "西隧轉車站":
                    route_colors["green"].add(route)
                elif name_tc in ("紅隧轉車站", "東隧轉車站",
                                 "紅磡(紅隧轉車站)"):
                    route_colors["red"].add(route)
                name_en, _ = split_platform(s.get("EName"))
                if aligned:
                    open_en = (open_stops.get(hex_seq[i], {})
                               .get("name_en") or "").strip()
                    if open_en and len(open_en) >= len(name_en):
                        name_en = open_en
                entry = pole_entry(code)
                if platform:
                    if entry["p"] and entry["p"] != platform:
                        platform_conflicts.add(code)
                    entry["p"] = platform
                if name_tc:
                    entry["_tc_count"][name_tc] += 1
                if name_en and len(name_en) > len(entry["en"]):
                    entry["en"] = name_en
                loc = (s.get("CLocation") or "").strip()
                if loc and not entry["loc"]:
                    entry["loc"] = loc
                if aligned:
                    hex_id = hex_seq[i]
                    if entry["hex"] and entry["hex"] != hex_id:
                        hex_conflicts.add(code)
                    elif hex_id in open_stops:
                        entry["hex"] = hex_id
                fare = (s.get("AirFare") or "").strip()
                try:
                    fare = f"{float(fare):.1f}"
                except ValueError:
                    fare = ""
                entry["r"].append([route, bound, st, i + 1, total, dest_tc, fare, dest_en])

    for code, entry in poles.items():
        if not entry["hex"] and prev_hex.get(code):
            entry["hex"] = prev_hex[code]
        entry["tc"] = [name for name, _ in entry.pop("_tc_count").most_common()]
        entry["r"].sort(key=lambda r: (r[0], r[1], r[2], r[3]))

    stats["poles"] = len(poles)
    stats["poles_with_platform"] = sum(1 for e in poles.values() if e["p"])
    stats["poles_with_hex"] = sum(1 for e in poles.values() if e["hex"])
    stats["platform_conflicts"] = len(platform_conflicts)
    stats["hex_conflicts"] = len(hex_conflicts)
    stats["route_records"] = sum(len(e["r"]) for e in poles.values())
    stats["open_stops"] = len(open_stops)
    stats["alignment_available"] = 1 if alignment_available else 0
    stats["open_stops_covered"] = len({e["hex"] for e in poles.values() if e["hex"]})

    ok_ratio = stats["variant_ok"] / max(1, len(variants))
    print(json.dumps(dict(stats), ensure_ascii=False, indent=1))
    if failed:
        print("failed sample:", failed[:5], file=sys.stderr)
    if STOP["flag"] or ok_ratio < 0.9 or len(poles) < 6000:
        print(f"Refusing to overwrite snapshot: ok_ratio={ok_ratio:.3f} "
              f"poles={len(poles)} stopped429={STOP['flag']}", file=sys.stderr)
        return 1

    payload = {
        "retrievedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": "KMB website route search (search.kmb.hk) + KMB open data (data.etabus.gov.hk)",
        "stats": dict(stats),
        "failedVariants": failed[:50],
        "poles": poles,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, OUT)
    color_payload = {
        "retrievedAt": payload["retrievedAt"],
        "source": ("Derived from KMB stop-pole snapshot: routes stopping at "
                   "西隧轉車站 / 紅隧轉車站 / 東隧轉車站"),
        "green": sorted(route_colors["green"]),
        "red": sorted(route_colors["red"]),
    }
    tmp = COLOR_OUT + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(color_payload, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(tmp, COLOR_OUT)
    print("wrote", OUT, os.path.getsize(OUT), "bytes")
    print("wrote", COLOR_OUT, os.path.getsize(COLOR_OUT), "bytes",
          "green", len(color_payload["green"]),
          "red", len(color_payload["red"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
