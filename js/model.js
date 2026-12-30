/* ======================================================
   model.js — 路線項目數據模型與文字格式互轉
   條目種類：stop 車站 / road 街道 / tunnel 隧道 /
   highway 高速公路 / bbi 轉車站 / hospital 醫院 /
   mtr 港鐵站 / section 收費分段界線 /
   district 夜水晶地區標籤（舊款及其他功能忽略）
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
    kcr: "~",
    district: "§"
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

/* ---------- 座標正規化（全站唯一實作） ----------
   api.js／database.js／osm.js 一律經此函數處理經緯度，
   不得各自 Number() 轉換：缺值、空字串、NaN、0,0 及
   香港範圍以外的座標一律視為缺座標（lat／long 同為 null），
   避免序列化出現 NaN,NaN 或把缺座標站誤置於 0,0。
   範圍略寬於香港陸地及水域邊界，容納離島站點。 */
const HK_LAT_RANGE = [21.9, 22.7];
const HK_LONG_RANGE = [113.7, 114.6];
function normalizeLatLong(lat, long) {
    const toNumber = value => {
        if (typeof value === "number") return value;
        if (typeof value === "string" &&
            /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(value.trim())) {
            return Number(value.trim());
        }
        return NaN;
    };
    const la = toNumber(lat), lo = toNumber(long);
    if (!Number.isFinite(la) || !Number.isFinite(lo) ||
        la < HK_LAT_RANGE[0] || la > HK_LAT_RANGE[1] ||
        lo < HK_LONG_RANGE[0] || lo > HK_LONG_RANGE[1]) {
        return { lat: null, long: null };
    }
    return { lat: la, long: lo };
}
function hasValidLatLong(entry) {
    if (!entry) return false;
    const coord = normalizeLatLong(entry.lat, entry.long);
    return coord.lat !== null;
}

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
        /* 班次描述（專線小巴 description，如正常班次／繁忙
           時間服務）：GTFS 配對判別同起訖多變體用 */
        variantDescription: "",
        variantDescriptionInbound: "",
        layout: "dual",          /* dual | single | circular */
        mapStyle: "classic",     /* 路線圖款式註冊表 id，見 draw.js */
        directionsSwapped: false, /* 頂底互換後去回程與公司 API 方向相反 */
        signColor: "auto",
        signCustomColor: "#000000",
        sectionColors: SECTION_COLORS.slice(),
        specialColor: "#d9d9d9",       /* auto | black | red | green */
        terminusTop: { tc: "", en: "" },
        terminusBottom: { tc: "", en: "" },
        /* 早晚特別班：左欄自己嘅頂／底總站同標籤 */
        terminusTopLeft: { tc: "", en: "" },
        terminusBottomLeft: { tc: "", en: "" },
        /* 去／回程各自起訖總站（搜尋 variant 原文）：特別班次
           去程起點可同回程終點不同（11 去程特別班鑽石山站開、
           回程往慈雲山（中）），夜水晶單向面板必須按方向用，
           不可共用頂／底總站欄。空＝退回頂／底欄。 */
        directionTermini: {
            outbound: { origin: { tc: "", en: "" },
                dest: { tc: "", en: "" } },
            inbound: { origin: { tc: "", en: "" },
                dest: { tc: "", en: "" } }
        },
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
        hideSupplement: false,      /* 舊版總開關，遷移用 */
        hideCommaStreet: false,     /* 隱藏逗號後街道 */
        hideBbiPrefix: false,       /* 隱藏轉車站前綴 */
        hideParenSupplement: false, /* 括號補充（同報站處理） */
        hideNearbyLandmark: false,  /* 隱藏附近地標 MOKO 等 */
        hideTermini: true,
        terminusSplit: false,      /* single 單向分段 | dual 雙向分段 */
        fareText: "",
        interchangeText: "",
        fareNoteText: "",
        effectiveDate: "",
        announceText: "",
        /* 用家自訂報站文字：歡迎詞／結束詞（逐站自訂存喺每站條目 ann） */
        announceCustom: { welcome: {}, arrived: {} },
        /* 夜水晶專屬設定：不影響 1–10 部份，隨草稿／資料庫／分享保存 */
        nightCrystal: {
            direction: "outbound", /* outbound | inbound */
            hereStopKey: "",       /* stopId 或站名；空＝起點 */
            hereIndex: 0,
            districtLabels: "",    /* 舊版自訂標籤，載入時遷移入站序 district 條目 */
            qrUrl: "",
            mainColor: "",         /* 空＝按目的地地區；否則 #rrggbb */
            noteText: "",
            brand: "auto"          /* auto | standard | express | overnight */
        }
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

/* 讀取某方向 variant。
   雙向路線回程未有記錄時不得借用去程識別碼（嶼巴 routeId、
   小巴 routeSeq 等去回程不同，借用會查錯方向）：回傳空值及
   missing 標記，呼叫者應提示重新搜尋。只有單向／循環線
   （或未有回程站序的舊草稿）才可退回另一方向識別碼。 */
function variantForBound(project, bound) {
    const empty = message => ({
        variantId: "", serviceType: "", missing: true, message
    });
    if (!project) return empty("路線資料缺失，請重新搜尋路線。");
    const outbound = {
        variantId: project.variantId || project.outboundVariantId ||
            project.serviceType || project.outboundServiceType || "",
        serviceType: project.serviceType || project.outboundServiceType ||
            project.variantId || project.outboundVariantId || ""
    };
    const inbound = {
        variantId: project.variantIdInbound || project.inboundVariantId ||
            project.serviceTypeInbound || project.inboundServiceType || "",
        serviceType: project.serviceTypeInbound ||
            project.inboundServiceType || project.variantIdInbound ||
            project.inboundVariantId || ""
    };
    const layout = project.layout ||
        ((project.inbound || []).length ? "dual" : "single");
    const canBorrow = layout === "single" || layout === "circular";
    if (bound === "I") {
        if (inbound.variantId || inbound.serviceType)
            return { ...inbound, missing: false, message: "" };
        if (canBorrow && (outbound.variantId || outbound.serviceType))
            return { ...outbound, missing: false, message: "" };
        return empty("回程班次識別缺失，請重新搜尋路線。");
    }
    if (outbound.variantId || outbound.serviceType)
        return { ...outbound, missing: false, message: "" };
    if (layout === "circular" && (inbound.variantId || inbound.serviceType))
        return { ...inbound, missing: false, message: "" };
    return empty("去程班次識別缺失，請重新搜尋路線。");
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
        if (e.type === "district") {
            if (!e.en) line += " | ";
            line += " | " + (/^#[0-9a-f]{6}$/i.test(e.color || "")
                ? e.color.toLowerCase() : "#555555");
            lines.push(line);
            return;
        }
        /* 經緯度欄：不會畫上路線圖，供 OSM 街道查詢用；
           只輸出正規化後有效的香港座標，絕不輸出 NaN,NaN */
        const coord = normalizeLatLong(e.lat, e.long);
        if (coord.lat !== null) {
            if (!e.en) line += " | ";
            line += ` | ${coord.lat.toFixed(6)},${coord.long.toFixed(6)}`;
        }
        lines.push(line);
    });
    if (inSpecial) lines.push("]]");
    return lines.join("\n");
}

/* 解析文字；existing 用來保留座標／站 ID。
   配對規則：類型＋中文名＋同名次序三者相同才視為同一條目，
   即第 n 個同類型同名條目配對舊清單第 n 個同類型同名條目；
   同名街道（road 等）不得取走車站的座標或 stopId，反之亦然。
   stopId 獨立保留：即使文字已有座標、或舊條目缺座標，
   配對成功仍保留 stopId；manual 標記同樣只由配對條目繼承。 */
function parseEntries(text, existing) {
    const poolByKey = new Map();
    (existing || []).forEach(entry => {
        if (!entry || entry.type === "section") return;
        const key = `${entry.type || "stop"}\n${entry.tc || ""}`;
        if (!poolByKey.has(key)) poolByKey.set(key, []);
        poolByKey.get(key).push(entry);
    });
    const seenByKey = new Map();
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
        const entry = { type, tc: parts[0] || "", en: parts[1] || "",
            lat: null, long: null, stopId: "" };
        /* 地區標籤第三欄為顏色；其餘條目第三欄經緯度
           （lat,long）：只作 OSM 查詢，不作站名；經正規化
           驗證，無效或香港範圍外視為缺座標 */
        if (type === "district") {
            entry.color = /^#[0-9a-f]{6}$/i.test(parts[2] || "")
                ? parts[2].toLowerCase() : "#555555";
            entry.manual = true;
        } else if (parts[2]) {
            const m = parts[2].match(/^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/);
            if (m) {
                const coord = normalizeLatLong(m[1], m[2]);
                entry.lat = coord.lat;
                entry.long = coord.long;
            }
        }
        if (specialNote !== null) {
            entry.special = true;
            if (!result.some(e => e.special && e.specialNote !== undefined &&
                result[result.length - 1] && result[result.length - 1].special)) {
                entry.specialNote = specialNote;
            }
        }
        const key = `${type}\n${entry.tc}`;
        const occurrence = seenByKey.get(key) || 0;
        seenByKey.set(key, occurrence + 1);
        const candidates = poolByKey.get(key) || [];
        const old = occurrence < candidates.length
            ? candidates[occurrence] : null;
        if (old) {
            if (entry.lat === null) {
                const coord = normalizeLatLong(old.lat, old.long);
                entry.lat = coord.lat;
                entry.long = coord.long;
            }
            /* stopId 與座標分開保留，不因文字已有座標而丟棄 */
            if (old.stopId != null && old.stopId !== "")
                entry.stopId = String(old.stopId);
            if (old.manual) entry.manual = true;
            if (type === "district" &&
                /^#[0-9a-f]{6}$/i.test(old.color || "") &&
                !/^#[0-9a-f]{6}$/i.test(parts[2] || ""))
                entry.color = old.color.toLowerCase();
            if (["O", "I", "OI"].includes(old.etaDir))
                entry.etaDir = old.etaDir;
            /* 逐站自訂報站朗讀／顯示文字：文字編輯保留 */
            if (old.ann) entry.ann = JSON.parse(JSON.stringify(old.ann));
        }
        result.push(entry);
    });
    return result;
}

/* ---------- 路線牌底色 ---------- */

/* 路線牌底色：龍運系列色優先，其次按走線隧道色，其餘黑底。
   龍運 E 橙底白字、S 橙底深藍字、A 深藍底黃字、R 淺藍底白字、
   NA 黑底黃字、博覽館 X 紫底黃字（Lo 2026-12-30／31 附圖）。
   E／S／A 與城巴同字頭但顏色不同，只在龍運預設時自動套用；
   NA、R33／R42 及博覽館 X 線編號本身已可識別，手動輸入亦套用。
   九巴特快 X6C／X42C／X42P／X89D 不屬龍運博覽館 X 線，不套紫底。 */
function resolveSignColor(project) {
    if (project.signColor && project.signColor !== "auto") {
        return project.signColor;
    }
    const routeNo = (project.routeNo || "").trim().toUpperCase();
    /* P960／P968 香檳金底，優先於隧道色 */
    if (/^P(960|968)$/.test(routeNo)) return "premium";
    if (/^NA\d/.test(routeNo)) return "lwbNA";
    if (/^R(33|42)$/.test(routeNo)) return "lwbR";
    if (/^X(1|33|34|36|40|41|43|47|48)$/.test(routeNo)) return "lwbX";
    if (project.companyPreset === "lwb") {
        if (/^R\d/.test(routeNo)) return "lwbR";
        if (/^X\d/.test(routeNo)) return "lwbX";
        if (/^E\d/.test(routeNo)) return "lwbE";
        if (/^S\d/.test(routeNo)) return "lwbS";
        if (/^A\d/.test(routeNo)) return "lwbA";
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
    const coord = normalizeLatLong(stop.lat, stop.long);
    return {
        type,
        tc: stop.tc || "",
        en: stop.en || "",
        lat: coord.lat,
        long: coord.long,
        stopId: stop.id != null ? String(stop.id) : "",
        /* 城巴循環線合併後每站原本方向（O／I／OI），ETA 用 */
        etaDir: ["O", "I", "OI"].includes(stop.etaDir) ? stop.etaDir : ""
    };
}

/* 城巴循環線合併：open data 將全程拆去程／回程兩段。
   三種拆法：尾段同頭段同序重疊（22S）、去回程首尾相接
   （702 類 exact-reverse）、共同段對齊但拆分點唔重疊
   （85／797，尾段係非循環變體分支，要剔走）。
   搵最長共同連續段（回程段要近頭段）對齊合併；
   每站標 etaDir：去程段 O、共同段 OI（兩邊 ETA 合併
   去重）、回程段 I，供 ETA 按原本方向查詢。 */
function mergeCircularStops(outStops, inStops) {
    const out = (outStops || []).slice();
    const inn = (inStops || []).slice();
    const tag = (s, d) => ({ ...s, etaDir: d });
    if (!inn.length) return out.map(s => tag(s, "O"));
    if (!out.length) return inn.map(s => tag(s, "I"));
    let best = null;
    for (let a = 0; a < out.length; a++) {
        for (let b = 0; b <= Math.min(3, inn.length - 1); b++) {
            if (!out[a].id || out[a].id !== inn[b].id) continue;
            let l = 0;
            while (a + l < out.length && b + l < inn.length &&
                   out[a + l].id && out[a + l].id === inn[b + l].id) l++;
            if (l < 2) continue;
            const score = l * 10 - b * 2 - (out.length - (a + l));
            if (!best || score > best.score) best = { a, b, l, score };
        }
    }
    let full;
    if (best) {
        full = out.slice(0, best.a).map(s => tag(s, "O"))
            .concat(out.slice(best.a, best.a + best.l)
                .map(s => tag(s, "OI")))
            .concat(inn.slice(best.b + best.l).map(s => tag(s, "I")));
    } else {
        const dup = inn[0].id && inn[0].id === out[out.length - 1].id;
        full = out.map((s, i) => tag(s,
                i === out.length - 1 && dup ? "OI" : "O"))
            .concat(inn.slice(dup ? 1 : 0).map(s => tag(s, "I")));
    }
    return full.filter((s, i) =>
        i === 0 || !s.id || s.id !== full[i - 1].id);
}

/* 循環線：按循環點站名切開站序做去程／回程兩欄 */
function splitCircular(stops, loopStopName) {
    const entries = stops.map(stopToEntry);
    let idx = -1;
    let loopSource = "midpoint";
    loopStopName = String(loopStopName || "")
        .replace(/[（(]循環線[）)]/g, "").trim();
    if (loopStopName) {
        const norm = s => String(s || "").replace(/[\s（）()・·\-－—]/g, "");
        /* 循環點以目的地最後一段為準（啟德醫院／郵輪碼頭
           揀郵輪碼頭），括號地名亦作 token（又一城）；
           先配站名主體（逗號前），避免街道後綴誤配
           （賽西湖大廈，寶馬山道唔係寶馬山循環點） */
        const loopTokens = loopStopName.split(/[／/]/).reverse()
            .flatMap(part => [part, ...[...part.matchAll(/[（(]([^）)]+)[）)]/g)]
                .map(m => m[1])])
            .map(norm).filter(t => t.length >= 2);
        const base = e => norm(String(e.tc || "").split(/[,，]/)[0]);
        /* 候選評分：站名主體全等最高；地區名喺補充資料
           而主體係車站者次之（27 旺角→太子站，旺角花墟，
           唔揀下一站旺角道）；街道後綴最低 */
        const score = (e, t) => {
            const b = base(e), full = norm(e.tc);
            if (!b) return 0;
            if (b === t) return 100;
            if (b === t + "站") return 95;
            if (full.includes(t) && b.endsWith("站") &&
                !b.includes(t)) return 85;
            if (b.includes(t) || t.includes(b)) return 70;
            if (full.includes(t)) return 60;
            return 0;
        };
        for (const t of loopTokens) {
            let bestScore = 0;
            entries.forEach((e, i) => {
                if (i <= 0 || i >= entries.length - 1) return;
                const sc = score(e, t);
                if (sc > bestScore) { bestScore = sc; idx = i; }
            });
            if (idx >= 0) break;
        }
        if (idx >= 0) loopSource = "destination";
    }
    /* 城巴偽去回程交界：合併共同段（etaDir OI）中點
       約九成係循環點附近，目的地配唔到站名先用 */
    if (idx < 0) {
        const oi = entries.map((e, i) => e.etaDir === "OI" ? i : -1)
            .filter(i => i > 0 && i < entries.length - 1);
        if (oi.length) {
            idx = oi[Math.floor(oi.length / 2)];
            loopSource = "junction";
        }
    }
    /* 地區名配唔到站（九巴 10 大角咀）：用距起點最遠
       一帶第一站做折返點（富榮花園；27 旺角配到太子站
       屬目的地配對，5M 九龍灣站直配） */
    if (idx < 0 && entries.length > 2 &&
        entries[0].lat != null && entries[0].long != null) {
        const o = entries[0];
        const dist = e => e.lat == null || e.long == null ? -1
            : Math.hypot((e.lat - o.lat) * 111,
                         (e.long - o.long) * 104);
        let max = 0;
        entries.forEach((e, i) => {
            if (i > 0 && i < entries.length - 1)
                max = Math.max(max, dist(e));
        });
        if (max > 0) {
            idx = entries.findIndex((e, i) =>
                i > 0 && i < entries.length - 1 &&
                dist(e) >= max * 0.98);
            if (idx >= 0) loopSource = "farthest";
        }
    }
    if (idx < 0) idx = Math.floor(entries.length / 2);
    const outbound = entries.slice(0, idx + 1);
    let inbound = entries.slice(idx);
    /* 尾站通常重複總站，剔除 */
    if (inbound.length > 1) {
        const tail = inbound[inbound.length - 1], head = entries[0];
        const sameId = tail.stopId && head.stopId &&
            String(tail.stopId) === String(head.stopId);
        /* 首尾同名不同 id（嶼巴／港鐵巴士／小巴常見）：
           名稱相同加座標相近亦係同一總站，尾站要剔除，
           否則夜水晶頂部重複開出站。 */
        const sameNameNear = tail.tc && tail.tc === head.tc &&
            (tail.lat == null || head.lat == null ||
             Math.hypot((tail.lat - head.lat) * 111000,
                 (tail.long - head.long) * 102000) <= 400);
        if (sameId || sameNameNear) inbound = inbound.slice(0, -1);
    }
    return { outbound, inbound, loopIndex: idx, loopSource };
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
        "HSBC", "ATM", "TVB", "RTHK", "HKU", "CUHK", "HKUST", "LRT", "DB", "LR", "HZMB"]);
    return (en || "").toLowerCase().replace(/'s\b/g, "\u0001")
        .replace(/[a-z]+/g, word => {
        const upper = word.toUpperCase();
        if (keep.has(upper)) return upper;
        return word.charAt(0).toUpperCase() + word.slice(1);
    }).replace(/\u0001/g, "'s");
}
