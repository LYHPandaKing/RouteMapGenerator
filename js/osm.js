/* ======================================================
   osm.js — 用 OpenStreetMap（OSRM 路由）按站與站之間
   實際行車路徑，加入可能途經街道（紅字條目）
====================================================== */

const OsmStreets = (() => {

    const HIGHWAY_NAMES = [
        "屯門公路", "吐露港公路", "粉嶺公路", "青朗公路", "元朗公路",
        "西九龍走廊", "東九龍走廊", "東區走廊", "長青公路", "青嶼幹線",
        "北大嶼山公路", "港珠澳大橋", "新田公路", "大埔公路", "沙田路",
        "Highway", "Expressway", "Corridor"
    ];

    /* OSM 名稱常為「中文 English」合併，拆開中英 */
    function splitName(name) {
        const m = name.match(/^([^\x00-\x7F][^\x00-\x7F\s]*)\s+([A-Za-z].*)$/);
        if (m) return { tc: m[1], en: m[2] };
        if (/^[A-Za-z]/.test(name)) return { tc: name, en: "" };
        return { tc: name, en: "" };
    }

    /* 官方街道英文縮寫：Street→St、Road→Rd */
    function abbreviateEn(en) {
        return (en || "")
            .replace(/\bStreet\b/g, "St")
            .replace(/\bRoad\b/g, "Rd");
    }

    function classifyStreet(name) {
        if (name.includes("隧道") || /Tunnel/i.test(name)) return "tunnel";
        if (HIGHWAY_NAMES.some(h => name.includes(h))) return "highway";
        return "road";
    }

    const STOP_TYPES = ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"];
    const STREET_TYPES = ["road", "tunnel", "highway"];
    /* 座標經 model.js 唯一正規化；無效座標視為缺座標 */
    function coordOf(entry) {
        if (typeof normalizeLatLong === "function")
            return normalizeLatLong(entry && entry.lat, entry && entry.long);
        return { lat: null, long: null };
    }

    /* entries: 現有條目陣列；回傳插入街道後的新陣列。
       重跑規則：
       - 手動加入的街道（manual）按原索引位置保留，不被 OSM 結果取代，
         同段 OSM 生成的同名街道不重複加入；
       - 非手動舊街道由新結果取代；
       - 缺座標站點保留原位、次序不變，街道只按有座標站點
         之間的路段加入，並以 result.osmWarnings 提示未能確定
         街道與缺座標站點的先後。 */
    async function addStreets(entries) {
        const list = Array.isArray(entries) ? entries : [];
        const stops = [];
        list.forEach((entry, index) => {
            if (!STOP_TYPES.includes(entry.type)) return;
            const coord = coordOf(entry);
            if (coord.lat === null) return;
            stops.push({ ...entry, lat: coord.lat, long: coord.long,
                originalIndex: index });
        });
        if (stops.length < 2) {
            throw new Error("站點缺少座標，請先由搜尋載入路線再試。");
        }
        const coords = stops.map(s => `${s.long},${s.lat}`).join(";");
        /* bearings：按去下一站方向限制行車方向，減少吸去對面行車線／
           掉頭繞路；continue_straight 禁止站點 U-turn */
        const bearing = (a, b) => {
            const dLon = (b.long - a.long) * Math.PI / 180;
            const y = Math.sin(dLon) * Math.cos(b.lat * Math.PI / 180);
            const x = Math.cos(a.lat * Math.PI / 180) * Math.sin(b.lat * Math.PI / 180) -
                Math.sin(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.cos(dLon);
            return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
        };
        const bearings = stops.map((s, i) => {
            const from = i === 0 ? s : stops[i - 1];
            const to = i === stops.length - 1 ? s : stops[i + 1];
            return `${Math.round(bearing(from, to))},60`;
        }).join(";");
        const base = "https://router.project-osrm.org/route/v1/driving/" + coords;
        let response = await fetch(base +
            `?steps=true&overview=false&continue_straight=true&bearings=${bearings}`);
        if (!response.ok) { /* 方向限制搵唔到路就退回普通路由 */
            response = await fetch(base + "?steps=true&overview=false");
        }
        if (!response.ok) throw new Error(`OSM 路由服務回應錯誤 (${response.status})`);
        const data = await response.json();
        if (!data.routes || !data.routes[0]) {
            throw new Error("OSM 路由服務找不到行車路徑。");
        }
        const legs = data.routes[0].legs || [];

        /* 每段（站 i 至站 i+1）途經街道名次序 */
        const straight = (a, b) => {
            const R = 6371000, p = Math.PI / 180;
            const dLat = (b.lat - a.lat) * p, dLon = (b.long - a.long) * p;
            const h = Math.sin(dLat / 2) ** 2 +
                Math.cos(a.lat * p) * Math.cos(b.lat * p) * Math.sin(dLon / 2) ** 2;
            return 2 * R * Math.asin(Math.sqrt(h));
        };
        const legStreets = legs.map((leg, legIdx) => {
            /* 路由距離遠超直線距離＝繞路，呢段街道唔可信，寧缺勿錯 */
            const direct = stops[legIdx] && stops[legIdx + 1]
                ? straight(stops[legIdx], stops[legIdx + 1]) : 0;
            if (direct > 200 && leg.distance > direct * 2.5 + 300) return [];
            /* 同一街道分段先合併距離再過濾，唔好斬走真街道 */
            const order = [], totals = {};
            (leg.steps || []).forEach(step => {
                const name = (step.name || "").trim();
                if (!name) return;
                if (!(name in totals)) { totals[name] = 0; order.push(name); }
                totals[name] += step.distance || 0;
            });
            const longest = order.reduce((a, n) =>
                totals[n] > (totals[a] || 0) ? n : a, "");
            return order.filter(name => {
                const type = classifyStreet(name);
                if (type !== "road") return true;
                if (name.includes("交匯處")) return false;
                return totals[name] >= 140 || name === longest;
            });
        });

        /* 重組條目：按原索引逐條處理，保留原有非街道條目
           及手動街道的原位，在有座標站與站之間插入新街道。
           缺座標站不計入路段索引，其相對次序保持不變。 */
        const result = [];
        const warnings = [];
        const missingStops = list.filter(entry =>
            STOP_TYPES.includes(entry.type) && coordOf(entry).lat === null);
        if (missingStops.length) {
            warnings.push("以下站點缺少有效座標，途經街道按有座標" +
                "站點之間的路段加入，未能確定街道與該等站點的先後：" +
                missingStops.map(e => e.tc || "（未命名站點）").join("、") +
                "。請檢查街道位置。");
        }
        let preservedManual = 0;
        let coordStopIndex = -1;
        let lastStreet = "";
        let lastStreetTc = "";
        /* 每段已保留的手動街道名，生成同名街道時不重複加入 */
        const manualNamesByLeg = new Map();
        list.forEach(entry => {
            if (STREET_TYPES.includes(entry.type)) {
                if (!entry.manual) return; /* 非手動舊街道由新結果取代 */
                const leg = coordStopIndex;
                if (!manualNamesByLeg.has(leg))
                    manualNamesByLeg.set(leg, new Set());
                manualNamesByLeg.get(leg).add(entry.tc || "");
                const coord = coordOf(entry);
                result.push({ ...entry, lat: coord.lat, long: coord.long });
                preservedManual++;
                lastStreet = "";
                lastStreetTc = entry.tc || "";
                return;
            }
            const isCoordStop = STOP_TYPES.includes(entry.type) &&
                coordOf(entry).lat !== null;
            if (isCoordStop) {
                coordStopIndex++;
                if (coordStopIndex > 0) {
                    const leg = coordStopIndex - 1;
                    const manualNames = manualNamesByLeg.get(leg) ||
                        new Set();
                    const streets = legStreets[leg] || [];
                    streets.forEach(name => {
                        const parts = splitName(name);
                        if (name === lastStreet ||
                            parts.tc === lastStreetTc) return;
                        if (manualNames.has(parts.tc)) return;
                        if (parts.tc === entry.tc) return;
                        result.push({
                            type: classifyStreet(name),
                            tc: parts.tc,
                            en: abbreviateEn(parts.en),
                            lat: null, long: null, stopId: ""
                        });
                        lastStreet = name;
                        lastStreetTc = parts.tc;
                    });
                }
            }
            if (STOP_TYPES.includes(entry.type)) {
                const coord = coordOf(entry);
                result.push({ ...entry, lat: coord.lat, long: coord.long });
            } else {
                result.push({ ...entry });
            }
        });
        if (preservedManual) {
            warnings.push(`已保留 ${preservedManual} 行手動加入的` +
                "街道／隧道／公路於原來位置，未被 OSM 結果取代。");
        }
        result.osmWarnings = warnings;
        result.preservedManualStreets = preservedManual;
        return result;
    }

    return { addStreets, classifyStreet, abbreviateEn };
})();
