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
            /* 車費檔 27MB，逾時要寬鬆（90 秒），但唔可以無限等 */
            let response;
            if (typeof AbortController !== "undefined") {
                const ctl = new AbortController();
                const timer = setTimeout(() => ctl.abort(), 90000);
                try { response = await fetch(url, { signal: ctl.signal }); }
                finally { clearTimeout(timer); }
            } else response = await fetch(url);
            if (!response.ok) throw new Error(`下載失敗 (${response.status})`);
            const text = await response.text();
            const stored = new Response(text, {
                headers: { "x-cached-at": String(Date.now()) }
            });
            cache.put(url, stored).catch(() => {});
            return text;
        } catch (err) {
            if (err.message && err.message.includes("下載失敗")) throw err;
            /* 車費檔 27MB，逾時要寬鬆（90 秒），但唔可以無限等 */
            let response;
            if (typeof AbortController !== "undefined") {
                const ctl = new AbortController();
                const timer = setTimeout(() => ctl.abort(), 90000);
                try { response = await fetch(url, { signal: ctl.signal }); }
                finally { clearTimeout(timer); }
            } else response = await fetch(url);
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
    /* 每日 GTFS 快照：Action 將五個大檔拆成逐路線細檔
       （assets/gtfs/<路線>.json），用家唔再下載 27MB 車費檔。
       快照缺失／冇呢條線先退回即時 GTFS。 */
    const gtfsSnapshotPromises = {};
    function loadGtfsSnapshot(routeNo) {
        const key = String(routeNo || "").toUpperCase();
        if (!gtfsSnapshotPromises[key]) {
            const safe = key.replace(/[^A-Za-z0-9_-]/g, "_");
            gtfsSnapshotPromises[key] = fetchWithTimeout(
                `assets/gtfs/${safe}.json`, 20000, { cache: "no-cache" })
                .then(r => { if (!r.ok) throw new Error("gtfs snapshot " + r.status); return r.json(); })
                .then(d => (d && Array.isArray(d.routes)) ? d : null)
                .catch(() => null);
        }
        return gtfsSnapshotPromises[key];
    }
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

    /* 時間一律以數值分鐘（startMin／endMin）作內部表示及排序：
       GTFS 跨午夜寫法 25:30 即 1530 分鐘，保留大於 1440，
       只在顯示時才取餘數轉回 01:30；不可先取餘數再比較，
       否則 23:00–25:30 會變成 23:00–01:30 而展開不到任何班次。 */
    function parseMin(t) {
        const p = String(t || "").split(":").map(Number);
        if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return NaN;
        return p[0] * 60 + p[1];
    }
    function fmtMin(min) {
        const m = ((Math.round(min) % 1440) + 1440) % 1440;
        return String(Math.floor(m / 60)).padStart(2, "0") + ":" +
            String(m % 60).padStart(2, "0");
    }
    /* 班次間隔最少 1 分鐘：headway_secs 為 0–29 秒時四捨五入
       會變成 0，逐班展開時步距為 0 將無限迴圈。 */
    function headwayMins(secs) {
        const n = Math.round(Number(secs) / 60);
        return Number.isFinite(n) ? Math.max(1, n) : 1;
    }

    /* 合併連續時段：運輸署原始數據會將「8-9 分鐘一班」拆成
       逐班 8、9、8、9…交替的短時段（58X 星期六實測），
       官方時間表寫成一整段 8-9。相鄰時段班次範圍闊度
       ≤1 分鐘就合併（8+9→8-9、9+10→9-10），闊度更大
       的真正不同班次（如 10 分鐘轉 8 分鐘）保持分開，
       跟官方逐段寫法。不可按段數任意分組，否則會出現
       重複的 8-9 行及時段邊界與官方不符。 */
    function mergeBands(bands) {
        const startOf = b => Number.isFinite(b.startMin)
            ? b.startMin : parseMin(b.start);
        const endOf = b => Number.isFinite(b.endMin)
            ? b.endMin : parseMin(b.end);
        const sorted = bands.slice().sort((a, b) => startOf(a) - startOf(b));
        const merged = [];
        sorted.forEach(band => {
            const last = merged[merged.length - 1];
            /* 相鄰以數值分鐘判斷，25:30 與其後時段才可正確銜接 */
            if (last && startOf(band) <= last.endMin &&
                Math.max(last.max, band.headway) -
                    Math.min(last.min, band.headway) <= 1) {
                if (endOf(band) > last.endMin) {
                    last.end = band.end;
                    last.endMin = endOf(band);
                }
                last.min = Math.min(last.min, band.headway);
                last.max = Math.max(last.max, band.headway);
            } else {
                merged.push({
                    start: band.start, end: band.end,
                    startMin: startOf(band), endMin: endOf(band),
                    min: band.headway, max: band.headway
                });
            }
        });
        /* 合併後仍太多行（班次變化頻密的路線）：逐次合併
           相鄰而班次範圍擴大最少的一對，直至 14 行，
           邊界仍落在真實時段邊界，不任意切割。 */
        while (merged.length > 14) {
            let best = -1, bestWidth = Infinity;
            for (let i = 0; i + 1 < merged.length; i++) {
                if (merged[i + 1].startMin > merged[i].endMin) continue;
                const width = Math.max(merged[i].max, merged[i + 1].max) -
                    Math.min(merged[i].min, merged[i + 1].min);
                if (width < bestWidth) { bestWidth = width; best = i; }
            }
            if (best < 0) break;
            const a = merged[best], b = merged[best + 1];
            merged.splice(best, 2, {
                start: a.start, end: b.end,
                startMin: a.startMin, endMin: b.endMin,
                min: Math.min(a.min, b.min),
                max: Math.max(a.max, b.max)
            });
        }
        return merged;
    }

    function bandsToLines(bands) {
        /* 每行保留數值 startMin 供混合排序使用；顯示字串是
           「05:00 - 07:00」範圍，不可再由字串解析排序鍵，
           否則分鐘部分會變成 NaN，排序結果不確定。 */
        return mergeBands(bands).map(b => ({
            time: `${fmtTime(b.start)} - ${fmtTime(b.end)}`,
            freq: b.min === b.max ? `${b.min}` : `${b.min}-${b.max}`,
            startMin: Number.isFinite(b.startMin)
                ? b.startMin : parseMin(b.start)
        }));
    }

    /* 城巴循環線判定：城巴 API 無標示，運輸署 GTFS
       route_long_name 含「（循環線）」先係權威標示。
       agency 包括聯營 KMB+CTB／LWB+CTB（110、R8、S1）；
       純 KMB 同號路線唔可以套用到城巴。回傳變體清單，
       供搜尋端按起訖名配對邊個變體係循環線。 */
    async function circularInfo(routeNo) {
        try {
            const r = await fetchWithTimeout("assets/ctb-data.json",
                20000, { cache: "no-cache" });
            if (r.ok) {
                const snap = await r.json();
                if (snap && snap.circular)
                    return snap.circular[String(routeNo || "").toUpperCase()] || [];
            }
        } catch (e) { /* 落去即時 GTFS */ }
        const routes = parseCsv(await fetchText(GTFS + "routes.txt"));
        const agencies = ["CTB", "KMB+CTB", "LWB+CTB"];
        return routes.filter(r =>
            r.route_short_name.toUpperCase() ===
                String(routeNo || "").toUpperCase() &&
            agencies.includes(r.agency_id) &&
            /[（(]循環線[）)]/.test(r.route_long_name || ""))
            .map(r => {
                const clean = (r.route_long_name || "")
                    .replace(/[（(]循環線[）)]/g, "").trim();
                const parts = clean.split(/\s+-\s+/);
                return {
                    routeId: r.route_id, agency: r.agency_id,
                    longName: r.route_long_name,
                    orig_tc: (parts[0] || "").trim(),
                    /* 只剔走經／不經／以…為終點等備註括號，
                       保留（永和街）（又一城）等循環點地名 */
                    dest_tc: (parts[parts.length - 1] || "").trim()
                        .replace(/[（(][^）)]*(?:經|不經|以[^）)]*為終點站|星期|繁忙|特別|班次|早上|傍晚|深夜)[^）)]*[）)]\s*$/, "")
                        .trim()
                };
            });
    }

    /* 部分公司（城巴）去回程係兩個 route_id，要一併處理。
       全九巴審計（2026-12-29）：舊寫法只按總站 prefix 篩選，
       249/1008 個去程選擇保留多條 GTFS route、196 個同方向
       多條，正常班次同繁忙特別班次時間表／車費被靜默合併
       （2F、3X、11、110 實例），車費矩陣後寫覆蓋先寫。
       改為逐方向評分、每方向只選一條：起訖兩端、括號地名、
       經／不經備註對站序、特別班次標示對 service_type；
       同分多條出警告，唔靜默合併。 */
    async function findRoutes(routeNo, project, snapshot) {
        const routes = snapshot && Array.isArray(snapshot.routes)
            ? snapshot.routes
            : parseCsv(await fetchText(GTFS + "routes.txt"));
        let candidates = routes.filter(r =>
            r.route_short_name.toUpperCase() === routeNo &&
            agencyIdsFor(project).includes(r.agency_id));
        /* 專線小巴 variantId 就係 GTFS route_id（781/781
           精確對應），直接用，唔好靠站名評分揀錯變體。 */
        if (project && project.company === "GMB") {
            const ids = [project.variantId, project.variantIdInbound]
                .map(x => String(x || "").split("-")[0]).filter(Boolean);
            const exact = candidates.find(r => ids.includes(r.route_id));
            if (exact) {
                const result = [{ route: exact, dir: 1, score: 999,
                    s1: 999, s2: 999 }];
                result.warnings = [];
                return result;
            }
        }
        const circ = candidates.filter(r =>
            /[（(]循環線[）)]/.test(r.route_long_name || ""));
        const nonCirc = candidates.filter(r =>
            !/[（(]循環線[）)]/.test(r.route_long_name || ""));
        if (project && project.layout === "circular" && circ.length)
            candidates = circ;
        else if (project && project.layout !== "circular" && nonCirc.length)
            candidates = nonCirc;
        const norm = s => (s || "")
            .replace(/巿/g, "市").replace(/恆/g, "恒")
            .replace(/祟/g, "崇").replace(/褔/g, "福")
            .replace(/^只往/, "")
            .replace(/[（）()\s・·\-－—,，/／]/g, "");
        const tokens = s => {
            const out = [norm(s)];
            [...String(s || "").matchAll(/[（(]([^）)]+)[）)]/g)]
                .forEach(m => out.push(norm(m[1])));
            out.push(norm(String(s || "").replace(/[（(][^）)]*[）)]/g, "")));
            return [...new Set(out.filter(t => t.length >= 2))];
        };
        /* 括號地名先係總站本體，必須重於地區前綴：
           屯門（良景邨）／屯門（建生邨）／屯門（寶田邨）
           共用「屯門」token，舊 max 計分令三條同分、永遠
           揀排先嘅良景（58X st2、58M st2/st3 誤用良景全日
           時間表）。兩邊都有括號而唔同要扣分，唔好畀地區
           前綴抹平之別。 */
        /* 服務備註括號（星期一至五早上繁忙時間服務／經…）
           唔係地名，唔可以當總站本體計分，否則 2F 特別
           班次會輸畀正常班次、去程誤用全日時間表。 */
        const stripRemark = s => String(s || "").replace(
            /[（(](?:星期|繁忙|特別|早上|傍晚|深夜|經|不經|只往|循環線)[^）)]*[）)]/g, "");
        const nameParts = s => ({
            full: norm(stripRemark(s)),
            main: norm(stripRemark(s)
                .replace(/[（(][^）)]*[）)]/g, "")),
            parens: [...stripRemark(s)
                .matchAll(/[（(]([^）)]+)[）)]/g)]
                .map(m => norm(m[1])).filter(t => t.length >= 2)
        });
        const matchScore = (a, b) => {
            if (!a || !b) return 0;
            const A = nameParts(a), B = nameParts(b);
            if (A.full && A.full === B.full) return 10;
            let score = 0;
            if (A.main && A.main === B.main) score += 3;
            else if (A.main && B.main &&
                (A.main.startsWith(B.main) || B.main.startsWith(A.main)))
                score += 1;
            if (A.parens.length && B.parens.length) {
                score += A.parens.some(x => B.parens.includes(x)) ? 6 : -6;
            } else if (A.parens.length || B.parens.length) {
                const parens = A.parens.length ? A.parens : B.parens;
                const other = A.parens.length ? B : A;
                if (parens.some(x => x === other.main ||
                    x === other.full)) score += 6;
                /* 寶田轉車站 對 屯門（寶田邨）：括號地名去
                   邨／苑尾綴後係另一邊站名本體。 */
                else if (parens.some(x => {
                    const core = x.replace(/(邨|苑)$/, "");
                    return core.length >= 2 &&
                        (other.main.startsWith(core) ||
                         other.full.startsWith(core));
                })) score += 6;
                else if (parens.some(x => other.full.includes(x)))
                    score += 3;
            }
            if (!score) {
                tokens(a).forEach(x => tokens(b).forEach(y => {
                    if (x === y) score = Math.max(score, 2);
                    else if (x.includes(y) || y.includes(x))
                        score = Math.max(score, 1);
                }));
            }
            return score;
        };
        const dt = (project && project.directionTermini) || {};
        const ends = {
            1: [(dt.outbound && dt.outbound.origin.tc) ||
                    project.terminusTop.tc,
                (dt.outbound && dt.outbound.dest.tc) ||
                    project.terminusBottom.tc],
            2: [(dt.inbound && dt.inbound.origin.tc) ||
                    project.terminusBottom.tc,
                (dt.inbound && dt.inbound.dest.tc) ||
                    project.terminusTop.tc]
        };
        const stopNames = dir => (project[dir] || [])
            .map(e => norm(e.tc)).join(" ");
        const scored = candidates.map(r => {
            const longName = r.route_long_name || "";
            const parts = longName
                .replace(/[（(]循環線[）)]/g, "")
                .split(/\s+-\s+/).map(x => x.trim()).filter(Boolean);
            const first = parts[0] || longName;
            const last = parts[parts.length - 1] || "";
            const remark = [...longName.matchAll(
                /[（(](經|不經|途經)([^）)]+)[）)]/g)];
            const specialMark = /特別|繁忙|早上|傍晚|深夜/.test(longName);
            const scoreFor = dir => {
                let score = matchScore(first, ends[dir][0]) * 2 +
                    matchScore(last, ends[dir][1]) * 2;
                const stops = stopNames(dir === 1 ? "outbound" : "inbound");
                remark.forEach(m => {
                    const place = norm(m[2]);
                    const present = place && stops.includes(place);
                    if (m[1] !== "不經") score += present ? 3 : -3;
                    else score += present ? -3 : 1;
                });
                const st = Number(dir === 1
                    ? (project.serviceType || project.outboundServiceType)
                    : (project.serviceTypeInbound ||
                        project.inboundServiceType)) || 1;
                if (specialMark) score += st > 1 ? 2 : -2;
                /* 班次描述判別（專線小巴）：description 原文
                   出現在 GTFS long name 是近乎完美判別器；
                   用家揀特別班次時不可偏向正常班次。 */
                const desc = String(dir === 1
                    ? (project.variantDescription || "")
                    : (project.variantDescriptionInbound || "")).trim();
                if (desc && desc !== "正常班次") {
                    if (longName.includes(desc)) score += 12;
                    else if (specialMark || remark.length) score -= 2;
                    else score -= 6;
                } else if (desc === "正常班次") {
                    /* 常規班次優先：經X／特別變體不可只靠
                       「經」備註 +3 搶走常規全日時間表
                       （NLB 1／11、城巴 110 週末變體）。 */
                    if (!specialMark && !remark.length) score += 5;
                    else score -= 3;
                } else if (!specialMark && !remark.length &&
                    Number.isFinite(st) && st <= 1) {
                    score += 4;
                }
                return score;
            };
            const s1 = scoreFor(1), s2 = scoreFor(2);
            return { route: r, dir: s1 >= s2 ? 1 : 2,
                score: Math.max(s1, s2), s1, s2 };
        }).filter(x => x.score > 0 || candidates.length === 1);
        const chosen = [];
        const warnings = [];
        /* 先以「一條 GTFS route 覆蓋成個選擇」為單位：
           逐方向各自選會靜默拼接兩條走線（NLB 1／11、
           3M 左右欄來自不同變體）。同一 route 兩方向
           分數都合理時優先用同一條。 */
        const dualLayout = project && (project.layout === "dual" ||
            project.layout === "special");
        const byRoute = scored.slice().sort((a, b) =>
            (b.s1 + b.s2) - (a.s1 + a.s2));
        const bestS1 = Math.max(...scored.map(x => x.s1), -Infinity);
        const bestS2 = Math.max(...scored.map(x => x.s2), -Infinity);
        /* P1 修正：反方向特別變體（long name 起訖互換）單方向
           分數可以高過常規變體，舊寫法逐方向選會將特別班次
           拼入回程、污染時間表／車費。用家揀常規班次時，
           一條同時覆蓋兩方向而分數接近最佳嘅 route 優先，
           唔畀反方向特別變體搶走單一方向。 */
        const normalChoice = !String(project && project.variantDescription || "").trim() &&
            !String(project && project.variantDescriptionInbound || "").trim();
        /* 一條 GTFS route 嘅 seg1／seg2 本身已覆蓋兩方向：
           s1 高代表 seg1=去程，s2 高代表 long name 反方向、
           seg1=回程。常規選擇下，最佳常規 route 單獨使用；
           反方向特別／經備註變體唔可以只搶走其中一方向。
           城巴去回程分開 route_id 時兩條都係常規，照舊合併。 */
        const orientation = scored.slice().sort((a, b) =>
            Math.max(b.s1, b.s2) - Math.max(a.s1, a.s2));
        const isSpecialRoute = x =>
            /特別|繁忙|早上|傍晚|深夜|經|不經/.test(
                x.route.route_long_name || "");
        const top = orientation[0];
        const second = orientation[1];
        const topSegs = snapshot && snapshot.segs
            ? snapshot.segs[top && top.route.route_id] : null;
        const balanced = top && Math.max(top.s1, top.s2) >= 6 &&
            ((topSegs && topSegs.includes(1) && topSegs.includes(2)) ||
             (normalChoice && !isSpecialRoute(top) &&
              (!second || isSpecialRoute(second) ||
               Math.max(top.s1, top.s2) >=
                   Math.max(second.s1, second.s2) + 8)) ||
             (top.s1 >= 6 && top.s2 >= 6 &&
              top.s1 >= bestS1 && top.s2 >= bestS2))
            ? top : null;
        const singleRoute = dualLayout && balanced ? balanced : null;
        if (singleRoute) {
            chosen.push({ ...singleRoute, dir: singleRoute.dir,
                score: Math.max(singleRoute.s1, singleRoute.s2) });
        } else {
            [1, 2].forEach(dir => {
                const pool = scored.filter(x => x.dir === dir)
                    .sort((a, b) => b.score - a.score);
                if (!pool.length) return;
                if (pool.length > 1 && pool[0].score - pool[1].score <= 1)
                    warnings.push(
                        `運輸署數據有多條相近走線（${pool.slice(0, 3)
                            .map(x => x.route.route_long_name).join("；")}），` +
                        "已按起訖總站及站序選最接近一條，請核對時間表／車費。");
                chosen.push(pool[0]);
            });
            const routeIds = [...new Set(chosen.map(
                x => x.route.route_id))];
            if (dualLayout && routeIds.length > 1)
                warnings.push("運輸署數據去／回程來自不同走線變體，" +
                    "已按起訖總站及站序配對，請核對時間表／車費。");
        }
        /* 特別班次只有去程、回程係正常班次（2F st2）：
           正常 GTFS route 嘅 seg1 對應去程、seg2 先係回程，
           但每條 route 只歸一個方向時正常 route 會被棄，
           回程時間表空白。缺方向時，揀一條未用而其 seg1
           起訖同另一方向脗合嘅 route，只取佢 seg2 服務
           缺方向（onlySeg），唔取 seg1 污染。 */
        if (project && (project.layout === "dual" ||
                project.layout === "special")) {
            [1, 2].forEach(dir => {
                if (chosen.some(x => x.dir === dir && !x.onlySeg)) return;
                /* 已選常規 route 本身有齊兩 seg，不可再用
                   另一變體 onlySeg 補入造成重複班次（NLB 1）；
                   只有已選係特別／經備註變體先需要補。 */
                const existing = chosen.find(x => !x.onlySeg);
                if (existing &&
                    !/特別|繁忙|早上|傍晚|深夜|經|不經/.test(
                        existing.route.route_long_name || ""))
                    return;
                const opp = 3 - dir;
                const pool = scored
                    .filter(x => !chosen.some(c =>
                        c.route.route_id === x.route.route_id))
                    .sort((a, b) =>
                        (opp === 1 ? b.s1 : b.s2) -
                        (opp === 1 ? a.s1 : a.s2));
                const best = pool[0];
                const oppScore = best
                    ? (opp === 1 ? best.s1 : best.s2) : 0;
                if (best && oppScore >= 6) {
                    chosen.push({ route: best.route, dir: opp,
                        score: oppScore, s1: best.s1, s2: best.s2,
                        onlySeg: 2 });
                    warnings.push("運輸署數據其中一個方向來自另一走線變體" +
                        `（${best.route.route_long_name}），請核對時間表／車費。`);
                }
            });
        }
        /* 單向／循環只用一條 route，唔畀回程走線污染；
           但 GTFS long name 方向與 project 相反時 route
           會被歸 dir2，整條丟棄會配不到（XB2 反方向、
           K51-2、K18）。單向取其 seg2 對應本方向；
           循環取 seg1 全程並翻轉方向對應。 */
        let result = chosen;
        if (project && project.layout !== "dual" &&
                project.layout !== "special") {
            const dir1 = chosen.filter(x => x.dir === 1);
            if (dir1.length) result = dir1.slice(0, 1);
            else {
                const dir2 = chosen.filter(x => x.dir === 2);
                result = dir2.slice(0, 1).map(x =>
                    project.layout === "circular"
                        ? { ...x, dir: 1 }
                        : { ...x, onlySeg: 2 });
            }
        }
        result.warnings = warnings;
        return result;
    }

    /* 回傳 { timetableText } */
    async function loadTimetable(routeDirs, layout, mode, snapshot) {
        let calendar, freq, tripRows;
        if (snapshot) {
            calendar = snapshot.calendar || {};
            freq = snapshot.frequencies || {};
            tripRows = snapshot.trips || [];
        } else {
            const [tripsText, freqText, calText] = await Promise.all([
                fetchText(GTFS + "trips.txt"),
                fetchText(GTFS + "frequencies.txt"),
                fetchText(GTFS + "calendar.txt")
            ]);
            calendar = {};
            parseCsv(calText).forEach(c => { calendar[c.service_id] = c; });
            freq = {};
            parseCsv(freqText).forEach(f => { freq[f.trip_id] = f; });
            tripRows = parseCsv(tripsText);
        }

        /* bands[group][direction] */
        const bands = { weekday: { 1: [], 2: [] }, saturday: { 1: [], 2: [] }, sunday: { 1: [], 2: [] } };
        /* 只有數個特定班次的路線：trips 無 frequencies，
           trip_id 最後一段是開車時間 HHMM */
        const fixed = { weekday: { 1: [], 2: [] }, saturday: { 1: [], 2: [] }, sunday: { 1: [], 2: [] } };
        const dirByRoute = {};
        routeDirs.forEach(x => {
            (dirByRoute[x.route.route_id] =
                dirByRoute[x.route.route_id] || []).push(x);
        });
        tripRows
            .filter(t => t.route_id in dirByRoute)
            .forEach(t => {
              dirByRoute[t.route_id].forEach(entry => {
                const groups = classifyService(calendar[t.service_id]);
                if (!groups.length) return;
                const seg = t.trip_id.split("-")[1] === "2" ? 2 : 1;
                if (entry.onlySeg && seg !== entry.onlySeg) return;
                /* 雙 entry 時每條只取 seg1，同車費一致；展開 seg2
                   會將另一變體班次併入兩方向。 */
                if (!entry.onlySeg && routeDirs.length > 1 && seg !== 1)
                    return;
                const base = entry.dir;
                const direction = base ? (seg === 1 ? base : 3 - base) : seg;
                const f = freq[t.trip_id];
                if (f) {
                    const startMin = parseMin(f.start_time);
                    let endMin = parseMin(f.end_time);
                    if (!Number.isFinite(startMin) ||
                        !Number.isFinite(endMin)) return;
                    /* 跨午夜：GTFS 寫 25:30 即保留 1530 分鐘；
                       若數據寫成 23:00–01:30，結束視為翌日。 */
                    if (endMin < startMin) endMin += 1440;
                    groups.forEach(group => bands[group][direction].push({
                        start: f.start_time, end: f.end_time,
                        startMin, endMin,
                        headway: headwayMins(f.headway_secs)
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
            const dirLines = dir => {
                const bandList = bands[group][dir];
                /* 固定班次以數值分鐘去重及排序：25:30 保留為
                   1530，與時段展開到同一分鐘時只顯示一次；
                   凌晨 01:30（90 分鐘）與 25:30 屬不同班次。 */
                const fixedMins = [...new Set(fixed[group][dir]
                    .map(parseMin).filter(Number.isFinite))]
                    .sort((a, b) => a - b);
                if (mode === "trips") {
                    /* 逐班時間：frequencies 按班次間隔展開；
                       步距最少 1 分鐘，跨午夜以大於 1440 的
                       內部分鐘展開，顯示時才轉回 00:xx／01:xx。 */
                    const times = new Set(fixedMins);
                    bandList.forEach(b => {
                        const step = Math.max(1, b.headway || 1);
                        let guard = 0;
                        for (let t = b.startMin; t <= b.endMin;
                            t += step) {
                            times.add(t);
                            /* 畸形數據防護：展開上限一星期分鐘數 */
                            if (++guard > 10080) break;
                        }
                    });
                    return [...times].sort((a, b) => a - b)
                        .map(min => ({ time: fmtMin(min), freq: "",
                            startMin: min }));
                }
                const lines2 = bandsToLines(bandList);
                /* 混合：一邊有班次間隔，另一邊或同時有固定班次；
                   是否落在時段內以數值分鐘判斷，跨午夜時段
                   內的 25:30 固定班次不重複顯示。 */
                fixedMins.forEach(min => {
                    const inBand = bandList.some(b =>
                        b.startMin <= min && min <= b.endMin);
                    if (!inBand) lines2.push({ time: fmtMin(min),
                        freq: "", startMin: min });
                });
                /* 只按保留的數值 startMin 排序，不解析範圍字串 */
                lines2.sort((a, b) => a.startMin - b.startMin);
                if (!bandList.length && fixedMins.length === 1)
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
    async function loadFares(routeDirs, project, snapshot) {
        const dirByRoute = {};
        routeDirs.forEach(x => {
            (dirByRoute[x.route.route_id] =
                dirByRoute[x.route.route_id] || []).push(x);
        });
        const matrix = {};
        const addFare = (routeId, seg, fromSeq, toSeq, price) => {
            if (!(routeId in dirByRoute)) return;
            dirByRoute[routeId].forEach(entry => {
                if (entry.onlySeg && seg !== entry.onlySeg) return;
                /* 雙 entry 入選（去／回各一條變體）時每條只取
                   seg1 服務其意圖方向；展開對面 seg 會同另一條
                   逐格覆寫、拼出混合矩陣。單 entry 先展開兩 seg。 */
                if (!entry.onlySeg && routeDirs.length > 1 && seg !== 1)
                    return;
                const base = entry.dir;
                const direction = base
                    ? (seg === 1 ? base : 3 - base) : seg;
                matrix[`${direction}-${fromSeq}-${toSeq}`] = price;
            });
        };
        if (snapshot && snapshot.fares) {
            Object.entries(snapshot.fares).forEach(([routeId, rows]) =>
                (rows || []).forEach(row =>
                    addFare(routeId, row[0], row[1], row[2], row[3])));
        } else {
            const text = await fetchText(GTFS + "fare_attributes.txt");
            text.split("\n").forEach(line => {
                const parts = line.split(",");
                const id = parts[0].split("-");
                if (id.length !== 4) return;
                addFare(id[0], Number(id[1]), id[2], id[3],
                    parseFloat(parts[1]));
            });
        }
        if (!Object.keys(matrix).length) return null;

        const stopEntries = dir => (project[dir] || [])
            .filter(e => ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"].includes(e.type));
        const rows = [];
        const sectionSeqs = [];
        const sectionSeqsByDir = { 1: [], 2: [] };
        const fareWarnings = [];

        /* 單向只載入去程收費，唔生成回程分段行／界線。
           循環線 GTFS 只有全程方向 1，站序編號係全程編號；
           專案去／回欄係分欄存（總站至循環點／循環點至總站），
           必須先合併全程站序查分段站名，再把界線編號換算回
           分欄編號畀 app 插入，否則後半程界線會錯位或消失。
           inbound 首站重複循環點時全程第 outStops.length+1 站
           係 inbound 第 2 站；首站不重複時係 inbound 第 1 站，
           換算偏移要按實際有無刪走重複站決定，舊寫法一律
           +1，後者會將界線推後一站。 */
        const circular = project.layout === "circular";
        const outStops = stopEntries("outbound");
        const inStops = stopEntries("inbound");
        const loopDup = circular && inStops.length && outStops.length &&
            ((inStops[0].stopId && outStops[outStops.length - 1].stopId &&
              String(inStops[0].stopId) ===
                  String(outStops[outStops.length - 1].stopId)) ||
             inStops[0].tc === outStops[outStops.length - 1].tc);
        const fullStops = circular
            ? outStops.concat(loopDup ? inStops.slice(1) : inStops)
            : null;
        /* 全程站序只存一欄（尾站重複起點或不重複）時，
           fullStops 就係嗰欄，界線唔可以再拆去另一欄。 */
        const circSingleColumn = circular &&
            (!inStops.length || !outStops.length ||
             (outStops.length > 2 &&
              outStops[0].tc === outStops[outStops.length - 1].tc));
        const directions = circular || project.layout === "single"
            ? [1] : [1, 2];
        /* 先逐方向計好逐站上車車費（seq -> 終點站價），
           全程價取各方向最高一段：循環線／雙向分段首段
           可以低過全程（23 首段 $5.2、全程 $5.6；61X 首段
           GTFS 寫 $5.1、全程 $15.8），舊寫法用第一站價做
           全程會寫錯。 */
        const seriesByDir = {};
        directions.forEach(direction => {
            let maxSeq = 0;
            Object.keys(matrix).forEach(k => {
                const p = k.split("-");
                if (Number(p[0]) === direction)
                    maxSeq = Math.max(maxSeq, Number(p[2]));
            });
            if (!maxSeq) return;
            const raw = [];
            for (let seq = 1; seq < maxSeq; seq++)
                raw.push(matrix[`${direction}-${seq}-${maxSeq}`]);
            /* $0 係轉車站落客站／免費轉乘編碼，唔係分段
               收費：269D 城門隧道轉車站 $0 之後沙田市中心
               $5.2，舊寫法出 $0 界線又吞咗 $5.2 界線。
               無效價沿用上一有效價，界線落在下一個真價站。 */
            let last = null;
            const cleaned = raw.map(price => {
                if (price == null || !(price > 0)) return last;
                last = price;
                return price;
            });
            const firstValid = cleaned.find(p => p != null);
            seriesByDir[direction] = {
                maxSeq,
                prices: cleaned.map(p => p == null ? firstValid : p)
            };
        });
        const fullFare = Math.max(...Object.values(seriesByDir)
            .flatMap(x => x.prices).filter(p => p != null), 0);
        /* 矩陣有格但無有效價（全 $0／循環只有 seg2）：
           回傳空 fareText 會被 app 當成功、清走用戶收費表
           同全部界線，必須當載入失敗。 */
        if (!(fullFare > 0)) return null;
        directions.forEach(direction => {
            if (!seriesByDir[direction])
                fareWarnings.push(
                    `運輸署車費數據無${direction === 1 ? "去程" : "回程"}方向，` +
                    "該方向分段界線未能載入，請核對。");
        });
        if (fullFare > 0)
            rows.push({ tc: "全程", en: "Full Fare",
                amount: `$${fullFare.toFixed(1)}`, sort: 0, direction: 0 });
        directions.forEach(direction => {
            const data = seriesByDir[direction];
            if (!data) return;
            const entries = circular ? fullStops
                : stopEntries(direction === 1 ? "outbound" : "inbound");
            const dt = (project.directionTermini || {})[
                direction === 1 ? "outbound" : "inbound"] || {};
            const destTerminus = circular ? project.terminusTop
                : (dt.dest && dt.dest.tc ? dt.dest
                    : project.layout === "special" && direction === 2 &&
                        project.terminusTopLeft &&
                        project.terminusTopLeft.tc
                    ? project.terminusTopLeft
                    : direction === 1
                    ? project.terminusBottom : project.terminusTop);
            /* GTFS seq 同專案站序逐站對應先至可以落界線；
               站數唔同（公司 API 同 GTFS 站序版本不同、
               手動刪站）界線可能逐站錯位，必須警告，
               唔可以靜默當啱。循環全程尾站重複起點時
               專案站數可以比 GTFS 少一站，屬正常。 */
            const countOk = entries.length === data.maxSeq ||
                (circular && entries.length === data.maxSeq - 1);
            if (entries.length && !countOk)
                fareWarnings.push(
                    `車費界線站數不一致：運輸署數據${direction === 1 ? "去程" : "回程"}有 ${data.maxSeq} 站，` +
                    `目前站序有 ${entries.length} 站，分段界線位置可能錯位，請逐站核對。`);
            /* 界線係逐站上車價每一次改變，唔止跌價：
               循環線過循環點後車費會升返（39A $4.3→$5.1）、
               轉車站分段後下一段升返（40X 城隧 $1.2→瀝源
               $7.4、263 城隧 $7.7→屯公 $9.6），舊寫法只認
               跌價，升價段金額會沿用上一段錯價。 */
            data.prices.forEach((price, i) => {
                const seq = i + 1;
                if (i === 0 || price == null ||
                    price === data.prices[i - 1]) return;
                const stop = entries[seq - 1];
                if (!stop) {
                    fareWarnings.push(
                        `車費界線超出站序：第 ${seq} 站界線（$${price}）` +
                        "在目前站序找不到對應站，已略過，請核對。");
                    return;
                }
                /* 循環線第一程分段往循環點、過循環點後往總站；
                   一律寫往總站會令第一程收費行目的地錯誤。 */
                const rowDest = circular && !circSingleColumn &&
                    seq <= outStops.length && project.terminusBottom &&
                    project.terminusBottom.tc
                    ? project.terminusBottom : destTerminus;
                if (project.fareMode === "dual" &&
                    project.layout !== "single" && !circular) {
                    rows.push({
                        tc: `${stop.tc} <-> ${destTerminus.tc}`,
                        en: `${stop.en || ""} <-> ${destTerminus.en || ""}`,
                        amount: `$${price.toFixed(1)}`,
                        sort: direction * 1000 + seq, direction
                    });
                } else {
                    rows.push({
                        tc: `由${stop.tc}往${rowDest.tc}`,
                        en: `From ${stop.en || ""} to ${rowDest.en || ""}`,
                        amount: `$${price.toFixed(1)}`,
                        sort: direction * 1000 + seq, direction
                    });
                }
                if (circular && !circSingleColumn) {
                    if (seq <= outStops.length)
                        sectionSeqsByDir[1].push(seq);
                    else
                        sectionSeqsByDir[2].push(
                            seq - outStops.length + (loopDup ? 1 : 0));
                } else if (circular) {
                    sectionSeqsByDir[outStops.length ? 1 : 2].push(seq);
                } else sectionSeqsByDir[direction].push(seq);
                if (direction === 1) sectionSeqs.push(seq);
            });
        });

        rows.sort((a, b) => a.sort - b.sort);
        const seen = new Set();
        const deduped = rows.filter(r => {
            /* 去／回程同名同價係兩行唔同方向收費，唔可以
               合併；只有同一方向完全重複先去重。 */
            const key = `${r.direction}|${r.tc}|${r.amount}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
        return {
            fareText: deduped.map(r =>
                `${r.tc} | ${r.en} | ${r.amount}`).join("\n"),
            sectionSeqs,
            sectionSeqsByDir,
            warnings: fareWarnings
        };
    }

    async function loadEffectiveDate(snapshot) {
        if (snapshot && snapshot.effectiveDate)
            return snapshot.effectiveDate;
        try {
            const text = await fetchText(
                "https://static.data.gov.hk/td/routes-fares-geojson/DATA_LAST_UPDATED_DATE.csv");
            const m = text.match(/(\d{4})-(\d{2})-(\d{2})/);
            if (m) return `${Number(m[3])} / ${Number(m[2])} / ${m[1]}`;
        } catch (err) { /* 忽略 */ }
        return "";
    }

    /* 主入口：按路線號碼載入時間表或車費（part 分拆，互不影響）。
       只載入所選部分，不下載另一部分數據；失敗原因放入 warnings。 */
    async function loadRouteData(project, onStatus, part) {
        const wantTt = part !== "fare";
        const wantFare = part !== "timetable";
        onStatus("讀取運輸署每日快照中…");
        let snapshot = await loadGtfsSnapshot(project.routeNo);
        let routeDirs = await findRoutes(project.routeNo, project, snapshot);
        if (snapshot && !routeDirs.length) {
            /* 快照冇呢間公司呢條線：可能係新線，即時 GTFS 確認 */
            snapshot = null;
            routeDirs = await findRoutes(project.routeNo, project, null);
        }
        if (!routeDirs.length) {
            /* 賽馬日等特別路線運輸署 GTFS 並無收錄（872 實測），
               但收費仍然存在：改由香港巴士大典現行收費章節載入，
               時間表留空並講明，唔好成個載入失敗。 */
            if (wantFare && typeof HkbusImport !== "undefined" && HkbusImport.loadCurrentFare) {
                onStatus("運輸署數據無此路線，改查香港巴士大典收費中…");
                const fares = await HkbusImport.loadCurrentFare(project)
                    .catch(() => null);
                if (fares) return { route: null, timetableText: "",
                    fixedOnly: false, fares, effectiveDate: "",
                    warnings: [`運輸署數據無路線 ${project.routeNo}（賽馬日等特別路線並無收錄）；收費已改由香港巴士大典載入，請核對。`] };
            }
            const knownAbsent = ["X47", "NB2"].includes(
                String(project.routeNo || "").toUpperCase());
            throw new Error(knownAbsent
                ? `運輸署 GTFS 未有收錄路線 ${project.routeNo}，時間表／車費未能自動載入，請按官方通告手動填寫。`
                : wantTt && !wantFare
                ? `運輸署數據無路線 ${project.routeNo}（賽馬日等特別路線並無收錄），未能載入時間表。`
                : `運輸署數據找不到路線 ${project.routeNo}。`);
        }
        const warnings = [...(routeDirs.warnings || [])];
        let tt = { text: "", fixedOnly: false };
        if (wantTt) {
            onStatus(snapshot ? "讀取班次快照中…" : "下載班次數據（GTFS）中…");
            try {
                tt = await loadTimetable(
                    routeDirs, project.layout, project.timetableMode, snapshot);
            } catch (err) {
                warnings.push(`時間表載入失敗：${err.message}`);
            }
        }
        const timetableText = tt.text;
        let fares = null;
        if (wantFare) {
            onStatus(snapshot ? "讀取車費快照中…" : "下載車費數據中（首次約 27MB，之後有快取）…");
            try {
                fares = await loadFares(routeDirs, project, snapshot);
                if (fares && fares.warnings)
                    warnings.push(...fares.warnings);
            } catch (err) {
                warnings.push(`車費載入失敗：${err.message}`);
            }
        }
        if ((wantTt && !timetableText) || (wantFare && !fares)) {
            throw new Error(warnings.join("；") ||
                `運輸署數據找不到路線 ${project.routeNo} 的${wantFare ? "車費" : "時間表"}。`);
        }
        if (warnings.length && typeof console !== "undefined" && console.warn)
            console.warn("[運輸署數據] " + warnings.join("；"));
        const route = routeDirs[0].route;
        const effectiveDate = wantFare ? await loadEffectiveDate(snapshot) : "";
        return {
            route, timetableText, fixedOnly: tt.fixedOnly,
            fares, effectiveDate, warnings
        };
    }

    async function clearCache() {
        Object.keys(gtfsSnapshotPromises).forEach(
            k => delete gtfsSnapshotPromises[k]);
        try { await caches.delete(CACHE_NAME); } catch (e) { /* 忽略 */ }
    }
    return { loadRouteData, circularInfo, mergeBands, classifyService, parseCsv, clearCache };
})();
