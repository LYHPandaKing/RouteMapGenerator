#!/usr/bin/env python3
"""目的地大方向對照表（站牌分拆用，離線預算）。

Lo 2026-12-30 批准：TPU／座標判定優先，關鍵字做後備。
- 每個目的地名稱 -> 大方向（新界東／新界西／九龍／將軍澳／港島）
- 座標來源：assets/kmb-data.json 每條路線變體站序尾站；
  循環線目的地寫循環點，改用站序入面對應循環點站座標。
- 判定：尾站座標落入規劃署 2021 TPU 多邊形
  （assets/night-crystal-tpu.json，夜水晶編輯對照，非官方界線），
  按顏色對應大方向；未入對照（機場／口岸／鄉郊）用座標大區後備，
  同夜水晶 ncRegionColorOfCoord 一致。
- 同一目的地名稱出現跨大方向：不寫入對照表，前端退回關鍵字／
  地區待確認，不靜默亂分。

輸出 assets/dest-corridors.json，前端查表，唔使下載多邊形。
每日站柱匯出後可重跑本 script 更新（新目的地自動歸類）。
"""
import json, math, os, re
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COLOR_CORRIDOR = {
    "#f28c28": "新界東",
    "#009a44": "新界西",
    "#7d3c98": "九龍／將軍澳",   # 九龍西
    "#2e6fb7": "九龍／將軍澳",   # 九龍東／將軍澳
    "#e60012": "港島",
}


def region_color_of_coord(lat, lng):
    """同 js/draw.js ncRegionColorOfCoord 一致嘅座標大區後備。"""
    if lat < 22.30 and lng > 114.05:
        return "#e60012"
    if lat >= 22.35:
        return "#f28c28" if lng >= 114.12 else "#009a44"
    if lng < 114.10:
        return "#009a44"
    if lng >= 114.19:
        return "#2e6fb7"
    return "#7d3c98"


def point_in_ring(lat, lng, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > lat) != (yj > lat) and \
                lng < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def load_tpu():
    data = json.load(open(os.path.join(ROOT, "assets/night-crystal-tpu.json"),
                          encoding="utf-8"))
    polys = []
    for code, d in data["tpu"].items():
        for poly in d.get("polys", []):
            xs = [p[0] for p in poly[0]]
            ys = [p[1] for p in poly[0]]
            polys.append((min(xs), max(xs), min(ys), max(ys),
                          d["color"], poly))
    return data.get("version", ""), polys


def corridor_of_coord(lat, lng, polys):
    """回傳 (大方向, 方法)；方法 tpu／coord。"""
    for minx, maxx, miny, maxy, color, poly in polys:
        if lng < minx or lng > maxx or lat < miny or lat > maxy:
            continue
        if point_in_ring(lat, lng, poly[0]) and not any(
                point_in_ring(lat, lng, h) for h in poly[1:]):
            return COLOR_CORRIDOR[color], "tpu"
    return COLOR_CORRIDOR[region_color_of_coord(lat, lng)], "coord"


def loop_point_stop(dest_tc, seq, stops):
    """循環線：目的地「長沙灣（循環線）」對應站序入面循環點站。
    優先站名主體相同，其次包含關係；搵唔到回 None（用尾站）。"""
    base = re.sub(r"[（(]循環線[）)]", "", dest_tc).strip()
    base = re.sub(r"\[[^\]]*\]", "", base).strip()
    base = re.split(r"[/／]", base)[0].strip()
    base_main = re.split(r"[（(,，]", base)[0].strip()
    if not base:
        return None
    def main(name):
        return re.split(r"[（(,，]", name)[0].strip()
    exact = [h for h in seq if main(stops[h][0]) in (base, base_main)]
    if exact:
        return exact[len(exact) // 2]
    contains = [h for h in seq if base_main and base_main in stops[h][0]]
    if contains:
        return contains[len(contains) // 2]
    # 站名對唔上循環點（例如 286A 長沙灣、224X 尖沙咀東）：
    # 用離開出總站最遠嘅站近似循環點，好過用尾站（即開出總站）判錯區。
    try:
        lat0, lng0 = float(stops[seq[0]][2]), float(stops[seq[0]][3])
        def dist(h):
            lat, lng = float(stops[h][2]), float(stops[h][3])
            return math.hypot((lat - lat0) * 111000, (lng - lng0) * 102000)
        return max(seq, key=dist)
    except (TypeError, ValueError, IndexError, KeyError):
        return None


def build():
    kmb = json.load(open(os.path.join(ROOT, "assets/kmb-data.json"),
                         encoding="utf-8"))
    stops = kmb["stops"]
    route_stops = kmb["routeStops"]
    version, polys = load_tpu()
    by_dest = defaultdict(Counter)
    methods = Counter()
    circular = Counter()
    for r in kmb["routes"]:
        key = f"{r['route']}|{r['bound']}|{r['service_type']}"
        seq = route_stops.get(key) or []
        if not seq:
            continue
        dest = (r.get("dest_tc") or "").strip()
        if not dest:
            continue
        hex_id = seq[-1]
        if "循環線" in dest:
            lp = loop_point_stop(dest, seq, stops)
            if lp:
                hex_id = lp
                circular["loop_point"] += 1
            else:
                circular["tail_fallback"] += 1
        s = stops.get(hex_id)
        if not s:
            continue
        try:
            lat, lng = float(s[2]), float(s[3])
        except (TypeError, ValueError, IndexError):
            continue
        corridor, method = corridor_of_coord(lat, lng, polys)
        by_dest[dest][corridor] += 1
        methods[method] += 1
    # 官網合併名／特殊路線目的地，座標判定唔到，明確列出：
    # 「機場及港珠澳大橋」係 search.kmb.hk 合併寫法，兩者都新界西；
    # 星光大道喺尖沙咀，PN 特殊路線站序尾站唔係目的地。
    ALIASES = {"機場及港珠澳大橋": "新界西", "星光大道": "九龍／將軍澳"}
    table, ambiguous = {}, {}
    for dest, counter in sorted(by_dest.items()):
        if len(counter) == 1:
            table[dest] = next(iter(counter))
        else:
            ambiguous[dest] = dict(counter)
    for dest, corridor in ALIASES.items():
        table[dest] = corridor
        ambiguous.pop(dest, None)
    # 邊界／尾站座標唔代表目的地嘅人工覆寫（2026-12-30 對照發現，
    # 待 Lo 核對）：葵青南（麗瑤／祖堯／葵芳／荔景）TPU 對照落美孚
    # 一帶判九龍，但走廊大方向屬新界西；古洞北／落馬洲站屬北區
    # 新界東，座標後備經度偏西判新界西；清水灣經將軍澳走廊，
    # 座標後備緯度低判港島；中環碼頭／北角酒店係 PN 特殊路線，
    # 站序尾站係開出地唔係目的地。九龍坑（大埔）同金鐘（海富中心）
    # 則係 TPU 啱、關鍵字錯，保留 TPU 判定。
    OVERRIDES = {
        "葵涌(麗瑤邨)": "新界西", "祖堯": "新界西",
        "葵涌(葵芳邨)": "新界西", "荔景(北)": "新界西",
        "古洞北": "新界東", "古洞北(循環線)": "新界東",
        "落馬洲站 ‧ 福田口岸": "新界東",
        "清水灣": "九龍／將軍澳",
        "中環碼頭": "港島", "北角香港維港凱悅尚萃酒店": "港島",
    }
    for dest, corridor in OVERRIDES.items():
        if dest in table:
            table[dest] = corridor
    # 多地名合併目的地（黃大仙，樂富，廣源，富安花園）尾站只代表
    # 其中一地，不入表，退回關鍵字。
    table.pop("黃大仙，樂富，廣源，富安花園", None)
    payload = {
        "version": version,
        "source": ("Destination corridor precomputed offline: KMB open-data "
                   "terminus coordinates in Planning Department TPU 2021 "
                   "polygons (night-crystal editorial mapping, not official "
                   "boundaries); coordinate-region fallback for airport / "
                   "boundary / rural termini; circular routes use the "
                   "loop-point stop. Ambiguous names omitted."),
        "generatedFrom": kmb.get("generatedAt", ""),
        "corridors": table,
        "ambiguous": ambiguous,
    }
    out = os.path.join(ROOT, "assets/dest-corridors.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(f"destinations={len(by_dest)} table={len(table)} "
          f"ambiguous={len(ambiguous)} methods={dict(methods)} "
          f"circular={dict(circular)}")
    for dest, counter in ambiguous.items():
        print("ambiguous:", dest, dict(counter))
    return payload


if __name__ == "__main__":
    build()
