/* ======================================================
   KMB Route Map Generator v2
   api.js — 九巴開放資料 API (data.etabus.gov.hk)
====================================================== */

/* 座標一律經 model.js 的 normalizeLatLong 正規化（唯一實作）；
   model.js 在本檔之後載入，但所有呼叫均在載入完成後發生。
   若正規化函數不存在，寧可回傳缺座標，不可回傳 NaN 或 0,0。 */
function normalizeStopCoord(lat, long) {
    if (typeof normalizeLatLong === "function")
        return normalizeLatLong(lat, long);
    return { lat: null, long: null };
}

/* 所有開放數據請求加逾時：來源偶爾極慢（實測小巴／港鐵
   超過 120 秒），無逾時會令搜尋／載入無限卡住。 */
async function fetchWithTimeout(url, timeoutMs, opts) {
    if (typeof AbortController === "undefined")
        return fetch(url, opts);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs || 15000);
    try {
        return await fetch(url, { ...(opts || {}), signal: ctl.signal });
    } finally { clearTimeout(timer); }
}

function liveRouteSearchEnabled() {
    try { return sessionStorage.getItem("waypost-live-route-search") === "1"; }
    catch (e) { return false; }
}

const KmbApi = (() => {

    const BASE = "https://data.etabus.gov.hk/v1/transport/kmb";

    let routeListCache = null;
    const stopCache = new Map();
    /* 每日快照優先（GitHub Action 抓取，見 tools/fetch_kmb_data.py）：
       用家瀏覽器唔再逐個向九巴 API 查詢，避免大量重複請求；
       快照缺失或損壞先退回即時 API。實時到站不受影響。 */
    let snapshotPromise = null;
    function loadSnapshot() {
        if (!snapshotPromise) {
            snapshotPromise = fetchWithTimeout("assets/kmb-data.json", 20000)
                .then(r => { if (!r.ok) throw new Error("snapshot " + r.status); return r.json(); })
                .then(d => (d && Array.isArray(d.routes) && d.stops && d.routeStops) ? d : null)
                .catch(() => null);
        }
        return snapshotPromise;
    }
    async function routeList() {
        if (!routeListCache) {
            const snap = liveRouteSearchEnabled() ? null : await loadSnapshot();
            routeListCache = snap ? snap.routes : await fetchJson(`${BASE}/route/`);
        }
        return routeListCache;
    }

    async function fetchJson(url) {
        const response = await fetchWithTimeout(url, 15000);
        if (!response.ok) {
            throw new Error(`API 回應錯誤 (${response.status})`);
        }
        const json = await response.json();
        return json.data;
    }

    /* 取得某條路線的所有方向／班次 */
    async function getRouteVariants(routeNo) {
        return (await routeList()).filter(
            r => String(r.route).toUpperCase() === routeNo
        );
    }

    /* 取得相近路線號碼（搜尋不到時作提示） */
    async function getSimilarRoutes(routeNo) {
        await routeList();
        const seen = new Set();
        const result = [];
        for (const r of routeListCache) {
            const no = String(r.route).toUpperCase();
            if (no.startsWith(routeNo) && !seen.has(no)) {
                seen.add(no);
                result.push(no);
            }
            if (result.length >= 8) break;
        }
        return result;
    }

    async function getStop(stopId) {
        if (stopCache.has(stopId)) {
            return stopCache.get(stopId);
        }
        try {
            const data = await fetchJson(`${BASE}/stop/${stopId}`);
            const coord = normalizeStopCoord(data.lat, data.long);
            const stop = {
                id: stopId,
                /* 個別新站可能未入站名表（API 回空資料），不要顯示站 ID */
                tc: data.name_tc || "（站名待更新）",
                en: data.name_en || "Name pending",
                lat: coord.lat,
                long: coord.long
            };
            stopCache.set(stopId, stop);
            return stop;
        } catch (err) {
            return { id: stopId, tc: "（站名待更新）", en: "Name pending",
                lat: null, long: null };
        }
    }

    /* 取得某方向的站點列表（雙語站名） */
    async function getRouteStops(routeNo, bound, serviceType) {
        const snap = liveRouteSearchEnabled() ? null : await loadSnapshot();
        const ids = snap && snap.routeStops[`${routeNo}|${bound}|${serviceType}`];
        if (ids && ids.length) {
            return ids.map(id => {
                const st = snap.stops[id];
                if (!st) return { id, tc: "（站名待更新）", en: "Name pending", lat: null, long: null };
                const coord = normalizeStopCoord(st[2], st[3]);
                return { id, tc: st[0] || "（站名待更新）", en: st[1] || "Name pending",
                    lat: coord.lat, long: coord.long };
            });
        }
        const boundFull = bound === "O" ? "outbound" : "inbound";
        const data = await fetchJson(
            `${BASE}/route-stop/${encodeURIComponent(routeNo)}/${boundFull}/${serviceType}`
        );
        const sorted = (data || []).slice().sort(
            (a, b) => Number(a.seq) - Number(b.seq)
        );
        const out = new Array(sorted.length);
        let next = 0;
        await Promise.all(Array.from(
            { length: Math.min(8, sorted.length) }, async () => {
                while (next < sorted.length) {
                    const i = next++;
                    out[i] = await getStop(sorted[i].stop);
                }
            }));
        return out;
    }

    async function routeCount() {
        return (await routeList()).length;
    }
    function clearCache() {
        routeListCache = null;
        snapshotPromise = null;
        stopCache.clear();
    }
    return {
        getRouteVariants,
        getSimilarRoutes,
        getRouteStops,
        clearCache,
        routeCount
    };

})();

/* ---------- 其他巴士公司（城巴／嶼巴）開放數據 ---------- */
const BusApi = (() => {
    const caches = {};
    /* 除夕特別線及改道網站保存版：獨立資料檔，不放入每日
       快照，營辦商下架／道路解封後仍可搜尋及載入站序。
       兩檔同一格式合併；每條路線帶自己嘅 id／label，
       direction 可有 key 區分同時段多個版本。 */
    let specialPromise = null;
    function loadSpecialRoutes() {
        if (!specialPromise) {
            const load = file => fetchWithTimeout(file, 15000)
                .then(r => { if (!r.ok) throw new Error(file + " " + r.status); return r.json(); })
                .then(d => (d && Array.isArray(d.routes)) ? d : null)
                .catch(() => null);
            specialPromise = Promise.all([
                load("assets/special-routes.json?v=489"),
                load("assets/diversion-routes.json?v=489")
            ]).then(files => {
                const routes = [];
                for (const d of files) {
                    if (!d) continue;
                    for (const r of d.routes)
                        routes.push({ ...r, _id: d.id, _label: d.label });
                }
                return routes.length ? { routes } : null;
            });
        }
        return specialPromise;
    }
    async function specialVariants(company, routeNo) {
        const data = await loadSpecialRoutes();
        if (!data) return [];
        const matched = data.routes.filter(r => r.company === company &&
            String(r.route).toUpperCase() === routeNo);
        return matched.flatMap(route => route.directions.map(d => ({
            bound: d.bound,
            service_type: `${route._id}-${d.key || d.bound}`,
            pairId: `${route._id}-${d.pair || ""}`,
            orig_tc: d.orig_tc, orig_en: d.orig_en,
            dest_tc: d.dest_tc, dest_en: d.dest_en,
            circular: !!d.circular,
            loop_tc: d.loop_tc || "", loop_en: d.loop_en || "",
            regionLabel: d.label || route._label || "特別線（網站保存）",
            notice: d.notice || null,
            archivedSpecial: true
        })));
    }
    async function specialStops(company, routeNo, bound, serviceType) {
        const data = await loadSpecialRoutes();
        if (!data) return null;
        const st = String(serviceType || "");
        const candidates = data.routes.filter(r => r.company === company &&
            String(r.route).toUpperCase() === routeNo &&
            st.startsWith(r._id + "-"));
        if (!candidates.length) return null;
        const key = st.slice(candidates[0]._id.length + 1);
        let dir = null;
        for (const route of candidates) {
            dir = route.directions.find(d =>
                (d.key || d.bound) === key && d.bound === bound);
            if (dir) break;
        }
        if (!dir) dir = candidates[0].directions.find(d => d.bound === bound);
        if (!dir) return [];
        return dir.stops.map(st => {
            const coord = normalizeStopCoord(st[3], st[4]);
            return { id: st[0], tc: st[1], en: st[2],
                lat: coord.lat, long: coord.long };
        });
    }
    async function fetchRaw(url) {
        const r = await fetchWithTimeout(url, 15000);
        if (!r.ok) throw new Error(`API 回應錯誤 (${r.status})`);
        return r.json();
    }
    /* 每日快照優先（GitHub Action，tools/fetch_company_snapshots.py）：
       快照有路線就唔再向公司 API 查詢；快照缺失／損壞／冇呢條線
       （可能係當日新線）先退回即時 API。實時到站不受影響。 */
    const snapshotPromises = {};
    function loadSnapshot(key, file, validate) {
        if (!snapshotPromises[key]) {
            snapshotPromises[key] = fetchWithTimeout(file, 20000,
                { cache: "no-cache" })
                .then(r => { if (!r.ok) throw new Error(file + " " + r.status); return r.json(); })
                .then(d => (d && validate(d)) ? d : null)
                .catch(() => null);
        }
        return snapshotPromises[key];
    }
    const ctbSnapshot = () => loadSnapshot("ctb", "assets/ctb-data.json",
        d => Array.isArray(d.routes) && d.routeStops && d.stops);
    const nlbSnapshot = () => loadSnapshot("nlb", "assets/nlb-data.json",
        d => Array.isArray(d.routes) && d.routeStops);
    const gmbSnapshot = region => loadSnapshot(
        "gmb" + region, `assets/gmb-${region.toLowerCase()}-data.json`,
        d => Array.isArray(d.directions) && d.routeStops && d.stopCoords);
    async function ctbRoutesLive() {
        if (!caches.ctb) {
            caches.ctb = (await fetchRaw(
                "https://rt.data.gov.hk/v2/transport/citybus/route/CTB")).data;
        }
        return caches.ctb;
    }
    async function ctbRoutes() {
        const snap = liveRouteSearchEnabled() ? null : await ctbSnapshot();
        return snap ? snap.routes : ctbRoutesLive();
    }
    async function nlbRoutesLive() {
        if (!caches.nlb) {
            caches.nlb = (await fetchRaw(
                "https://rt.data.gov.hk/v2/transport/nlb/route.php?action=list")).routes;
        }
        return caches.nlb;
    }
    async function nlbRoutes() {
        const snap = liveRouteSearchEnabled() ? null : await nlbSnapshot();
        return snap ? snap.routes : nlbRoutesLive();
    }
    const GMB_REGIONS = { HKI: "港島", KLN: "九龍", NT: "新界" };
    let lastPartialError = null;
    function gmbVariantFromSnapshot(region, d) {
        return {
            bound: d.route_seq === 2 ? "I" : "O",
            service_type: `${d.route_id}-${d.route_seq}`,
            pairId: String(d.route_id),
            orig_tc: d.orig_tc, orig_en: d.orig_en,
            dest_tc: d.dest_tc, dest_en: d.dest_en,
            description_tc: String(d.description_tc || "").trim(),
            circular: /循環/.test(d.description_tc || "") ||
                /循環線/.test(d.dest_tc || ""),
            regionLabel: GMB_REGIONS[region] +
                (String(d.description_tc || "").trim() &&
                 String(d.description_tc || "").trim() !== "正常班次"
                    ? `・${String(d.description_tc).trim()}` : "")
        };
    }
    async function gmbVariants(routeNo) {
        const snaps = liveRouteSearchEnabled() ? [] : await Promise.all(
            Object.keys(GMB_REGIONS).map(gmbSnapshot));
        if (snaps.length && snaps.every(Boolean)) {
            const found = snaps.flatMap((snap, i) => snap.directions
                .filter(d => String(d.route).toUpperCase() === routeNo)
                .map(d => gmbVariantFromSnapshot(
                    Object.keys(GMB_REGIONS)[i], d)));
            if (found.length) {
                return found.sort((a, b) =>
                    ((a.description_tc && a.description_tc !== "正常班次") ? 1 : 0) -
                    ((b.description_tc && b.description_tc !== "正常班次") ? 1 : 0));
            }
            /* 快照冇呢條線：可能係當日新線，落去即時查詢確認 */
        }
        const regionErrors = [];
        const results = await Promise.all(Object.keys(GMB_REGIONS).map(async region => {
            try {
                const data = (await fetchRaw(
                    `https://data.etagmb.gov.hk/route/${region}/${encodeURIComponent(routeNo)}`)).data;
                return (data || []).flatMap(r => (r.directions || []).map(d => ({
                    bound: d.route_seq === 2 ? "I" : "O",
                    service_type: `${r.route_id}-${d.route_seq}`,
                    pairId: String(r.route_id),
                    orig_tc: d.orig_tc, orig_en: d.orig_en,
                    dest_tc: d.dest_tc, dest_en: d.dest_en,
                    description_tc: String(r.description_tc || "").trim(),
                    circular: /循環/.test(r.description_tc || "") ||
                        /循環線/.test(d.dest_tc || ""),
                    regionLabel: GMB_REGIONS[region] +
                        (String(r.description_tc || "").trim() &&
                         String(r.description_tc || "").trim() !== "正常班次"
                            ? `・${String(r.description_tc).trim()}` : "")
                })));
            } catch (e) {
                regionErrors.push({ region, message: e.message });
                return [];
            }
        }));
        if (regionErrors.length) {
            /* 部分地區失敗：其餘地區結果照用，但不可靜默，
               以免誤以為該路線不存在於失敗地區；
               全部地區失敗則拋出錯誤，不可當作找不到路線。 */
            lastPartialError = {
                company: "GMB", routeNo,
                message: `小巴部分地區查詢失敗（${regionErrors
                    .map(e => GMB_REGIONS[e.region]).join("、")}）`
            };
            if (typeof console !== "undefined" && console.warn)
                console.warn("[路線搜尋] " + lastPartialError.message);
            if (regionErrors.length === Object.keys(GMB_REGIONS).length)
                throw new Error(lastPartialError.message + "，請稍後再試。");
        }
        /* 正常班次排先，避免搜尋預設揀中特別／通宵班次 */
        return results.flat().sort((a, b) =>
            ((a.description_tc && a.description_tc !== "正常班次") ? 1 : 0) -
            ((b.description_tc && b.description_tc !== "正常班次") ? 1 : 0));
    }

    /* 港鐵巴士：官方 CSV（opendata.mtr.com.hk）冇 CORS，
       隨網站附帶快照；實時到站 API 只有站 ID 冇站名 */
    async function mtrData() {
        if (!caches.mtr) {
            const parse = text => {
                /* 正確 CSV 解析：英文站名含逗號時以引號包住，
                   簡單 split 會令欄位錯位、站點被過濾走 */
                const rows = [];
                let row = [], cell = "", quoted = false;
                const src = text.replace(/^\uFEFF/, "");
                for (let i = 0; i < src.length; i++) {
                    const ch = src[i];
                    if (quoted) {
                        if (ch === '"' && src[i + 1] === '"') {
                            cell += '"'; i++;
                        } else if (ch === '"') quoted = false;
                        else cell += ch;
                    } else if (ch === '"') quoted = true;
                    else if (ch === ",") { row.push(cell); cell = ""; }
                    else if (ch === "\n" || ch === "\r") {
                        if (ch === "\r" && src[i + 1] === "\n") i++;
                        row.push(cell); cell = "";
                        if (row.some(c => c.trim())) rows.push(row);
                        row = [];
                    } else cell += ch;
                }
                if (cell || row.length) { row.push(cell); rows.push(row); }
                const head = rows[0].map(h => h.trim());
                return rows.slice(1).map(cells => {
                    const obj = {};
                    head.forEach((h, i) => obj[h] = (cells[i] || "").trim());
                    return obj;
                });
            };
            /* 每日快照：GitHub Action 向官方 CSV 抓取後提交，
               用家瀏覽器唔再直連官方（亦無 CORS 問題）。 */
            const loadCsv = name => fetchWithTimeout(
                `assets/${name}`, 15000, { cache: "no-cache" })
                .then(r => { if (!r.ok) throw new Error(name + " " + r.status); return r.text(); });
            const [routes, stops] = await Promise.all([
                loadCsv("mtr-bus-routes.csv"),
                loadCsv("mtr-bus-stops.csv")
            ]);
            caches.mtr = { routes: parse(routes), stops: parse(stops) };
        }
        return caches.mtr;
    }
    async function mtrVariants(routeNo) {
        const { routes, stops } = await mtrData();
        return routes.filter(r => r.ROUTE_ID.toUpperCase() === routeNo)
            .flatMap(r => {
                const dirs = [...new Set(stops
                    .filter(s => s.REFERENCE_ID === r.REFERENCE_ID)
                    .map(s => s.DIRECTION))];
                const nameTc = r.ROUTE_NAME_CHI.split("至");
                const nameEn = r.ROUTE_NAME_ENG.split(" to ");
                return dirs.map(dir => ({
                    bound: dir,
                    service_type: r.REFERENCE_ID,
                    pairId: r.REFERENCE_ID,
                    orig_tc: dir === "O" ? nameTc[0] : (nameTc[1] || nameTc[0]),
                    orig_en: dir === "O" ? nameEn[0] : (nameEn[1] || nameEn[0]),
                    dest_tc: dir === "O" ? (nameTc[1] || "") : nameTc[0],
                    dest_en: dir === "O" ? (nameEn[1] || "") : nameEn[0],
                    circular: r.IS_CIRCULAR === "1" ||
                        /循環線/.test(r.ROUTE_NAME_CHI || ""),
                    loop_tc: dir === "O"
                        ? String(nameTc[1] || "").replace(/[（(]循環線[）)]/g, "").trim()
                        : nameTc[0],
                    loop_en: dir === "O"
                        ? String(nameEn[1] || "").replace(/\(Circular\)/i, "").trim()
                        : nameEn[0],
                    regionLabel: r.REFERENCE_ID !== r.ROUTE_ID
                        ? r.ROUTE_NAME_CHI : ""
                }));
            });
    }
    let dbCache = null;
    async function dbData() {
        if (!dbCache) dbCache = await (await fetch("assets/db-routes.json?v=525")).json();
        return dbCache;
    }
    /* 城巴 route-stop 快取：核實方向存在與載入站序共用，
       避免同一方向重複請求 */
    const ctbRouteStopCache = new Map();
    async function ctbRouteStops(routeNo, bound, forceLive) {
        const dir = bound === "O" ? "outbound" : "inbound";
        const cacheKey = `${routeNo}|${dir}`;
        if (!forceLive) {
            const snap = await ctbSnapshot();
            const ids = snap && snap.routeStops[`${routeNo}|${bound}`];
            /* 空陣列＝快照已確認冇呢個方向，唔使即時再查 */
            if (Array.isArray(ids))
                return ids.map((stop, i) => ({ stop, seq: i + 1 }));
        }
        if (ctbRouteStopCache.has(cacheKey))
            return ctbRouteStopCache.get(cacheKey);
        let data;
        try {
            data = (await fetchRaw(
                `https://rt.data.gov.hk/v2/transport/citybus/route-stop/CTB/${encodeURIComponent(routeNo)}/${dir}`)).data;
        } catch (err) {
            /* 不存在的方向可能回空陣列，亦可能回 404／422，
               兩者均視為該方向無站序；其他錯誤照常拋出 */
            if (/API 回應錯誤 \((404|422)\)/.test(err.message || "")) {
                ctbRouteStopCache.set(cacheKey, []);
                return [];
            }
            throw err;
        }
        const sorted = (data || []).slice()
            .sort((a, b) => Number(a.seq) - Number(b.seq));
        ctbRouteStopCache.set(cacheKey, sorted);
        return sorted;
    }
    /* 嶼巴方向判定：路線表本身未有方向欄位（只有 routeId、
       routeName、overnightRoute、specialRoute），故先看記錄
       有否方向欄位（dir／direction／bound 等，日後 API 新增
       亦可直接採用），沒有才按起訖站互換配對：
       同一對起訖站（連同通宵／特別標記）為一組，
       與組內首條同向者為去程、起訖互換者為回程，
       不再單按清單次序把第二條以後一律當回程。
       pairId 以無方向的起訖組合識別，令去回程正確配對。 */
    function nlbVariants(matches) {
        const splitName = (name, isEn) => {
            /* 只以 >／→ 切分：括號內「至水口／to ...」是
               備註，以至／to 再切會截斷目的地（4 號
               梅窩碼頭 > 塘福 (至水口) 變「塘福 (」）。 */
            let parts = String(name || "")
                .split(/\s*(?:>|→)\s*/)
                .map(x => x.trim()).filter(Boolean);
            if (parts.length < 2)
                parts = String(name || "")
                    .split(isEn ? /\s+to\s+/i : /至/)
                    .map(x => x.trim()).filter(Boolean);
            return { orig: parts[0] || "", dest: parts[1] || "" };
        };
        const explicitBound = r => {
            const raw = r.dir ?? r.direction ?? r.bound ??
                r.routeDirection ?? r.directionId;
            if (raw == null || raw === "") return null;
            const value = String(raw).trim().toUpperCase();
            if (["O", "OUTBOUND", "1", "去程"].includes(value)) return "O";
            if (["I", "INBOUND", "2", "回程"].includes(value)) return "I";
            return null;
        };
        const stripRemark = t => String(t || "").replace(
            /[（(](?:特快|循環線|經|不經|特別|繁忙|早上|傍晚|深夜)[^）)]*[）)]/g,
            "").trim();
        const records = matches.map(r => {
            const tc = splitName(r.routeName_c, false);
            const en = splitName(r.routeName_e, true);
            const flags = `${r.overnightRoute ? "N" : ""}` +
                `${r.specialRoute ? "S" : ""}`;
            /* pairId 剝走備註括號：XB2 兩方向（特快）位置
               不對稱，原文組 pairId 令兩條都判去程、無回程。 */
            const termini = [stripRemark(tc.orig),
                stripRemark(tc.dest)].sort().join("|");
            return {
                raw: r, tc, en, flags,
                explicit: explicitBound(r),
                pairId: `NLB|${termini}|${flags}`,
                circular: /循環/.test(r.routeName_c || "") ||
                    (tc.orig && tc.orig === tc.dest)
            };
        });
        const groupFirst = new Map();
        return records.map(rec => {
            /* 只有一條記錄即單向服務，以去程呈現其起訖站序 */
            let bound = records.length === 1 ? "O" : rec.explicit;
            if (rec.circular) bound = "O";
            if (!bound) {
                const first = groupFirst.get(rec.pairId);
                if (!first) {
                    groupFirst.set(rec.pairId, rec);
                    bound = "O";
                } else if (stripRemark(rec.tc.orig) ===
                        stripRemark(first.tc.dest) &&
                    stripRemark(rec.tc.dest) ===
                        stripRemark(first.tc.orig) &&
                    stripRemark(rec.tc.orig) !==
                        stripRemark(rec.tc.dest)) {
                    bound = "I";
                } else {
                    /* 與首條同向：另一班次的去程，不是回程 */
                    bound = "O";
                }
            } else if (!groupFirst.has(rec.pairId)) {
                groupFirst.set(rec.pairId, rec);
            }
            const labels = [];
            if (rec.raw.overnightRoute) labels.push("通宵班次");
            if (rec.raw.specialRoute) labels.push("特別班次");
            return {
                bound,
                specialDeparture: /[（(][^）)]*開[）)]/.test(rec.tc.orig),
                service_type: String(rec.raw.routeId),
                pairId: rec.pairId,
                orig_tc: rec.tc.orig, orig_en: rec.en.orig,
                dest_tc: rec.tc.dest, dest_en: rec.en.dest,
                regionLabel: labels.join("・")
            };
        });
    }
    async function getRouteVariantsInner(company, routeNo) {
        if (company === "DB") {
            const list = await dbData();
            /* 起訖用 long 路線名（愉景灣／東涌／機場），
               不可用首尾站級長名（東涌站巴士總站非專營巴士
               落客區）；循環標記亦在 long 內，必須解析，
               否則 DB02R 被判單向、標題目的地變開出總站。 */
            const dbEn = { "愉景灣": "Discovery Bay",
                "愉景灣北（近社區會堂）": "Discovery Bay North",
                "愉景灣(遊艇徑)": "Discovery Bay (Marina Drive)",
                "愉景灣北廣場": "Discovery Bay North Plaza",
                "東涌": "Tung Chung", "機場": "Airport",
                "中環 (中環３號碼頭)": "Central (Pier No. 3)",
                "欣澳": "Sunny Bay",
                "港珠澳大橋香港口岸": "HZMB Hong Kong Port" };
            return list.filter(r => r.route === routeNo).map(r => {
                const parts = String(r.long || "").split(/\s+-\s+/);
                const circular = /循環線/.test(r.long || "");
                const cleanEnd = t => String(t || "")
                    .replace(/[（(]循環線[）)]/g, "")
                    .replace(/[（(]經[^）)]*[）)]/g, "").trim();
                const first = cleanEnd(parts[0]);
                const last = cleanEnd(parts[parts.length - 1]);
                const outbound = r.dir === "1";
                return {
                    bound: outbound ? "O" : "I",
                    service_type: r.long, pairId: r.long,
                    circular,
                    loop_tc: last, loop_en: dbEn[last] || "",
                    orig_tc: outbound ? first : last,
                    orig_en: dbEn[outbound ? first : last] ||
                        r.stops[0].en || "",
                    dest_tc: outbound ? last : first,
                    dest_en: dbEn[outbound ? last : first] ||
                        r.stops[r.stops.length - 1].en || "",
                    regionLabel: r.long
                };
            });
        }
        if (company === "MTR") return mtrVariants(routeNo);
        if (company === "GMB") return gmbVariants(routeNo);
        if (company === "CTB") {
            const snap = liveRouteSearchEnabled() ? null : await ctbSnapshot();
            let list = snap ? snap.routes : await ctbRoutesLive();
            let matches = list.filter(
                r => String(r.route).toUpperCase() === routeNo);
            let forceLive = !snap;
            if (snap && !matches.length &&
                !(snap.circular && snap.circular[routeNo])) {
                /* 快照冇呢條線：可能係當日新線，即時確認一次 */
                list = await ctbRoutesLive();
                matches = list.filter(
                    r => String(r.route).toUpperCase() === routeNo);
                forceLive = matches.length > 0;
            }
            /* 循環線判定以運輸署 GTFS 標示為準（52 條），
               4X 運輸署文字漏標，人手白名單補一條。
               變體配對：按起訖名同城巴起訖比對揀循環變體
               （720 永和街、85 寶馬山等），循環點用該變體
               目的地。運輸署查詢失敗唔阻擋搜尋，退回雙向。 */
            let circVariants = [];
            if (snap && snap.circular)
                circVariants = snap.circular[routeNo] || [];
            else {
                try {
                    if (typeof GovData !== "undefined" &&
                        GovData.circularInfo)
                        circVariants = await GovData.circularInfo(routeNo);
                } catch (e) { circVariants = []; }
            }
            const norm = s => String(s || "").toUpperCase()
                .replace(/[\s（）()・·\-－—／/]/g, "");
            const tokenScore = (tdName, ctbName) => {
                const c = norm(ctbName);
                return String(tdName || "").split(/[／/]/)
                    .map(norm).filter(t => t.length >= 2)
                    .reduce((best, t) => Math.max(best,
                        c.includes(t) || t.includes(c) ? t.length : 0), 0);
            };
            let circ = null;
            if (circVariants.length) {
                const base = matches[0] || {};
                circ = circVariants.map(v => ({
                    ...v,
                    score: tokenScore(v.orig_tc, base.orig_tc) +
                        tokenScore(v.dest_tc, base.dest_tc) +
                        tokenScore(v.dest_tc, base.orig_tc)
                })).sort((a, b) => b.score - a.score)[0];
            } else if (routeNo === "4X" && matches.length) {
                circ = { orig_tc: matches[0].orig_tc,
                         dest_tc: matches[0].dest_tc };
            }
            /* 314 類特別線唔喺城巴路線表，但 route-stop 有站序：
               用運輸署起訖合成記錄，唔好成條漏咗 */
            if (!matches.length && circ) {
                matches = [{ orig_tc: circ.orig_tc, orig_en: "",
                             dest_tc: circ.dest_tc, dest_en: "" }];
            }
            const variants = [];
            for (const r of matches) {
                /* 城巴路線表只有起訖站，未有方向欄位：必須查
                   route-stop 核實每個方向真的有站序，才生成該方向。
                   循環線只生成一個去程 variant（全程合併），
                   回程站序喺載入時合併，唔生成獨立回程。 */
                const isCircular = !!circ ||
                    /循環/.test(r.dest_tc || "") ||
                    (r.orig_tc && r.orig_tc === r.dest_tc);
                const outboundStops = await ctbRouteStops(routeNo, "O", forceLive);
                if (outboundStops.length) {
                    variants.push({
                        bound: "O", service_type: "1", pairId: "CTB",
                        orig_tc: r.orig_tc, orig_en: r.orig_en,
                        dest_tc: r.dest_tc, dest_en: r.dest_en,
                        circular: isCircular,
                        loop_tc: circ ? circ.dest_tc : r.dest_tc,
                        loop_en: r.dest_en,
                        regionLabel: isCircular ? "循環線" : ""
                    });
                }
                if (!isCircular) {
                    const inboundStops = await ctbRouteStops(routeNo, "I", forceLive);
                    if (inboundStops.length) {
                        variants.push({
                            bound: "I", service_type: "1", pairId: "CTB",
                            orig_tc: r.dest_tc, orig_en: r.dest_en,
                            dest_tc: r.orig_tc, dest_en: r.orig_en
                        });
                    }
                }
            }
            return variants;
        }
        if (company === "NLB") {
            const snap = liveRouteSearchEnabled() ? null : await nlbSnapshot();
            let list = snap ? snap.routes : await nlbRoutesLive();
            let matches = list.filter(
                r => String(r.routeNo).toUpperCase() === routeNo);
            if (snap && !matches.length) {
                list = await nlbRoutesLive();
                matches = list.filter(
                    r => String(r.routeNo).toUpperCase() === routeNo);
            }
            /* 常規班次排先：嶼巴 API 次序可能將特別開出
               （大澳（沙咀開））排喺常規之前，用家一搜尋
               就揀錯特別班次。 */
            return nlbVariants(matches).sort((a, b) =>
                (a.specialDeparture ? 1 : 0) -
                (b.specialDeparture ? 1 : 0));
        }
        return KmbApi.getRouteVariants(routeNo);
    }
    async function getSimilarRoutesInner(company, routeNo) {
        if (company === "DB") {
            const list = await dbData();
            return [...new Set(list.map(r => r.route)
                .filter(n => n.startsWith(routeNo)))].slice(0, 8);
        }
        if (company === "MTR") {
            const { routes } = await mtrData();
            return [...new Set(routes.map(r => r.ROUTE_ID.toUpperCase())
                .filter(n => n.startsWith(routeNo)))].slice(0, 8);
        }
        if (company === "GMB") {
            const snaps = liveRouteSearchEnabled() ? [] : await Promise.all(
                Object.keys(GMB_REGIONS).map(gmbSnapshot));
            if (snaps.length && snaps.every(Boolean)) {
                const seen = new Set(), out = [];
                snaps.flatMap(x => x.routeNos || []).forEach(no => {
                    if (no.startsWith(routeNo) && !seen.has(no)) {
                        seen.add(no); out.push(no);
                    }
                });
                return out.slice(0, 8);
            }
            try {
                const all = (await fetchRaw("https://data.etagmb.gov.hk/route")).data.routes;
                const seen = new Set(), out = [];
                Object.values(all).flat().forEach(no => {
                    const n = String(no).toUpperCase();
                    if (n.startsWith(routeNo) && !seen.has(n)) {
                        seen.add(n); out.push(n);
                    }
                });
                return out.slice(0, 8);
            } catch (e) { return []; }
        }
        if (company === "CTB" || company === "NLB") {
            const list = company === "CTB" ? await ctbRoutes() : await nlbRoutes();
            const seen = new Set(), out = [];
            for (const r of list) {
                const no = String(r.route || r.routeNo).toUpperCase();
                if (no.startsWith(routeNo) && !seen.has(no)) {
                    seen.add(no); out.push(no);
                }
                if (out.length >= 8) break;
            }
            return out;
        }
        return KmbApi.getSimilarRoutes(routeNo);
    }
    const ctbStopCache = new Map();
    /* 城巴個別站點在 open data 只有編號、站點資料為空；以其他公開
       資料補回站名及座標，編號仍保留作 ETA 查詢。 */
    const CTB_STOP_OVERRIDES = {
        "002265": { tc: "赤柱正灘, 赤柱灘道",
            en: "Stanley Main Beach, Stanley Beach Road",
            lat: 22.21964, long: 114.21318 }
    };
    async function ctbStop(id) {
        if (ctbStopCache.has(id)) return ctbStopCache.get(id);
        const override = CTB_STOP_OVERRIDES[id];
        const snap = liveRouteSearchEnabled() ? null : await ctbSnapshot();
        const saved = snap && snap.stops[id];
        if (saved) {
            const coord = normalizeStopCoord(saved[2], saved[3]);
            const stop = { id,
                tc: saved[0] || (override && override.tc) || "站名未提供",
                en: saved[1] || (override && override.en) || "",
                lat: coord.lat != null ? coord.lat :
                    (override ? override.lat : null),
                long: coord.long != null ? coord.long :
                    (override ? override.long : null) };
            ctbStopCache.set(id, stop);
            return stop;
        }
        try {
            const d = (await fetchRaw(
                `https://rt.data.gov.hk/v2/transport/citybus/stop/${id}`)).data;
            const coord = normalizeStopCoord(d.lat, d.long);
            const stop = { id,
                tc: d.name_tc || (override && override.tc) || "站名未提供",
                en: d.name_en || (override && override.en) || "",
                lat: coord.lat != null ? coord.lat :
                    (override ? override.lat : null),
                long: coord.long != null ? coord.long :
                    (override ? override.long : null) };
            ctbStopCache.set(id, stop);
            return stop;
        } catch (e) {
            return { id,
                tc: (override && override.tc) || "站名未提供",
                en: (override && override.en) || "",
                lat: override ? override.lat : null,
                long: override ? override.long : null };
        }
    }
    const gmbStopCache = new Map();
    async function getRouteStopsInner(company, routeNo, bound, serviceType) {
        const archived = await specialStops(
            company, routeNo, bound, serviceType);
        if (archived) return archived;
        if (company === "DB") {
            const list = await dbData();
            const r = list.find(x => x.route === routeNo &&
                x.long === serviceType &&
                (x.dir === "1") === (bound === "O"));
            return r ? r.stops.map((s, i) => {
                const coord = normalizeStopCoord(s.lat, s.long);
                return { id: String(i), tc: s.tc, en: s.en || "",
                    lat: coord.lat, long: coord.long };
            }) : [];
        }
        if (company === "MTR") {
            const { stops } = await mtrData();
            return stops.filter(s => s.REFERENCE_ID === serviceType &&
                    s.DIRECTION === bound)
                .sort((a, b) => Number(a.STATION_SEQNO) - Number(b.STATION_SEQNO))
                .map(s => {
                    const coord = normalizeStopCoord(
                        s.STATION_LATITUDE, s.STATION_LONGITUDE);
                    return {
                        id: s.STATION_ID, tc: s.STATION_NAME_CHI,
                        en: s.STATION_NAME_ENG,
                        lat: coord.lat, long: coord.long
                    };
                });
        }
        if (company === "GMB") {
            const snaps = liveRouteSearchEnabled() ? [] : await Promise.all(
                Object.keys(GMB_REGIONS).map(gmbSnapshot));
            for (const snap of snaps) {
                const rows = snap && snap.routeStops[String(serviceType)];
                if (Array.isArray(rows) && rows.length) {
                    return rows.map(row => {
                        const saved = snap.stopCoords[row[0]] || [];
                        const coord = normalizeStopCoord(saved[0], saved[1]);
                        return { id: String(row[0]), tc: row[1],
                            en: row[2], lat: coord.lat, long: coord.long };
                    });
                }
            }
            const [routeId, seq] = String(serviceType).split("-");
            const data = (await fetchRaw(
                `https://data.etagmb.gov.hk/route-stop/${routeId}/${seq}`)).data;
            const stops = (data.route_stops || []).slice()
                .sort((a, b) => a.stop_seq - b.stop_seq);
            const out = new Array(stops.length);
            let nextStop = 0;
            const worker = async () => {
              while (nextStop < stops.length) {
                const idx = nextStop++;
                const s = stops[idx];
                let lat, long;
                if (gmbStopCache.has(s.stop_id)) {
                    ({ lat, long } = gmbStopCache.get(s.stop_id));
                } else {
                    try {
                        const d = (await fetchRaw(
                            `https://data.etagmb.gov.hk/stop/${s.stop_id}`)).data;
                        lat = d.coordinates.wgs84.latitude;
                        long = d.coordinates.wgs84.longitude;
                        gmbStopCache.set(s.stop_id, { lat, long });
                    } catch (e) { /* 座標失敗不阻擋，亦不快取失敗，下次可重試 */ }
                }
                const coord = normalizeStopCoord(lat, long);
                out[idx] = { id: String(s.stop_id), tc: s.name_tc,
                    en: s.name_en, lat: coord.lat, long: coord.long };
              }
            };
            /* 逐站座標並行上限 8，避免一次開 47 個請求 */
            await Promise.all(Array.from(
                { length: Math.min(8, stops.length) }, worker));
            return out;
        }
        if (company === "CTB") {
            const sorted = await ctbRouteStops(
                routeNo, bound, liveRouteSearchEnabled());
            const stops = new Array(sorted.length);
            let nextStop = 0;
            await Promise.all(Array.from(
                { length: Math.min(8, sorted.length) }, async () => {
                    while (nextStop < sorted.length) {
                        const i = nextStop++;
                        stops[i] = await ctbStop(sorted[i].stop);
                    }
                }));
            return stops;
        }
        if (company === "NLB") {
            const snap = liveRouteSearchEnabled() ? null : await nlbSnapshot();
            const rows = snap && snap.routeStops[String(serviceType)];
            if (Array.isArray(rows) && rows.length) {
                return rows.map(row => {
                    const coord = normalizeStopCoord(row[3], row[4]);
                    return { id: String(row[0]), tc: row[1], en: row[2],
                        lat: coord.lat, long: coord.long };
                });
            }
            const data = await fetchRaw(
                `https://rt.data.gov.hk/v2/transport/nlb/stop.php?action=list&routeId=${encodeURIComponent(serviceType)}`);
            return (data.stops || []).map(s => {
                const coord = normalizeStopCoord(s.latitude, s.longitude);
                return {
                    id: String(s.stopId), tc: s.stopName_c || "",
                    en: s.stopName_e || "",
                    lat: coord.lat, long: coord.long
                };
            });
        }
        return KmbApi.getRouteStops(routeNo, bound, serviceType);
    }
    async function refreshAll() {
        KmbApi.clearCache();
        Object.keys(caches).forEach(k => delete caches[k]);
        ctbStopCache.clear();
        ctbRouteStopCache.clear();
        gmbStopCache.clear();
        specialPromise = null;
        Object.keys(snapshotPromises).forEach(k => delete snapshotPromises[k]);
        /* 重新讀取每日快照驗證更新（唔再逐間即時抓路線表） */
        const counts = {};
        const jobs = [
            ["九巴／龍運", () => KmbApi.routeCount()],
            ["城巴", () => ctbRoutes()],
            ["嶼巴", () => nlbRoutes()],
            ["港鐵巴士", () => mtrData()],
            ["專線小巴", async () => {
                const snaps = await Promise.all(
                    Object.keys(GMB_REGIONS).map(gmbSnapshot));
                if (!snaps.every(Boolean)) throw new Error("snapshot");
                return snaps.reduce((n, x) => n + x.directions.length, 0);
            }]
        ];
        for (const [name, job] of jobs) {
            try {
                const data = await job();
                counts[name] = Array.isArray(data) ? data.length
                    : data.routes ? data.routes.length : "已更新";
            } catch (e) { counts[name] = "失敗"; }
        }
        return counts;
    }
    /* variant 識別碼統一欄位：嶼巴 routeId、小巴「routeId-方向序號」、
       九巴 service_type 等原文同時寫入 variantId 與 serviceType，
       供 app／動態顯示屏使用，毋須再分辨各公司欄位名。 */
    function annotateVariant(v) {
        const id = v && v.service_type != null ? String(v.service_type) : "";
        v.variantId = id;
        v.serviceType = id;
        return v;
    }
    /* 搜尋世代 token：每次 getRouteVariants 開始新一代搜尋。
       較舊搜尋（或其站序載入）完成時若已有新搜尋開始，
       一律拋出 STALE_SEARCH 錯誤並且不寫入 variant，
       避免舊結果覆寫新搜尋的路線。同方向站序載入亦有
       獨立 token，快速切換班次時舊載入不會覆寫新選擇。
       呼叫者應辨識 error.code === "STALE_SEARCH" 並靜默捨棄。 */
    let searchGeneration = 0;
    const stopsGeneration = { O: 0, I: 0 };
    function staleSearchError() {
        const err = new Error("已有較新的搜尋，舊搜尋結果已捨棄。");
        err.name = "StaleSearchError";
        err.code = "STALE_SEARCH";
        return err;
    }
    function isStaleSearchError(err) {
        return !!err && err.code === "STALE_SEARCH";
    }
    async function getRouteVariants(company, routeNo) {
        const generation = ++searchGeneration;
        let variants;
        try {
            variants = await getRouteVariantsInner(company, routeNo);
        } catch (err) {
            const archived = await specialVariants(company, routeNo);
            if (!archived.length) {
                if (generation !== searchGeneration) throw staleSearchError();
                throw err;
            }
            variants = [];
        }
        const archived = await specialVariants(company, routeNo);
        if (archived.length) variants = [...(variants || []), ...archived];
        if (generation !== searchGeneration) throw staleSearchError();
        return (variants || []).map(v => {
            v.dataSource = v.archivedSpecial || company === "MTR" ||
                company === "DB" ? "snapshot" :
                liveRouteSearchEnabled() ? "live" : "snapshot";
            return annotateVariant(v);
        });
    }
    async function getSimilarRoutes(company, routeNo) {
        const generation = searchGeneration;
        let similar = [];
        try { similar = await getSimilarRoutesInner(company, routeNo); }
        catch (e) { similar = []; }
        const special = await loadSpecialRoutes();
        if (special) {
            for (const r of special.routes) {
                const no = String(r.route).toUpperCase();
                if (r.company === company && no.startsWith(routeNo) &&
                    !similar.includes(no)) similar.push(no);
            }
            similar = similar.slice(0, 8);
        }
        if (generation !== searchGeneration) throw staleSearchError();
        return similar;
    }

    let lastVariant = null;
    /* 搜尋載入站點成功後，將所選 variant 寫入 project，
       隨草稿／分享連結／動態顯示屏同步一併傳出。
       app.js 未有將 project 傳入本模組，故經全域 APP 寫入，
       並核對公司與路線號碼吻合才寫，避免寫入其他路線；
       日後 app.js 改為傳入 project 時可移除此橋接。
       回程載入失敗時錯誤照常拋出（不吞掉），去程已寫入的
       variantId／serviceType 保留。 */
    function stampProjectVariant(company, routeNo, bound, serviceType) {
        lastVariant = {
            company, routeNo, bound,
            variantId: String(serviceType),
            serviceType: String(serviceType)
        };
        try {
            const app = typeof APP !== "undefined" ? APP : null;
            const project = app && app.project;
            if (!project) return;
            if (String(project.routeNo || "").toUpperCase() !==
                String(routeNo || "").toUpperCase()) return;
            if ((project.company || "KMB") !== company) return;
            if (typeof applyVariantToProject === "function") {
                applyVariantToProject(project, bound, serviceType);
            } else if (bound === "I") {
                project.variantIdInbound = String(serviceType);
                project.serviceTypeInbound = String(serviceType);
            } else {
                project.variantId = String(serviceType);
                project.serviceType = String(serviceType);
            }
        } catch (e) { /* 無全域 APP（如測試環境）時不阻擋載入 */ }
    }
    /* 空站序時清除該方向舊 variant，避免實時到站以
       已不存在的站序配對舊班次識別碼 */
    function clearProjectVariant(company, routeNo, bound) {
        if (lastVariant && lastVariant.company === company &&
            String(lastVariant.routeNo).toUpperCase() ===
                String(routeNo || "").toUpperCase() &&
            lastVariant.bound === bound) {
            lastVariant = null;
        }
        try {
            const app = typeof APP !== "undefined" ? APP : null;
            const project = app && app.project;
            if (!project) return;
            if (String(project.routeNo || "").toUpperCase() !==
                String(routeNo || "").toUpperCase()) return;
            if ((project.company || "KMB") !== company) return;
            if (bound === "I") {
                project.variantIdInbound = "";
                project.serviceTypeInbound = "";
                project.inboundVariantId = "";
                project.inboundServiceType = "";
            } else {
                project.variantId = "";
                project.serviceType = "";
                project.outboundVariantId = "";
                project.outboundServiceType = "";
                if (project.layout === "circular") {
                    project.variantIdInbound = "";
                    project.serviceTypeInbound = "";
                    project.inboundVariantId = "";
                    project.inboundServiceType = "";
                }
            }
        } catch (e) { /* 無全域 APP 時不阻擋載入 */ }
    }
    async function getRouteStops(company, routeNo, bound, serviceType) {
        const generation = searchGeneration;
        const loadGeneration = ++stopsGeneration[bound === "I" ? "I" : "O"];
        let stops;
        try {
            stops = await getRouteStopsInner(
                company, routeNo, bound, serviceType);
        } catch (err) {
            if (generation !== searchGeneration ||
                loadGeneration !== stopsGeneration[bound === "I" ? "I" : "O"])
                throw staleSearchError();
            throw err;
        }
        if (generation !== searchGeneration ||
            loadGeneration !== stopsGeneration[bound === "I" ? "I" : "O"])
            throw staleSearchError();
        /* 空站序不寫入 variant，並清除該方向舊識別碼 */
        if (!Array.isArray(stops) || !stops.length) {
            clearProjectVariant(company, routeNo, bound);
            return [];
        }
        if (serviceType != null && serviceType !== "")
            stampProjectVariant(company, routeNo, bound, serviceType);
        return stops;
    }
    return {
        getRouteVariants, getSimilarRoutes, getRouteStops, refreshAll,
        getLastVariant: () => lastVariant,
        getLastPartialError: () => lastPartialError,
        getSearchGeneration: () => searchGeneration,
        liveRouteSearchEnabled,
        isStaleSearchError
    };
})();
