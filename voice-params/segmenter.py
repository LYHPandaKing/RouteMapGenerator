"""通用中文報站分段：按標點、常用詞組、站名後綴、數字線，目標每段 3-8 字。
日後 open data 任意站名/文字自動分段，唔倚賴人手標記。"""
import re

# 固定詞組（長優先匹配，唔拆開）
PHRASES = sorted([
 "各位乘客","歡迎乘搭","歡迎乘坐","九龍巴士公司","巴士公司","本班車將由","本班車已到達","本班車已經到達",
 "中途將有","廣播","提示各位乘客","請各位乘客","祝各位旅途愉快","旅途愉快","下一站係","下一站是","下一站",
 "九龍巴士有限公司","城巴有限公司","龍運巴士有限公司","新大嶼山巴士有限公司","有限公司",
 "多謝乘搭","多謝乘坐","轉車站","巴士總站","公共運輸交匯處","運輸交匯處","鐵路站","地鐵站","輕鐵站",
 "醫院","學校","書院","商場","公園","圖書館","體育館","泳池","街市","郵政局","警署","消防局",
 "開往","前往","到達","落車","下車","上車","轉乘","請注意","請小心","車門","即將","已經",
], key=len, reverse=True)

# 站名/地名後綴：到後綴為止成段（邨/站/街/道/灣/邨名等）
SUFFIXES = ["公共運輸交匯處","運輸交匯處","轉車站","總站","醫院","書院","商場","中心","廣場","大廈","屋苑",
 "邨","站","街","道","路","巷","里","灣","角","涌","塘","圍","村","樓","閣","苑","庭","軒","峰","臺","台","場","園","校","局","署","橋","隧道","碼頭","機場","口岸"]

PUNCT = "，。；：！？、"
NUM_LINE = re.compile(r"([零一二三四五六七八九十百千萬兩0-9A-Za-z]+線)")

def _split_sentence(s):
    """一句內按詞組/後綴/數字線切，目標 3-8 字。"""
    segs, i, n = [], 0, len(s)
    while i < n:
        # 數字線：如十六線、290A線，連同前面未切嘅短段合併處理由下方長度控制
        m = NUM_LINE.match(s, i)
        if m and len(m.group(1)) >= 2:
            segs.append(m.group(1)); i = m.end(); continue
        # 固定詞組
        hit = next((p for p in PHRASES if s.startswith(p, i)), None)
        if hit:
            # 詞組後緊跟後綴地名時唔好黏太長
            segs.append(hit); i += len(hit); continue
        # 向前搵最近後綴，5-8字內成段（站名）
        best = None; best_compound=None
        for j in range(i+2, min(n, i+8)):
            for suf in SUFFIXES:
                if s.startswith(suf, j) and j+len(suf)-i <= 8:
                    if len(suf)>=2: best_compound=j+len(suf)
                    elif best is None: best=j+len(suf)
        best = best_compound or best
        if best:
            segs.append(s[i:best]); i = best; continue
        # 無線索：取 5 字（尾段不足合併）
        take = 5 if n-i > 7 else n-i
        segs.append(s[i:i+take]); i += take
    # 合併太短段（<3字）去前段，除非前段已>=7
    out=[]
    for seg in segs:
        if out and len(seg) < 3 and len(out[-1]) < 7 and not NUM_LINE.fullmatch(seg) and seg not in ("開往","前往","到達"):
            out[-1]+=seg
        elif out and len(out[-1]) < 3 and out[-1] not in ("開往","前往","到達"):
            out[-1]+=seg
        else:
            out.append(seg)
    # 再拆過長段 >8：按5-6字
    final=[]
    for seg in out:
        while len(seg) > 8:
            final.append(seg[:6]); seg=seg[6:]
        if seg: final.append(seg)
    return final

def segment(text):
    """回傳 [(段文字, 段後停頓秒)]。句號後長停頓，逗號中，段間短。"""
    parts = re.split(r"([，。；：！？])", text)
    result=[]
    buf=""
    for part in parts:
        if part in PUNCT:
            if buf:
                segs=_split_sentence(buf)
                for k,seg in enumerate(segs):
                    pause = 0.45 if part in "。！？" else 0.30
                    if k < len(segs)-1: pause=0.18
                    result.append((seg,pause))
                buf=""
        else:
            buf+=part
    # 逗號兩邊合併唔超過8字就成一段（如各位乘客，歡迎乘搭）
    merged=[]
    for seg,pause in result:
        if merged and merged[-1][1]==0.30 and len(merged[-1][0])+len(seg)<=8:
            merged[-1]=(merged[-1][0]+"，"+seg,pause)
        else: merged.append((seg,pause))
    result=merged
    if buf:
        segs=_split_sentence(buf)
        for k,seg in enumerate(segs):
            result.append((seg, 0.18 if k<len(segs)-1 else 0.0))
    return _pause_rules(result)

def _pause_rules(segs):
    """Lo 2026-12-23 空格標示停頓邏輯（微停頓=0.10s）：
    - 公司名連住讀，後接路線號碼前微停頓：九龍巴士公司 十六線
    - 將由+起點站名連讀唔停，方向詞前後微停頓，目的地站名前微停頓：
      本班車將由旺角柏景灣 開往 藍田廣田邨
    - 中途將有 廣播：停頓喺「將有」後，唔好中途/將有/廣播逐段斷
    - 一般詞組段間 0.12s，逗號 0.32s，句號 0.48s
    """
    # 1) 合併 將由/由 + 起點站名（連讀，段內唔停）
    out=[]; i=0
    while i < len(segs):
        seg,pause = segs[i]
        if seg.endswith("將由") and i+1 < len(segs) and segs[i+1][0] not in ("開往","前往"):
            out.append((seg+segs[i+1][0], segs[i+1][1])); i+=2; continue
        if seg == "中途將有廣播":
            out.append(("中途將有",0.10)); out.append(("廣播",pause)); i+=1; continue
        out.append((seg,pause)); i+=1
    # 2) 按類型定停頓
    res=[]
    for k,(seg,pause) in enumerate(out):
        nxt = out[k+1][0] if k+1 < len(out) else ""
        if pause >= 0.45:
            p=0.48                      # 句號
        elif pause == 0.30 or "，" in seg:
            p=0.32 if pause==0.30 else pause  # 逗號段（已合併者保留原停頓類型）
            if pause < 0.30: p=0.12
        elif seg.endswith("公司") or seg.endswith("有限公司"):
            p=0.10                      # 公司名後、路線號碼前微停頓
        elif seg in ("開往","前往") or nxt in ("開往","前往"):
            p=0.10                      # 方向詞前後微停頓（站名前少少間隔）
        elif seg == "中途將有":
            p=0.10                      # 中途將有 廣播
        elif pause == 0:
            p=0.0
        else:
            p=0.12                      # 一般詞組段間
        res.append((seg,p))
    if res: res[-1]=(res[-1][0],0.0)
    return res

if __name__=="__main__":
    tests=[
     "各位乘客，歡迎乘搭九龍巴士公司十六線。本班車將由旺角柏景灣開往藍田廣田邨。中途將有廣播，提示各位乘客落車。祝各位旅途愉快。",
     "下一站係：九龍城轉車站富豪東方酒店。",
     "下一站係：屯門公路轉車站。",
     "各位乘客，本班車已到達藍田廣田邨總站，請各位乘客落車，多謝乘搭十六線。",
     "下一站係：香港國際機場一號客運大樓。",
     "歡迎乘搭二百九十A線，本班車將由將軍澳彩明苑開往荃灣西站。",
    ]
    for t in tests:
        print(t)
        print(" / ".join(s for s,_ in segment(t)))
