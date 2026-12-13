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

    /* entries: 現有條目陣列；回傳插入街道後的新陣列 */
    async function addStreets(entries) {
        const stops = entries.filter(e =>
            ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"].includes(e.type) &&
            e.lat != null && e.long != null);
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

        /* 重組條目：保留原有非街道條目，在站與站之間插入街道 */
        const result = [];
        let stopIndex = -1;
        let lastStreet = "";
        entries.forEach(entry => {
            if (["road", "tunnel", "highway"].includes(entry.type)) {
                return; /* 舊街道行由新結果取代 */
            }
            const isStop = ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"].includes(entry.type) &&
                entry.lat != null && entry.long != null;
            if (isStop) {
                stopIndex++;
                if (stopIndex > 0) {
                    const streets = legStreets[stopIndex - 1] || [];
                    streets.forEach(name => {
                        if (name === lastStreet) return;
                        const parts = splitName(name);
                        if (parts.tc === entry.tc) return;
                        result.push({
                            type: classifyStreet(name),
                            tc: parts.tc,
                            en: abbreviateEn(parts.en)
                        });
                        lastStreet = name;
                    });
                }
            }
            result.push(entry);
        });
        return result;
    }

    return { addStreets, classifyStreet, abbreviateEn };
})();
