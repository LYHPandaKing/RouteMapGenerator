/* ======================================================
   KMB Route Map Generator v2
   api.js — 九巴開放資料 API (data.etabus.gov.hk)
====================================================== */

const KmbApi = (() => {

    const BASE = "https://data.etabus.gov.hk/v1/transport/kmb";

    let routeListCache = null;
    const stopCache = new Map();

    async function fetchJson(url) {
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`API 回應錯誤 (${response.status})`);
        }
        const json = await response.json();
        return json.data;
    }

    /* 取得某條路線的所有方向／班次 */
    async function getRouteVariants(routeNo) {
        if (!routeListCache) {
            routeListCache = await fetchJson(`${BASE}/route/`);
        }
        return routeListCache.filter(
            r => String(r.route).toUpperCase() === routeNo
        );
    }

    /* 取得相近路線號碼（搜尋不到時作提示） */
    async function getSimilarRoutes(routeNo) {
        if (!routeListCache) {
            routeListCache = await fetchJson(`${BASE}/route/`);
        }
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
            const stop = {
                id: stopId,
                /* 個別新站可能未入站名表（API 回空資料），唔好顯示站 ID */
                tc: data.name_tc || "（站名待更新）",
                en: data.name_en || "Name pending",
                lat: data.lat,
                long: data.long
            };
            stopCache.set(stopId, stop);
            return stop;
        } catch (err) {
            return { id: stopId, tc: "（站名待更新）", en: "Name pending" };
        }
    }

    /* 取得某方向的站點列表（雙語站名） */
    async function getRouteStops(routeNo, bound, serviceType) {
        const boundFull = bound === "O" ? "outbound" : "inbound";
        const data = await fetchJson(
            `${BASE}/route-stop/${encodeURIComponent(routeNo)}/${boundFull}/${serviceType}`
        );
        const sorted = (data || []).slice().sort(
            (a, b) => Number(a.seq) - Number(b.seq)
        );
        return Promise.all(sorted.map(item => getStop(item.stop)));
    }

    async function routeCount() {
        if (!routeListCache) routeListCache = await fetchJson(`${BASE}/route/`);
        return routeListCache.length;
    }
    function clearCache() {
        routeListCache = null;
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
    async function fetchRaw(url) {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`API 回應錯誤 (${r.status})`);
        return r.json();
    }
    async function ctbRoutes() {
        if (!caches.ctb) {
            caches.ctb = (await fetchRaw(
                "https://rt.data.gov.hk/v2/transport/citybus/route/CTB")).data;
        }
        return caches.ctb;
    }
    async function nlbRoutes() {
        if (!caches.nlb) {
            caches.nlb = (await fetchRaw(
                "https://rt.data.gov.hk/v2/transport/nlb/route.php?action=list")).routes;
        }
        return caches.nlb;
    }
    const GMB_REGIONS = { HKI: "港島", KLN: "九龍", NT: "新界" };
    let lastPartialError = null;
    async function gmbVariants(routeNo) {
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
                    regionLabel: GMB_REGIONS[region] +
                        (r.description_tc && r.description_tc !== "正常班次"
                            ? `・${r.description_tc}` : "")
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
        return results.flat();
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
            const loadCsv = async name => {
                try { /* 先試官方直連（新路線即時） */
                    const r = await fetch(
                        `https://opendata.mtr.com.hk/data/${name}`,
                        { cache: "no-store" });
                    if (r.ok) return await r.text();
                    throw new Error(r.status);
                } catch (e) { /* 跨網站限制：用附帶快照 */
                    return fetch(`assets/${name}`).then(r => r.text());
                }
            };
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
                    regionLabel: r.REFERENCE_ID !== r.ROUTE_ID
                        ? r.ROUTE_NAME_CHI : ""
                }));
            });
    }
    let dbCache = null;
    async function dbData() {
        if (!dbCache) dbCache = await (await fetch("assets/db-routes.json")).json();
        return dbCache;
    }
    async function getRouteVariantsInner(company, routeNo) {
        if (company === "DB") {
            const list = await dbData();
            return list.filter(r => r.route === routeNo).map(r => ({
                bound: r.dir === "1" ? "O" : "I",
                service_type: r.long, pairId: r.long,
                orig_tc: r.stops[0].tc, orig_en: "",
                dest_tc: r.stops[r.stops.length - 1].tc, dest_en: "",
                regionLabel: r.long
            }));
        }
        if (company === "MTR") return mtrVariants(routeNo);
        if (company === "GMB") return gmbVariants(routeNo);
        if (company === "CTB") {
            const list = await ctbRoutes();
            return list.filter(r => String(r.route).toUpperCase() === routeNo)
                .flatMap(r => [
                    { bound: "O", service_type: "1", orig_tc: r.orig_tc,
                      orig_en: r.orig_en, dest_tc: r.dest_tc, dest_en: r.dest_en },
                    { bound: "I", service_type: "1", orig_tc: r.dest_tc,
                      orig_en: r.dest_en, dest_tc: r.orig_tc, dest_en: r.orig_en }
                ]);
        }
        if (company === "NLB") {
            const list = await nlbRoutes();
            const matches = list.filter(
                r => String(r.routeNo).toUpperCase() === routeNo);
            return matches.map((r, i) => {
                const tc = (r.routeName_c || "").split(">").map(x => x.trim());
                const en = (r.routeName_e || "").split(">").map(x => x.trim());
                return {
                    bound: i === 0 ? "O" : "I",
                    service_type: String(r.routeId),
                    orig_tc: tc[0] || "", orig_en: en[0] || "",
                    dest_tc: tc[1] || "", dest_en: en[1] || ""
                };
            });
        }
        return KmbApi.getRouteVariants(routeNo);
    }
    async function getSimilarRoutes(company, routeNo) {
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
    async function ctbStop(id) {
        if (ctbStopCache.has(id)) return ctbStopCache.get(id);
        try {
            const d = (await fetchRaw(
                `https://rt.data.gov.hk/v2/transport/citybus/stop/${id}`)).data;
            const stop = { id, tc: d.name_tc || id, en: d.name_en || "",
                lat: d.lat, long: d.long };
            ctbStopCache.set(id, stop);
            return stop;
        } catch (e) {
            return { id, tc: id, en: "" };
        }
    }
    const gmbStopCache = new Map();
    async function getRouteStopsInner(company, routeNo, bound, serviceType) {
        if (company === "DB") {
            const list = await dbData();
            const r = list.find(x => x.route === routeNo &&
                x.long === serviceType &&
                (x.dir === "1") === (bound === "O"));
            return r ? r.stops.map((s, i) => ({ id: String(i), tc: s.tc,
                en: "", lat: Number(s.lat), long: Number(s.long) })) : [];
        }
        if (company === "MTR") {
            const { stops } = await mtrData();
            return stops.filter(s => s.REFERENCE_ID === serviceType &&
                    s.DIRECTION === bound)
                .sort((a, b) => Number(a.STATION_SEQNO) - Number(b.STATION_SEQNO))
                .map(s => ({
                    id: s.STATION_ID, tc: s.STATION_NAME_CHI,
                    en: s.STATION_NAME_ENG,
                    lat: Number(s.STATION_LATITUDE),
                    long: Number(s.STATION_LONGITUDE)
                }));
        }
        if (company === "GMB") {
            const [routeId, seq] = String(serviceType).split("-");
            const data = (await fetchRaw(
                `https://data.etagmb.gov.hk/route-stop/${routeId}/${seq}`)).data;
            const stops = (data.route_stops || []).slice()
                .sort((a, b) => a.stop_seq - b.stop_seq);
            return Promise.all(stops.map(async s => {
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
                return { id: String(s.stop_id), tc: s.name_tc, en: s.name_en, lat, long };
            }));
        }
        if (company === "CTB") {
            const dir = bound === "O" ? "outbound" : "inbound";
            const data = (await fetchRaw(
                `https://rt.data.gov.hk/v2/transport/citybus/route-stop/CTB/${encodeURIComponent(routeNo)}/${dir}`)).data;
            const sorted = (data || []).slice()
                .sort((a, b) => Number(a.seq) - Number(b.seq));
            return Promise.all(sorted.map(item => ctbStop(item.stop)));
        }
        if (company === "NLB") {
            const data = await fetchRaw(
                `https://rt.data.gov.hk/v2/transport/nlb/stop.php?action=list&routeId=${encodeURIComponent(serviceType)}`);
            return (data.stops || []).map(s => ({
                id: String(s.stopId), tc: s.stopName_c || "",
                en: s.stopName_e || "", lat: s.latitude, long: s.longitude
            }));
        }
        return KmbApi.getRouteStops(routeNo, bound, serviceType);
    }
    async function refreshAll() {
        KmbApi.clearCache();
        Object.keys(caches).forEach(k => delete caches[k]);
        ctbStopCache.clear();
        gmbStopCache.clear();
        /* 即時重新攞各公司路線表驗證更新 */
        const counts = {};
        const jobs = [
            ["九巴／龍運", () => KmbApi.routeCount()],
            ["城巴", () => ctbRoutes()],
            ["嶼巴", () => nlbRoutes()],
            ["港鐵巴士", () => mtrData()]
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
    async function getRouteVariants(company, routeNo) {
        const variants = await getRouteVariantsInner(company, routeNo);
        return (variants || []).map(annotateVariant);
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
    async function getRouteStops(company, routeNo, bound, serviceType) {
        const stops = await getRouteStopsInner(
            company, routeNo, bound, serviceType);
        stampProjectVariant(company, routeNo, bound, serviceType);
        return stops;
    }
    return {
        getRouteVariants, getSimilarRoutes, getRouteStops, refreshAll,
        getLastVariant: () => lastVariant,
        getLastPartialError: () => lastPartialError
    };
})();
