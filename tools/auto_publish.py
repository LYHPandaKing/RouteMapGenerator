#!/usr/bin/env python3
"""Confidence-gated auto-publish for Waypost special-day records.

Policy (Lo, 2027-01-01): high confidence (>=85, no hard veto) may publish
automatically with source shown; medium/low are quarantined and never enter
route search.  No Cloudflare/external clock: GitHub schedule + watchdog +
manual workflow_dispatch only.  ETA null is never evidence on its own.
"""
import argparse, hashlib, json, os, re, sys
from datetime import datetime, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
HIGH, MEDIUM = 85, 60

def evaluate(rec):
    """Score one event x operator x route x direction record (0-100)."""
    veto, gaps, parts = [], [], {}
    raw = bool(rec.get("raw_saved") and (rec.get("source_ref") or rec.get("source_url")))
    parts["source"] = 15 if raw else 0
    if not raw: veto.append("no archived source"); gaps.append("原文／來源")
    eff = bool(rec.get("effective") or rec.get("service"))
    parts["effective"] = 15 if eff and not rec.get("date_ambiguous") else (7 if eff else 0)
    if not eff: veto.append("effective date/time unclear"); gaps.append("生效時段")
    route_ok = bool(rec.get("company") and rec.get("route") and rec.get("bound")
                    and (rec.get("orig_tc") or rec.get("dest_tc")))
    parts["route_direction"] = 20 if route_ok else (10 if rec.get("route") else 0)
    if not route_ok: veto.append("route/direction unclear"); gaps.append("路線／方向／起訖")
    rate = rec.get("match_rate")
    if rate is None:
        stops = rec.get("stops") or []
        rate = 1.0 if len(stops) >= 2 else 0.0
    parts["stops"] = round(25 * max(0.0, min(1.0, float(rate))))
    if float(rate) < 0.90: veto.append("stop match rate below 90%"); gaps.append("停用／臨時站配對")
    if rec.get("key_stop_unmatched"): veto.append("key terminus/loop unmatched")
    svc, fare = bool(rec.get("service")), rec.get("fare") is not None
    parts["time_fare"] = (8 if svc else 0) + (7 if fare else 0)
    if rec.get("estimated_time_or_fare"): veto.append("time/fare estimated")
    if not svc: gaps.append("服務時間")
    if not fare: gaps.append("車費")
    parts["corroboration"] = 10 if rec.get("corroborated") or rec.get("authoritative_complete") else (5 if raw else 0)
    if rec.get("contradiction"): veto.append("sources contradict"); gaps.append("來源矛盾")
    if rec.get("golden_regression") is False: veto.append("golden regression failed")
    score = sum(parts.values())
    tier = "high" if score >= HIGH and not veto else ("medium" if score >= MEDIUM and not veto else "low")
    # A vetoed but otherwise substantial record is shown as unverified only
    # when it has an archived source; otherwise it stays fully quarantined.
    if veto and raw and score >= MEDIUM: tier = "medium"
    return {"score": score, "tier": tier, "publish": tier == "high",
            "vetoes": veto, "gaps": gaps, "parts": parts}

def parse_kmb_special_text(text, source_ref=""):
    """Parse the templated KMB special-service notice text (e.g. N272).

    Extracts route, effective date, fixed departures, fare and stop list.
    Anything not found stays empty so evaluate() quarantines it; no guessing.
    """
    t = re.sub(r"[ \t]+", " ", text or "")
    route = ""
    m = re.search(r"(?:^|\n)\s*([A-Z]{0,2}\d{1,3}[A-Z]{0,2})\s*\n[^\n]*(?:節日|特別|通宵)", t)
    if not m: m = re.search(r"路線\s*[:：]?\s*([A-Z]{0,2}\d{1,3}[A-Z]{0,2})", t)
    if m: route = m.group(1)
    date = ""
    m = re.search(r"(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日", t)
    if m: date = f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    times = sorted(set(re.findall(r"\b([01]\d|2[0-3]):([0-5]\d)\b", t)))
    times = [f"{a}:{b}" for a, b in times]
    fare = None
    m = re.search(r"(?:收費|Faretable|Fare)\s*[:：]?\s*\$?\s*(\d+(?:\.\d+)?)", t, re.I)
    if m: fare = float(m.group(1))
    stops = re.findall(r"\(\s*\d+\s*\)\s*([^\[\(\n]+?)\s*\[[A-Z]{2}\d+\]", t)
    ref = source_ref
    if not ref:
        m = re.search(r"\b([A-Z]{3}\d{4}---?\d{3}|[A-Z]{3}\d{4}-\d{3})\b", t)
        ref = m.group(1) if m else ""
    return {"company": "KMB", "route": route, "bound": "O",
            "orig_tc": stops[0].strip() if stops else "",
            "dest_tc": stops[-1].strip() if stops else "",
            "effective": date, "service": ("、".join(times) + " 開出") if times else "",
            "fare": fare, "stops": [[s.strip()] for s in stops],
            "match_rate": 1.0 if len(stops) >= 2 else 0.0,
            "raw_saved": bool(ref), "source_ref": ref,
            "authoritative_complete": bool(route and date and times and fare is not None and stops)}

def _load(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as f: return json.load(f)

def golden(root=ROOT):
    """2026 NYE golden regression: counts + notice completeness."""
    global ROOT
    old, ROOT = ROOT, root
    try:
        sp, dv = _load("assets/special-routes.json"), _load("assets/diversion-routes.json")
    finally:
        ROOT = old
    def stats(d):
        dirs = [x for r in d["routes"] for x in r["directions"]]
        return {"routes": len(d["routes"]), "directions": len(dirs),
                "stops": sum(len(x.get("stops") or []) for x in dirs),
                "notice_complete": sum(1 for x in dirs
                    if (x.get("notice") or {}).get("service")
                    and (x.get("notice") or {}).get("fare") is not None
                    and (x.get("notice") or {}).get("ref"))}
    s, d = stats(sp), stats(dv)
    ok = (s["routes"], s["directions"]) == (15, 17) and (d["routes"], d["directions"]) == (134, 176) \
        and s["notice_complete"] + d["notice_complete"] == 193
    return {"ok": ok, "special": s, "diversion": d,
            "notice_directions": s["notice_complete"] + d["notice_complete"]}

def evaluate_pending():
    """Evaluate captured candidates; publish none without full evidence."""
    pending = os.path.join(ROOT, "assets/special-archive/pending")
    out = []
    if os.path.isdir(pending):
        for name in sorted(os.listdir(pending)):
            if not name.endswith(".json"): continue
            try: cap = json.load(open(os.path.join(pending, name), encoding="utf-8"))
            except Exception: continue
            press = cap.get("press") or []
            for direction in cap.get("directions") or [{}]:
                rec = {"company": cap.get("company"), "route": cap.get("route"),
                       "bound": direction.get("bound") or cap.get("bound"),
                       "orig_tc": cap.get("orig_tc") or cap.get("name_tc"),
                       "dest_tc": cap.get("dest_tc"),
                       "stops": direction.get("stops") or [],
                       "raw_saved": bool(press), "source_ref": press[0].get("title", "") if press else "",
                       "source_url": press[0].get("url", "") if press else "",
                       "effective": "", "service": "", "fare": None,
                       "corroborated": bool(press)}
                ev = evaluate(rec)
                out.append({"id": hashlib.sha1((name + str(rec["bound"])).encode()).hexdigest()[:12],
                            "company": rec["company"], "route": rec["route"],
                            "bound": rec["bound"], "orig_tc": rec["orig_tc"],
                            "dest_tc": rec["dest_tc"], "source_ref": rec["source_ref"],
                            "source_url": rec["source_url"], "file": f"assets/special-archive/pending/{name}",
                            **ev})
    return out

def build_status(write=True):
    g = golden()
    quarantine = evaluate_pending()
    status = {"version": 1, "policy": "high>=85 auto-publish with source; medium/low quarantined",
              "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
              "golden": g, "quarantine": quarantine,
              "counts": {"quarantine": len(quarantine),
                         "medium": sum(1 for q in quarantine if q["tier"] == "medium"),
                         "low": sum(1 for q in quarantine if q["tier"] == "low"),
                         "autoPublishable": sum(1 for q in quarantine if q["publish"])}}
    if write:
        # Fail-closed: golden failure keeps last-good status untouched.
        if not g["ok"]:
            print("::error::golden regression failed; last-good kept", file=sys.stderr)
            return status, False
        path = os.path.join(ROOT, "assets/auto-publish-status.json")
        try:
            old = json.load(open(path, encoding="utf-8"))
            if {k: v for k, v in old.items() if k != "generatedAt"} == \
               {k: v for k, v in status.items() if k != "generatedAt"}:
                status["generatedAt"] = old.get("generatedAt", status["generatedAt"])
        except Exception:
            pass
        with open(path, "w", encoding="utf-8") as f:
            json.dump(status, f, ensure_ascii=False, indent=1)
        # Event model (compatible view over the preserved 2026 NYE archive).
        evdir = os.path.join(ROOT, "assets/events/2026-nye")
        os.makedirs(evdir, exist_ok=True)
        files = {
          "meta.json": {"id": "2026-nye", "title": "2026年除夕",
                        "date": "2026-12-31 至 2027-01-01", "status": "verified",
                        "rawArchive": "assets/diversion-archive/2026-nye/",
                        "collections": ["assets/special-routes.json", "assets/diversion-routes.json"]},
          "parsed.json": {"golden": g, "policy": status["policy"]},
          "routes.json": {"collections": ["assets/special-routes.json", "assets/diversion-routes.json"],
                          "noticeDirections": g["notice_directions"]},
          "quarantine.json": {"items": quarantine},
        }
        for name, data in files.items():
            with open(os.path.join(evdir, name), "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=1)
    return status, g["ok"]

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("cmd", choices=["golden", "build", "parse"])
    ap.add_argument("file", nargs="?"); a = ap.parse_args()
    if a.cmd == "golden":
        g = golden(); print(json.dumps(g, ensure_ascii=False)); sys.exit(0 if g["ok"] else 1)
    if a.cmd == "parse":
        rec = parse_kmb_special_text(open(a.file, encoding="utf-8").read())
        print(json.dumps({**rec, "evaluation": evaluate(rec)}, ensure_ascii=False, indent=1)); sys.exit(0)
    status, ok = build_status()
    print(json.dumps(status["counts"], ensure_ascii=False), "golden", status["golden"]["ok"])
    sys.exit(0 if ok else 1)
