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
                tc: data.name_tc || stopId,
                en: data.name_en || "",
                lat: data.lat,
                long: data.long
            };
            stopCache.set(stopId, stop);
            return stop;
        } catch (err) {
            return { id: stopId, tc: stopId, en: "" };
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

    return {
        getRouteVariants,
        getSimilarRoutes,
        getRouteStops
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
    async function getRouteVariants(company, routeNo) {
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
    async function getRouteStops(company, routeNo, bound, serviceType) {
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
    return { getRouteVariants, getSimilarRoutes, getRouteStops };
})();
