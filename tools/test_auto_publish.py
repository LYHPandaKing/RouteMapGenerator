#!/usr/bin/env python3
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from auto_publish import evaluate, golden, parse_kmb_special_text

base = dict(company="KMB", route="N272", bound="O", orig_tc="大學站", dest_tc="白石角",
            effective="2027-01-01", service="01:30、02:00、02:30 開出", fare=8.1,
            stops=[["大學站"], ["白石角"]], match_rate=1.0, raw_saved=True,
            source_ref="STD2612-046", authoritative_complete=True)
assert evaluate(base)["publish"] and evaluate(base)["score"] >= 85
mid = dict(base, fare=None, service="", authoritative_complete=False)
assert not evaluate(mid)["publish"] and evaluate(mid)["tier"] in ("medium", "low")
low = dict(base, raw_saved=False, source_ref="", contradiction=True)
assert not evaluate(low)["publish"] and evaluate(low)["vetoes"]
poor = dict(base, match_rate=0.5)
assert not evaluate(poor)["publish"]
text = """N272
節日通宵服務
開辦日期 2027年1月1日
時間表 大學站開：01:30, 02:00, 02:30
收費 $8.10
(1) 大學站巴士總站[ST905] (2) 白石角[PA141] (18) 大學站巴士總站[ST900]
STD2612-046"""
rec = parse_kmb_special_text(text)
assert rec["route"] == "N272" and rec["fare"] == 8.1 and "01:30" in rec["service"], rec
assert evaluate(rec)["publish"], evaluate(rec)
g = golden(); assert g["ok"], g
print("auto-publish tests ok", g)
