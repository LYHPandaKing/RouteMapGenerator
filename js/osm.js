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
            ["stop", "bbi", "hospital", "hotel", "mtr"].includes(e.type) &&
            e.lat != null && e.long != null);
        if (stops.length < 2) {
            throw new Error("站點缺少座標，請先由搜尋載入路線再試。");
        }
        const coords = stops.map(s => `${s.long},${s.lat}`).join(";");
        const url = "https://router.project-osrm.org/route/v1/driving/" +
            coords + "?steps=true&overview=false";
        const response = await fetch(url);
        if (!response.ok) throw new Error(`OSM 路由服務回應錯誤 (${response.status})`);
        const data = await response.json();
        if (!data.routes || !data.routes[0]) {
            throw new Error("OSM 路由服務找不到行車路徑。");
        }
        const legs = data.routes[0].legs || [];

        /* 每段（站 i 至站 i+1）途經街道名次序 */
        const legStreets = legs.map(leg => {
            const names = [];
            (leg.steps || []).forEach(step => {
                const name = (step.name || "").trim();
                if (!name || names[names.length - 1] === name) return;
                /* 略過太短嘅路段同交匯處碎名，避免街道行過密；
                   隧道／公路條目保留 */
                const type = classifyStreet(name);
                if (type === "road" && step.distance != null && step.distance < 140) return;
                if (type === "road" && name.includes("交匯處")) return;
                names.push(name);
            });
            return names;
        });

        /* 重組條目：保留原有非街道條目，在站與站之間插入街道 */
        const result = [];
        let stopIndex = -1;
        let lastStreet = "";
        entries.forEach(entry => {
            if (["road", "tunnel", "highway"].includes(entry.type)) {
                return; /* 舊街道行由新結果取代 */
            }
            const isStop = ["stop", "bbi", "hospital", "hotel", "mtr"].includes(entry.type) &&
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
