/* ======================================================
   database.js — 多路線資料庫（export／import 檔案）
   GitHub Pages 不能儲存資料，資料庫以 JSON 檔案形式
   保存及傳遞；import 後可繼續新增路線再 export 累積。
====================================================== */

/* ======================================================
   匯入／分享連結／草稿共用清洗（app.js 載入次序在此檔之後，
   直接使用以下兩個函數）：
   - 只保留已知欄位（__proto__ 等額外鍵一律丟棄）
   - 每個欄位驗證型別及值域，錯誤型別以預設值取代
     （例如 terminusTop: null 變回 { tc: "", en: "" }，
       sectionColors 內非 #rrggbb 的值變回官方色）
   - requireRouteNo 時 routeNo 不是非空字串回傳 null，
     呼叫者應整批拒絕／清除，不得部分套用
====================================================== */

function sanitizeHexColor(value, fallback) {
    if (typeof value !== "string") return fallback;
    const m = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(value.trim());
    if (!m) return fallback;
    let hex = m[1].toLowerCase();
    if (hex.length === 3) hex = hex.split("").map(c => c + c).join("");
    return "#" + hex;
}

function sanitizeProjectData(input, options) {
    const requireRouteNo = !!(options && options.requireRouteNo);
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return null;
    }
    const base = defaultProject();
    const cleanString = (value, fallback, maxLength, multiline) => {
        if (typeof value !== "string") return fallback;
        let text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
        if (!multiline) text = text.replace(/[\r\n]+/g, " ").trim();
        return text.slice(0, maxLength);
    };
    const cleanBool = (value, fallback) =>
        typeof value === "boolean" ? value : fallback;
    const cleanEnum = (value, allowed, fallback) =>
        allowed.includes(value) ? value : fallback;
    const cleanTerminus = (value, fallback) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            return { tc: fallback.tc, en: fallback.en };
        }
        return {
            tc: cleanString(value.tc, fallback.tc, 200),
            en: cleanString(value.en, fallback.en, 300)
        };
    };
    /* 識別碼：字串或有限數字轉字串，其餘清空 */
    const cleanId = value => typeof value === "string"
        ? cleanString(value, "", 128)
        : typeof value === "number" && Number.isFinite(value)
            ? String(value) : "";
    const entryTypes = ["stop", "road", "tunnel", "highway", "bbi",
        "hospital", "hotel", "mtr", "kcr", "section"];
    const cleanEntries = value => {
        if (!Array.isArray(value)) return [];
        const entries = [];
        for (const entry of value.slice(0, 1000)) {
            if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
                continue;
            }
            const lat = typeof entry.lat === "number" &&
                Number.isFinite(entry.lat) && Math.abs(entry.lat) <= 90
                ? entry.lat : null;
            const long = typeof entry.long === "number" &&
                Number.isFinite(entry.long) && Math.abs(entry.long) <= 180
                ? entry.long : null;
            const clean = {
                type: cleanEnum(entry.type, entryTypes, "stop"),
                tc: cleanString(entry.tc, "", 300),
                en: cleanString(entry.en, "", 500),
                lat: lat !== null && long !== null ? lat : null,
                long: lat !== null && long !== null ? long : null,
                stopId: cleanId(entry.stopId)
            };
            if (entry.manual === true) clean.manual = true;
            if (entry.special === true) {
                clean.special = true;
                if (typeof entry.specialNote === "string") {
                    clean.specialNote = cleanString(entry.specialNote, "", 500);
                }
            }
            entries.push(clean);
        }
        return entries;
    };
    const cleanSectionColors = value => {
        if (!Array.isArray(value) || !value.length) {
            return SECTION_COLORS.slice();
        }
        return value.slice(0, 32).map((color, i) =>
            sanitizeHexColor(color, SECTION_COLORS[i % SECTION_COLORS.length]));
    };

    const routeNo = cleanString(input.routeNo, "", 32)
        .replace(/[/\\<>]/g, "").toUpperCase();
    if (requireRouteNo && !routeNo) return null;

    return {
        routeNo,
        company: cleanEnum(input.company,
            ["KMB", "CTB", "NLB", "GMB", "MTR", "DB"], base.company),
        variantId: cleanId(input.variantId),
        serviceType: cleanId(input.serviceType),
        variantIdInbound: cleanId(input.variantIdInbound),
        serviceTypeInbound: cleanId(input.serviceTypeInbound),
        outboundVariantId: cleanId(input.outboundVariantId),
        outboundServiceType: cleanId(input.outboundServiceType),
        inboundVariantId: cleanId(input.inboundVariantId),
        inboundServiceType: cleanId(input.inboundServiceType),
        layout: cleanEnum(input.layout,
            ["dual", "single", "circular", "special"], base.layout),
        signColor: cleanEnum(input.signColor,
            ["auto", "black", "red", "green", "custom"], base.signColor),
        signCustomColor: sanitizeHexColor(input.signCustomColor,
            base.signCustomColor),
        sectionColors: cleanSectionColors(input.sectionColors),
        specialColor: sanitizeHexColor(input.specialColor, base.specialColor),
        terminusTop: cleanTerminus(input.terminusTop, base.terminusTop),
        terminusBottom: cleanTerminus(input.terminusBottom, base.terminusBottom),
        terminusTopLeft: cleanTerminus(input.terminusTopLeft, base.terminusTopLeft),
        terminusBottomLeft: cleanTerminus(input.terminusBottomLeft,
            base.terminusBottomLeft),
        specialLabelTop: cleanString(input.specialLabelTop,
            base.specialLabelTop, 200),
        specialLabelBottom: cleanString(input.specialLabelBottom,
            base.specialLabelBottom, 200),
        leftSign: cleanString(input.leftSign, base.leftSign, 2000, true),
        welcomeTc: cleanString(input.welcomeTc, base.welcomeTc, 200),
        welcomeEn: cleanString(input.welcomeEn, base.welcomeEn, 300),
        companyPreset: cleanEnum(input.companyPreset,
            ["kmb", "lwb", "ctb", "nwfb", "nlb", "mtr", "kcr", "blank"],
            base.companyPreset),
        hotlineTc: cleanString(input.hotlineTc, base.hotlineTc, 200),
        hotlineEn: cleanString(input.hotlineEn, base.hotlineEn, 300),
        hotlineNumber: cleanString(input.hotlineNumber, base.hotlineNumber, 100),
        websiteText: cleanString(input.websiteText, base.websiteText, 500),
        logoBlank: cleanBool(input.logoBlank, base.logoBlank),
        outbound: cleanEntries(input.outbound),
        inbound: cleanEntries(input.inbound),
        timetableText: cleanString(input.timetableText, base.timetableText,
            50000, true),
        fareMode: cleanEnum(input.fareMode, ["single", "dual"], base.fareMode),
        showFreq: cleanBool(input.showFreq, base.showFreq),
        timetableMode: cleanEnum(input.timetableMode, ["auto", "trips"],
            base.timetableMode),
        hideSupplement: cleanBool(input.hideSupplement, base.hideSupplement),
        hideTermini: cleanBool(input.hideTermini, base.hideTermini),
        terminusSplit: cleanBool(input.terminusSplit, base.terminusSplit),
        fareText: cleanString(input.fareText, base.fareText, 20000, true),
        interchangeText: cleanString(input.interchangeText,
            base.interchangeText, 20000, true),
        fareNoteText: cleanString(input.fareNoteText, base.fareNoteText,
            20000, true),
        effectiveDate: cleanString(input.effectiveDate, base.effectiveDate, 100)
    };
}

const RouteDatabase = (() => {

    const STORAGE_KEY = "kmb-route-map-db-v1";
    const FORMAT = "kmb-route-map-db";
    const VERSION = 1;

    let routes = loadLocal();

    function loadLocal() {
        let raw = null;
        try {
            raw = localStorage.getItem(STORAGE_KEY);
        } catch (err) {
            return [];
        }
        if (!raw) return [];
        try {
            const data = JSON.parse(raw);
            if (!data || typeof data !== "object" || Array.isArray(data) ||
                !Array.isArray(data.routes)) {
                throw new Error("invalid database");
            }
            /* 舊資料或被污染的資料逐條清洗；無效路線丟棄，
               不讓畸形欄位（例如 terminusTop: null）令頁面每次載入都出錯 */
            return data.routes
                .map(route => sanitizeProjectData(route,
                    { requireRouteNo: true }))
                .filter(Boolean);
        } catch (err) {
            /* 整份資料已損壞：清除，避免每次開啟都重複失敗 */
            try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
            return [];
        }
    }

    /* 回傳是否真的寫入成功；配額滿／私隱模式被封鎖時回傳 false，
       呼叫者必須向用戶提示，不得報告儲存成功 */
    function saveLocal() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                format: FORMAT, version: VERSION, routes
            }));
            return true;
        } catch (err) {
            return false;
        }
    }

    function keyOf(project) {
        return `${(project.routeNo || "").toUpperCase()}|${project.layout}`;
    }

    function list() {
        return routes.slice();
    }

    function upsertMemory(copy) {
        const idx = routes.findIndex(r => keyOf(r) === keyOf(copy));
        if (idx >= 0) routes[idx] = copy;
        else routes.push(copy);
        routes.sort((a, b) =>
            String(a.routeNo).localeCompare(String(b.routeNo), "en", { numeric: true }));
        return idx >= 0 ? "updated" : "added";
    }

    /* 加入或更新一條路線（同路線號＋模式視為同一條）。
       先清洗才入庫；saved=false 代表只保留在目前頁面，
       重新載入後會消失，呼叫者必須警告用戶先匯出。 */
    function upsert(project) {
        const copy = sanitizeProjectData(project, { requireRouteNo: true });
        if (!copy) throw new Error("路線資料不正確，未有加入資料庫。");
        const action = upsertMemory(copy);
        return { action, saved: saveLocal() };
    }

    function remove(index) {
        if (!Number.isInteger(index) || index < 0 || index >= routes.length) {
            return { removed: false, saved: true };
        }
        routes.splice(index, 1);
        return { removed: true, saved: saveLocal() };
    }

    /* 匯出時間本地顯示（按讀取者裝置時區），方便分辨資料庫版本 */
    function formatLocalTime(date) {
        try {
            return new Intl.DateTimeFormat("zh-HK", {
                year: "numeric", month: "2-digit", day: "2-digit",
                hour: "2-digit", minute: "2-digit", second: "2-digit",
                hour12: false, timeZoneName: "short"
            }).format(date);
        } catch (err) {
            return date.toLocaleString("zh-HK", { hour12: false });
        }
    }

    function exportFile() {
        const now = new Date();
        const exportedAt = now.toISOString();
        const exportedAtLocal = formatLocalTime(now);
        const cleanRoutes = routes
            .map(route => sanitizeProjectData(route, { requireRouteNo: true }))
            .filter(Boolean);
        const payload = {
            format: FORMAT,
            version: VERSION,
            exportedAt,
            exportedAtLocal,
            routeCount: cleanRoutes.length,
            routes: cleanRoutes
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)],
            { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "kmb-route-maps.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        return { exportedAt, exportedAtLocal, routeCount: cleanRoutes.length };
    }

    /* import：合併入現有資料庫（同路線覆寫，其餘保留）。
       先全批清洗驗證，任何一條無效即整批拒絕、現有資料庫不變，
       避免畸形匯入部分套用後再經草稿／資料庫長期毒化。 */
    function importData(data) {
        if (!data || typeof data !== "object" || Array.isArray(data) ||
            data.format !== FORMAT || !Array.isArray(data.routes) ||
            data.routes.length > 1000) {
            throw new Error("資料格式不正確，請使用由本頁匯出的資料庫 JSON。");
        }
        const cleanRoutes = data.routes.map((route, i) => {
            const clean = sanitizeProjectData(route,
                { requireRouteNo: true });
            if (!clean) {
                throw new Error(`資料格式不正確：第 ${i + 1} 條路線缺少` +
                    "有效的路線編號，整批未有匯入。");
            }
            return clean;
        });
        let added = 0, updated = 0;
        cleanRoutes.forEach(project => {
            if (upsertMemory(project) === "added") added++;
            else updated++;
        });
        const saved = saveLocal();
        /* 匯出時間：以 ISO 欄位為準，按本機時區顯示；
           舊 JSON 無此欄位（或時間無效）顯示未有記錄 */
        const exportedDate = typeof data.exportedAt === "string"
            ? new Date(data.exportedAt) : null;
        const hasExportedAt = exportedDate && !isNaN(exportedDate.getTime());
        return {
            added, updated, total: routes.length, saved,
            routeCount: data.routes.length,
            exportedAt: hasExportedAt ? exportedDate.toISOString() : null,
            exportedAtLocal: hasExportedAt ? formatLocalTime(exportedDate) : null,
            exportedAtText: hasExportedAt
                ? formatLocalTime(exportedDate)
                : "未有匯出時間記錄"
        };
    }

    function parseImportText(text) {
        if (typeof text !== "string" || text.length > 10000000) {
            throw new Error("讀取的 JSON 檔案過大，未有匯入。");
        }
        try {
            return JSON.parse(text);
        } catch (err) {
            throw new Error("讀取的內容不是 JSON。請確認網址直接指向 JSON 檔案" +
                "（例如 GitHub raw 連結），而不是一般網頁或附件預覽頁。");
        }
    }

    async function importFile(file) {
        return importData(parseImportText(await file.text()));
    }

    /* 由網址手動讀取一次：不儲存網址、不定時更新 */
    async function importUrl(url) {
        let parsed;
        try {
            parsed = new URL(url);
        } catch (err) {
            throw new Error("網址格式不正確，請貼上完整的 JSON 直接檔案網址。");
        }
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
            throw new Error("只支援 http 或 https 網址，請貼上 JSON 直接檔案網址。");
        }
        let response;
        try {
            response = await fetch(parsed.href, {
                cache: "no-store",
                credentials: "omit",
                redirect: "follow"
            });
        } catch (err) {
            throw new Error("無法讀取該網址。可能是網址不正確，或對方未容許跨站讀取（CORS）。" +
                "請改用 GitHub raw 連結或其他容許跨站讀取的直接檔案連結。");
        }
        if (!response.ok) {
            throw new Error(`無法讀取該網址（HTTP ${response.status}）。` +
                "請確認連結直接指向 JSON 檔案，例如 GitHub raw 連結。");
        }
        let text;
        try {
            text = await response.text();
        } catch (err) {
            throw new Error("讀取檔案內容失敗，請確認連結直接指向 JSON 檔案，" +
                "並容許跨站讀取（CORS）。");
        }
        return importData(parseImportText(text));
    }

    return { list, upsert, remove, exportFile, importFile, importUrl,
        importData, sanitizeProject: sanitizeProjectData };
})();
