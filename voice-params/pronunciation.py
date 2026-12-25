"""Context pronunciation overrides for Cantonese announcement TTS.

Method (per canto-gen guide + CUHK 粵語審音配詞字庫 principle):
審音配詞 = choose reading by word/context, not per character.
Word-level lexicon first (longest match), then ToJyutping default.
Changed-tone colloquial readings (巴士 si2, 各位 wai2) kept as spoken.
"""
import ToJyutping

# word -> jyutping syllables (context-chosen)
LEXICON = {
    # welcome / announcement fixed phrases
    "各位乘客": "gok3 wai2 sing4 haak3",
    "歡迎乘搭": "fun1 jing4 sing4 daap3",
    "乘搭": "sing4 daap3", "乘客": "sing4 haak3", "乘坐": "sing4 zo6",
    "九龍巴士公司": "gau2 lung4 baa1 si2 gung1 si1",
    "巴士": "baa1 si2",  # loanword changed tone si6->si2
    "本班車將由": "bun2 baan1 ce1 zoeng1 jau4",
    "中途將有廣播": "zung1 tou4 zoeng1 jau5 gwong2 bo3",
    "提示各位乘客落車": "tai4 si6 gok3 wai2 sing4 haak3 lok6 ce1",
    "祝各位旅途愉快": "zuk1 gok3 wai2 leoi5 tou4 jyu4 faai3",  # 愉 jyu4 per CUHK, not jyu6
    "愉快": "jyu4 faai3",
    "下一站係": "haa6 jat1 zaam6 hai6",
    "下一站": "haa6 jat1 zaam6",
    "多謝乘搭": "do1 ze6 sing4 daap3",
    "請各位乘客落車": "cing2 gok3 wai2 sing4 haak3 lok6 ce1",
    # polyphones by context
    "銀行": "ngan4 hong4", "行街": "haang4 gaai1", "行山": "haang4 saan1",
    "重嚟": "zung6 lai4", "好重": "hou2 cung5", "重要": "zung6 jiu3",
    "將軍": "zoeng1 gwan1", "大將": "daai6 zoeng3",
    "中途": "zung1 tou4", "中獎": "zung3 zoeng2", "中國": "zung1 gwok3",
    "長大": "zoeng2 daai6", "好長": "hou2 coeng4", "校長": "haau6 zoeng2",
    "音樂": "jam1 ngok6", "快樂": "faai3 lok6",
    "頭髮": "tau4 faat3", "出發": "ceot1 faat3",
    # numbers / routes
    "十六線": "sap6 luk6 sin3", "六": "luk6",
    # place names in welcome
    "旺角柏景灣": "wong6 gok3 paak3 ging2 waan1",
    "藍田廣田邨": "laam4 tin4 gwong2 tin4 cyun1",
    "開往": "hoi1 wong5",
    "轉車站": "zyun2 ce1 zaam6",
    "總站": "zung2 zaam6",
}
WORDS = sorted(LEXICON, key=len, reverse=True)

def to_jyutping_grouped(text):
    """Return underscore-grouped jyutping per word for JyutVoice jyutping input."""
    out, i = [], 0
    while i < len(text):
        hit = next((w for w in WORDS if text.startswith(w, i)), None)
        if hit:
            out.append(LEXICON[hit].replace(" ", "_")); i += len(hit); continue
        ch = text[i]
        if ch in "，。！？、；：":
            out.append(ch); i += 1; continue
        jp = ToJyutping.get_jyutping_list(ch)
        if jp and jp[0][1]:
            out.append(jp[0][1])
        i += 1
    return " ".join(out)

def to_jyutping_oneword(text):
    """整段連讀：段內所有音節以底線連成一詞（JyutVoice 一詞韻律），
    避免模型喺詞組內自行斷字（如九龍 巴 士 公 司）。
    標點保留為獨立 token 作停頓指令；停頓位置由 segmenter 空格邏輯決定。"""
    grouped = to_jyutping_grouped(text)
    out, cur = [], []
    for tok in grouped.split(" "):
        if tok in "，。！？、；：":
            if cur: out.append("_".join(cur)); cur=[]
            out.append(tok)
        else:
            cur.extend(tok.split("_"))
    if cur: out.append("_".join(cur))
    return " ".join(out)
