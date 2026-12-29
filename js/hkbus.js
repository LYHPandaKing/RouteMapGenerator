/* 香港巴士大典路線匯入：讀取條目原文，分析走線、時間表、
   收費及轉乘優惠的各個年代版本，供使用者逐項選擇套用。
   原則：配對不到年代便留空並警告，不以空日期或舊值冒充；
   無法解析的資料列明數量，不靜默丟棄。 */
const HkbusImport = (() => {
    const API = "https://hkbus.fandom.com/api.php";
    const FETCH_TIMEOUT_MS = 15000;
    const MAX_CONCURRENT = 4;
    const wikitextCache = new Map();
    const expandCache = new Map();
    const searchCache = new Map();

    /* ---------- 網絡：逾時、取消、快取、限併發 ---------- */
    async function fetchJson(params, signal) {
        const controller = new AbortController();
        const onAbort = () => controller.abort();
        if (signal) {
            if (signal.aborted) throw new Error("匯入已取消。");
            signal.addEventListener("abort", onAbort, { once: true });
        }
        const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        try {
            const r = await fetch(`${API}?${new URLSearchParams(params)}`,
                { signal: controller.signal });
            if (!r.ok) throw new Error(`香港巴士大典讀取失敗（${r.status}）。`);
            return await r.json();
        } catch (err) {
            if (signal && signal.aborted) throw new Error("匯入已取消。");
            if (err && err.name === "AbortError")
                throw new Error("香港巴士大典讀取逾時，請稍後再試。");
            throw err;
        } finally {
            clearTimeout(timer);
            if (signal) signal.removeEventListener("abort", onAbort);
        }
    }
    async function mapLimit(items, limit, fn) {
        const out = new Array(items.length);
        let next = 0;
        const workers = Array.from(
            { length: Math.min(limit, items.length) }, async () => {
                while (next < items.length) {
                    const i = next++;
                    out[i] = await fn(items[i], i);
                }
            });
        await Promise.all(workers);
        return out;
    }
    async function fetchWikitext(titles, signal) {
        const out = {};
        const wanted = [...new Set((titles || []).filter(Boolean))];
        const missing = [];
        wanted.forEach(t => {
            if (wikitextCache.has(t)) {
                if (wikitextCache.get(t)) out[t] = wikitextCache.get(t);
            } else missing.push(t);
        });
        for (let i = 0; i < missing.length; i += 40) {
            const batch = missing.slice(i, i + 40);
            const d = await fetchJson({
                action: "query", titles: batch.join("|"),
                prop: "revisions", rvprop: "content", rvslots: "main",
                format: "json", origin: "*", redirects: "1"
            }, signal);
            const norm = {};
            ((d.query || {}).normalized || []).forEach(n => norm[n.from] = n.to);
            ((d.query || {}).redirects || []).forEach(n => norm[n.from] = n.to);
            const byTitle = {};
            Object.values((d.query || {}).pages || {}).forEach(p => {
                if (p.revisions) byTitle[p.title] =
                    p.revisions[0].slots.main["*"];
            });
            batch.forEach(t => {
                let cur = t, guard = 0;
                while (norm[cur] && guard++ < 10) cur = norm[cur];
                const text = byTitle[cur] || byTitle[t] || "";
                if (text) wikitextCache.set(t, text);
                if (text) out[t] = text;
            });
        }
        return out;
    }
    async function expandTemplate(text, signal) {
        const key = String(text || "");
        if (expandCache.has(key)) return expandCache.get(key);
        const d = await fetchJson({
            action: "expandtemplates", text: key, prop: "wikitext",
            format: "json", origin: "*"
        }, signal);
        const out = (d.expandtemplates || {}).wikitext || "";
        expandCache.set(key, out);
        return out;
    }
    async function searchTitles(query, limit, signal) {
        const key = `${query}|${limit}`;
        if (searchCache.has(key)) return searchCache.get(key);
        const d = await fetchJson({ action: "query", list: "search",
            srsearch: query, srlimit: String(limit),
            format: "json", origin: "*" }, signal);
        const titles = (((d.query || {}).search) || []).map(x => x.title);
        searchCache.set(key, titles);
        return titles;
    }

    /* ---------- 文字清洗 ---------- */
    function clean(s) {
        if (!s) return "";
        s = String(s)
            .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, "")
            .replace(/<ref[^>]*\/>/g, "")
            .replace(/<br\s*\/?>/g, " ")
            .replace(/\{\{bt\|([^}|]+)(?:\|([^}|]+))?[^}]*\}\}/g,
                (m, a, b) => b && !b.includes("=") ? `${a}（${b}）` : a)
            .replace(/\{\{bl\|([^}|]+)\|([^}|]+)\|([^}|]+)\}\}/g, "$1（$2）$3")
            .replace(/\{\{bsr?\|([^}|]+)[^}]*\}\}/g, "$1")
            .replace(/\{\{btr\|([^}|]+)[^}]*\}\}/g, "$1鐵路站")
            .replace(/\{\{Af\|([^}|]+)\|([^}|]+)[^}]*\}\}/g, "$1（$2）")
            .replace(/\{\{ptie\|([^}|]+)[^}]*\}\}/g, "$1總站")
            .replace(/\{\{pti\|([^}|]+)(?:\|([^}|]+))?[^}]*\}\}/g,
                (m, a, b) => b && !b.includes("=") ? b : a)
            .replace(/\{\{ptir\|([^}|]+)[^}]*\}\}/g, "$1鐵路站")
            .replace(/\{\{h\|([^}|]+)[^}]*\}\}/g, "$1")
            .replace(/\{\{Dist\|([^}|]+)\|([^}|]+)[^}]*\}\}/g, "$1（$2）")
            .replace(/\{\{L\|\|([^}|]+)[^}]*\}\}/g, "$1")
            .replace(/\{\{MTR\|[^}]*\}\}/g, "")
            .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
            .replace(/\[\[([^\]]+)\]\]/g, "$1");
        /* 巢狀模板逐層由內至外清除 */
        let prev;
        do {
            prev = s;
            s = s.replace(/\{\{[^{}]*\}\}/g, "");
        } while (s !== prev);
        return s.replace(/<[^>]+>/g, "")
            .replace(/'''?/g, "")
            .replace(/&nbsp;/g, " ")
            .replace(/\s+/g, " ").trim();
    }
    function linkTitle(cell) {
        const bt = cell.match(/\{\{bt\|([^}|]+)(?:\|([^}|]+))?/);
        if (bt) return bt[2] && !bt[2].includes("=")
            ? `${bt[1]}（${bt[2]}）總站` : `${bt[1]}總站`;
        const bl = cell.match(/\{\{bl\|([^}|]+)\|([^}|]+)\|([^}|]+)\}\}/);
        if (bl) return `${bl[1]}（${bl[2]}）${bl[3]}`;
        const link = cell.match(/\[\[([^|\]]+)/);
        if (link) return link[1];
        const ptir = cell.match(/\{\{ptir\|([^}|]+)/);
        if (ptir) return ptir[1] + "站";
        const ptie = cell.match(/\{\{ptie\|([^}|]+)/);
        if (ptie) return ptie[1] + "總站";
        const pti = cell.match(/\{\{pti\|([^}|]+)(?:\|([^}|]+))?/);
        if (pti) return pti[2] && !pti[2].includes("=") ? pti[2] : pti[1];
        const bs = cell.match(/\{\{bsr?\|([^}|]+)(?:\|([^}|]+))?/);
        if (bs) return bs[2] && !bs[2].includes("=")
            ? `${bs[1]} (${bs[2]})` : bs[1];
        const af = cell.match(/\{\{Af\|([^}|]+)\|([^}|]+)/);
        if (af) return af[1];
        const btr = cell.match(/\{\{btr\|([^}|]+)/);
        if (btr) return btr[1] + "站";
        return clean(cell);
    }

    /* ---------- 維基表格／模板結構解析 ---------- */
    /* 按巢狀深度切分，模板及連結內的分隔符不作欄位分隔 */
    function splitTopLevel(s, isSep) {
        const parts = [];
        let depth = 0, linkDepth = 0, start = 0;
        for (let i = 0; i < s.length; i++) {
            const two = s.slice(i, i + 2);
            if (two === "{{") { depth++; i++; continue; }
            if (two === "}}") { depth = Math.max(0, depth - 1); i++; continue; }
            if (two === "[[") { linkDepth++; i++; continue; }
            if (two === "]]") { linkDepth = Math.max(0, linkDepth - 1); i++; continue; }
            if (depth === 0 && linkDepth === 0) {
                const sepLen = isSep(s, i);
                if (sepLen) {
                    parts.push(s.slice(start, i));
                    i += sepLen - 1;
                    start = i + 1;
                }
            }
        }
        parts.push(s.slice(start));
        return parts;
    }
    function splitCells(row) {
        return splitTopLevel(String(row || ""), (s, i) => {
            const two = s.slice(i, i + 2);
            if (two === "||" || two === "!!") return 2;
            if (s[i] === "\n" && (s[i + 1] === "|" || s[i + 1] === "!") &&
                s[i + 2] !== "-" && s[i + 2] !== "}") return 2;
            return 0;
        }).map(c => c.trim());
    }
    /* 儲存格屬性：style／rowspan／colspan 等，屬性值可含巢狀模板 */
    function parseCell(raw) {
        let text = String(raw == null ? "" : raw).trim();
        const attrs = {};
        for (;;) {
            const parts = splitTopLevel(text, (s, i) => s[i] === "|" &&
                s[i + 1] !== "|" ? 1 : 0);
            if (parts.length < 2) break;
            const head = parts[0].trim();
            if (!/^(?:[a-zA-Z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s]+)\s*)+$/.test(head))
                break;
            head.replace(/([a-zA-Z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/g,
                (m, k, a, b, c) => { attrs[k.toLowerCase()] = a || b || c || ""; });
            text = parts.slice(1).join("|").trim();
        }
        return { attrs, content: text,
            rowspan: Math.max(1, parseInt(attrs.rowspan, 10) || 1),
            colspan: Math.max(1, parseInt(attrs.colspan, 10) || 1) };
    }
    /* 將表格文字拆成列，處理 rowspan 佔位及 colspan 展開，
       回傳每列的儲存格陣列（佔位格為 null） */
    function tableRows(body) {
        const rows = [];
        const occupied = []; /* 每欄餘下佔位列數 */
        String(body || "").replace(/^\s*\|-/, "")
            .split(/\n\|-/).forEach(chunk => {
            let rowText = chunk.replace(/^\s*[|!]/, "");
            /* 去除列屬性行 */
            rowText = rowText.replace(/^\s*(?:style|class)\s*=[^\n]*\n/, "");
            if (!rowText.trim() || rowText.trim() === "-") return;
            const rawCells = splitCells(rowText)
                .filter((c, i) => i > 0 || c !== "");
            if (!rawCells.length) return;
            const cells = [];
            let col = 0;
            const placeOccupied = () => {
                while (occupied[col] > 0) { cells[col] = null; col++; }
            };
            rawCells.forEach(raw => {
                placeOccupied();
                const cell = parseCell(raw);
                cells[col] = cell;
                for (let k = 1; k < cell.colspan; k++)
                    cells[col + k] = { ...cell, content: cell.content,
                        colspanSpan: true };
                if (cell.rowspan > 1)
                    for (let k = 0; k < cell.colspan; k++)
                        occupied[col + k] = cell.rowspan;
                col += cell.colspan;
            });
            placeOccupied();
            for (let i = 0; i < occupied.length; i++)
                if (occupied[i] > 0) occupied[i]--;
            rows.push(cells);
        });
        return rows;
    }
    function extractTemplates(text) {
        const out = [];
        const s = String(text || "");
        for (let i = 0; i < s.length - 1; i++) {
            if (s.slice(i, i + 2) !== "{{") continue;
            let depth = 0, j = i;
            for (; j < s.length - 1; j++) {
                const two = s.slice(j, j + 2);
                if (two === "{{") { depth++; j++; }
                else if (two === "}}") { depth--; j++; if (!depth) break; }
            }
            if (depth) break;
            const raw = s.slice(i, j + 1);
            const inner = s.slice(i + 2, j - 1);
            const parts = splitTopLevel(inner,
                (t, k) => t[k] === "|" ? 1 : 0);
            const params = {};
            const positional = [];
            parts.slice(1).forEach(p => {
                const eq = p.indexOf("=");
                const key = eq > 0 ? p.slice(0, eq).trim() : "";
                if (key && /^[A-Za-z0-9_\u4e00-\u9fff -]+$/.test(key) &&
                    !key.includes("{{"))
                    params[key] = p.slice(eq + 1).trim();
                else positional.push(p.trim());
            });
            out.push({ name: (parts[0] || "").trim(), params, positional,
                raw, index: i });
            i = j;
        }
        return out;
    }
    /* 資訊框欄位精確擷取：欄名完全相同才採用，
       尾欄（其後直接是 }}）亦可讀取 */
    function infoboxFields(page) {
        const known = ["name", "engname", "formername", "othername",
            "kmbname", "ctbname", "tdname", "nlbname", "gmbname",
            "coord", "coordinates", "lat", "long", "lng", "latitude",
            "longitude", "座標"];
        let best = null, bestScore = -1;
        extractTemplates(page).forEach(tpl => {
            const keys = Object.keys(tpl.params);
            const score = keys.filter(k => known.includes(k)).length +
                (/資訊|infobox|車站|總站/i.test(tpl.name) ? 2 : 0);
            if (score > bestScore && keys.length) {
                bestScore = score; best = tpl.params;
            }
        });
        return bestScore > 0 ? best : {};
    }

    /* ---------- 章節標題正規化及別名 ---------- */
    function normalizeHeading(s) {
        return clean(s).replace(/[\s　]/g, "")
            .replace(/[（(].*?[）)]/g, "")
            .replace(/[：:。．.]+$/, "");
    }
    const SECTION_ALIASES = [
        ["routeHist", ["過往行車路線", "歷年行車路線", "過往走線", "歷年走線",
            "過往路線", "歷史走線"]],
        ["ttHist", ["過往服務時間及班次", "歷年服務時間及班次", "過往班次",
            "歷年班次", "過往時間表", "歷年時間表", "過往服務時間"]],
        ["fareHist", ["歷年收費", "過往收費", "歷年車費", "收費歷史",
            "歷年票價"]],
        ["interchange", ["巴士轉乘優惠", "轉乘優惠", "八達通轉乘優惠",
            "轉乘優惠計劃"]],
        ["route", ["行車路線", "走線", "路線及站點", "行車路線及站點",
            "途經站點", "站點"]],
        ["tt", ["服務時間及班次", "服務時間", "班次", "時間表",
            "服務時間及班次表"]],
        ["fare", ["收費", "車費", "票價", "收費表", "車費表"]]
    ];
    function sectionKind(heading) {
        const h = normalizeHeading(heading);
        for (const [kind, names] of SECTION_ALIASES)
            if (names.includes(h)) return kind;
        return "";
    }
    function splitSections(txt) {
        const sections = {};
        const headings = [];
        const parts = String(txt || "").split(/(?:^|\n)==(?!=)\s*([^=\n]+?)\s*==(?!=)/);
        for (let i = 1; i < parts.length; i += 2) {
            const title = clean(parts[i]);
            const body = parts[i + 1] || "";
            headings.push(title);
            const kind = sectionKind(title);
            if (kind && !sections[kind])
                sections[kind] = { title, body };
            else if (kind)
                sections[kind].body += "\n" + body;
        }
        return { sections, headings };
    }
    function subsectionSplit(body) {
        const parts = String(body || "")
            .split(/(?:^|\n)===(?!=)\s*([^=\n]+?)\s*===(?!=)/);
        const subs = [{ label: "", body: parts[0] || "" }];
        for (let i = 1; i < parts.length; i += 2)
            subs.push({ label: clean(parts[i]), body: parts[i + 1] || "" });
        return subs;
    }

    /* ---------- 日期及年代配對 ---------- */
    function parseDateLabel(label) {
        const s = String(label || "");
        const dates = [...s.matchAll(
            /(\d{4})年(?:(\d{1,2})月)?(?:(\d{1,2})日)?/g)]
            .map(m => ({ y: +m[1], m: m[2] ? +m[2] : null,
                d: m[3] ? +m[3] : null,
                num: (+m[1]) * 10000 + (m[2] ? +m[2] : 1) * 100 +
                    (m[3] ? +m[3] : 1),
                precision: m[3] ? 3 : m[2] ? 2 : 1 }));
        const iso = [...s.matchAll(/(\d{4})-(\d{1,2})-(\d{1,2})/g)]
            .map(m => ({ y: +m[1], m: +m[2], d: +m[3],
                num: (+m[1]) * 10000 + (+m[2]) * 100 + (+m[3]),
                precision: 3 }));
        const all = dates.length ? dates : iso;
        if (!all.length) return null;
        const isRange = all.length > 1 && /至|－|—|–|~|～/.test(s);
        return { start: all[0], end: isRange ? all[all.length - 1] : null };
    }
    function dateOf(label) {
        const p = parseDateLabel(label);
        if (!p || !p.start.d) return "";
        return `${p.start.d} / ${p.start.m} / ${p.start.y}`;
    }
    /* 按年代配對：完全相同日期優先，其次涵蓋該日期的範圍，
       其次該日期當時生效的最近版本。無日期不以空字串配對，
       只接受標籤語意相同（現行／停辦前）或唯一版本。 */
    function pairVersionIndex(routeLabel, versions) {
        if (!versions || !versions.length) return -1;
        const routeDate = parseDateLabel(routeLabel);
        const parsed = versions.map(v => parseDateLabel(v.label));
        if (routeDate) {
            let idx = parsed.findIndex(p => p &&
                p.start.num === routeDate.start.num);
            if (idx >= 0) return idx;
            idx = parsed.findIndex(p => p && p.end &&
                p.start.num <= routeDate.start.num &&
                routeDate.start.num <= p.end.num);
            if (idx >= 0) return idx;
            let best = -1, bestNum = -1;
            parsed.forEach((p, i) => {
                if (p && p.start.num <= routeDate.start.num &&
                    (!p.end || routeDate.start.num <= p.end.num) &&
                    p.start.num > bestNum) {
                    best = i; bestNum = p.start.num;
                }
            });
            return best;
        }
        const label = String(routeLabel || "");
        const keyword = /現行|現時/.test(label) ? /現行|現時/
            : /停辦前|取消前|停辦時/.test(label) ? /停辦前|取消前|開辦至取消|停辦時/
            : null;
        if (keyword) {
            const idx = versions.findIndex(v => keyword.test(v.label));
            if (idx >= 0) return idx;
        }
        if (versions.length === 1 && !parseDateLabel(versions[0].label))
            return 0;
        return -1;
    }

    /* ---------- 走線表 ---------- */
    function parseRoutemapTables(section, warnings) {
        const tables = [];
        const s = String(section || "");
        const starts = [...s.matchAll(/\{\{RoutemapH/g)].map(m => m.index);
        starts.forEach((start, ti) => {
            const before = s.slice(0, start);
            const headMatches = [...before.matchAll(
                /(?:^|\n)={3,4}\s*([^=\n]+?)\s*={3,4}|(?:^|\n);\s*([^\n]+)|\{\{HideH\|([^}]+)\}\}/g)];
            const lastHead = headMatches[headMatches.length - 1];
            const heading = lastHead
                ? clean(lastHead[1] || lastHead[2] || lastHead[3] || "") : "";
            const rest = s.slice(start);
            const endIdx = rest.indexOf("{{RoutemapF}}");
            const nextIdx = ti + 1 < starts.length
                ? starts[ti + 1] - start : rest.length;
            const body = rest.slice(0,
                endIdx >= 0 ? Math.min(endIdx, nextIdx) : nextIdx);
            const routedata = (body.match(/routedata\s*=\s*([^\n]+)/) || [])[1] || "";
            const firstRow = body.indexOf("\n|-");
            const rows = tableRows(firstRow >= 0 ? body.slice(firstRow) : "");
            /* 表頭定欄：編號／地區／街道／車站名稱／備註 */
            let colMap = null;
            const stops = [];
            let skipped = 0;
            rows.forEach(cells => {
                const texts = cells.map(c => c ? clean(c.content) : "");
                const joined = texts.join(" ");
                if (!colMap && /車站名稱|站名|車站/.test(joined) &&
                    /編號|地區|街道|備註/.test(joined)) {
                    colMap = {};
                    texts.forEach((t, i) => {
                        if (/編號|序號|^#$/.test(t)) colMap.num = i;
                        else if (/地區|區域/.test(t)) colMap.district = i;
                        else if (/街道|道路/.test(t)) colMap.street = i;
                        else if (/車站名稱|站名|車站/.test(t)) colMap.stop = i;
                        else if (/備註|備注|註/.test(t)) colMap.remark = i;
                    });
                    if (colMap.stop == null) colMap = null;
                    return;
                }
                const numIdx = colMap && colMap.num != null ? colMap.num : 0;
                if (!/^\d+$/.test(texts[numIdx] || "")) return;
                let stopIdx, remarkIdx = -1;
                if (colMap) {
                    stopIdx = colMap.stop;
                    remarkIdx = colMap.remark != null ? colMap.remark : -1;
                } else if (cells.length >= 5) {
                    /* 無表頭的標準格式：編號、地區、街道、站名、備註
                       （其後如有額外欄位亦不影響站名欄） */
                    stopIdx = 3; remarkIdx = 4;
                } else if (cells.length === 4) {
                    /* 編號、地區或街道、站名、備註；或編號、街道、站名、備註 */
                    stopIdx = 2; remarkIdx = 3;
                } else if (cells.length === 3) {
                    /* 編號、站名、備註；如第二欄為街道名而第三欄含
                       車站模板或連結，則第二欄是街道 */
                    const second = texts[1] || "";
                    const thirdRaw = cells[2] ? cells[2].content : "";
                    if (/(街|道|路|公路|隧道)$/.test(second) &&
                        /\{\{(?:bs|bt|pti|bl)/.test(thirdRaw)) {
                        stopIdx = 2;
                    } else { stopIdx = 1; remarkIdx = 2; }
                } else if (cells.length === 2) {
                    stopIdx = 1;
                } else return;
                const stopCell = cells[stopIdx] ? cells[stopIdx].content : "";
                const tc = clean(stopCell);
                if (!tc) { skipped++; return; }
                stops.push({
                    tc, title: linkTitle(stopCell),
                    remark: remarkIdx >= 0 && cells[remarkIdx]
                        ? clean(cells[remarkIdx].content) : "",
                    mtr: /\{\{MTR\|/.test(stopCell),
                    en: "", lat: null, long: null
                });
            });
            if (skipped && warnings)
                warnings.push(`走線表有 ${skipped} 列未能讀取站名，已略過。`);
            if (stops.length)
                tables.push({ routedata: clean(routedata), heading, stops });
        });
        return tables;
    }
    const SPECIAL_RE = /特別班次|特別服務|晨早|黃昏|繁忙時間|疏導|通宵特別|學校|考試/;
    function classifyTable(table, chunkLabel) {
        const text = `${table.heading || ""} ${table.routedata || ""} ${chunkLabel || ""}`;
        const dest = (text.match(/往([^往，。；\s]+)/) || [])[1] || "";
        const origin = (text.match(/由([^，。；\s]+?)開出/) || [])[1] || "";
        let dir = "";
        if (/去程|上行|往外|出市區/.test(text)) dir = "outbound";
        else if (/回程|下行|返程/.test(text)) dir = "inbound";
        return { special: SPECIAL_RE.test(text), dest, origin, dir };
    }
    function terminiReversed(a, b) {
        if (!a.length || !b.length) return false;
        const norm = s => (s || "").replace(/[（）()\s]/g, "")
            .replace(/(巴士)?總站$/, "");
        const eq = (x, y) => x && y &&
            (norm(x) === norm(y) || norm(x).includes(norm(y)) ||
             norm(y).includes(norm(x)));
        return eq(a[0].tc, b[b.length - 1].tc) ||
            eq(a[a.length - 1].tc, b[0].tc);
    }
    function tablesPair(a, b, chunkLabel) {
        const ca = classifyTable(a, chunkLabel);
        const cb = classifyTable(b, chunkLabel);
        if (ca.special || cb.special) return false;
        if (ca.dir && cb.dir) return ca.dir !== cb.dir;
        if (ca.dest && cb.dest && ca.dest !== cb.dest) return true;
        if (ca.origin && cb.origin && ca.origin !== cb.origin) return true;
        return terminiReversed(a.stops, b.stops);
    }
    function parseRouteVersions(section, cancelled, warnings) {
        const versions = [];
        const fallbackLabel = cancelled ? "停辦前走線" : "現行走線";
        const chunks = [];
        const parts = String(section || "")
            .split(/(?:^|\n)===(?!=)\s*([^=\n]+?)\s*===(?!=)/);
        if (parts.length > 1) {
            if (/\{\{RoutemapH/.test(parts[0]))
                chunks.push({ label: fallbackLabel, body: parts[0] });
            for (let i = 1; i < parts.length; i += 2)
                chunks.push({ label: clean(parts[i]), body: parts[i + 1] || "" });
        } else chunks.push({ label: fallbackLabel, body: section || "" });

        const pushTables = (label, tables, uncertain) => {
            let i = 0;
            while (i < tables.length) {
                const a = tables[i], b = tables[i + 1];
                const ca = classifyTable(a, label);
                if (b && tablesPair(a, b, label)) {
                    const cb = classifyTable(b, label);
                    const swap = ca.dir === "inbound" ||
                        cb.dir === "outbound";
                    versions.push({ label,
                        outbound: swap ? b.stops : a.stops,
                        inbound: swap ? a.stops : b.stops });
                    i += 2;
                } else {
                    const singleLabel = tables.length > 1
                        ? (a.heading && a.heading !== label
                            ? `${label}（${a.heading}）`
                            : ca.special
                                ? `${label}（特別班次）`
                                : `${label}（第${i + 1}表）`)
                        : label;
                    if ((tables.length > 1 || uncertain) &&
                        !ca.special && warnings)
                        warnings.push(
                            `走線「${singleLabel}」未能確定為去程或回程，已列作獨立版本。`);
                    versions.push({ label: singleLabel,
                        outbound: a.stops, inbound: [],
                        special: !!ca.special });
                    i += 1;
                }
            }
        };

        const prefix = c => c.label.replace(/往[^往]*$/, "").trim();
        const consumed = new Set();
        for (let i = 0; i < chunks.length; i++) {
            if (consumed.has(i)) continue;
            const a = chunks[i], b = chunks[i + 1];
            /* 往X／往Y 連續兩節配成雙向；特別班次不作回程 */
            if (b && !consumed.has(i + 1) &&
                /往/.test(a.label) && /往/.test(b.label) &&
                prefix(a) === prefix(b) &&
                !SPECIAL_RE.test(a.label) && !SPECIAL_RE.test(b.label)) {
                const ta = parseRoutemapTables(a.body, warnings);
                const tb = parseRoutemapTables(b.body, warnings);
                if (ta.length && tb.length) {
                    versions.push({
                        label: prefix(a) || fallbackLabel + "（雙向）",
                        outbound: ta[0].stops, inbound: tb[0].stops });
                    /* 兩節內其餘表格（第三表等）獨立列出，不丟棄 */
                    if (ta.length > 1) pushTables(a.label, ta.slice(1));
                    if (tb.length > 1) pushTables(b.label, tb.slice(1));
                    consumed.add(i); consumed.add(i + 1);
                    continue;
                }
            }
            consumed.add(i);
            const chunk = a;
            const hides = chunk.body.split(/\{\{HideH\|([^}]+)\}\}/);
            const subs = hides.length > 1
                ? (/\{\{RoutemapH/.test(hides[0])
                    ? [{ label: chunk.label, body: hides[0] }] : [])
                    .concat(hides.slice(1).reduce((acc, cur, k, arr) => {
                        if (k % 2 === 0) acc.push({ label: clean(cur),
                            body: arr[k + 1] || "" });
                        return acc;
                    }, []))
                : [chunk];
            subs.forEach(sub => {
                const dirParts = sub.body.split(
                    /(?:^|\n)====\s*([^=\n]+?)\s*====|(?:^|\n);\s*([^\n]+)/);
                if (dirParts.length > 3) {
                    const groups = [];
                    const preamble = parseRoutemapTables(dirParts[0] || "",
                        warnings);
                    preamble.forEach(tbl => groups.push(
                        { label: sub.label, table: tbl }));
                    for (let k = 1; k < dirParts.length; k += 3) {
                        const gLabel = clean(dirParts[k] || dirParts[k + 1] || "");
                        const t = parseRoutemapTables(dirParts[k + 2] || "",
                            warnings);
                        t.forEach(tbl => groups.push(
                            { label: gLabel, table: tbl }));
                    }
                    const pairAt = groups.findIndex((g, k) =>
                        groups[k + 1] && /往/.test(g.label) &&
                        /往/.test(groups[k + 1].label) &&
                        g.label !== groups[k + 1].label &&
                        !SPECIAL_RE.test(g.label) &&
                        !SPECIAL_RE.test(groups[k + 1].label));
                    if (pairAt >= 0) {
                        versions.push({ label: sub.label,
                            outbound: groups[pairAt].table.stops,
                            inbound: groups[pairAt + 1].table.stops });
                        groups.forEach((g, k) => {
                            if (k !== pairAt && k !== pairAt + 1)
                                pushTables(g.label || sub.label,
                                    [g.table], true);
                        });
                        return;
                    }
                    if (groups.length) {
                        groups.forEach(g =>
                            pushTables(g.label || sub.label, [g.table],
                                groups.length > 1));
                        return;
                    }
                }
                pushTables(sub.label,
                    parseRoutemapTables(sub.body, warnings));
            });
        }
        /* HideH 往X／往Y 單向版本配成雙向（特別班次除外） */
        const paired = [];
        for (let i = 0; i < versions.length; i++) {
            const a = versions[i], b = versions[i + 1];
            const pre = v => v.label.replace(/往[^往]*$/, "").trim();
            if (b && !a.inbound.length && !b.inbound.length &&
                !a.special && !b.special &&
                /往/.test(a.label) && /往/.test(b.label) &&
                pre(a) && pre(a) === pre(b)) {
                paired.push({ label: pre(a),
                    outbound: a.outbound, inbound: b.outbound });
                i++;
            } else paired.push(a);
        }
        return paired;
    }

    /* ---------- 時間表 ---------- */
    function dayLabelEn(day) {
        if (/[A-Za-z]{3,}/.test(day)) return "";
        const exceptHoliday = /公眾假期除外|假期除外/.test(day);
        const base = day.replace(/[（(][^）)]*除外[）)]/g, "");
        const names = { 一: "Mondays", 二: "Tuesdays", 三: "Wednesdays",
            四: "Thursdays", 五: "Fridays", 六: "Saturdays", 日: "Sundays" };
        let en = "";
        const range = base.match(/星期([一二三四五六日])至(?:星期)?([一二三四五六日])/);
        if (/每日/.test(base)) en = "Daily";
        else if (range) en = `${names[range[1]]} to ${names[range[2]]}`;
        else {
            const parts = [];
            if (/星期六/.test(base)) parts.push("Saturdays");
            if (/星期日/.test(base) || /六[、及和]日/.test(base))
                parts.push("Sundays");
            if (/假期/.test(base)) parts.push("Public Holidays");
            en = parts.length > 1
                ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1]
                : parts[0] || "";
        }
        if (en && exceptHoliday) en += " (except Public Holidays)";
        return en;
    }
    function dayTitle(day) {
        const en = dayLabelEn(day);
        return `[${day}${en ? " " + en : ""}]`;
    }
    const DAY_RE = /星期[一二三四五六日]|每日|公眾假期|假期/;
    function parseFreq(text) {
        const s = String(text || "")
            .replace(/\d{1,2}:\d{2}(?:\s*[-–—至]\s*\d{1,2}:\d{2})?/g, " ");
        let m = s.match(/(?:每|約)?\s*(\d{1,3})\s*(?:[-–—~～至／/]\s*(\d{1,3}))?\s*分鐘/);
        if (m) return m[2] ? `${m[1]}-${m[2]}` : m[1];
        m = s.trim().match(/^(\d{1,3})\s*(?:[-–—~～／/]\s*(\d{1,3}))?$/);
        if (m) return m[2] ? `${m[1]}-${m[2]}` : m[1];
        return null;
    }
    function timeRangeOf(text) {
        const m = String(text || "").match(
            /(\d{1,2}:\d{2})\s*[-–—至]\s*(\d{1,2}:\d{2})/);
        return m ? `${m[1]} - ${m[2]}` : null;
    }
    function parseTimetableTable(tbl) {
        const lines = [];
        const origins = [];
        let pendingDay = null, unparsed = 0, headerRoles = null;
        const body = String(tbl || "")
            .replace(/^\s*\{\|[^\n]*\n/, "")
            .replace(/\n\|\}\s*$/, "");
        const firstRow = body.indexOf("|-");
        const rows = tableRows(firstRow >= 0 ? body.slice(firstRow) : body);
        rows.forEach(cells => {
            const texts = cells.map(c => c ? clean(c.content) : "");
            const joined = texts.filter(Boolean).join(" ");
            if (!joined) return;
            /* 表頭：記錄每欄屬時間、班次或日別，以及方向次序 */
            if (!/\d{1,2}:\d{2}/.test(joined) &&
                !/星期[一二三四五六日]|每日/.test(joined) &&
                (/開出/.test(joined) ||
                 (/班次/.test(joined) && /時間|方向|星期|往/.test(joined)))) {
                headerRoles = texts.map(t => {
                    if (/班次|頻率|間隔/.test(t)) return "freq";
                    if (DAY_RE.test(t)) return "day";
                    if (/開出|往|去程|回程|時間/.test(t)) return "time";
                    return "";
                });
                texts.forEach(t => {
                    const m = t.match(/由(.+?)開出/) ||
                        t.match(/往(.+?)(?:方向|$)/);
                    if (m) origins.push(m[1].trim());
                });
                return;
            }
            if (/不設服務|暫停服務|沒有服務/.test(joined) &&
                DAY_RE.test(joined)) {
                lines.push("!" + joined.replace(/\s+/g, "")
                    .replace(/\}$/, "").replace(/。$/, ""));
                return;
            }
            /* 日別可與時間同行，亦可獨佔一行 */
            const dayCell = texts.find(t => DAY_RE.test(t) &&
                !/\d{1,2}:\d{2}/.test(t) && t.length <= 30);
            const timeCells = [];
            const freqCells = [];
            texts.forEach((t, i) => {
                if (!t || t === dayCell) return;
                const role = headerRoles ? headerRoles[i] : "";
                const isTime = /\d{1,2}:\d{2}/.test(t) ||
                    /^[－—-]$/.test(t);
                const freq = parseFreq(t);
                if (role === "freq" && freq) freqCells.push({ i, freq });
                else if (role === "time" && (isTime || freq))
                    timeCells.push({ i, t, freqInCell: freq });
                else if (isTime) timeCells.push({ i, t, freqInCell: freq });
                else if (freq && /\d/.test(t)) freqCells.push({ i, freq });
            });
            if (!timeCells.length && !freqCells.length) {
                const others = texts.filter(t => t && t !== dayCell);
                if (dayCell && !others.length) {
                    pendingDay = dayCell;
                } else if (/\d|星期|班次/.test(joined)) unparsed++;
                return;
            }
            const day = dayCell || pendingDay;
            if (day) { lines.push(dayTitle(day)); pendingDay = null; }
            /* 班次按欄位配對：每個時間欄配其後最近的班次欄，
               不把去程班次套到回程 */
            const freqFor = (tc, idx) => {
                if (tc.freqInCell && timeRangeOf(tc.t)) return tc.freqInCell;
                const after = freqCells.find(f => f.i > tc.i);
                if (after) return after.freq;
                if (freqCells.length === 1 && timeCells.length > 1 &&
                    headerRoles &&
                    headerRoles.filter(r => r === "freq").length === 1)
                    return freqCells[0].freq; /* 原表共用一欄班次 */
                return freqCells[idx] ? freqCells[idx].freq : "";
            };
            const sides = timeCells.slice(0, 2).map((tc, idx) => {
                if (/^[－—-]$/.test(tc.t)) return { range: "", freq: "" };
                const range = timeRangeOf(tc.t);
                if (range) return { range, freq: freqFor(tc, idx) };
                const fixed = tc.t.match(/\d{1,2}:\d{2}/g) || [];
                return { fixed, freq: freqFor(tc, idx) };
            });
            if (!sides.length && freqCells.length) {
                lines.push(` | ${freqCells[0].freq}` +
                    (freqCells[1] ? ` ||  | ${freqCells[1].freq}` : ""));
                return;
            }
            const hasFixed = sides.some(s => s.fixed && s.fixed.length);
            if (hasFixed && !sides.some(s => s.range)) {
                const n = Math.max(...sides.map(s =>
                    s.fixed ? s.fixed.length : 0));
                for (let k = 0; k < n; k++) {
                    const a = sides[0] && sides[0].fixed
                        ? sides[0].fixed[k] || "" : "";
                    const b = sides[1] && sides[1].fixed
                        ? sides[1].fixed[k] || "" : "";
                    if (a || b)
                        lines.push(sides.length > 1
                            ? `${a} | || ${b} |` : `${a} |`);
                }
                return;
            }
            const fmt = s => s ? `${s.range || ""} | ${s.freq || ""}`.trimEnd()
                : "";
            lines.push(sides.length > 1
                ? `${fmt(sides[0])} || ${fmt(sides[1])}`
                : fmt(sides[0]));
        });
        return { text: lines.join("\n"), origins, unparsed };
    }
    function splitTtDays(text) {
        const days = [];
        let cur = null;
        String(text || "").split("\n").forEach(line => {
            const m = line.match(/^\[(.+)\]$/);
            if (m) { cur = { day: m[1], rows: [] }; days.push(cur); return; }
            if (!cur) { cur = { day: "", rows: [] }; days.push(cur); }
            if (line.trim()) cur.rows.push(line);
        });
        return days;
    }
    function mergeTtDirections(outText, inText) {
        const outDays = splitTtDays(outText);
        const inDays = splitTtDays(inText);
        const dayNames = [...new Set([...outDays, ...inDays].map(d => d.day))];
        const lines = [];
        const cell = line => line ? (line.split("||")[0] || "").trim() : "";
        dayNames.forEach(day => {
            const o = (outDays.find(d => d.day === day) || {}).rows || [];
            const i = (inDays.find(d => d.day === day) || {}).rows || [];
            if (day) lines.push(`[${day}]`);
            for (let k = 0; k < Math.max(o.length, i.length); k++) {
                const oc = cell(o[k]), ic = cell(i[k]);
                if (!oc && !ic) continue;
                lines.push(`${oc} || ${ic}`);
            }
        });
        return lines.join("\n");
    }
    /* 條列時間表：區分服務時段、班次及固定班次，按日別分組 */
    function parseBulletTimetable(body) {
        const dirBlocks = [{ label: "", days: new Map(), notes: [] }];
        let unparsed = 0;
        const addRow = (day, row) => {
            const block = dirBlocks[dirBlocks.length - 1];
            const key = day || "";
            if (!block.days.has(key)) block.days.set(key, []);
            block.days.get(key).push(row);
        };
        const parseContent = (day, content) => {
            const text = clean(content);
            if (/不設服務|暫停服務/.test(text) && DAY_RE.test(text)) {
                dirBlocks[dirBlocks.length - 1].notes.push(
                    "!" + text.replace(/\s+/g, "").replace(/。$/, ""));
                return true;
            }
            const range = timeRangeOf(text);
            const freq = parseFreq(text);
            if (range) {
                /* 06:00-23:00 是服務時段，不是兩班固定班次 */
                addRow(day, `${range} | ${freq || ""}`.trimEnd());
                return true;
            }
            const fixed = text.match(/\d{1,2}:\d{2}/g) || [];
            if (fixed.length > 1) {
                fixed.forEach(t => addRow(day, `${t} |`));
                return true;
            }
            if (fixed.length === 1) {
                addRow(day, freq ? `${fixed[0]} | ${freq}` : `${fixed[0]} |`);
                return true;
            }
            if (freq) { addRow(day, ` | ${freq}`); return true; }
            if (/班次不固定|班次疏落/.test(text)) {
                dirBlocks[dirBlocks.length - 1].notes.push("*" + text);
                return true;
            }
            return false;
        };
        String(body || "").split("\n").forEach(line => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith("{|") ||
                trimmed.startsWith("|-") || trimmed.startsWith("|") ||
                trimmed.startsWith("!")) return;
            const dirHead = trimmed.match(/^;+\s*(由.+開出|往.+)$/) ||
                trimmed.match(/^====\s*(往[^=]+?|由[^=]+?開出)\s*====$/);
            if (dirHead) {
                dirBlocks.push({ label: clean(dirHead[1]),
                    days: new Map(), notes: [] });
                return;
            }
            const bullet = trimmed.replace(/^[*#:]+\s*/, "");
            const dayMatch = bullet.match(
                /^((?:星期|每日|公眾假期)[^：:]*?)[：:]\s*(.+)$/);
            if (dayMatch) {
                if (!parseContent(dayMatch[1].trim(), dayMatch[2]))
                    unparsed++;
                return;
            }
            if (/^\d{1,2}:\d{2}/.test(bullet) ||
                /班次|不設服務/.test(bullet)) {
                if (!parseContent("", bullet)) unparsed++;
            }
        });
        const blockText = block => {
            const lines = [];
            block.days.forEach((rows, day) => {
                if (day) lines.push(dayTitle(day));
                lines.push(...rows);
            });
            lines.push(...block.notes);
            return lines.join("\n");
        };
        const texts = dirBlocks.map(blockText).filter(Boolean);
        let text = "";
        if (texts.length >= 2)
            text = mergeTtDirections(texts[0], texts[1]) +
                (texts.length > 2 ? "\n" + texts.slice(2).join("\n") : "");
        else text = texts[0] || "";
        return { text, unparsed };
    }
    function parseTimetableVersions(section, warnings) {
        const versions = [];
        const subs = subsectionSplit(section);
        let totalUnparsed = 0;
        subs.forEach(sub => {
            const tables = [...String(sub.body || "").matchAll(
                /\{\|[\s\S]*?\n\|\}/g)].map(m => m[0]);
            const items = [];
            tables.forEach(tbl => {
                const parsed = parseTimetableTable(tbl);
                totalUnparsed += parsed.unparsed;
                if (!parsed.text) {
                    if (/\d{1,2}:\d{2}/.test(tbl)) totalUnparsed++;
                    return;
                }
                const headDate = clean(tbl.slice(0, 400))
                    .match(/\d{4}年(?:\d{1,2}月)?(?:\d{1,2}日)?/);
                const label = /\d{4}年/.test(sub.label) ? sub.label
                    : headDate ? headDate[0]
                    : (sub.label || "時間表");
                items.push({ label, origins: parsed.origins,
                    text: parsed.text });
            });
            for (let i = 0; i < items.length; i++) {
                const a = items[i], b = items[i + 1];
                if (b && a.origins.length === 1 &&
                    b.origins.length === 1 &&
                    a.origins[0] !== b.origins[0] &&
                    a.label === b.label) {
                    versions.push({ label: a.label,
                        text: mergeTtDirections(a.text, b.text) });
                    i++;
                } else versions.push({ label: a.label, text: a.text });
            }
            /* 表格以外條列部分同樣處理，不因已有表格而丟棄 */
            const bulletBody = String(sub.body || "")
                .replace(/\{\|[\s\S]*?\n\|\}/g, "");
            if (/\d{4}年/.test(sub.label) || !items.length) {
                const bullet = parseBulletTimetable(bulletBody);
                totalUnparsed += bullet.unparsed;
                if (bullet.text &&
                    !versions.some(v => v.text === bullet.text))
                    versions.push({ label: sub.label || "時間表",
                        text: bullet.text });
            }
        });
        if (totalUnparsed && warnings)
            warnings.push(`時間表有 ${totalUnparsed} 行未能解析，已略過，請自行核對。`);
        return versions;
    }

    /* ---------- 收費 ---------- */
    function fareDirection(section, context) {
        if (!section || !context) return section ? section.direction || "" : "";
        if (section.direction) return section.direction;
        const to = section.to || "";
        if (to && context.outboundLast &&
            (to === context.outboundLast ||
             context.outboundLast.includes(to) || to.includes(context.outboundLast)))
            return "outbound";
        if (to && context.inboundLast &&
            (to === context.inboundLast ||
             context.inboundLast.includes(to) || to.includes(context.inboundLast)))
            return "inbound";
        const inOut = context.outboundStops &&
            context.outboundStops.includes(section.from);
        const inIn = context.inboundStops &&
            context.inboundStops.includes(section.from);
        if (inOut && !inIn) return "outbound";
        if (inIn && !inOut) return "inbound";
        return "";
    }
    function parseSectionFareText(text, directionHint) {
        const sections = [];
        const s = clean(text);
        const re = /([^，。；、]+?)往([^，。；、：:]+?)[：:]\s*\$?([\d.]+)/g;
        let m;
        while ((m = re.exec(s))) {
            const from = m[1].replace(/^[*\s]+/, "")
                .replace(/^.*?(?:分段收費|由)/, "").trim();
            if (from && !/全程/.test(from))
                sections.push({ from, to: m[2].trim(),
                    fare: parseFloat(m[3]), direction: directionHint || "" });
        }
        return sections;
    }
    async function parseFareVersions(section, context, warnings, signal) {
        const versions = [];
        const subs = subsectionSplit(section)
            .filter(sub => !/轉乘/.test(sub.label));
        for (const sub of subs) {
            const body = sub.body || "";
            if (!body.trim()) continue;
            const subDate = /\d{4}年/.test(sub.label) ? sub.label : "";
            const dirHintMatch = sub.label.match(/往(.+?)方向/) ||
                sub.label.match(/往(.+)$/);
            let dirTo = dirHintMatch ? dirHintMatch[1].trim() : "";
            let fullFare = null;
            const fullByDir = {};
            const sections = [];
            const datedRows = [];
            const rows = tableRows(body.slice(
                Math.max(0, body.indexOf("|-"))));
            for (const cells of rows) {
                const rawCells = cells.map(c => c ? c.content : "");
                const texts = rawCells.map(clean);
                if (!texts.some(Boolean)) continue;
                const head = texts[0] || "";
                const dirM = head.match(/往(.+?)方向/) ||
                    texts.join(" ").match(/往(.+?)方向/);
                if (dirM && !/\$/.test(texts.join(" "))) {
                    dirTo = dirM[1].trim(); continue;
                }
                /* 年代收費表列：日期、全程、其後各分段欄全部保留 */
                if (/\d{4}年/.test(head) && texts.length >= 2) {
                    let full = rawCells[1] || "";
                    if (/\{\{/.test(full))
                        full = await expandTemplate(full.trim(), signal);
                    const fullAmt = (clean(full).match(/\$([\d.]+)/) ||
                        clean(full).match(/^([\d.]+)$/) || [])[1];
                    const rowSections = [];
                    texts.slice(2).forEach(t =>
                        rowSections.push(...parseSectionFareText(t, "")));
                    /* 分段欄亦可寫成「X起 $y」 */
                    texts.slice(2).forEach(t => {
                        const sm = t.match(/^(.+?)起[：:]?\s*\$([\d.]+)/);
                        if (sm) rowSections.push({ from: sm[1].trim(),
                            to: dirTo, fare: parseFloat(sm[2]),
                            direction: "" });
                    });
                    datedRows.push({ label: head,
                        fullFare: fullAmt ? parseFloat(fullAmt) : null,
                        sections: rowSections });
                    continue;
                }
                if (texts.length < 2) continue;
                let amtRaw = rawCells[1] || "";
                if (/\{\{/.test(amtRaw))
                    amtRaw = await expandTemplate(amtRaw.trim(), signal);
                const amtText = clean(amtRaw);
                const fare = (amtText.match(/\$([\d.]+)/) ||
                    amtText.match(/^\s*([\d.]+)/) || [])[1];
                const rowSections = parseSectionFareText(
                    texts.join(" "), "");
                if (rowSections.length && !/全程/.test(head)) {
                    sections.push(...rowSections);
                    continue;
                }
                if (!fare) continue;
                if (/全程/.test(head)) {
                    const dir = fareDirection(
                        { from: "", to: dirTo }, context);
                    if (dir) fullByDir[dir] = parseFloat(fare);
                    if (fullFare == null) fullFare = parseFloat(fare);
                } else {
                    const fromM = head.match(/^(.+?)起$/) ||
                        head.match(/^由(.+?)起/);
                    if (fromM) sections.push({ from: fromM[1].trim(),
                        to: dirTo, fare: parseFloat(fare), direction: "" });
                    else if (/分段/.test(head))
                        sections.push(...parseSectionFareText(
                            texts.join(" "), ""));
                }
            }
            if (datedRows.length) {
                datedRows.forEach(r => {
                    r.sections.forEach(sec =>
                        sec.direction = fareDirection(sec, context));
                    versions.push({ label: r.label, fullFare: r.fullFare,
                        fullFaresByDirection: {},
                        section: r.sections[0] || null,
                        sections: r.sections });
                });
                continue;
            }
            /* 條列／文字版：全程及全部小節分段 */
            if (fullFare == null) {
                const full = body.match(/全程收費[：:]\s*\$([\d.]+)/) ||
                    body.match(/全程[：:]\s*\$([\d.]+)/);
                if (full) fullFare = parseFloat(full[1]);
            }
            body.split("\n").forEach(line => {
                if (line.trim().startsWith("|") ||
                    line.trim().startsWith("!")) return;
                sections.push(...parseSectionFareText(line, ""));
                const sm = clean(line).match(
                    /^(.+?)起(?:往(.+?))?[：:]\s*\$([\d.]+)/);
                if (sm && !/全程/.test(sm[1]))
                    sections.push({ from: sm[1].replace(/^[*\s]+/, "").trim(),
                        to: (sm[2] || dirTo || "").trim(),
                        fare: parseFloat(sm[3]), direction: "" });
            });
            /* 去除重複分段 */
            const seen = new Set();
            const uniqSections = sections.filter(sec => {
                const key = `${sec.from}|${sec.to}|${sec.fare}`;
                if (seen.has(key)) return false;
                seen.add(key); return true;
            });
            uniqSections.forEach(sec => {
                if (!sec.to) sec.to = dirTo;
                sec.direction = fareDirection(sec, context);
            });
            if (fullFare != null || uniqSections.length) {
                versions.push({
                    label: subDate || sub.label ||
                        (dirTo ? `收費（往${dirTo}）` : "現行收費"),
                    fullFare, fullFaresByDirection: fullByDir,
                    section: uniqSections[0] || null,
                    sections: uniqSections });
                continue;
            }
            /* 免費必須有全程語境，轉乘／小童／長者免費不算全程免費 */
            const plain = clean(body);
            if (/(?:全程|全線|本線|乘車|車費)[^。；]{0,12}免費/.test(plain) &&
                !/轉乘[^。；]{0,8}免費/.test(plain.replace(
                    /(?:全程|全線|本線)[^。；]{0,12}免費/g, ""))) {
                versions.push({ label: subDate || sub.label || "免費",
                    fullFare: 0, fullFaresByDirection: {},
                    section: null, sections: [] });
            } else if (/免費/.test(plain) && warnings) {
                warnings.push("收費章節提及免費，但未有全程免費語境，未有當作全程免費。");
            }
        }
        /* 合併同一小節方向版本（往X／往Y 分開標題時） */
        const merged = [];
        versions.forEach(v => {
            const prev = merged[merged.length - 1];
            const dateKey = parseDateLabel(v.label);
            const prevKey = prev ? parseDateLabel(prev.label) : null;
            const eraLabel = /開辦|取消|停辦|初期|後期|舊/.test(
                prev ? prev.label + v.label : v.label);
            if (prev && ((dateKey && prevKey &&
                    dateKey.start.num === prevKey.start.num) ||
                (!dateKey && !prevKey && !eraLabel))) {
                prev.sections.push(...v.sections);
                Object.assign(prev.fullFaresByDirection || {},
                    v.fullFaresByDirection || {});
                if (prev.fullFare == null) prev.fullFare = v.fullFare;
                prev.section = prev.sections[0] || null;
                if (!dateKey && !/免費/.test(prev.label))
                    prev.label = "現行收費";
            } else merged.push(v);
        });
        merged.forEach(v => {
            const seen = new Set();
            v.sections = (v.sections || []).filter(sec => {
                const key = `${sec.from}|${sec.to}|${sec.fare}|${sec.direction}`;
                if (seen.has(key)) return false;
                seen.add(key); return true;
            });
            v.section = v.sections[0] || null;
        });
        return merged;
    }

    /* ---------- 轉乘優惠 ---------- */
    async function parseInterchangeVersions(section, routeNo, signal,
            warnings) {
        if (!section || !section.trim()) return [];
        const versions = [];
        for (const sub of subsectionSplit(section)) {
            const body = sub.body || "";
            if (!/轉乘/.test(body) && !/轉乘/.test(sub.label)) continue;
            const templates = extractTemplates(body)
                .filter(t => /轉乘/.test(t.name));
            const perRoute = new Map();
            const record = (route, discount) => {
                const r = String(route || "").toUpperCase();
                if (!r || r === routeNo) return;
                const prev = perRoute.get(r);
                if (!prev || (discount != null &&
                    (prev.discount == null || discount > prev.discount)))
                    perRoute.set(r, { route: r, discount });
            };
            const scanText = text => {
                const s = String(text || "");
                const linkRe = /\[\[[^\]|]*?線\s*\|\s*([0-9A-Za-z]+)\]\]|\[\[([0-9A-Za-z]+)線[^\]]*\]\]/g;
                const hits = [...s.matchAll(linkRe)];
                hits.forEach((hit, i) => {
                    const route = hit[1] || hit[2];
                    const segEnd = i + 1 < hits.length
                        ? hits[i + 1].index : Math.min(s.length, hit.index + 300);
                    const seg = s.slice(hit.index, segEnd);
                    const before = s.slice(Math.max(0, hit.index - 120),
                        hit.index);
                    const dm = seg.match(/減\s*\$?([\d.]+)/) ||
                        seg.match(/優惠\s*\$([\d.]+)/) ||
                        before.match(/減\s*\$?([\d.]+)[^。；]*$/);
                    if (/免費/.test(seg.slice(0, 80)))
                        record(route, Infinity);
                    else record(route, dm ? parseFloat(dm[1]) : null);
                });
                /* 純文字「轉乘101減$1」 */
                [...s.matchAll(/轉乘\s*([0-9A-Za-z]+)[^。；]{0,20}?減\s*\$?([\d.]+)/g)]
                    .forEach(m => record(m[1], parseFloat(m[2])));
            };
            for (const tpl of templates) {
                /* 模板全部參數一併掃描，展開失敗亦不遺失 */
                scanText(Object.values(tpl.params).join(" ") + " " +
                    tpl.positional.join(" "));
                try {
                    scanText(await expandTemplate(tpl.raw, signal));
                } catch (e) {
                    if (warnings)
                        warnings.push(`轉乘優惠模板「${tpl.name}」未能展開，已按參數讀取。`);
                }
            }
            scanText(body.replace(/\{\{[\s\S]*?\}\}/g, " "));
            if (!perRoute.size) continue;
            const items = [...perRoute.values()];
            const shown = items.slice(0, 24).map(it =>
                `轉乘 ${it.route}` + (it.discount === Infinity
                    ? "（免費）"
                    : it.discount != null
                        ? `（減 $${it.discount.toFixed(1)}）` : ""));
            versions.push({
                label: /\d{4}年/.test(sub.label) ? sub.label
                    : (sub.label || "轉乘優惠"),
                text: `轉乘優惠：${shown.join("、")}` +
                    (items.length > shown.length ? " 等路線" : "") +
                    "（詳情見香港巴士大典）",
                routes: items.map(it => ({ route: it.route,
                    discount: it.discount === Infinity ? "free"
                        : it.discount }))
            });
        }
        return versions;
    }

    /* ---------- 車站英文名及座標 ---------- */
    function exactNameVariants(tc) {
        const base = tc.replace(/(巴士)?總站$/, "");
        return new Set([tc, base + "總站", base + "巴士總站"]);
    }
    function pairFieldEnglish(value, tc) {
        const variants = exactNameVariants(tc);
        const lines = String(value || "").split(/<br\s*\/?>|\n/)
            .map(x => clean(x)).filter(Boolean);
        for (let i = 0; i < lines.length; i++) {
            let ln = lines[i].replace(/^[^：:]{1,12}[：:]/, "").trim();
            const paren = ln.match(/^(.+?)[（(]([A-Za-z][^）)]+)[）)]$/);
            if (paren && variants.has(paren[1].trim()))
                return paren[2].trim();
            if (variants.has(ln)) {
                const next = lines[i + 1] || "";
                if (/^[A-Z]/.test(next)) return next;
            }
        }
        return "";
    }
    function pageEnglish(page, tc, title) {
        const fields = infoboxFields(page);
        for (const f of ["formername", "othername", "kmbname", "ctbname",
                "tdname", "nlbname", "gmbname"]) {
            if (fields[f]) {
                const en = pairFieldEnglish(fields[f], tc);
                if (en) return { en, former: f === "formername" ||
                    f === "othername", fields };
            }
        }
        const name = clean(fields.name || "");
        const variants = exactNameVariants(tc);
        const titleOk = title && (variants.has(title) ||
            title.replace(/\s*\([^)]*\)\s*$/, "") === tc);
        if ((name && variants.has(name)) || titleOk) {
            const en = clean(fields.engname || "");
            if (en) return { en, former: false, fields };
            if (/站$/.test(tc)) {
                const bold = page.slice(0, 400)
                    .match(/'''([A-Z][A-Za-z .&-]+Station)'''/);
                if (bold) return { en: bold[1], former: false, fields };
            }
        }
        return { en: "", former: false, fields };
    }
    function pageCoord(fields, page) {
        const candidates = [];
        ["coord", "coordinates", "座標"].forEach(f => {
            if (fields[f]) candidates.push(fields[f]);
        });
        if (fields.lat && (fields.long || fields.lng || fields.longitude))
            candidates.push(`${fields.lat}|${fields.long || fields.lng ||
                fields.longitude}`);
        if (fields.latitude && fields.longitude)
            candidates.push(`${fields.latitude}|${fields.longitude}`);
        /* 只接受資訊框座標欄或座標模板，不取內文任意數字對 */
        extractTemplates(page).forEach(tpl => {
            if (/^(?:C|Cl|PT|Coord|座標)$/i.test(tpl.name))
                candidates.push(tpl.positional.join("|"));
        });
        const coordField = String(page || "").match(
            /\|\s*(?:coord|coordinates|座標)\s*=\s*(22\.\d+)\s*\|\s*(11[34]\.\d+)/);
        if (coordField) candidates.unshift(
            `${coordField[1]}|${coordField[2]}`);
        for (const c of candidates) {
            const m = String(c).match(
                /(22\.\d+)\s*[|,，]\s*(11[34]\.\d+)/);
            if (m) {
                const lat = +m[1], long = +m[2];
                if (lat >= 22.1 && lat <= 22.6 &&
                    long >= 113.8 && long <= 114.5)
                    return { lat, long };
            }
        }
        return null;
    }
    async function enrichStops(all, termini, signal, warnings) {
        const titles = [...new Set(all.flatMap(s =>
            [s.title, s.tc]).filter(Boolean))];
        const variants = titles.map(t => t.replace(/（([^）]+)）/g, " ($1) "));
        const stopPages = await fetchWikitext(
            [...titles, ...variants], signal);
        titles.forEach((t, i) => {
            if (!stopPages[t] && stopPages[variants[i]])
                stopPages[t] = stopPages[variants[i]];
        });
        let searchBudget = 48;
        await mapLimit(all, MAX_CONCURRENT, async s => {
            let page = stopPages[s.title] || "";
            let found = page ? pageEnglish(page, s.tc, s.title)
                : { en: "", former: false, fields: {} };
            const tcPage = stopPages[s.tc] || "";
            if (tcPage && tcPage !== page) {
                const alt = pageEnglish(tcPage, s.tc, s.tc);
                if (alt.en && (!found.en || (alt.former && !found.former))) {
                    page = tcPage; found = alt;
                }
            }
            let en = found.en;
            if (en && !/轉車站|轉乘站/.test(s.tc))
                en = en.replace(/^.*?BBI\s*-\s*/i, "");
            if (en && /District$/.test(en)) en = "";
            s.en = en || "";
            let coordPage = en ? page : "";
            let coordFields = found.fields;
            const paren = s.tc.match(/^(.+?)（(.+?)）(.*)$/);
            const needSearch = !s.en &&
                (termini.has(s) || paren || /(巴士)?總站$/.test(s.tc));
            if (needSearch && searchBudget > 0) {
                searchBudget--;
                try {
                    const queries = paren ? [s.tc, paren[2]] :
                        [s.tc + "巴士總站", s.tc];
                    outer:
                    for (const query of queries) {
                        const cand = await searchTitles(query, 8, signal);
                        const candPages = await fetchWikitext(cand, signal);
                        for (const t of cand) {
                            const cp = candPages[t] || "";
                            if (!cp) continue;
                            const res = pageEnglish(cp, s.tc, t);
                            if (res.en && !/District$/.test(res.en)) {
                                s.en = res.en.replace(
                                    / (Bus Terminus|Public Transport Interchange)$/,
                                    m => /(總站|交匯處)$/.test(s.tc) ? m : "");
                                coordPage = cp;
                                coordFields = res.fields;
                                break outer;
                            }
                        }
                    }
                } catch (e) {
                    if (signal && signal.aborted) throw e;
                }
            }
            if (coordPage) {
                const coord = pageCoord(coordFields || {}, coordPage);
                if (coord) { s.lat = coord.lat; s.long = coord.long; }
            }
        });
        const noCoord = all.filter(s => s.lat == null).length;
        if (noCoord && warnings)
            warnings.push(`${noCoord} 站未找到可靠座標，已留空。`);
    }

    /* ---------- 主匯入 ---------- */
    async function importFromUrl(url, options) {
        const signal = options && options.signal;
        const m = String(url || "").match(
            /hkbus\.fandom\.com\/(?:zh\/)?wiki\/([^?#]+)/);
        if (!m) throw new Error("連結格式不正確，請貼上香港巴士大典路線頁面連結。");
        const title = decodeURIComponent(m[1]).replace(/_/g, " ");
        const histTitle = title.includes("/過往路線資料")
            ? title : title + "/過往路線資料";
        const pages = await fetchWikitext([title, histTitle], signal);
        const txt = pages[title];
        const histTxt = pages[histTitle] || "";
        if (!txt) throw new Error("找不到該條目，請檢查連結。");
        const warnings = [];
        const dataField = (txt.match(/\|\s*data\s*=\s*([^\n|]+)/) || [])[1] || "";
        const nameField = (txt.match(/\|\s*name\s*=\s*([^\n|]+)/) || [])[1] || "";
        const routeNo = (dataField.trim().split(/\s+/).pop() ||
            nameField.trim() ||
            title.replace(/^(九巴|城巴|新巴|龍運|嶼巴|中巴|港鐵|愉景灣)/, "")
                .replace(/線.*$/, "")).trim();
        const cancelled = /已取消巴士路線資訊/.test(txt);
        const knownCodes = ["KMB", "LWB", "CTB", "NWFB", "NLB", "MTR",
            "KCR", "CMB", "GMB", "DB"];
        let operatorCodes = (dataField.trim().split(/\s+/)[0] || "")
            .toUpperCase().split(/[+／/]/)
            .filter(c => knownCodes.includes(c));
        if (!operatorCodes.length) {
            const opMap = { "九巴": "KMB", "九龍巴士": "KMB",
                "龍運巴士": "LWB", "龍運": "LWB", "城巴": "CTB",
                "新巴": "NWFB", "新大嶼山巴士": "NLB", "嶼巴": "NLB",
                "港鐵": "MTR", "港鐵巴士": "MTR", "九廣鐵路": "KCR",
                "中華巴士": "CMB", "中巴": "CMB", "專線小巴": "GMB",
                "愉景灣巴士": "DB", "愉景灣": "DB" };
            const ops = [...txt.matchAll(
                /由\[\[([^\]|]+)(?:\|[^\]]*)?\]\]營辦/g)]
                .map(x => opMap[x[1]]).filter(Boolean);
            operatorCodes = [...new Set(ops)];
            if (!operatorCodes.length) {
                const titleOp = Object.keys(opMap)
                    .find(k => title.startsWith(k));
                if (titleOp) operatorCodes = [opMap[titleOp]];
            }
        }
        const operatorCode = operatorCodes[0] || "";

        const main = splitSections(txt);
        const hist = histTxt ? splitSections(histTxt)
            : { sections: {}, headings: [] };
        const missingSections = [];
        [["route", "行車路線"], ["tt", "服務時間及班次"], ["fare", "收費"]]
            .forEach(([kind, label]) => {
                if (!main.sections[kind] && !hist.sections[kind] &&
                    !main.sections[kind + "Hist"])
                    missingSections.push(label);
            });
        if (missingSections.length)
            warnings.push(`條目缺少章節：${missingSections.join("、")}，相關資料留空。`);

        const routeVersions = main.sections.route
            ? parseRouteVersions(main.sections.route.body, cancelled, warnings)
            : [];
        let histRouteStart = -1;
        const histRouteBody = (hist.sections.routeHist ||
            hist.sections.route || main.sections.routeHist || {}).body;
        if (histRouteBody) {
            const histVersions = parseRouteVersions(
                histRouteBody, cancelled, warnings)
                .filter(v => /\d{4}年/.test(v.label));
            if (histVersions.length) {
                histRouteStart = routeVersions.length;
                routeVersions.push(...histVersions);
            }
        }
        if (!routeVersions.length)
            throw new Error("此條目沒有行車路線表，無法自動匯入站點。");

        const all = routeVersions.flatMap(v => [...v.outbound, ...v.inbound]);
        const termini = new Set(routeVersions.flatMap(v =>
            [v.outbound[0], v.outbound[v.outbound.length - 1],
             v.inbound[0], v.inbound[v.inbound.length - 1]]).filter(Boolean));
        await enrichStops(all, termini, signal, warnings);

        const timetableVersions = main.sections.tt
            ? parseTimetableVersions(main.sections.tt.body, warnings) : [];
        const histTtBody = (hist.sections.ttHist || hist.sections.tt ||
            main.sections.ttHist || {}).body;
        if (histTtBody)
            timetableVersions.push(
                ...parseTimetableVersions(histTtBody, warnings));

        const firstRoute = routeVersions[
            histRouteStart >= 0 && !cancelled ? histRouteStart : 0];
        const fareContext = {
            outboundLast: firstRoute.outbound.length
                ? firstRoute.outbound[firstRoute.outbound.length - 1].tc : "",
            inboundLast: firstRoute.inbound.length
                ? firstRoute.inbound[firstRoute.inbound.length - 1].tc
                : (firstRoute.outbound[0] || {}).tc || "",
            outboundStops: firstRoute.outbound.map(s => s.tc),
            inboundStops: firstRoute.inbound.map(s => s.tc)
        };
        const fareVersions = main.sections.fare
            ? await parseFareVersions(main.sections.fare.body,
                fareContext, warnings, signal) : [];
        const histFareBody = (hist.sections.fareHist ||
            hist.sections.fare || main.sections.fareHist || {}).body;
        if (histFareBody)
            fareVersions.push(...await parseFareVersions(
                histFareBody, fareContext, warnings, signal));

        const interchangeBody = [
            (main.sections.interchange || {}).body || "",
            main.sections.fare
                ? subsectionSplit(main.sections.fare.body)
                    .filter(s => /轉乘/.test(s.label))
                    .map(s => `===${s.label}===\n${s.body}`).join("\n")
                : ""
        ].join("\n");
        const interchangeVersions = await parseInterchangeVersions(
            interchangeBody, routeNo, signal, warnings);

        const defaultRoute = histRouteStart >= 0 && !cancelled
            ? histRouteStart : 0;
        const routeLabel = routeVersions[defaultRoute].label;
        const defaultTt = pairVersionIndex(routeLabel, timetableVersions);
        const defaultFare = pairVersionIndex(routeLabel, fareVersions);
        const defaultInterchange = pairVersionIndex(
            routeLabel, interchangeVersions);
        if (timetableVersions.length && defaultTt < 0)
            warnings.push("時間表未能按走線年代配對，已留空，請自行選擇版本。");
        if (fareVersions.length && defaultFare < 0)
            warnings.push("收費未能按走線年代配對，已留空，請自行選擇版本。");

        return { title, routeNo, operatorCode, operatorCodes, cancelled,
            routeVersions, timetableVersions, fareVersions,
            interchangeVersions,
            interchangeText: defaultInterchange >= 0
                ? interchangeVersions[defaultInterchange].text : "",
            dateOf, pairVersionIndex, warnings, missingSections,
            defaults: { route: defaultRoute, tt: defaultTt,
                fare: defaultFare, interchange: defaultInterchange } };
    }
    /* 運輸署 GTFS 無收錄嘅特別路線（賽馬日等）後備：
       只讀條目現行收費章節，唔做全套匯入。 */
    async function loadCurrentFare(project) {
        const prefix = { KMB: "九巴", LWB: "龍運", CTB: "城巴",
            NLB: "嶼巴", MTR: "港鐵巴士", DB: "愉景灣",
            GMB: "專線小巴" }[project.company] || "九巴";
        const title = `${prefix}${project.routeNo}線`;
        const pages = await fetchWikitext([title]);
        const txt = pages[title];
        if (!txt) return null;
        const main = splitSections(txt);
        if (!main.sections.fare) return null;
        const stops = dir => (project[dir] || [])
            .filter(e => ["stop","bbi","hospital","hotel","mtr","kcr"].includes(e.type));
        const out = stops("outbound"), inn = stops("inbound");
        const context = {
            outboundLast: out.length ? out[out.length-1].tc : "",
            inboundLast: inn.length ? inn[inn.length-1].tc : (out[0]||{}).tc || "",
            outboundStops: out.map(e=>e.tc), inboundStops: inn.map(e=>e.tc)
        };
        const warnings = [];
        const versions = await parseFareVersions(main.sections.fare.body, context, warnings);
        /* 只有年代版本時取最新一年，唔好拎最舊當現行；
           警告要回傳畀 app 顯示，唔可以收集完丟棄。 */
        const dated = versions.filter(x => /\d{4}年/.test(x.label))
            .sort((a, b) => Number((b.label.match(/(\d{4})年/) || [])[1] || 0) -
                Number((a.label.match(/(\d{4})年/) || [])[1] || 0));
        const v = versions.find(x => !/\d{4}年/.test(x.label)) || dated[0];
        if (v && /\d{4}年/.test(v.label))
            warnings.push(`香港巴士大典只有年代收費版本，已取最新（${v.label}），請核對是否現行收費。`);
        if (!v || (v.fullFare == null && !(v.sections||[]).length)) return null;
        const enMap = new Map();
        [...out, ...inn].forEach(e => { if (e.tc && e.en) enMap.set(e.tc, e.en); });
        const lines = [];
        if (v.fullFare === 0 && !(v.sections||[]).length)
            lines.push("全程 | Full Fare | 免費");
        else if (v.fullFare != null)
            lines.push(`全程 | Full Fare | $${Number(v.fullFare).toFixed(1)}`);
        const sectionSeqsByDir = { 1: [], 2: [] };
        (v.sections || []).forEach(sec => {
            const fromEn = enMap.get(sec.from) || "";
            const toEn = sec.to ? enMap.get(sec.to) || "" : "";
            const en = fromEn && toEn ? `${fromEn} to ${toEn}` : fromEn ? `From ${fromEn}` : "";
            const label = sec.to ? `${sec.from}往${sec.to}` : `${sec.from}起`;
            lines.push(`${label} | ${en} | $${Number(sec.fare).toFixed(1)}`);
            [[out,1,"outbound"],[inn,2,"inbound"]].forEach(([list,num,dir]) => {
                if (sec.direction && sec.direction !== dir) return;
                const idx = list.findIndex(e => e.tc === sec.from);
                if (idx > 0) sectionSeqsByDir[num].push(idx + 1);
            });
        });
        return { fareText: lines.join("\n"),
            sectionSeqs: sectionSeqsByDir[1], sectionSeqsByDir,
            warnings };
    }
    return { importFromUrl, loadCurrentFare,
        _internals: { clean, splitSections, subsectionSplit,
            parseRoutemapTables, parseRouteVersions,
            parseTimetableTable, parseBulletTimetable,
            parseTimetableVersions, parseFareVersions,
            parseInterchangeVersions, pairVersionIndex, parseDateLabel,
            dateOf, infoboxFields, pairFieldEnglish, pageEnglish,
            pageCoord, tableRows, extractTemplates, normalizeHeading,
            sectionKind } };
})();
