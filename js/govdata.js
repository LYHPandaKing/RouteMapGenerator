/* ======================================================
   govdata.js — 運輸署開放數據（data.gov.hk）
   - 公共交通服務班次資料（GTFS）：routes / trips /
     frequencies / calendar → 時間表時段＋班次
   - GTFS fare_attributes：站與站車費矩陣 → 分段收費
   數據每兩星期更新；檔案以 Cache Storage 快取 7 日。
====================================================== */

const GovData = (() => {

    const GTFS = "https://static.data.gov.hk/td/pt-headway-tc/";
    function agencyIdsFor(project) {
        const company = (project && project.company) || "KMB";
        if (company === "CTB") return ["CTB", "KMB+CTB", "LWB+CTB"];
        if (company === "NLB") return ["NLB"];
        if (company === "GMB") return ["GMB"];
        if (company === "DB") return ["DB"];
        if (company === "MTR") return ["LRTFeeder", "KMB"]; /* 部分港鐵巴士 GTFS 歸九巴 */
        return ["KMB", "LWB", "KMB+CTB", "LWB+CTB"];
    }
    const CACHE_NAME = "govdata-v1";
    const CACHE_TTL = 7 * 24 * 3600 * 1000;

    async function fetchText(url, onProgress) {
        try {
            const cache = await caches.open(CACHE_NAME);
            const hit = await cache.match(url);
            if (hit) {
                const ts = Number(hit.headers.get("x-cached-at") || 0);
                if (Date.now() - ts < CACHE_TTL) return await hit.text();
            }
            const response = await fetch(url);
            if (!response.ok) throw new Error(`下載失敗 (${response.status})`);
            const text = await response.text();
            const stored = new Response(text, {
                headers: { "x-cached-at": String(Date.now()) }
            });
            cache.put(url, stored).catch(() => {});
            return text;
        } catch (err) {
            if (err.message && err.message.includes("下載失敗")) throw err;
            const response = await fetch(url);
            if (!response.ok) throw new Error(`下載失敗 (${response.status})`);
            return await response.text();
        }
    }

    function parseCsv(text) {
        const rows = [];
        let row = [], field = "", inQuotes = false;
        const src = text.replace(/^\uFEFF/, "");
        for (let i = 0; i < src.length; i++) {
            const ch = src[i];
            if (inQuotes) {
                if (ch === '"') {
                    if (src[i + 1] === '"') { field += '"'; i++; }
                    else inQuotes = false;
                } else field += ch;
            } else if (ch === '"') inQuotes = true;
            else if (ch === ",") { row.push(field); field = ""; }
            else if (ch === "\n" || ch === "\r") {
                if (ch === "\r" && src[i + 1] === "\n") i++;
                row.push(field); field = "";
                if (row.length > 1 || row[0]) rows.push(row);
                row = [];
            } else field += ch;
        }
        if (field || row.length) { row.push(field); rows.push(row); }
        const header = rows.shift() || [];
        return rows.map(r => {
            const obj = {};
            header.forEach((h, i) => { obj[h.trim()] = (r[i] || "").trim(); });
            return obj;
        });
    }

    /* 一個 service 可以覆蓋多個日別組（例如小巴全星期同一班次） */
    function classifyService(cal) {
        if (!cal) return [];
        const groups = [];
        if (cal.monday === "1" || cal.tuesday === "1" || cal.wednesday === "1" ||
            cal.thursday === "1" || cal.friday === "1") groups.push("weekday");
        if (cal.saturday === "1") groups.push("saturday");
        if (cal.sunday === "1") groups.push("sunday");
        return groups;
    }

    function fmtTime(t) {
        const [h, m] = t.split(":");
        const hour = Number(h) % 24;
        return `${String(hour).padStart(2, "0")}:${m}`;
    }

    /* 合併連續時段：班次相差 ≤2 分鐘視為同一時段，顯示範圍 */
    function mergeBands(bands) {
        const sorted = bands.slice().sort((a, b) => a.start.localeCompare(b.start));
        /* 逐班次時間表（每班一段）：分組整理成時段＋班次範圍，
           像九巴時間表，唔好逐班塞入去 */
        if (sorted.length > 24) {
            const groups = [];
            const perGroup = Math.ceil(sorted.length / 10);
            for (let i = 0; i < sorted.length; i += perGroup) {
                const chunk = sorted.slice(i, i + perGroup);
                groups.push({
                    start: chunk[0].start,
                    end: chunk[chunk.length - 1].end,
                    min: Math.min(...chunk.map(b => b.headway)),
                    max: Math.max(...chunk.map(b => b.headway))
                });
            }
            return groups;
        }
        const merged = [];
        sorted.forEach(band => {
            const last = merged[merged.length - 1];
            /* 相鄰時段班次接近就合併成範圍，避免逐段五行密麻麻 */
            if (last && last.end === band.start &&
                Math.max(last.max, band.headway) -
                    Math.min(last.min, band.headway) <= 6) {
                last.end = band.end;
                last.min = Math.min(last.min, band.headway);
                last.max = Math.max(last.max, band.headway);
            } else {
                merged.push({
                    start: band.start, end: band.end,
                    min: band.headway, max: band.headway
                });
            }
        });
        return merged;
    }

    function bandsToLines(bands) {
        return mergeBands(bands).map(b => ({
            time: `${fmtTime(b.start)} - ${fmtTime(b.end)}`,
            freq: b.min === b.max ? `${b.min}` : `${b.min}-${b.max}`
        }));
    }

    /* 部分公司（城巴）去回程係兩個 route_id，要一併處理 */
    async function findRoutes(routeNo, project) {
        const routes = parseCsv(await fetchText(GTFS + "routes.txt"));
        const candidates = routes.filter(r =>
            r.route_short_name.toUpperCase() === routeNo &&
            agencyIdsFor(project).includes(r.agency_id));
        const norm = s => (s || "").replace(/[（）()\s]/g, "");
        const top = norm(project.terminusTop.tc);
        const bottom = norm(project.terminusBottom.tc);
        return candidates.map(r => {
            const name = norm(r.route_long_name);
            let dir = null;
            if (top && name.startsWith(top)) dir = 1;
            else if (bottom && name.startsWith(bottom)) dir = 2;
            return { route: r, dir };
        }).filter(x => x.dir !== null || candidates.length === 1);
    }

    /* 回傳 { timetableText } */
    async function loadTimetable(routeDirs, layout, mode) {
        const [tripsText, freqText, calText] = await Promise.all([
            fetchText(GTFS + "trips.txt"),
            fetchText(GTFS + "frequencies.txt"),
            fetchText(GTFS + "calendar.txt")
        ]);
        const calendar = {};
        parseCsv(calText).forEach(c => { calendar[c.service_id] = c; });
        const freq = {};
        parseCsv(freqText).forEach(f => { freq[f.trip_id] = f; });

        /* bands[group][direction] */
        const bands = { weekday: { 1: [], 2: [] }, saturday: { 1: [], 2: [] }, sunday: { 1: [], 2: [] } };
        /* 只有數個特定班次的路線：trips 無 frequencies，
           trip_id 最後一段是開車時間 HHMM */
        const fixed = { weekday: { 1: [], 2: [] }, saturday: { 1: [], 2: [] }, sunday: { 1: [], 2: [] } };
        const dirByRoute = {};
        routeDirs.forEach(x => { dirByRoute[x.route.route_id] = x.dir; });
        parseCsv(tripsText)
            .filter(t => t.route_id in dirByRoute)
            .forEach(t => {
                const groups = classifyService(calendar[t.service_id]);
                if (!groups.length) return;
                const seg = t.trip_id.split("-")[1] === "2" ? 2 : 1;
                const base = dirByRoute[t.route_id];
                const direction = base ? (seg === 1 ? base : 3 - base) : seg;
                const f = freq[t.trip_id];
                if (f) {
                    groups.forEach(group => bands[group][direction].push({
                        start: f.start_time, end: f.end_time,
                        headway: Math.round(Number(f.headway_secs) / 60)
                    }));
                } else {
                    const hhmm = t.trip_id.split("-").pop();
                    if (/^\d{4}$/.test(hhmm)) {
                        const time = hhmm.slice(0, 2) + ":" + hhmm.slice(2);
                        groups.forEach(group =>
                            fixed[group][direction].push(time));
                    }
                }
            });

        const titles = {
            weekday: "[星期一至星期五 Mondays to Fridays]",
            saturday: "[星期六 Saturdays]",
            sunday: "[星期日及假期 Sundays & Holidays]"
        };
        const lines = [];
        const present = {};
        const groupLines = {};
        ["weekday", "saturday", "sunday"].forEach(group => {
            const toMin = t => { const p = t.split(":").map(Number);
                return p[0] * 60 + p[1]; };
            const dirLines = dir => {
                const bandList = bands[group][dir];
                const fixedTimes = [...new Set(fixed[group][dir])].sort();
                if (mode === "trips") {
                    /* 逐班時間：frequencies 按班次間隔展開 */
                    const times = new Set(fixedTimes);
                    bandList.forEach(b => {
                        for (let t = toMin(fmtTime(b.start));
                            t <= toMin(fmtTime(b.end)); t += b.headway) {
                            times.add(String(Math.floor(t / 60)).padStart(2, "0")
                                + ":" + String(t % 60).padStart(2, "0"));
                        }
                    });
                    return [...times].sort()
                        .map(time => ({ time, freq: "" }));
                }
                const lines2 = bandsToLines(bandList);
                /* 混合：一邊有班次間隔，另一邊或同時有固定班次 */
                fixedTimes.forEach(time => {
                    const inBand = bandList.some(b =>
                        toMin(fmtTime(b.start)) <= toMin(time) &&
                        toMin(time) <= toMin(fmtTime(b.end)));
                    if (!inBand) lines2.push({ time, freq: "" });
                });
                lines2.sort((a, b) => toMin(a.time) - toMin(b.time));
                if (!bandList.length && fixedTimes.length === 1)
                    lines2.push({ time: "（一班）", freq: "" });
                return lines2;
            };
            const left = dirLines(1);
            const right = layout !== "dual" ? [] : dirLines(2);
            if (!left.length && !right.length) return;
            present[group] = true;
            const gl = [];
            const n = Math.max(left.length, right.length);
            for (let i = 0; i < n; i++) {
                const fmt = x => x.freq ? `${x.time} | ${x.freq}` : x.time;
                const l = left[i] ? fmt(left[i]) : "";
                const r = right[i] ? fmt(right[i]) : "";
                gl.push(r ? `${l} || ${r}` : l);
            }
            groupLines[group] = gl;
        });
        /* 按實際情況合併相同日別：每日／星期一至六／星期六、日及假期 */
        const same = (a, b) => a && b && a.join("\n") === b.join("\n");
        const emit = (title, gl) => { lines.push(title, ...gl); };
        if (same(groupLines.weekday, groupLines.saturday) &&
            same(groupLines.weekday, groupLines.sunday)) {
            emit("[每日 Daily]", groupLines.weekday);
        } else if (same(groupLines.weekday, groupLines.saturday)) {
            emit("[星期一至六 Mondays to Saturdays]", groupLines.weekday);
            if (groupLines.sunday) emit(titles.sunday, groupLines.sunday);
        } else if (same(groupLines.saturday, groupLines.sunday)) {
            if (groupLines.weekday) emit(titles.weekday, groupLines.weekday);
            emit("[星期六、日及公眾假期 Saturdays, Sundays and Public Holidays]",
                groupLines.saturday);
        } else {
            ["weekday", "saturday", "sunday"].forEach(g => {
                if (groupLines[g]) emit(titles[g], groupLines[g]);
            });
        }
        /* 有時間表資料但週末無服務：跟官方加紅字暫停服務訊息 */
        if (Object.keys(present).length && (!present.saturday || !present.sunday)) {
            if (!present.saturday && !present.sunday) {
                lines.push("!星期六、日及公眾假期暫停服務");
                lines.push("!No service on Saturdays, Sundays and Public Holidays");
            } else if (!present.saturday) {
                lines.push("!星期六暫停服務");
                lines.push("!No service on Saturdays");
            } else {
                lines.push("!星期日及公眾假期暫停服務");
                lines.push("!No service on Sundays and Public Holidays");
            }
        }
        const hasBands = ["weekday", "saturday", "sunday"].some(g =>
            bands[g][1].length || bands[g][2].length);
        return { text: lines.join("\n"), fixedOnly: (mode === "trips" || !hasBands) && lines.length > 0 };
    }

    /* 回傳 { fareText, sectionSeqs }：由車費矩陣推導分段收費 */
    async function loadFares(routeDirs, project) {
        const text = await fetchText(GTFS + "fare_attributes.txt");
        const dirByRoute = {};
        routeDirs.forEach(x => { dirByRoute[x.route.route_id] = x.dir; });
        const matrix = {};
        text.split("\n").forEach(line => {
            const parts = line.split(",");
            const id = parts[0].split("-");
            if (!(id[0] in dirByRoute)) return;
            const seg = Number(id[1]);
            const base = dirByRoute[id[0]];
            const direction = base ? (seg === 1 ? base : 3 - base) : seg;
            matrix[`${direction}-${id[2]}-${id[3]}`] = parseFloat(parts[1]);
        });
        if (!Object.keys(matrix).length) return null;

        const stopEntries = dir => (project[dir] || [])
            .filter(e => ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"].includes(e.type));
        const rows = [];
        const sectionSeqs = [];
        const sectionSeqsByDir = { 1: [], 2: [] };

        [1, 2].forEach(direction => {
            const entries = stopEntries(direction === 1 ? "outbound" : "inbound");
            const destTerminus = direction === 1
                ? project.terminusBottom : project.terminusTop;
            let maxSeq = 0;
            Object.keys(matrix).forEach(k => {
                const p = k.split("-");
                if (Number(p[0]) === direction) maxSeq = Math.max(maxSeq, Number(p[2]));
            });
            if (!maxSeq) return;
            let prevPrice = null;
            for (let seq = 1; seq < maxSeq; seq++) {
                const price = matrix[`${direction}-${seq}-${maxSeq}`];
                if (price == null) continue;
                if (prevPrice === null) {
                    if (direction === 1) {
                        rows.push({
                            tc: "全程", en: "Full Fare",
                            amount: `$${price}`, sort: 0
                        });
                    }
                } else if (price < prevPrice) {
                    const stop = entries[seq - 1];
                    if (project.fareMode === "dual") {
                        rows.push({
                            tc: `${stop ? stop.tc : ""} <-> ${destTerminus.tc}`,
                            en: `${stop ? stop.en : ""} <-> ${destTerminus.en}`,
                            amount: `$${price}`,
                            sort: direction * 100 + seq
                        });
                    } else {
                        rows.push({
                            tc: `由${stop ? stop.tc : ""}往${destTerminus.tc}`,
                            en: `From ${stop ? stop.en : ""} to ${destTerminus.en}`,
                            amount: `$${price}`,
                            sort: direction * 100 + seq
                        });
                    }
                    sectionSeqsByDir[direction].push(seq);
                    if (direction === 1) sectionSeqs.push(seq);
                }
                prevPrice = price;
            }
        });

        rows.sort((a, b) => a.sort - b.sort);
        const seen = new Set();
        const deduped = rows.filter(r => {
            const key = `${r.tc}|${r.amount}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
        rows.length = 0;
        rows.push(...deduped);
        return {
            fareText: rows.map(r => `${r.tc} | ${r.en} | ${r.amount}`).join("\n"),
            sectionSeqs,
            sectionSeqsByDir
        };
    }

    async function loadEffectiveDate() {
        try {
            const text = await fetchText(
                "https://static.data.gov.hk/td/routes-fares-geojson/DATA_LAST_UPDATED_DATE.csv");
            const m = text.match(/(\d{4})-(\d{2})-(\d{2})/);
            if (m) return `${Number(m[3])} / ${Number(m[2])} / ${m[1]}`;
        } catch (err) { /* 忽略 */ }
        return "";
    }

    /* 主入口：按路線號碼載入時間表＋車費＋生效日期。
       部分失敗（例如車費下載失敗但時間表成功）時保留成功部分，
       失敗原因放入 warnings 回傳，不可靜默當作全部成功；
       介面應顯示 warnings。兩者皆失敗才拋出錯誤。 */
    async function loadRouteData(project, onStatus) {
        onStatus("向運輸署開放數據查詢路線中…");
        const routeDirs = await findRoutes(project.routeNo, project);
        if (!routeDirs.length) {
            throw new Error(`運輸署數據找不到路線 ${project.routeNo}。`);
        }
        const warnings = [];
        onStatus("下載班次數據（GTFS）中…");
        let tt = { text: "", fixedOnly: false };
        try {
            tt = await loadTimetable(
                routeDirs, project.layout, project.timetableMode);
        } catch (err) {
            warnings.push(`時間表載入失敗：${err.message}`);
        }
        const timetableText = tt.text;
        onStatus("下載車費數據中（首次約 27MB，之後有快取）…");
        let fares = null;
        try {
            fares = await loadFares(routeDirs, project);
        } catch (err) {
            warnings.push(`車費載入失敗：${err.message}`);
        }
        if (!timetableText && !fares) {
            throw new Error(warnings.join("；") ||
                `運輸署數據找不到路線 ${project.routeNo} 的時間表及車費。`);
        }
        if (warnings.length && typeof console !== "undefined" && console.warn)
            console.warn("[運輸署數據] " + warnings.join("；"));
        const route = routeDirs[0].route;
        const effectiveDate = await loadEffectiveDate();
        return {
            route, timetableText, fixedOnly: tt.fixedOnly,
            fares, effectiveDate, warnings
        };
    }

    async function clearCache() {
        try { await caches.delete(CACHE_NAME); } catch (e) { /* 忽略 */ }
    }
    return { loadRouteData, mergeBands, classifyService, parseCsv, clearCache };
})();
