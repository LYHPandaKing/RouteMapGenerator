#!/usr/bin/env python3
"""把除夕通告服務時間及車費入保存版路線資料。

來源（全部原文存 assets/diversion-archive/2026-nye/）：
- 特別線：九巴逐線乘客通告（時間＋車資）、運輸署全表（開出時間／
  口岸線班次及單程收費）、城巴新聞稿＋城巴官方路線車費表。
- 改道線：九巴改道通告生效時段（diversion-kmb-spec.json）、
  運輸署全表城巴／小巴改道時段（diversion-ctb-spec.json 及
  小巴章節）；車費為正常全程／分段車費（九巴官網 getstops
  AirFare、城巴官方車費表、運輸署 GTFS 小巴全程價），
  改道通告本身無另定車資。
每方向加 notice: {service, fare, ref, timetableText, fareText}，
前端揀保存版時自動填入時間表／收費表。
"""
import json
import os

ROOT = os.path.join(os.path.dirname(__file__), "..")
ARCH = os.path.join(ROOT, "assets/diversion-archive/2026-nye")

# 特別線：(company, route, bound) -> (service, departures, fare, ref)
# departures 為固定班次清單；None 表示時段＋班次文字已在 service。
SPECIAL = {
    ("CTB", "4S", "O"): ("2027-01-01 00:30、00:55 由中環（交易廣場）開出",
                         ["00:30", "00:55"], 17.1, "運輸署全表／城巴車費表"),
    ("CTB", "18R", "O"): ("2027-01-01 00:25、00:40 由中環（交易廣場）開出",
                          ["00:25", "00:40"], 22.9, "運輸署全表／城巴車費表"),
    ("CTB", "38S", "I"): ("2027-01-01 00:55、01:05、01:25、01:45 由銅鑼灣（中央圖書館）開出",
                          ["00:55", "01:05", "01:25", "01:45"], 14.0,
                          "運輸署全表／城巴車費表"),
    ("CTB", "N6X", "O"): ("2027-01-01 00:40、00:50 由中環（交易廣場）開出",
                          ["00:40", "00:50"], 17.1, "運輸署全表／城巴車費表"),
    ("CTB", "NB3", "O"): ("2027-01-01 00:20–05:20 由屯門碼頭開出，60分鐘一班；"
                          "屯門市廣場特快 00:10–02:20，20–60分鐘一班",
                          None, 24.2, "運輸署全表"),
    ("CTB", "NB3", "I"): ("2027-01-01 01:10–06:10 由深圳灣口岸開出，60分鐘一班；"
                          "往屯門市廣場特快 00:40–02:40",
                          None, 24.2, "運輸署全表"),
    ("CTB", "R22", "O"): ("2027-01-01 00:30 由迪士尼樂園開出",
                          ["00:30"], 39.8, "運輸署全表／城巴車費表"),
    ("CTB", "R11", "O"): ("2027-01-01 00:30 由迪士尼樂園開出",
                          ["00:30"], 39.8, "運輸署全表／城巴車費表"),
    ("CTB", "B13S", "O"): ("2027-01-01 00:50–05:00 由中環開出，30–60分鐘一班",
                           None, 53.7, "運輸署全表"),
    ("CTB", "B13S", "I"): ("2027-01-01 01:00–05:00 由皇崗口岸開出，30–60分鐘一班",
                           None, 53.7, "運輸署全表"),
    ("KMB", "N43", "O"): ("2027-01-01 00:55、01:20 由荃灣站開出",
                          ["00:55", "01:20"], 12.5, "九巴通告 LCK2612-110"),
    ("KMB", "N64P", "O"): ("2027-01-01 00:40、01:10、01:40、02:10 由大埔墟站開出",
                           ["00:40", "01:10", "01:40", "02:10"], 11.2,
                           "九巴通告 STD2701-008"),
    ("KMB", "N243", "O"): ("2027-01-01 01:30、01:50、02:10 由青衣站開出",
                           ["01:30", "01:50", "02:10"], 8.1,
                           "九巴通告 LCK2612-111"),
    ("KMB", "N272", "O"): ("2027-01-01 01:30、02:00、02:30 由大學站開出",
                           ["01:30", "02:00", "02:30"], 8.1,
                           "九巴通告 STD2612-046"),
    ("KMB", "N600", "O"): ("2027-01-01 00:30、01:00、01:30 由中環（林士街）開出",
                           ["00:30", "01:00", "01:30"], 22.7,
                           "九巴通告 KBD2701-002"),
    ("KMB", "N603", "O"): ("2027-01-01 00:50、01:20、01:50 開出"
                           "（路面未重開時由干諾道中機利文街臨時總站開出）",
                           ["00:50", "01:20", "01:50"], 22.7,
                           "九巴通告 KBD2701-001"),
    ("NLB", "NB2", "O"): ("2027-01-01 00:30–06:30 由深圳灣口岸開出，30–60分鐘一班",
                          None, 23.7, "運輸署全表"),
}

# 九巴改道以外嘅延長／加強通告（附註入 service）
KMB_EXTRA = {
    "1A": "；延長服務：往秀茂坪至 01:30，20分鐘一班（KBD2612-104）",
    "5C": "；延長服務：往慈雲山（中）至 01:30，20分鐘一班（KBD2612-104）",
    "6": "；延長服務：尖沙咀碼頭 00:35–01:30（LCK2612-094）",
    "215X": "；延長服務：九龍站開出至 01:00（KBD2612-104）",
    "281A": "；延長服務：九龍站開出至 01:00（STD2612-040）",
    "296D": "；延長服務：九龍站開出至 01:00，25–30分鐘一班（KBD2612-102）",
    "HK1": "；延長服務時段 23:00–00:00（LCK2612-059），19:30 起暫停（運輸署全表）",
    "260X": "；延長服務：往寶田至 01:30，15分鐘一班（運輸署全表）",
}

GMB_PERIOD = {
    "HKI": "2026-12-31 19:00 至 2027-01-01 05:00（視乎實際情況，運輸署全表）",
    "KLN": "2026-12-31 18:00 起直至道路重開（運輸署全表）",
    "NT": "2026-12-31 18:00 起直至道路重開（運輸署全表）",
}


def load(name):
    with open(os.path.join(ARCH, name), encoding="utf-8") as f:
        return json.load(f)


def fare_text(orig_tc, orig_en, dest_tc, dest_en, sections):
    """sections: [(from_tc, from_en, fare)]，第一行全程。"""
    lines = []
    for tc, en, fare in sections:
        lines.append(f"由{tc}往{dest_tc} | From {en} to {dest_en} | ${fare:.1f}")
    return "\n".join(lines)


def timetable_text(service, departures, orig_tc, orig_en):
    lines = ["[2027年1月1日凌晨 New Year's Day early morning]"]
    if departures:
        lines += departures
    else:
        lines.append(f"!{service}")
    return "\n".join(lines)


def main():
    kmb_fares = load("kmb-airfares-20270101.json")
    ctb_rows = load("citybus-fares-20270101.json")["rows"]
    ctb_fare = {}
    for row in ctb_rows:
        try:
            ctb_fare.setdefault(row[0], float(row[4]))
        except (IndexError, ValueError):
            pass
    gmb_fare = load("gmb-fares-20270101.json")["fullFare"]

    kmb_spec = load("diversion-kmb-spec.json")
    kmb_period = {}
    for notice in kmb_spec["notices"]:
        for route in notice["routes"]:
            kmb_period[route] = (notice["time"], notice["ref"])
    ctb_spec = load("diversion-ctb-spec.json")
    ctb_period = {}
    for route, spec in ctb_spec["routes"].items():
        times = []
        for d in spec["directions"]:
            if d.get("time") and d["time"] not in times:
                times.append(d["time"])
        if times:
            ctb_period[route] = "；".join(times)

    stats = {"special": 0, "diversion": 0, "fare": 0, "missing": []}

    for fname in ("special-routes.json", "diversion-routes.json"):
        path = os.path.join(ROOT, "assets", fname)
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        for route in data["routes"]:
            company, no = route["company"], route["route"]
            for d in route["directions"]:
                key = (company, no, d["bound"])
                if fname.startswith("special"):
                    service, deps, fare, ref = SPECIAL[key]
                    sections = [(d["orig_tc"], d["orig_en"], fare)]
                    # 九巴特別線分段（如 N600/N603 東隧分段）由 AirFare 補
                    bound_no = 1 if d["bound"] == "O" else 2
                    air = kmb_fares.get(f"{no}|{bound_no}") if company == "KMB" else None
                    if air and len(air) > 1:
                        sections = [(a[0], a[1], a[2]) for a in air]
                    d["notice"] = {
                        "service": service, "fare": fare, "ref": ref,
                        "timetableText": timetable_text(
                            service, deps, d["orig_tc"], d["orig_en"]),
                        "fareText": fare_text(d["orig_tc"], d["orig_en"],
                                              d["dest_tc"], d["dest_en"],
                                              sections),
                    }
                    stats["special"] += 1
                    stats["fare"] += 1
                    continue
                # 改道版
                if company == "KMB":
                    period, ref = kmb_period.get(
                        no, ("2026-12-31 除夕封路期間", "九巴改道通告"))
                    service = f"改道生效：{period}" + KMB_EXTRA.get(no, "")
                    ref = f"九巴通告 {ref}"
                    bound_no = 1 if d["bound"] == "O" else 2
                    air = (kmb_fares.get(f"{no}|{bound_no}")
                           or kmb_fares.get(f"{no}|{3 - bound_no}"))
                    sections = [(a[0], a[1], a[2]) for a in air] if air else []
                    fare = sections[0][2] if sections else None
                elif company == "CTB":
                    period = ctb_period.get(
                        no, "2026-12-31 除夕封路期間（運輸署全表）")
                    service = f"改道生效：{period}"
                    if no == "H2K":
                        service += "；延長服務至 2027-01-01 00:30，30分鐘一班"
                    if no == "X15":
                        service += "；2027-01-01 01:00 往中環額外班次"
                    ref = "運輸署全表／城巴車費表"
                    # 聯營線城巴車費表無列，全程價由九巴官網 AirFare
                    # 2027-01-01 擷取：900 $22.0、960/961 $24.0、978 $27.9
                    fare = ctb_fare.get(no) or {
                        "900": 22.0, "960": 24.0, "961": 24.0,
                        "978": 27.9}.get(no)
                    sections = [(d["orig_tc"], d["orig_en"], fare)] if fare else []
                elif company == "GMB":
                    region = (d.get("key") or "").split("-")[0]
                    service = f"改道生效：{GMB_PERIOD.get(region, '')}"
                    if no == "74":
                        service += "；延長服務至 01:30，15–30分鐘一班"
                    ref = "運輸署全表／GTFS車費"
                    fare = gmb_fare.get(f"{region}|{no}")
                    sections = [(d["orig_tc"], d["orig_en"], fare)] if fare else []
                else:
                    service, ref, fare, sections = "", "", None, []
                if fare is None:
                    stats["missing"].append(f"{company} {no} {d['bound']}")
                else:
                    stats["fare"] += 1
                d["notice"] = {
                    "service": service, "fare": fare, "ref": ref,
                    "timetableText": "[2026年除夕改道 New Year's Eve diversion]\n"
                                     f"!{service}",
                    "fareText": fare_text(d["orig_tc"], d["orig_en"],
                                          d["dest_tc"], d["dest_en"],
                                          sections) if sections else "",
                }
                stats["diversion"] += 1
        data["noticeInfo"] = ("每方向 notice 含通告服務時間／改道生效時段、"
                              "車費、來源及可填入路線圖嘅時間表／收費表文字；"
                              "由 tools/build_notice_times_fares.py 生成")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        print(fname, "done")
    print(stats)


if __name__ == "__main__":
    main()
