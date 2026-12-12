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
