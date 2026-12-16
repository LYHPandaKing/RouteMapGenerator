/* ======================================================
   model.js — 路線項目數據模型與文字格式互轉
   條目種類：stop 車站 / road 街道 / tunnel 隧道 /
   highway 高速公路 / bbi 轉車站 / hospital 醫院 /
   mtr 港鐵站 / section 收費分段界線
====================================================== */

const PAGE = { width: 954, height: 1320 };

const ENTRY_PREFIX = {
    road: "@",
    tunnel: "^",
    highway: "#",
    bbi: "&",
    hospital: "+",
    hotel: "%",
    mtr: "=",
    kcr: "~"
};

const PREFIX_ENTRY = {};
Object.keys(ENTRY_PREFIX).forEach(k => { PREFIX_ENTRY[ENTRY_PREFIX[k]] = k; });

/* 分段底色色序（由 41 張官方舊圖提取常用色：綠→黃→藍→橙粉→紫） */
const SECTION_COLORS = [
    "#c6e2a4", /* 淺綠 */
    "#f6ec9d", /* 黃 */
    "#c3d9f2", /* 淺藍 */
    "#f5d3ba", /* 淺橙粉 */
    "#d5c6e3", /* 紫 */
    "#d3e3a1", /* 黃綠 */
    "#eec2b2"  /* 粉紅 */
];
const SECTION_COLOR_NAMES = ["淺綠", "黃", "淺藍", "淺橙粉", "紫", "黃綠", "粉紅"];

function hexToCmyk(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return { c: 0, m: 0, y: 0, k: 0 };
    const n = parseInt(m[1], 16);
    const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const k = 1 - Math.max(r, g, b);
    if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 };
    return {
        c: Math.round((1 - r - k) / (1 - k) * 100),
        m: Math.round((1 - g - k) / (1 - k) * 100),
        y: Math.round((1 - b - k) / (1 - k) * 100),
        k: Math.round(k * 100)
    };
}

function cmykToHex(c, m, y, k) {
    const f = v => Math.max(0, Math.min(100, Number(v) || 0)) / 100;
    const r = Math.round(255 * (1 - f(c)) * (1 - f(k)));
    const g = Math.round(255 * (1 - f(m)) * (1 - f(k)));
    const b = Math.round(255 * (1 - f(y)) * (1 - f(k)));
    return "#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join("");
}

function defaultProject() {
    return {
        routeNo: "",
        company: "KMB",
        /* 搜尋所選 variant 識別碼（供動態顯示屏查實時到站）：
           variantId／serviceType 為去程，Inbound 後綴欄為回程，
           outbound／inbound 前綴欄為 eta.js 約定別名（同值）。
           嶼巴為 routeId、小巴為「routeId-方向序號」、
           九巴為 service_type、城巴為 "1"、港鐵巴士為 REFERENCE_ID、
           愉景灣為 long。兩欄同值：variantId 為通用識別碼，
           serviceType 保留九巴 service_type 語義。未搜尋時為空字串。 */
        variantId: "",
        serviceType: "",
        variantIdInbound: "",
        serviceTypeInbound: "",
        /* eta.js／動態顯示屏約定別名（同值，見 js/eta.js variantOf） */
        outboundVariantId: "",
        outboundServiceType: "",
        inboundVariantId: "",
        inboundServiceType: "",
        layout: "dual",          /* dual | single | circular */
        signColor: "auto",
        signCustomColor: "#000000",
        sectionColors: SECTION_COLORS.slice(),
        specialColor: "#d9d9d9",       /* auto | black | red | green */
        terminusTop: { tc: "", en: "" },
        terminusBottom: { tc: "", en: "" },
        /* 早晚特別班：左欄自己嘅頂／底總站同標籤 */
        terminusTopLeft: { tc: "", en: "" },
        terminusBottomLeft: { tc: "", en: "" },
        specialLabelTop: "早上特別班（Morning）",
        specialLabelBottom: "下午特別班（Evening）",
        leftSign: "",
        welcomeTc: "歡迎乘搭九龍巴士",
        welcomeEn: "Welcome aboard",
        companyPreset: "kmb",
        hotlineTc: "乘客諮詢熱線",
        hotlineEn: "Passenger Enquiry Hotline",
        hotlineNumber: "2745 4466",
        websiteText: "www.kmb.hk",
        logoBlank: false,
        outbound: [],            /* 條目陣列（行車次序） */
        inbound: [],
        timetableText: "",
        fareMode: "single",
        showFreq: true,
        timetableMode: "auto",
        hideSupplement: false,
        hideTermini: true,
        terminusSplit: false,      /* single 單向分段 | dual 雙向分段 */
        fareText: "",
        interchangeText: "",
        fareNoteText: "",
        effectiveDate: ""
    };
}

function cloneProject(p) {
    return JSON.parse(JSON.stringify(p));
}

/* 將搜尋所選 variant 寫入 project（bound "O" 去程／"I" 回程）。
   循環線去程即全程，回程欄同步同一識別碼。 */
function applyVariantToProject(project, bound, serviceType) {
    if (!project || serviceType == null || serviceType === "")
        return project;
    const id = String(serviceType);
    if (bound === "I") {
        project.variantIdInbound = id;
        project.serviceTypeInbound = id;
        project.inboundVariantId = id;
        project.inboundServiceType = id;
    } else {
        project.variantId = id;
        project.serviceType = id;
        project.outboundVariantId = id;
        project.outboundServiceType = id;
        if (project.layout === "circular") {
            project.variantIdInbound = id;
            project.serviceTypeInbound = id;
            project.inboundVariantId = id;
            project.inboundServiceType = id;
        }
    }
    return project;
}

/* 讀取某方向 variant；回程未有記錄時退回去程（單向／循環線／舊草稿）。 */
function variantForBound(project, bound) {
    if (!project) return { variantId: "", serviceType: "" };
    if (bound === "I" && (project.variantIdInbound ||
        project.serviceTypeInbound || project.inboundVariantId ||
        project.inboundServiceType)) {
        return {
            variantId: project.variantIdInbound || project.inboundVariantId ||
                project.serviceTypeInbound || project.inboundServiceType || "",
            serviceType: project.serviceTypeInbound ||
                project.inboundServiceType || project.variantIdInbound ||
                project.inboundVariantId || ""
        };
    }
    return {
        variantId: project.variantId || project.outboundVariantId ||
            project.serviceType || project.outboundServiceType || "",
        serviceType: project.serviceType || project.outboundServiceType ||
            project.variantId || project.outboundVariantId || ""
    };
}

/* ---------- 條目 <-> 文字 ---------- */

function serializeEntries(entries) {
    const lines = [];
    let inSpecial = false;
    (entries || []).forEach(e => {
        if (e.special && !inSpecial) {
            lines.push("[[" + (e.specialNote || ""));
            inSpecial = true;
        } else if (!e.special && inSpecial) {
            lines.push("]]");
            inSpecial = false;
        }
        if (e.type === "section") { lines.push("---"); return; }
        const prefix = ENTRY_PREFIX[e.type] || "";
        let line = prefix + (e.tc || "") + (e.en ? " | " + e.en : "");
        /* 經緯度欄：唔會畫上路線圖，畀 OSM 街道查詢用 */
        if (e.lat != null && e.long != null) {
            if (!e.en) line += " | ";
            line += ` | ${Number(e.lat).toFixed(6)},${Number(e.long).toFixed(6)}`;
        }
        lines.push(line);
    });
    if (inSpecial) lines.push("]]");
    return lines.join("\n");
}

/* 解析文字；existing 用來保留座標／站 ID（按中文名配對） */
function parseEntries(text, existing) {
    const pool = (existing || []).slice();
    const result = [];
    let specialNote = null;
    String(text || "").split("\n").forEach(raw => {
        const line = raw.trim();
        if (!line) return;
        if (line.startsWith("[[")) {
            specialNote = line.slice(2).trim();
            return;
        }
        if (line.startsWith("]]")) {
            specialNote = null;
            return;
        }
        if (/^-{3,}$/.test(line)) {
            result.push({ type: "section", tc: "", en: "" });
            return;
        }
        let type = "stop";
        let body = line;
        if (PREFIX_ENTRY[line[0]]) {
            type = PREFIX_ENTRY[line[0]];
            body = line.slice(1).trim();
        }
        const parts = body.split("|").map(s => s.trim());
        const entry = { type, tc: parts[0] || "", en: parts[1] || "" };
        /* 第三欄經緯度（lat,long）：只作 OSM 查詢，唔當站名 */
        if (parts[2]) {
            const m = parts[2].match(/^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/);
            if (m) { entry.lat = Number(m[1]); entry.long = Number(m[2]); }
        }
        if (specialNote !== null) {
            entry.special = true;
            if (!result.some(e => e.special && e.specialNote !== undefined &&
                result[result.length - 1] && result[result.length - 1].special)) {
                entry.specialNote = specialNote;
            }
        }
        const idx = pool.findIndex(e => e.tc === entry.tc &&
            (e.lat != null || e.manual));
        if (idx >= 0 && pool[idx].manual) entry.manual = true;
        if (idx >= 0) {
            const old = pool.splice(idx, 1)[0];
            if (entry.lat == null) { entry.lat = old.lat; entry.long = old.long; }
            if (old.stopId) entry.stopId = old.stopId;
        }
        result.push(entry);
    });
    return result;
}

/* ---------- 路線牌底色 ---------- */

/* 按走線：西區海底隧道綠底；紅磡／東區海底隧道紅底；其餘黑底 */
function resolveSignColor(project) {
    if (project.signColor && project.signColor !== "auto") {
        return project.signColor;
    }
    /* 按走線分析：西隧綠底，紅隧／東隧紅底，其餘黑底 */
    const all = (project.outbound || []).concat(project.inbound || []);
    const names = all.map(e => e.tc || "").join(" ");
    if (names.includes("西區海底隧道")) return "green";
    if (names.includes("紅磡海底隧道") ||
        names.includes("東區海底隧道") ||
        names.includes("海底隧道")) return "red";
    return "black";
}

/* ---------- 由 API 站點建立條目 ---------- */

/* 港鐵重鐵車站（港鐵開放數據 mtr_lines_and_stations.csv，98 站） */
const MTR_STATIONS = ["上水","上環","中環","九龍","九龍塘","九龍灣","佐敦","何文田","元朗","兆康","利東","北角","南昌","博覽館","啟德","土瓜灣","坑口","堅尼地城","大圍","大埔墟","大學","大水坑","大窩口","天后","天水圍","太古","太和","太子","奧運","宋皇臺","寶琳","將軍澳","尖東","尖沙咀","屯門","康城","彩虹","恆安","旺角","旺角東","會展","朗屏","杏花邨","東涌","柯士甸","柴灣","樂富","機場","欣澳","沙田","沙田圍","油塘","油麻地","海怡半島","海洋公園","深水埗","灣仔","火炭","炮台山","烏溪沙","牛頭角","石硤尾","石門","第一城","筲箕灣","粉嶺","紅磡","羅湖","美孚","茘景","茘枝角","荃灣","荃灣西","落馬洲","葵興","葵芳","藍田","西灣河","西營盤","觀塘","調景嶺","車公廟","迪士尼","金鐘","銅鑼灣","錦上路","鑽石山","長沙灣","青衣","顯徑","香港","香港大學","馬鞍山","鰂魚涌","黃埔","黃大仙","黃竹坑"];
function isMtrStationName(tc) {
    const name = (tc || "").replace(/西九龍站/g, "");
    if (/港鐵|地鐵/.test(name)) return true;
    return MTR_STATIONS.some(st => name.includes(st + "站"));
}

function stopToEntry(stop) {
    let type = "stop";
    if (/轉車站|轉乘站/.test(stop.tc || "")) type = "bbi";
    else if ((stop.tc || "").includes("醫院")) type = "hospital";
    else if ((stop.tc || "").includes("酒店")) type = "hotel";
    else if (isMtrStationName(stop.tc)) type = "mtr";
    return {
        type,
        tc: stop.tc || "",
        en: stop.en || "",
        lat: stop.lat != null ? Number(stop.lat) : null,
        long: stop.long != null ? Number(stop.long) : null,
        stopId: stop.id || ""
    };
}

/* 循環線：按循環點站名切開站序做去程／回程兩欄 */
function splitCircular(stops, loopStopName) {
    const entries = stops.map(stopToEntry);
    let idx = -1;
    if (loopStopName) {
        idx = entries.findIndex((e, i) =>
            i > 0 && i < entries.length - 1 &&
            (e.tc.includes(loopStopName) || loopStopName.includes(e.tc)));
    }
    if (idx < 0) idx = Math.floor(entries.length / 2);
    const outbound = entries.slice(0, idx + 1);
    let inbound = entries.slice(idx);
    /* 尾站通常重複總站，剔除 */
    if (inbound.length > 1 &&
        inbound[inbound.length - 1].stopId &&
        inbound[inbound.length - 1].stopId === entries[0].stopId) {
        inbound = inbound.slice(0, -1);
    }
    return { outbound, inbound, loopIndex: idx };
}

/* ---------- 時間表文字解析 ---------- */
/* 格式：
   [星期一至星期五 Mondays to Fridays]
   06:05 - 12:20 | 25-30 || 05:40 - 10:00 | 20-25
   !星期日及公眾假期暫停服務 No service on Sun / PH
   *備註小字
*/
function parseTimetable(text) {
    const sections = [];
    let current = null;
    String(text || "").split("\n").forEach(raw => {
        const line = raw.trim();
        if (!line) return;
        if (line.startsWith("[") && line.endsWith("]")) {
            current = { title: line.slice(1, -1).trim(), rows: [] };
            sections.push(current);
            return;
        }
        if (!current) {
            current = { title: "", rows: [] };
            sections.push(current);
        }
        if (line.startsWith("!")) {
            current.rows.push({ kind: "notice", text: line.slice(1).trim() });
        } else if (line.startsWith("*")) {
            current.rows.push({ kind: "remark", text: line.slice(1).trim() });
        } else {
            const halves = line.split("||").map(s => s.trim());
            const parseHalf = h => {
                if (!h) return null;
                const p = h.split("|").map(s => s.trim());
                return { time: p[0] || "", freq: p[1] || "" };
            };
            current.rows.push({
                kind: "row",
                left: parseHalf(halves[0]),
                right: parseHalf(halves[1])
            });
        }
    });
    return sections;
}

function timetableTitleColor(title) {
    /* 每日／星期一至六用黑色（即使寫明公眾假期除外） */
    if (/每日|Daily|星期一至六|星期一至星期六|Mondays to Saturdays/i.test(title))
        return "#000000";
    if (/星期日|假期|Sunday|Holiday/i.test(title)) return "#d40000";
    if (/星期六|Saturday/i.test(title)) return "#141c4d";
    return "#000000";
}

/* ---------- 收費表文字解析 ---------- */
/* 每行：說明中文 | English | $金額 */
function parseFares(text) {
    return String(text || "").split("\n")
        .map(l => l.trim())
        .filter(Boolean)
        .map(line => {
            const p = line.split("|").map(s => s.trim());
            return { tc: p[0] || "", en: p[1] || "", amount: p[2] || "" };
        });
}

/* 英文站名正常大小寫（API 回全大階）；總站橫額維持全大階 */
function titleCaseEn(en) {
    const keep = new Set(["BBI", "MTR", "KMB", "HK", "NT", "UK", "PH",
        "HSBC", "ATM", "TVB", "RTHK", "HKU", "CUHK", "HKUST", "LRT"]);
    return (en || "").toLowerCase().replace(/'s\b/g, "\u0001")
        .replace(/[a-z]+/g, word => {
        const upper = word.toUpperCase();
        if (keep.has(upper)) return upper;
        return word.charAt(0).toUpperCase() + word.slice(1);
    }).replace(/\u0001/g, "'s");
}
