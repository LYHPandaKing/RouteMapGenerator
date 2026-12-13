/* 香港巴士大典已取消路線匯入：讀條目原文分析套入 */
const HkbusImport = (() => {
    const API = "https://hkbus.fandom.com/api.php";
    async function fetchWikitext(titles) {
        const out = {};
        for (let i = 0; i < titles.length; i += 40) {
            const batch = titles.slice(i, i + 40);
            const q = new URLSearchParams({
                action: "query", titles: batch.join("|"),
                prop: "revisions", rvprop: "content", rvslots: "main",
                format: "json", origin: "*", redirects: "1"
            });
            const r = await fetch(`${API}?${q}`);
            const d = await r.json();
            const norm = {};
            (d.query.normalized || []).forEach(n => norm[n.from] = n.to);
            (d.query.redirects || []).forEach(n => norm[n.from] = n.to);
            Object.values(d.query.pages || {}).forEach(p => {
                if (p.revisions) out[p.title] =
                    p.revisions[0].slots.main["*"];
            });
            batch.forEach(t => {
                let cur = t;
                while (norm[cur]) cur = norm[cur];
                if (out[cur] && !out[t]) out[t] = out[cur];
            });
        }
        return out;
    }
    async function expandTemplate(text) {
        const q = new URLSearchParams({
            action: "expandtemplates", text, prop: "wikitext",
            format: "json", origin: "*"
        });
        const r = await fetch(`${API}?${q}`);
        const d = await r.json();
        return (d.expandtemplates || {}).wikitext || "";
    }
    /* 清除 wiki 標記，保留顯示文字 */
    function clean(s) {
        if (!s) return "";
        s = s.replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, "")
            .replace(/<ref[^>]*\/>/g, "")
            .replace(/<br\s*\/?>/g, " ")
            .replace(/\{\{bt\|([^}|]+)(?:\|([^}|]+))?[^}]*\}\}/g,
                (m, a, b) => b && !b.includes("=") ? `${a}（${b}）` : a)
            .replace(/\{\{bl\|([^}|]+)\|([^}|]+)\|([^}|]+)\}\}/g, "$1（$2）$3")
            .replace(/\{\{bs\|([^}|]+)[^}]*\}\}/g, "$1")
            .replace(/\{\{pti\|([^}|]+)[^}]*\}\}/g, "$1")
            .replace(/\{\{h\|([^}|]+)[^}]*\}\}/g, "$1")
            .replace(/\{\{MTR\|[^}]*\}\}/g, "")
            .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
            .replace(/\[\[([^\]]+)\]\]/g, "$1")
            .replace(/\{\{[^}]*\}\}/g, "")
            .replace(/'''?/g, "")
            .replace(/\s+/g, " ").trim();
        return s;
    }
    /* 由站名格抽出連結標題（查英文名用） */
    function linkTitle(cell) {
        const bt = cell.match(/\{\{bt\|([^}|]+)(?:\|([^}|]+))?/);
        if (bt) return bt[2] && !bt[2].includes("=")
            ? `${bt[1]}（${bt[2]}）總站` : `${bt[1]}總站`;
        const bl = cell.match(/\{\{bl\|([^}|]+)\|([^}|]+)\|([^}|]+)\}\}/);
        if (bl) return `${bl[1]}（${bl[2]}）${bl[3]}`;
        const link = cell.match(/\[\[([^|\]]+)/);
        if (link) return link[1];
        const bs = cell.match(/\{\{(?:bs|pti)\|([^}|]+)/);
        if (bs) return bs[1];
        return clean(cell);
    }
    function splitCells(row) {
        /* 保護模板內嘅 |，唔好當欄位分隔 */
        const protectedRow = row.replace(/\{\{[^}]*\}\}/g,
            m => m.replace(/\|/g, "\u0001"));
        return protectedRow.split(/\|\||\n\|/)
            .map(c => c.replace(/\u0001/g, "|").trim())
            .filter((c, i) => i > 0 || c);
    }
    function parseRoutemapTables(section) {
        const tables = [];
        const parts = section.split(/\{\{RoutemapH/);
        parts.slice(1).forEach(part => {
            const end = part.indexOf("{{RoutemapF}}");
            const body = end >= 0 ? part.slice(0, end) : part;
            const routedata = (body.match(/routedata\s*=\s*([^\n]+)/) || [])[1] || "";
            const rows = body.split(/\n\|-/).slice(1);
            const stops = [];
            let lastRoad = "";
            rows.forEach(row => {
                const cells = splitCells(row.replace(/^\s*\|/, ""));
                if (!cells.length || !/^\d+$/.test(cells[0])) return;
                const rest = cells.slice(1)
                    .map(c => c.replace(/^rowspan\s*=\s*"?\d+"?\s*\|/, "").trim());
                /* 欄位：[地區] [街道] 站名 [備註] */
                let remark = "", stopCell = "", roadCell = "";
                if (rest.length >= 3) {
                    remark = rest[rest.length - 1];
                    stopCell = rest[rest.length - 2];
                    roadCell = rest[rest.length - 3];
                } else if (rest.length === 2) {
                    stopCell = rest[0]; remark = rest[1];
                } else if (rest.length === 1) {
                    stopCell = rest[0];
                }
                const tc = clean(stopCell);
                if (!tc) return;
                let road = clean(roadCell).replace(/^\|/, "").trim();
                if (!/(道|街|路|橋|隧道|公路|通道)$/.test(road)) road = "";
                stops.push({
                    tc, title: linkTitle(stopCell),
                    road: road && road !== lastRoad ? road : "",
                    remark: clean(remark),
                    mtr: /\{\{MTR\|/.test(stopCell),
                    en: "", lat: null, long: null
                });
                if (road) lastRoad = road;
            });
            if (stops.length) tables.push({ routedata, stops });
        });
        return tables;
    }
    function parseTimetable(section) {
        const tblStart = section.indexOf("{|");
        if (tblStart < 0) return "";
        const tbl = section.slice(tblStart, section.indexOf("|}", tblStart));
        const lines = [];
        let pendingDay = null, rowspanInbound = false;
        tbl.split(/\n\|-/).forEach(row => {
            const cells = row.split(/\|\||\n[!|]/)
                .map(c => c.replace(/^[^|]*\|/, "").trim());
            const texts = cells.map(clean).filter(Boolean);
            if (!texts.length) return;
            const joined = texts.join(" ");
            if (/不設服務|暫停服務/.test(joined) &&
                /星期|假期/.test(joined)) {
                lines.push("!" + joined.replace(/\s+/g, ""));
                return;
            }
            if (/^星期/.test(texts[0]) && texts.length === 1) {
                pendingDay = texts[0];
                return;
            }
            const times = texts.filter(t => /\d{1,2}:\d{2}/.test(t) || t === "－" || t === "-");
            const freq = texts.find(t => /^\d+(-\d+)?$/.test(t));
            if (!times.length || !freq) return;
            if (pendingDay) {
                const en = /星期一至五/.test(pendingDay)
                    ? "Mondays to Fridays"
                    : /星期六/.test(pendingDay) ? "Saturdays"
                    : /星期日|假期/.test(pendingDay)
                        ? "Sundays and Public Holidays" : "";
                lines.push(`[${pendingDay}${en ? " " + en : ""}]`);
                pendingDay = null;
            }
            let out = times[0] === "－" ? "" : times[0];
            let inn = times[1] && times[1] !== "－" ? times[1] : "";
            if (rowspanInbound && times.length === 1) {
                inn = out; out = ""; rowspanInbound = false;
            } else if (!out && inn) rowspanInbound = true;
            lines.push(`${out} | ${freq} || ${inn} | ${freq}`);
        });
        return lines.join("\n");
    }
    async function parseFare(section) {
        const rows = section.split(/\n\|-/).slice(1);
        for (const row of rows) {
            const cells = splitCells(row.replace(/^\s*\|/, ""));
            if (cells.length < 2) continue;
            if (!/年/.test(cells[0])) continue;
            let full = cells[1];
            if (/\{\{Rtfare/.test(full)) {
                full = await expandTemplate(full.trim());
            }
            const fullFare = (full.match(/\$([\d.]+)/) || [])[1];
            const sectionText = clean(cells[2] || "");
            const sec = sectionText.match(/^(.+?)往(.+?)[：:]\s*\$?([\d.]+)/);
            return {
                fullFare: fullFare ? parseFloat(fullFare) : null,
                section: sec ? { from: sec[1].trim(),
                    fare: parseFloat(sec[3]) } : null,
                date: clean(cells[0])
            };
        }
        return null;
    }
    async function importFromUrl(url) {
        const m = url.match(/hkbus\.fandom\.com\/(?:zh\/)?wiki\/([^?#]+)/);
        if (!m) throw new Error("連結格式不正確，請貼上香港巴士大典路線頁面連結。");
        const title = decodeURIComponent(m[1]).replace(/_/g, " ");
        const pages = await fetchWikitext([title]);
        const txt = pages[title];
        if (!txt) throw new Error("找不到該條目，請檢查連結。");
        const dataField = (txt.match(/\|\s*data\s*=\s*([^\n|]+)/) || [])[1] || "";
        const routeNo = (dataField.trim().split(/\s+/).pop() ||
            title.replace(/^(九巴|城巴|新巴|龍運|嶼巴|中巴)/, "")
                .replace(/線.*$/, "")).trim();
        const routeSection = (txt.split(/==行車路線==/)[1] || "")
            .split(/===歷年行車路線===/)[0];
        const tables = parseRoutemapTables(routeSection);
        if (!tables.length)
            throw new Error("此條目沒有行車路線表，無法自動匯入站點。");
        const outbound = tables[0].stops;
        const inbound = tables[1] ? tables[1].stops : [];
        /* 逐站查英文名同座標 */
        const all = [...outbound, ...inbound];
        const titles = [...new Set(all.map(s => s.title).filter(Boolean))];
        const variants = titles.map(t =>
            t.replace(/（([^）]+)）/g, " ($1) "));
        const stopPages = await fetchWikitext([...titles, ...variants]);
        titles.forEach((t, i) => {
            if (!stopPages[t] && stopPages[variants[i]])
                stopPages[t] = stopPages[variants[i]];
        });
        all.forEach(s => {
            const page = stopPages[s.title];
            if (!page) return;
            const eng = (page.match(/\|\s*engname\s*=\s*([^\n|]+)/) || [])[1];
            if (eng) {
                let en = clean(eng);
                /* 時空配對：路線站名冇轉車站，剝走後加嘅 BBI 前綴 */
                if (!/轉車站|轉乘站/.test(s.tc))
                    en = en.replace(/^.*?BBI\s*-\s*/i, "");
                s.en = en;
            }
            const coord = page.match(/\{\{(?:C|Cl|PT)[^}]*?(\d{2}\.\d+)\s*\|\s*(11\d\.\d+)/) ||
                page.match(/(\d{2}\.\d{3,})\s*\|\s*(11\d\.\d{3,})/);
            if (coord) { s.lat = +coord[1]; s.long = +coord[2]; }
        });
        const ttSection = (txt.split(/==服務時間及班次==/)[1] || "")
            .split(/\n==[^=]/)[0];
        const timetableText = parseTimetable(ttSection);
        const fareSection = (txt.split(/==收費==/)[1] || "")
            .split(/\n===/)[0];
        const fare = await parseFare(fareSection);
        return { title, routeNo, outbound, inbound, timetableText, fare };
    }
    return { importFromUrl };
})();
