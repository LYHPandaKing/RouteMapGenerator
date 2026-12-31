#!/usr/bin/env python3
"""重構 2026 除夕改道站序 -> assets/diversion-routes.json

方法：正常站序（九巴每日快照／城巴、小巴開放數據即時擷取）
減通告停用站、插入臨時站。規格檔：
assets/diversion-archive/2026-nye/diversion-{kmb,ctb}-spec.json
（由通告原文結構化）；小巴規格在下方 GMB_SPEC（運輸署全表）。
配對唔到嘅停用站會列入報告，唔會靜默當冇事；臨時站座標
由站名索引／已知站配對，搵唔到座標留 null 並列入報告。
"""
import json, re, sys, urllib.request, os
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.join(os.path.dirname(__file__), "..")
ARCH = os.path.join(ROOT, "assets/diversion-archive/2026-nye")
report = {"unmatched_suspended": [], "temp_no_coord": [], "notes": []}

def norm(s):
    return re.sub(r"[\s（）()・·\-－—／/,，、:：;；]", "", str(s or "")).upper()

def strip_time(s):
    return re.sub(r"\(.*?起\)", "", str(s)).strip()

# ---------- 站名配對 ----------
def match_score(susp, stop_tc):
    a, b = norm(strip_time(susp)), norm(stop_tc)
    if not a or not b:
        return 0
    if a == b:
        return 100
    main = norm(re.split(r"[,，]", str(stop_tc))[0])
    if a == main:
        return 95
    if "民光街" in a and ("民光街" in b or "中環碼頭" in b):
        return 85
    if a in b or b in a:
        return 80 + min(len(a), len(b)) / 10
    # 地址式描述：抽走門牌/外/前/對面/近，逐 token 計
    desc = re.sub(r"\d+號?", "", a)
    for w in ("對面", "外", "前", "近", "只限", "城巴第", "號線"):
        desc = desc.replace(w, "")
    # 最長共同子串（只查 b 嘅子串入 desc，避免 O(n^3)）
    best = 0
    for i in range(len(b)):
        for j in range(i + 3, min(len(b), i + 12) + 1):
            if b[i:j] in desc:
                best = max(best, j - i)
    return best * 6 if best >= 3 else 0

def remove_suspended(stops, suspended, ctx):
    """順序配對刪除；回傳 (新站序, 首個刪除位置index or None)"""
    stops = list(stops)
    first_idx = None
    cursor = 0
    for susp in suspended:
        best_i, best_s = None, 0
        for i in range(cursor, len(stops)):
            s = match_score(susp, stops[i][1])
            if s > best_s:
                best_i, best_s = i, s
        if best_i is None or best_s < 18:
            # 全程再搵（清單次序偶有唔跟站序）
            for i in range(len(stops)):
                s = match_score(susp, stops[i][1])
                if s > best_s:
                    best_i, best_s = i, s
        if best_i is None or best_s < 18:
            report["unmatched_suspended"].append(f"{ctx}: {susp}")
            continue
        if first_idx is None:
            first_idx = best_i
        stops.pop(best_i)
        cursor = best_i
    return stops, first_idx

# ---------- 臨時站座標 ----------
kmb = json.load(open(os.path.join(ROOT, "assets/kmb-data.json")))
stop_index = json.load(open(os.path.join(ROOT, "assets/stop-index.json")))
MANUAL_TEMP = {
    "匯民道，西九龍站": ("匯民道，西九龍站", "West Kowloon Station, Wui Man Road", 22.304086, 114.166486),
    "金鐘（東）巴士總站": ("金鐘（東）巴士總站", "Admiralty (East) Bus Terminus", 22.2795, 114.1648),
    "告士打道50號馬來西亞大廈外": ("告士打道，馬來西亞大廈", "Gloucester Road, Malaysia Building", 22.2789, 114.1725),
    "摩頓臺巴士總站": ("摩頓臺巴士總站", "Moreton Terrace Bus Terminus", 22.2803, 114.1888),
    "佐敦吳松街": ("吳松街，廟街夜市", "Woosung Street, Temple Street Night Market", 22.30522, 114.16995),
    "匯民道近柯士甸站": ("匯民道，柯士甸站", "Wui Man Road, Austin Station", 22.30349, 114.166685),
    "加連威老道，香港科學館": ("香港科學館，加連威老道", "HK Science Museum, Granville Road", 22.3009, 114.1772),
    "加連威老廣場": ("加連威老廣場", "Granville Square", 22.2995, 114.1755),
    "中環（交易廣場）": ("中環（交易廣場）", "Central (Exchange Square)", 22.283696, 114.158033),
    "紅磡站巴士總站": ("紅磡站巴士總站", "Hung Hom Station Bus Terminus", 22.303929, 114.182021),
    "紅磡站": ("紅磡站", "Hung Hom Station", 22.303929, 114.182021),
    "華懋廣場": ("華懋廣場", "Chinachem Plaza", 22.2986, 114.1722),
    "裕華國貨對面（彌敦道與佐敦道交界）": ("裕華國貨，彌敦道", "Yue Hwa Chinese Products, Nathan Road", 22.3053, 114.1718),
}
def temp_stop(name, ctx):
    name = strip_time(name)
    name = re.sub(r"（只限.*?）|\(只限.*?\)|（與路線.*?同站）|\(與路線.*?同站\)", "", name).strip()
    if name in MANUAL_TEMP:
        tc, en, lat, lng = MANUAL_TEMP[name]
        return ["temp", tc, en, lat, lng]
    # 九巴站表（只查含首兩字嘅候選）
    best, bs = None, 0
    key = norm(name)[:2]
    for sid, v in kmb["stops"].items():
        if key and key not in norm(v[0]):
            continue
        s = match_score(name, v[0])
        if s > bs:
            best, bs = (sid, v), s
    if best and bs >= 80:
        sid, v = best
        return [sid, v[0], v[1].title() if v[1].isupper() else v[1],
                float(v[2]), float(v[3])]
    # 全港站索引
    best, bs = None, 0
    for x in stop_index:
        if key and key not in norm(x["tc"]):
            continue
        s = match_score(name, x["tc"].strip())
        if s > bs:
            best, bs = x, s
    if not best or bs < 60:
        for x in stop_index:
            sc = match_score(name, x["tc"].strip())
            if sc > bs:
                best, bs = x, sc
    if best and bs >= 36:
        return ["temp", best["tc"].strip(), best.get("en", "").strip(),
                best.get("lat"), best.get("long")]
    report["temp_no_coord"].append(f"{ctx}: {name}")
    return ["temp", name, "", None, None]

def insert_temp(stops, temp_names, idx, ctx):
    if not temp_names:
        return stops
    temps = [temp_stop(t, ctx) for t in temp_names]
    # 已有同名站就唔重複插入
    existing = {norm(s[1]) for s in stops}
    temps = [t for t in temps if norm(t[1]) not in existing]
    if idx is None:
        idx = len(stops)
    return stops[:idx] + temps + stops[idx:]

def dedupe(stops):
    out = []
    for s in stops:
        if out and norm(out[-1][1]) == norm(s[1]):
            continue
        out.append(s)
    return out

LABEL = "2026年除夕改道（網站保存）"
routes_out = []

# ---------- 九巴 ----------
kmb_routes = {}
for r in kmb["routes"]:
    if r["service_type"] == "1":
        kmb_routes.setdefault(r["route"], {})[r["bound"]] = r
def kmb_stops(route, bound):
    ids = kmb["routeStops"].get(f"{route}|{bound}|1", [])
    out = []
    for sid in ids:
        v = kmb["stops"].get(sid)
        if v:
            out.append([sid, v[0], v[1].title() if v[1].isupper() else v[1],
                        float(v[2]), float(v[3])])
    return out

spec = json.load(open(os.path.join(ARCH, "diversion-kmb-spec.json")))
for notice in spec["notices"]:
    print("KMB", notice["ref"], flush=True)
    for route, v in notice["routes"].items():
        if route not in kmb_routes:
            report["notes"].append(f"KMB {route} 快照無正常班次，跳過")
            continue
        # 判定 toDest 係邊個 bound：停用站配對數多者
        def hits(bound, lst):
            st = kmb_stops(route, bound)
            return sum(1 for s in lst
                       if any(match_score(s, x[1]) >= 18 for x in st))
        bounds = list(kmb_routes[route])
        if len(bounds) == 2:
            score = {b: hits(b, v["suspended"]["toDest"]) -
                        hits(b, v["suspended"]["fromDest"]) for b in bounds}
            to_bound = max(bounds, key=lambda b: score[b])
        else:
            to_bound = bounds[0]
        from_bound = "I" if to_bound == "O" else "O"
        ctx = f"KMB {route} {notice['ref']}"
        if notice.get("circular"):
            # 單一循環站序：往市區段 + 臨時站 + 往外區段
            seg_to, idx = remove_suspended(
                kmb_stops(route, to_bound), v["suspended"]["toDest"], ctx)
            seg_from, _ = remove_suspended(
                kmb_stops(route, from_bound), v["suspended"]["fromDest"], ctx)
            temps = [temp_stop(t, ctx) for t in v["temp"]["toDest"]]
            stops = dedupe(seg_to + temps + seg_from)
            outer = kmb_routes[route][to_bound]
            loop_name = temps[-1][1] if temps else outer["dest_tc"]
            routes_out.append({"company": "KMB", "route": route, "directions": [{
                "bound": "O", "circular": True,
                "orig_tc": outer["orig_tc"], "orig_en": outer["orig_en"].title(),
                "dest_tc": loop_name + "（循環線）",
                "dest_en": (temps[-1][2] if temps else "") + " (Circular)",
                "loop_tc": loop_name, "loop_en": temps[-1][2] if temps else "",
                "label": LABEL, "stops": stops}]})
            continue
        dirs = []
        for side, bound in (("toDest", to_bound), ("fromDest", from_bound)):
            if bound not in kmb_routes[route]:
                bound = to_bound  # 本身單向/循環線：通告清單入邊一邊都用該方向
            susp, temp = v["suspended"][side], v["temp"][side]
            if not susp and not temp:
                continue  # 通告未列該方向，唔估
            stops, idx = remove_suspended(kmb_stops(route, bound), susp, ctx)
            stops = dedupe(insert_temp(stops, temp, idx, ctx))
            meta = kmb_routes[route][bound]
            orig_tc, dest_tc = meta["orig_tc"], meta["dest_tc"]
            orig_en, dest_en = meta["orig_en"].title(), meta["dest_en"].title()
            if stops:
                if norm(stops[0][1]) != norm(orig_tc) and susp and \
                        match_score(susp[0], orig_tc) >= 18:
                    orig_tc, orig_en = stops[0][1], stops[0][2]
                if norm(stops[-1][1]) != norm(dest_tc) and susp and \
                        match_score(susp[-1], dest_tc) >= 18:
                    dest_tc, dest_en = stops[-1][1], stops[-1][2]
            dirs.append({"bound": bound, "circular": False,
                         "orig_tc": orig_tc, "orig_en": orig_en,
                         "dest_tc": dest_tc, "dest_en": dest_en,
                         "loop_tc": "", "loop_en": "",
                         "label": LABEL, "stops": stops})
        if dirs:
            routes_out.append({"company": "KMB", "route": route,
                               "directions": dirs})

# ---------- 城巴 ----------
def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Waypost-archive"})
    with urllib.request.urlopen(req, timeout=12) as r:
        return json.load(r)["data"]

ctb_cache_path = "/tmp/ctb-diversion-cache.json"
ctb_cache = json.load(open(ctb_cache_path)) if os.path.exists(ctb_cache_path) else {}
def ctb_base(route, bound):
    key = f"{route}|{bound}"
    if key in ctb_cache:
        return ctb_cache[key]
    try:
        rs = fetch_json("https://rt.data.gov.hk/v2/transport/citybus/"
                        f"route-stop/CTB/{route}/{'outbound' if bound=='O' else 'inbound'}")
    except Exception:
        rs = []
    rs = sorted(rs or [], key=lambda x: int(x["seq"]))
    if not rs and route in kmb_routes and bound in kmb_routes[route]:
        # 聯營線城巴 API 只得一個方向，另一方向用九巴快照站序
        stops = kmb_stops(route, bound)
        ctb_cache[key] = stops
        return stops
    def one(item):
        sid = item["stop"]
        if f"stop|{sid}" not in ctb_cache:
            try:
                ctb_cache[f"stop|{sid}"] = fetch_json(
                    f"https://rt.data.gov.hk/v2/transport/citybus/stop/{sid}")
            except Exception:
                ctb_cache[f"stop|{sid}"] = {}
        d = ctb_cache[f"stop|{sid}"]
        return [sid, d.get("name_tc") or "站名未提供", d.get("name_en") or "",
                float(d["lat"]) if d.get("lat") else None,
                float(d["long"]) if d.get("long") else None]
    with ThreadPoolExecutor(32) as ex:
        stops = list(ex.map(one, rs))
    json.dump(ctb_cache, open(ctb_cache_path, "w"))
    ctb_cache[key] = stops
    return stops

ctb_meta = {}
for _try in range(4):
    try:
        for r in fetch_json("https://rt.data.gov.hk/v2/transport/citybus/route/CTB"):
            ctb_meta.setdefault(r["route"].upper(), r)
        break
    except Exception as e:
        if _try == 3:
            report["notes"].append(f"城巴路線表擷取失敗: {e}")

ctb_spec = json.load(open(os.path.join(ARCH, "diversion-ctb-spec.json")))
# X15 改道（規格 notes 有載，散場版已入 special-routes，改道版另加）
ctb_spec["routes"]["X15"] = {"directions": [{
    "towards": "中環", "suspended": ["民耀街國際金融中心第二期外", "中環民光街（六號碼頭）"],
    "temp": ["中環（交易廣場）"], "time": "2026-12-31 20:30 起直至道路重開",
    "note": "往中環以中環（交易廣場）為總站"}]}
SKIP_CTB = {"20X", "790", "796P", "962G"}  # 全線暫停，非改道
for route, v in ctb_spec["routes"].items():
    print("CTB", route, flush=True)
    if route in SKIP_CTB:
        report["notes"].append(f"CTB {route} 全線暫停服務，無改道站序")
        continue
    meta = ctb_meta.get(route, {})
    # 按 bound 合併所有時段條目（20:30 後各封路區同時生效）
    merged = {"O": {"suspended": [], "temp": []},
              "I": {"suspended": [], "temp": []}}
    for d in v["directions"]:
        towards = d.get("towards", "")
        # 判定 bound：towards 配 dest/orig，否則停用站配對數
        bound = None
        for b, dest, orig in (("O", meta.get("dest_tc", ""), meta.get("orig_tc", "")),
                              ("I", meta.get("orig_tc", ""), meta.get("dest_tc", ""))):
            if towards and dest and (norm(towards) in norm(dest) or norm(dest) in norm(towards)):
                bound = b
        if not bound:
            def hits(b):
                st = ctb_base(route, b)
                return sum(1 for s in d["suspended"]
                           if any(match_score(s, x[1]) >= 18 for x in st))
            bound = "O" if hits("O") >= hits("I") else "I"
        for k in ("suspended", "temp"):
            for x in d.get(k, []):
                if x not in merged[bound][k]:
                    merged[bound][k].append(x)
    dirs = []
    for bound in ("O", "I"):
        m = merged[bound]
        if not m["suspended"] and not m["temp"]:
            continue
        base = ctb_base(route, bound)
        if not base:
            report["notes"].append(f"CTB {route} {bound} 無正常站序，跳過")
            continue
        ctx = f"CTB {route} {bound}"
        stops, idx = remove_suspended(base, m["suspended"], ctx)
        stops = dedupe(insert_temp(stops, m["temp"], idx, ctx))
        orig = meta.get("orig_tc" if bound == "O" else "dest_tc", stops[0][1])
        dest = meta.get("dest_tc" if bound == "O" else "orig_tc", stops[-1][1])
        orig_en = meta.get("orig_en" if bound == "O" else "dest_en", stops[0][2])
        dest_en = meta.get("dest_en" if bound == "O" else "orig_en", stops[-1][2])
        # 起訖名只喺通告停用正常總站時先改用臨時總站名
        if stops and any(match_score(x, orig) >= 60 for x in m["suspended"]):
            orig, orig_en = stops[0][1], stops[0][2]
        if stops and any(match_score(x, dest) >= 60 for x in m["suspended"]):
            dest, dest_en = stops[-1][1], stops[-1][2]
        dirs.append({"bound": bound, "circular": False,
                     "orig_tc": orig, "orig_en": orig_en,
                     "dest_tc": dest, "dest_en": dest_en,
                     "loop_tc": "", "loop_en": "", "label": LABEL,
                     "stops": stops})
    if dirs:
        routes_out.append({"company": "CTB", "route": route, "directions": dirs})
json.dump(ctb_cache, open(ctb_cache_path, "w"))

# ---------- 專線小巴（運輸署全表 C 部） ----------
# (地區, 路線, towards關鍵字, suspended, temp)
GMB_SPEC = [
 ("HKI","1","香港站",["印刷行，雪廠街","畢打街","干諾道中大會堂外"],[]),
 ("HKI","3","香港站",["印刷行，雪廠街","畢打街","干諾道中大會堂外"],[]),
 ("HKI","22","中環",["雲咸街郵政局","雲咸街41號","藝穗會，雲咸街","新世界大廈，皇后大道中","畢打街"],[]),
 ("HKI","22S","中環",["雲咸街郵政局","雲咸街41號","藝穗會，雲咸街","新世界大廈，皇后大道中","畢打街","中環碼頭"],["中環（交易廣場）"]),
 ("HKI","54","瑪麗醫院",["中環碼頭"],["干諾道中25號近砵甸乍街"]),
 ("HKI","4C","銅鑼灣",[],[]),
 ("HKI","N4A","銅鑼灣",[],[]),
 ("HKI","N4C","銅鑼灣",[],[]),
 ("HKI","N4X","銅鑼灣",[],[]),
 ("HKI","31","田灣",["駱克道482號","駱克道馬師道以東","軒尼詩道256號"],[]),
 ("HKI","N31","田灣",["駱克道482號","駱克道馬師道以東","軒尼詩道256號"],[]),
 ("KLN","3","尖沙咀",["廣東道佐治五世紀念公園外","廣東道近港景峯","廣東道力寶太陽廣場外","廣東道1881外","亞士厘道近北京道休憩處","廣東道中港城外"],["匯民道近柯士甸站"]),
 ("KLN","8","尖沙咀",["漆咸道南近市政局百週年紀念花園","梳士巴利道近維港文化匯K11人文購物藝術館","漢口道近騏生商業中心","梳士巴利道近中間道兒童遊樂場","漆咸道南近溫莎大廈","漆咸道南近百樂酒店","漆咸道南近中國五礦大廈"],["加連威老廣場"]),
 ("KLN","8S","尖沙咀",["漆咸道南近市政局百週年紀念花園","梳士巴利道近維港文化匯K11人文購物藝術館","漢口道近騏生商業中心","梳士巴利道近中間道兒童遊樂場","漆咸道南近溫莎大廈","漆咸道南近百樂酒店","漆咸道南近中國五礦大廈"],["加連威老廣場"]),
 ("KLN","26","土瓜灣",["博物館道近西九文化區藝術公園"],[]),
 ("KLN","74","旺角",["博物館道近西九文化區藝術公園"],[]),
 ("KLN","26A","黃埔",["廣東道近港景峰","廣東道近彩星集團大廈","廣東道近新港中心","廣東道近力寶太陽廣場","廣東道近中港城","柯士甸道西近西九龍站"],[]),
 ("KLN","78","尖沙咀",["廣東道佐治五世紀念公園外","廣東道港景峯外","廣東道中港中心外","北京道誠信大廈外","廣東道中港城外","廣東道佐治五世紀念公園對面"],["匯民道近柯士甸站"]),
 ("NT","606S","尖沙咀",["彌敦道近恆豐中心","彌敦道近山林道","彌敦道近金巴利道","彌敦道近金馬倫道"],["華懋廣場"]),
 ("NT","606S","元朗",["彌敦道近柯士甸道","彌敦道近金馬倫道","彌敦道近海防道","彌敦道近中間道","梳士巴利道近尖東站"],[]),
 ("NT","610S","尖沙咀",[],["裕華國貨對面（彌敦道與佐敦道交界）"]),
 ("NT","610S","天水圍",[],["裕華國貨對面（彌敦道與佐敦道交界）"]),
]
REGION_TC = {"HKI": "港島", "KLN": "九龍", "NT": "新界"}
for region, route, towards, susp, temp in GMB_SPEC:
    print("GMB", region, route, flush=True)
    try:
        data = fetch_json(f"https://data.etagmb.gov.hk/route/{region}/{route}")
    except Exception as e:
        report["notes"].append(f"GMB {region} {route} 擷取失敗 {e}")
        continue
    dirs = []
    for r in data or []:
        for d in r.get("directions", []):
            bound = "I" if d["route_seq"] == 2 else "O"
            # 只處理往封路區方向（dest 含 towards）
            if norm(towards) not in norm(d["dest_tc"]) and not (
                    "循環" in d["dest_tc"] + d["orig_tc"] and
                    norm(towards) in norm(d["orig_tc"])):
                continue
            if any(x.get("key") == f"{region}-{bound}" for x in dirs):
                continue
            try:
                sd = fetch_json("https://data.etagmb.gov.hk/route-stop/"
                                f"{r['route_id']}/{d['route_seq']}")
            except Exception:
                continue
            stops = []
            for s in sorted(sd.get("route_stops", []),
                            key=lambda x: x["stop_seq"]):
                stops.append([str(s["stop_id"]), s["name_tc"],
                              s["name_en"], None, None])
            ctx = f"GMB {region} {route} {bound}"
            stops, idx = remove_suspended(stops, susp, ctx)
            stops = dedupe(insert_temp(stops, temp, idx, ctx))
            # 補座標（並行，失敗留 null）
            def fill(s):
                if s[3] is not None:
                    return s
                ck = f"gmbstop|{s[0]}"
                if ck not in ctb_cache:
                    try:
                        dd = fetch_json(f"https://data.etagmb.gov.hk/stop/{s[0]}")
                        c = dd["coordinates"]["wgs84"]
                        ctb_cache[ck] = [c["latitude"], c["longitude"]]
                    except Exception:
                        ctb_cache[ck] = None
                if ctb_cache[ck]:
                    s[3], s[4] = ctb_cache[ck]
                return s
            with ThreadPoolExecutor(32) as ex:
                stops = list(ex.map(fill, stops))
            json.dump(ctb_cache, open(ctb_cache_path, "w"))
            dirs.append({"bound": bound, "circular": "循環" in (r.get("description_tc") or ""),
                         "key": f"{region}-{bound}", "pair": region,
                         "orig_tc": stops[0][1] if stops else d["orig_tc"],
                         "orig_en": stops[0][2] if stops else d["orig_en"],
                         "dest_tc": stops[-1][1] if stops else d["dest_tc"],
                         "dest_en": stops[-1][2] if stops else d["dest_en"],
                         "loop_tc": "", "loop_en": "",
                         "label": f"{LABEL}・{REGION_TC[region]}",
                         "stops": stops})
    if dirs:
        routes_out.append({"company": "GMB", "route": route, "directions": dirs})
    else:
        report["notes"].append(f"GMB {region} {route} 無方向配對")

out = {
    "id": "diversion-2026-nye",
    "label": LABEL,
    "capturedAtHKT": "2026-12-31 晚上",
    "service": "2026-12-31 除夕封路改道（各線時段見存檔通告）",
    "source": "九巴改道乘客通告21張＋運輸署除夕特別交通安排全表（城巴/專線小巴）；"
              "正常站序減停用站、插入臨時站重構，原文存 assets/diversion-archive/2026-nye/",
    "routes": routes_out,
}
path = os.path.join(ROOT, "assets/diversion-routes.json")
json.dump(out, open(path, "w"), ensure_ascii=False, separators=(",", ":"))
print(f"routes={len(routes_out)} "
      f"directions={sum(len(r['directions']) for r in routes_out)} "
      f"stops={sum(len(d['stops']) for r in routes_out for d in r['directions'])}")
from collections import Counter
print(Counter(r["company"] for r in routes_out))
print("unmatched suspended:", len(report["unmatched_suspended"]))
for x in report["unmatched_suspended"]:
    print("  ?", x)
print("temp no coord:", len(report["temp_no_coord"]))
for x in report["temp_no_coord"]:
    print("  @", x)
for x in report["notes"]:
    print("note:", x)
json.dump(report, open("/tmp/diversion-report.json", "w"), ensure_ascii=False, indent=1)
