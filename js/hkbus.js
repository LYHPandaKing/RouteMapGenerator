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
            .replace(/\{\{bsr\|([^}|]+)[^}]*\}\}/g, "$1")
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
            .replace(/\[\[([^\]]+)\]\]/g, "$1")
            .replace(/\{\{[^}]*\}\}/g, "")
            .replace(/<[^>]+>/g, "")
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
            rows.forEach(row => {
                const cells = splitCells(row.replace(/^\s*\|/, ""));
                if (!cells.length || !/^\d+$/.test(cells[0])) return;
                const rest = cells.slice(1)
                    .map(c => c.replace(/^rowspan\s*=\s*"?\d+"?\s*\|/, "").trim());
                /* 欄位：[地區] [街道] 站名 [備註] */
                /* 無視地區／街道欄，只取車站名稱（街道由 OSM 取得） */
                let remark = "", stopCell = "";
                if (rest.length >= 3) {
                    remark = rest[rest.length - 1];
                    stopCell = rest[rest.length - 2];
                } else if (rest.length === 2) {
                    stopCell = rest[0]; remark = rest[1];
                } else if (rest.length === 1) {
                    stopCell = rest[0];
                }
                const tc = clean(stopCell);
                if (!tc) return;
                stops.push({
                    tc, title: linkTitle(stopCell),
                    remark: clean(remark),
                    mtr: /\{\{MTR\|/.test(stopCell),
                    en: "", lat: null, long: null
                });
            });
            if (stops.length) tables.push({ routedata, stops });
        });
        return tables;
    }
    function dateOf(label) {
        const m = String(label || "").match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
        return m ? `${+m[3]} / ${+m[2]} / ${m[1]}` : "";
    }

    /* 日別標籤英文：按中文實際組成翻譯，唔自行加減星期日／假期 */
    function dayLabelEn(day) {
        if (/[A-Za-z]{3,}/.test(day)) return ""; /* 原文已有英文 */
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
            if (parts.length > 1)
                en = parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
            else en = parts[0] || "";
        }
        if (en && exceptHoliday) en += " (except Public Holidays)";
        return en;
    }
    function dayTitle(day) {
        const en = dayLabelEn(day);
        return `[${day}${en ? " " + en : ""}]`;
    }
    function parseTimetableTable(tbl) {
        const lines = [];
        let pendingDay = null, rowspanInbound = false;
        tbl.split(/\n\|-/).forEach(row => {
            const cells = row.split(/\|\||\n[!|]/)
                .map(c => c.replace(/^[^|]*\|/, "").trim());
            const texts = cells.map(clean).filter(Boolean);
            if (!texts.length) return;
            const joined = texts.join(" ");
            if (/不設服務|暫停服務/.test(joined) && /星期|假期/.test(joined)) {
                lines.push("!" + joined.replace(/\s+/g, "").replace(/\}$/, ""));
                return;
            }
            if (/^(星期|每日)/.test(texts[0]) && texts.length === 1) {
                pendingDay = texts[0];
                return;
            }
            const times = texts.filter(t => /\d{1,2}:\d{2}/.test(t) || t === "－" || t === "-");
            const freq = texts.find(t => /^\d+([-／/]\d+)?$/.test(t));
            if (!times.length) return;
            /* 只有數班：逐班時間列出，唔用班次欄 */
            const fixed = times.length === 1
                ? times[0].match(/\d{1,2}:\d{2}/g) : null;
            if (!freq && fixed && fixed.length > 1 &&
                !/-/.test(times[0])) {
                if (pendingDay) {
                    lines.push(dayTitle(pendingDay));
                    pendingDay = null;
                }
                fixed.forEach(t => lines.push(`${t} |`));
                return;
            }
            if (!freq) {
                /* 雙向固定班次：每欄逐班時間（如 08:10、08:40 || 17:00、17:25） */
                const lists = times.map(t =>
                    t.match(/\d{1,2}:\d{2}/g) || []);
                if (lists.length >= 2 && lists.every(l => l.length) &&
                    !times.some(t => /\d:\d{2}\s*-/.test(t))) {
                    if (pendingDay) {
                        lines.push(dayTitle(pendingDay));
                        pendingDay = null;
                    }
                    const n = Math.max(lists[0].length, lists[1].length);
                    for (let k = 0; k < n; k++)
                        lines.push(`${lists[0][k] || ""} | || ${lists[1][k] || ""} |`);
                }
                return;
            }
            if (pendingDay) {
                lines.push(dayTitle(pendingDay));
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
    /* 將單方向時間表文字拆成 day sections 供雙向合併 */
    function splitTtDays(text) {
        const days = [];
        let cur = null;
        text.split("\n").forEach(line => {
            const m = line.match(/^\[(.+)\]$/);
            if (m) { cur = { day: m[1], rows: [] }; days.push(cur); return; }
            if (!cur) { cur = { day: "", rows: [] }; days.push(cur); }
            cur.rows.push(line);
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
    function parseTimetableVersions(section) {
        const versions = [];
        /* 逐行掃描：記低目前日期小節標題，再逐張表處理。
           同一小節兩張單向表（由不同總站開出）係去／回程，合併；
           雙向表或不同年代嘅表各自一個版本。 */
        const items = [];
        let heading = "";
        const tokenRe = /^===+(.+?)(?:===+)?\s*$|\{\|[\s\S]*?\n\|\}/gm;
        let m;
        while ((m = tokenRe.exec(section))) {
            if (m[1] !== undefined) { heading = clean(m[1]); continue; }
            const tbl = m[0];
            const text = parseTimetableTable(tbl);
            if (!text) continue;
            const origins = [...tbl.slice(0, 600).matchAll(/由(.+?)開出/g)]
                .map(x => clean(x[1]));
            const headDate = clean(tbl.slice(0, 400))
                .match(/\d{4}年(?:\d{1,2}月)?(?:\d{1,2}日)?[^|]*/);
            const label = /\d{4}年/.test(heading) ? heading
                : headDate ? headDate[0].trim() : (heading || "時間表");
            items.push({ label, heading, origins, text });
        }
        for (let i = 0; i < items.length; i++) {
            const a = items[i], b = items[i + 1];
            if (b && a.heading && a.heading === b.heading &&
                a.origins.length === 1 && b.origins.length === 1 &&
                a.origins[0] !== b.origins[0]) {
                versions.push({ label: a.label,
                    text: mergeTtDirections(a.text, b.text) });
                i++;
            } else versions.push({ label: a.label, text: a.text });
        }
        if (versions.length) return versions;
        if (versions.length) return versions;
        /* 條列版：按日期小節分版本 */
        const parts = section.split(/\n===(?!=)(.+?)===(?!=)/);
        for (let i = 1; i < parts.length; i += 2) {
            const label = clean(parts[i]);
            if (!/\d{4}年/.test(label)) continue;
            let body = parts[i + 1] || "";
            for (let j = i + 2; j < parts.length; j += 2) {
                if (/\d{4}年/.test(clean(parts[j]))) break;
                body += "\n" + (parts[j + 1] || "");
            }
            const lines = [];
            const dirTimes = [[], []];
            let dir = 0, dayLabel = "";
            body.split("\n").forEach(line => {
                if (/^;\s*由/.test(line)) { dir = dirTimes[0].length ? 1 : 0; return; }
                const dm = line.match(/^\*\s*((?:星期|每日)[^：:]*)[：:]\s*(.+)$/);
                if (dm) {
                    dayLabel = dm[1].trim();
                    dirTimes[dir].push(...(dm[2].match(/\d{1,2}:\d{2}/g) || []));
                    return;
                }
                const m = line.match(/^\*\s*(\d{1,2}:\d{2}(?:-\d{1,2}:\d{2})?)\s*(.*)$/);
                if (m) lines.push(`${m[1]} |`);
                const note = clean(line);
                if (/班次不固定/.test(note)) lines.push("*" + note);
                if (/不設服務/.test(note) && /星期/.test(note))
                    lines.push("!" + note.replace(/。$/, ""));
            });
            if (dirTimes[0].length) {
                const paired = [];
                if (dayLabel) paired.push(dayTitle(dayLabel));
                const n = Math.max(dirTimes[0].length, dirTimes[1].length);
                for (let k = 0; k < n; k++)
                    paired.push(`${dirTimes[0][k] || ""} | || ${dirTimes[1][k] || ""} |`);
                lines.unshift(...paired);
            }
            if (lines.length) versions.push({ label, text: lines.join("\n") });
        }
        return versions;
    }
    async function parseFareVersions(section) {
        const versions = [];
        const rows = section.split(/\n\|-/).slice(1);
        for (const row of rows) {
            const cells = splitCells(row.replace(/^\s*\|/, ""));
            if (cells.length < 2 || !/年/.test(cells[0])) continue;
            let full = cells[1];
            if (/\{\{Rtfare/.test(full)) full = await expandTemplate(full.trim());
            const fullFare = (full.match(/\$([\d.]+)/) || [])[1];
            const sec = clean(cells[2] || "")
                .match(/^(.+?)往(.+?)[：:]\s*\$?([\d.]+)/);
            versions.push({
                label: clean(cells[0]),
                fullFare: fullFare ? parseFloat(fullFare) : null,
                section: sec ? { from: sec[1].trim(),
                    fare: parseFloat(sec[3]) } : null
            });
        }
        if (!versions.length) {
            const full = section.match(/全程收費[：:]\s*\$([\d.]+)/);
            if (full) {
                const sections = [];
                section.split("\n").forEach(line => {
                    const m = clean(line).match(/^(.+?)往(.+?)[：:]\s*\$([\d.]+)/);
                    if (m) sections.push({ from: m[1].replace(/^\*\s*/, "").trim(),
                        to: m[2].trim(), fare: parseFloat(m[3]) });
                });
                versions.push({ label: "收費（開辦至取消）",
                    fullFare: parseFloat(full[1]), section: sections[0] || null,
                    sections });
            }
        }
        if (!versions.length && /全程收費/.test(section)) {
            /* 現存路線現行收費表：全程＋分段，金額在模板內 */
            const sections = [];
            let fullFare = null, dirTo = "";
            for (const row of section.split(/\n\|-/).slice(1)) {
                let cells = splitCells(row.replace(/^\s*[|!]/, ""));
                cells = cells.filter(c => !/^style\s*=/.test(c) &&
                    !/^colspan\s*=/.test(c));
                if (!cells.length) continue;
                const head = clean(cells[0]);
                const dirM = head.match(/往(.+?)方向/);
                if (dirM) { dirTo = dirM[1]; continue; }
                if (cells.length < 2) continue;
                let amt = cells[1];
                if (/\{\{/.test(amt)) amt = await expandTemplate(amt.trim());
                const fare = (amt.match(/\$([\d.]+)/) ||
                    amt.match(/^\s*([\d.]+)/) || [])[1];
                if (!fare) continue;
                if (/全程/.test(head)) fullFare = parseFloat(fare);
                else if (/起$/.test(head))
                    sections.push({ from: head.replace(/起$/, ""),
                        to: dirTo, fare: parseFloat(fare) });
            }
            if (fullFare != null)
                versions.push({ label: "現行收費", fullFare,
                    section: sections[0] || null, sections });
        }
        if (!versions.length && /免費/.test(section))
            versions.push({ label: "免費", fullFare: 0, section: null });
        return versions;
    }
    function parseRouteVersions(section, cancelled) {
        const versions = [];
        const chunks = [];
        const parts = section.split(/\n===(?!=)(.+?)===(?!=)/);
        if (parts.length > 1) {
            for (let i = 1; i < parts.length; i += 2)
                chunks.push({ label: clean(parts[i]), body: parts[i + 1] || "" });
        } else chunks.push({ label: cancelled ? "停辦前走線" : "現行走線", body: section });
        /* 往X / 往Y 方向小節配成雙向（同前綴嘅連續兩節，保持原次序） */
        const prefix = c => c.label.replace(/往[^往]*$/, "").trim();
        const pairedAt = {};
        const consumed = new Set();
        for (let i = 0; i + 1 < chunks.length; i++) {
            if (consumed.has(i)) continue;
            const a = chunks[i], b = chunks[i + 1];
            if (!/往/.test(a.label) || !/往/.test(b.label) ||
                prefix(a) !== prefix(b)) continue;
            const ta = parseRoutemapTables(a.body);
            const tb = parseRoutemapTables(b.body);
            if (!ta.length || !tb.length) continue;
            pairedAt[i] = { label: prefix(a) || (cancelled ? "停辦前走線（雙向）" : "現行走線（雙向）"),
                outbound: ta[0].stops, inbound: tb[0].stops };
            consumed.add(i); consumed.add(i + 1);
        }
        chunks.forEach((chunk, idx) => {
            if (pairedAt[idx]) { versions.push(pairedAt[idx]); return; }
            if (consumed.has(idx)) return;
            /* 歷年走線入面再按 HideH 日期分 */
            const hides = chunk.body.split(/\{\{HideH\|([^}]+)\}\}/);
            const subs = hides.length > 1
                ? (/\{\{RoutemapH/.test(hides[0])
                    ? [{ label: chunk.label, body: hides[0] }] : [])
                    .concat(hides.slice(1).reduce((acc, cur, i, arr) => {
                    if (i % 2 === 0) acc.push({ label: clean(cur),
                        body: arr[i + 1] || "" });
                    return acc;
                }, []))
                : [chunk];
            subs.forEach(sub => {
                const dirParts = sub.body.split(/\n====\s*(往[^=]+?)\s*====|\n;\s*(往[^\n]+)/);
                if (dirParts.length > 3) {
                    const groups = [];
                    for (let k = 1; k < dirParts.length; k += 3) {
                        const label = dirParts[k] || dirParts[k + 1];
                        const body = dirParts[k + 2] || "";
                        const t = parseRoutemapTables(body);
                        if (t.length) groups.push(t[0].stops);
                    }
                    if (groups.length >= 2) {
                        versions.push({ label: sub.label,
                            outbound: groups[0], inbound: groups[1] });
                        return;
                    }
                }
                const tables = parseRoutemapTables(sub.body);
                if (!tables.length) return;
                if (tables.length >= 2 && versions.length === 0 &&
                    subs.length === 1 && chunks.length === 1) {
                    versions.push({ label: sub.label,
                        outbound: tables[0].stops, inbound: tables[1].stops });
                } else if (tables.length >= 2) {
                    /* 同一小節兩張表視為去回程 */
                    versions.push({ label: sub.label,
                        outbound: tables[0].stops, inbound: tables[1].stops });
                } else {
                    versions.push({ label: sub.label,
                        outbound: tables[0].stops, inbound: [] });
                }
            });
        });
        /* HideH 往X／往Y 單向版本（同日期前綴）配成雙向 */
        const pairedVersions = [];
        for (let i = 0; i < versions.length; i++) {
            const a = versions[i], b = versions[i + 1];
            const pre = v => v.label.replace(/往[^往]*$/, "").trim();
            if (b && !a.inbound.length && !b.inbound.length &&
                /往/.test(a.label) && /往/.test(b.label) &&
                pre(a) && pre(a) === pre(b)) {
                pairedVersions.push({ label: pre(a),
                    outbound: a.outbound, inbound: b.outbound });
                i++;
            } else pairedVersions.push(a);
        }
        return pairedVersions;
    }
    async function importFromUrl(url) {
        const m = url.match(/hkbus\.fandom\.com\/(?:zh\/)?wiki\/([^?#]+)/);
        if (!m) throw new Error("連結格式不正確，請貼上香港巴士大典路線頁面連結。");
        const title = decodeURIComponent(m[1]).replace(/_/g, " ");
        const histTitle = title.includes("/過往路線資料")
            ? title : title + "/過往路線資料";
        const pages = await fetchWikitext([title, histTitle]);
        const txt = pages[title];
        const histTxt = pages[histTitle] || "";
        if (!txt) throw new Error("找不到該條目，請檢查連結。");
        const dataField = (txt.match(/\|\s*data\s*=\s*([^\n|]+)/) || [])[1] || "";
        const nameField = (txt.match(/\|\s*name\s*=\s*([^\n|]+)/) || [])[1] || "";
        const routeNo = (dataField.trim().split(/\s+/).pop() ||
            nameField.trim() ||
            title.replace(/^(九巴|城巴|新巴|龍運|嶼巴|中巴)/, "")
                .replace(/線.*$/, "")).trim();
        const cancelled = /已取消巴士路線資訊/.test(txt);
        /* 營運公司代碼：data 欄首字（如 CTB 22S），後備內文「由[[城巴]]營辦」 */
        let operatorCode = (dataField.trim().split(/\s+/)[0] || "")
            .toUpperCase();
        if (!/^[A-Z]+$/.test(operatorCode)) {
            const op = (txt.match(/由\[\[([^\]|]+)(?:\|[^\]]*)?\]\]營辦/) || [])[1] || "";
            operatorCode = { "九巴": "KMB", "龍運巴士": "LWB", "龍運": "LWB",
                "城巴": "CTB", "新巴": "NWFB", "新大嶼山巴士": "NLB",
                "嶼巴": "NLB", "港鐵": "MTR", "九廣鐵路": "KCR" }[op] || "";
        }
        const routeSection = (txt.split(/==行車路線==/)[1] || "")
            .split(/\n==[^=]/)[0];
        const routeVersions = parseRouteVersions(routeSection, cancelled);
        /* 過往路線資料子頁：現存路線經此匯入即尋求舊資料 */
        let histRouteStart = -1;
        if (histTxt) {
            const histSection = (histTxt.split(/==過往行車路線==/)[1] || "")
                .split(/\n==[^=]/)[0];
            const histVersions = parseRouteVersions(histSection, cancelled)
                .filter(v => /\d{4}年/.test(v.label));
            if (histVersions.length) {
                histRouteStart = routeVersions.length;
                routeVersions.push(...histVersions);
            }
        }
        if (!routeVersions.length)
            throw new Error("此條目沒有行車路線表，無法自動匯入站點。");
        const all = routeVersions.flatMap(v => [...v.outbound, ...v.inbound]);
        const titles = [...new Set(all.flatMap(s =>
            [s.title, s.tc]).filter(Boolean))];
        const variants = titles.map(t => t.replace(/（([^）]+)）/g, " ($1) "));
        const stopPages = await fetchWikitext([...titles, ...variants]);
        titles.forEach((t, i) => {
            if (!stopPages[t] && stopPages[variants[i]])
                stopPages[t] = stopPages[variants[i]];
        });
        const termini = new Set(routeVersions.flatMap(v =>
            [v.outbound[0], v.outbound[v.outbound.length - 1],
             v.inbound[0], v.inbound[v.inbound.length - 1]]).filter(Boolean));
        for (const s of all) {
            /* 連結頁未必係該站本身（如舊總站連結去現時站頁）：
               站名本身有條目、或其 formername/othername 含站名時優先用 */
            const tcBase = s.tc.replace(/(巴士)?總站$/, "");
            const nameMatch = p => p && (p.includes(s.tc) ||
                (tcBase && p.includes(tcBase + "巴士總站")) ||
                (tcBase && p.includes(tcBase + "總站")));
            let page = stopPages[s.title];
            const tcPage = stopPages[s.tc];
            if (tcPage && nameMatch(tcPage) && !nameMatch(page))
                page = tcPage;
            if (!page) continue;
            const former = ["formername", "othername"].map(f =>
                (page.match(new RegExp("\\|\\s*" + f +
                    "\\s*=([\\s\\S]*?)\\n\\s*\\|")) || [])[1] || "")
                .join("<br>");
            let formerEn = "";
            const lines = former.split(/<br\s*\/?>|\n/)
                .map(x => clean(x)).filter(Boolean);
            for (let i = 0; i < lines.length; i++) {
                const ln = lines[i];
                if (ln === s.tc || ln === tcBase + "巴士總站" ||
                    ln === tcBase + "總站" || ln.startsWith(s.tc)) {
                    const next = lines[i + 1] || "";
                    if (/^[A-Z]/.test(next)) { formerEn = next; break; }
                    const em = ln.slice(s.tc.length)
                        .match(/[A-Z][A-Za-z'&.,()\- ]{2,}/);
                    if (em) { formerEn = em[0].trim(); break; }
                }
            }
            let eng = formerEn ||
                (page.match(/\|\s*engname\s*=\s*([^\n|]+)/) || [])[1];
            if (!eng && /站$/.test(s.tc)) {
                const bold = page.slice(0, 300)
                    .match(/'''([A-Z][A-Za-z .&-]+Station)'''/);
                if (bold) eng = bold[1];
            }
            if (eng) {
                let en = clean(eng);
                if (!/轉車站|轉乘站/.test(s.tc))
                    en = en.replace(/^.*?BBI\s*-\s*/i, "");
                s.en = en;
            }
            if (!formerEn && /(巴士)?總站$/.test(s.tc)) {
                /* 舊稱不在連結頁：搜尋含舊稱的條目（如又一城頁 formername） */
                try {
                    const q = new URLSearchParams({ action: "query",
                        list: "search", srsearch: tcBase + "巴士總站",
                        srlimit: "5", format: "json", origin: "*" });
                    const sr = await (await fetch(`${API}?${q}`)).json();
                    const cand = (sr.query.search || []).map(x => x.title);
                    const candPages = await fetchWikitext(cand);
                    for (const t of cand) {
                        const cp = candPages[t] || "";
                        const fm = ["formername", "othername"].map(f =>
                            (cp.match(new RegExp("\\|\\s*" + f +
                                "\\s*=([\\s\\S]*?)\\n\\s*\\|")) || [])[1] || "")
                            .join("<br>");
                        const ls = fm.split(/<br\s*\/?>|\n/)
                            .map(x => clean(x)).filter(Boolean);
                        for (let i = 0; i < ls.length; i++) {
                            if ((ls[i] === tcBase + "巴士總站" ||
                                ls[i] === s.tc) &&
                                /^[A-Z]/.test(ls[i + 1] || "")) {
                                formerEn = ls[i + 1]; break;
                            }
                        }
                        if (formerEn) break;
                    }
                } catch (e) {}
            }
            /* 連結去地區／屋苑／消歧義頁時，engname 會套錯（如荃灣（建明街）
               連去荃灣頁得 Tsuen Wan District）或缺英文（如維港灣、黃埔花園）。
               搜尋含站名條目，核對 name／kmbname／ctbname／formername 等
               欄位嘅中英配對先套用，舊稱優先。 */
            const paren = s.tc.match(/^(.+?)（(.+?)）(.*)$/);
            const needSearch = !formerEn && ((paren && s.title === paren[1]) ||
                (!s.en && termini.has(s)) || /District$/.test(s.en || ""));
            if (needSearch) {
                try {
                    const queries = paren ? [s.tc, paren[2]] :
                        [s.tc + "巴士總站", s.tc];
                    const stripSuffix = en => /(總站|交匯處)$/.test(s.tc) ? en :
                        en.replace(/ (Bus Terminus|Public Transport Interchange)$/, "");
                    outer:
                    for (const query of queries) {
                        const q = new URLSearchParams({ action: "query",
                            list: "search", srsearch: query,
                            srlimit: "8", format: "json", origin: "*" });
                        const sr = await (await fetch(`${API}?${q}`)).json();
                        const cand = (sr.query.search || []).map(x => x.title);
                        const candPages = await fetchWikitext(cand);
                        for (let pass = 0; pass < 2; pass++)
                        for (const t of cand) {
                            const cp = candPages[t] || "";
                            if (!cp) continue;
                            const field = f => (cp.match(new RegExp(
                                "\\|\\s*" + f + "\\s*=([^\\n]+)")) || [])[1] || "";
                            const pairFields = ["formername", "othername",
                                "kmbname", "ctbname", "tdname"];
                            for (const f of pairFields) {
                                const ls = field(f).split(/<br\s*\/?>|\n/)
                                    .map(x => clean(x)).filter(Boolean);
                                for (let i = 0; i < ls.length; i++) {
                                    const ln = ls[i].replace(/^[^：:]{1,12}[：:]/, "");
                                    if ((ln === s.tc || ln === s.tc + "總站" ||
                                        ln === s.tc + "巴士總站") &&
                                        /^[A-Z]/.test(ls[i + 1] || "")) {
                                        s.en = stripSuffix(clean(ls[i + 1])); s._coordPage = cp;
                                        break outer;
                                    }
                                }
                            }
                            const nm = clean(field("name"));
                            const stripped = s.tc.replace(/[（）]/g, "");
                            if (nm && (nm === s.tc || nm === s.tc + "總站" ||
                                nm === s.tc + "巴士總站" ||
                                (pass === 1 && (nm === stripped ||
                                nm === stripped + "總站")))) {
                                const en = clean(field("engname"));
                                if (en) { s.en = stripSuffix(en); s._coordPage = cp; break outer; }
                            }
                            if (t === s.tc) {
                                const bold = cp.match(new RegExp(
                                    "'''" + s.tc + "'''（'''([A-Z][^']+)'''）"));
                                if (bold) { s.en = clean(bold[1]); s._coordPage = cp; break outer; }
                            }
                        }
                    }
                } catch (e) {}
            }
            if (formerEn) s.en = clean(formerEn);
            const coordSrc = s._coordPage || page;
            delete s._coordPage;
            const coord = coordSrc.match(/\{\{(?:C|Cl|PT)[^}]*?(\d{2}\.\d+)\s*\|\s*(11\d\.\d+)/) ||
                coordSrc.match(/(\d{2}\.\d{3,})\s*\|\s*(11\d\.\d{3,})/);
            if (coord) { s.lat = +coord[1]; s.long = +coord[2]; }
        }
        const ttSection = (txt.split(/==服務時間及班次==/)[1] || "")
            .split(/\n==[^=]/)[0];
        const timetableVersions = parseTimetableVersions(ttSection);
        let histTtStart = -1;
        if (histTxt) {
            const histTt = (histTxt.split(/==過往服務時間及班次==/)[1] || "")
                .split(/\n==[^=]/)[0];
            const hv = parseTimetableVersions(histTt);
            if (hv.length) {
                histTtStart = timetableVersions.length;
                timetableVersions.push(...hv);
            }
        }
        const fareSection = (txt.split(/==收費==/)[1] || "")
            .split(/\n===/)[0];
        const fareVersions = await parseFareVersions(fareSection);
        let histFareStart = -1;
        if (histTxt) {
            const histFare = (histTxt.split(/==歷年收費==/)[1] || "")
                .split(/\n==[^=]/)[0];
            const hv = await parseFareVersions(histFare);
            if (hv.length) {
                histFareStart = fareVersions.length;
                fareVersions.push(...hv);
            }
        }
        /* 轉乘優惠摘要：展開優惠模板，抽路線同減幅 */
        let interchangeText = "";
        try {
            const sec = (txt.split(/===巴士轉乘優惠===/)[1] || "")
                .split(/\n==[^=]/)[0];
            const tpl = (sec.match(/\{\{([^}|]+轉乘優惠[^}|]*)\}\}/) || [])[1];
            if (tpl) {
                const expanded = await expandTemplate(`{{${tpl}}}`);
                const routes = [...new Set([...expanded.matchAll(
                    /\[\[[^\]|]*?線\s*\|\s*([0-9A-Z]+)\]\]/g)]
                    .map(m => m[1]))].filter(r => r !== routeNo);
                const discounts = [...expanded.matchAll(/減\$([\d.]+)/g)]
                    .map(m => parseFloat(m[1]));
                if (routes.length) {
                    interchangeText =
                        `轉乘優惠：轉乘 ${routes.slice(0, 12).join("、")}` +
                        (routes.length > 12 ? " 等路線" : "") +
                        (discounts.length
                            ? `，最高減 $${Math.max(...discounts).toFixed(1)}`
                            : "") + "（詳情見香港巴士大典）";
                }
            }
        } catch (e) {}
        return { title, routeNo, operatorCode, routeVersions, timetableVersions,
            fareVersions, dateOf, interchangeText,
            defaults: {
                route: histRouteStart >= 0 && !cancelled ? histRouteStart : 0,
                tt: histTtStart >= 0 && !cancelled ? histTtStart : 0,
                fare: histFareStart >= 0 && !cancelled ? histFareStart : 0
            } };
    }
    return { importFromUrl };
})();
