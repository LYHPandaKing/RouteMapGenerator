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
        "hospital", "hotel", "mtr", "kcr", "section", "district"];
    /* 用家自訂報站文字 {speak:{yue,en,zh},disp:{yue,en,zh}}：
       只保留已知語言非空字串，空值即用自動生成 */
    const cleanAnn = (value, maxLength) => {
        if (!value || typeof value !== "object" || Array.isArray(value))
            return undefined;
        const out = {};
        ["speak", "disp"].forEach(kind => {
            const src = value[kind];
            if (!src || typeof src !== "object" || Array.isArray(src)) return;
            const part = {};
            ["yue", "en", "zh"].forEach(lang => {
                const text = cleanString(src[lang], "", maxLength).trim();
                if (text) part[lang] = text;
            });
            if (Object.keys(part).length) out[kind] = part;
        });
        return Object.keys(out).length ? out : undefined;
    };
    const cleanEntries = value => {
        if (!Array.isArray(value)) return [];
        const entries = [];
        let pendingSection = false, seenStop = false;
        for (const entry of value.slice(0, 1000)) {
            if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
                continue;
            }
            /* 座標經 model.js 唯一正規化：有限數值且在香港範圍
               才接受，0,0／NaN／範圍外一律缺座標（同為 null） */
            const coord = normalizeLatLong(entry.lat, entry.long);
            const clean = {
                type: cleanEnum(entry.type, entryTypes, "stop"),
                tc: cleanString(entry.tc, "", 300),
                en: cleanString(entry.en, "", 500),
                lat: coord.lat,
                long: coord.long,
                stopId: cleanId(entry.stopId)
            };
            if (entry.manual === true) clean.manual = true;
            if (clean.type === "district") {
                clean.manual = true;
                clean.color = sanitizeHexColor(entry.color, "#555555");
            }
            /* 分段界線後第一站明確標記，隨分享／同步傳入乘車顯示，
               唔靠顯示頁再推斷（53 富泰邨未播提示） */
            if (clean.type === "section") pendingSection = true;
            else if (["stop","bbi","hospital","hotel","mtr","kcr"]
                    .includes(clean.type)) {
                if (pendingSection && seenStop) clean.fareSection = true;
                else if (entry.fareSection === true)
                    clean.fareSection = true;
                pendingSection = false; seenStop = true;
            }
            const ann = cleanAnn(entry.ann, 300);
            if (ann) clean.ann = ann;
            if (["O", "I", "OI"].includes(entry.etaDir))
                clean.etaDir = entry.etaDir;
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
    const cleanNightCrystal = value => {
        const src = value && typeof value === "object" &&
            !Array.isArray(value) ? value : {};
        const fallback = base.nightCrystal || {};
        const mainColor = typeof src.mainColor === "string" &&
            /^#[0-9a-f]{6}$/i.test(src.mainColor.trim())
            ? src.mainColor.trim().toLowerCase() : "";
        const hereIndex = Number(src.hereIndex);
        return {
            direction: cleanEnum(src.direction,
                ["outbound", "inbound"], fallback.direction || "outbound"),
            hereStopKey: cleanString(src.hereStopKey, "", 300),
            hereIndex: Number.isFinite(hereIndex)
                ? Math.max(0, Math.min(999, Math.floor(hereIndex))) : 0,
            districtLabels: cleanString(src.districtLabels, "", 20000, true),
            qrUrl: cleanString(src.qrUrl, "", 3000),
            mainColor,
            noteText: cleanString(src.noteText, "", 5000, true),
            /* 夜水晶一律標準款，舊款式值載入時統一遷移 */
            brand: "standard"
        };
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

    /* 舊資料遷移：早期版本未有 company 欄位，按 companyPreset
       推斷所屬公司，令舊城巴／嶼巴路線不會誤入九巴鍵；
       兩者皆缺或空白預設時才用預設九巴。 */
    const companyPreset = cleanEnum(input.companyPreset,
        ["kmb", "lwb", "ctb", "nwfb", "nlb", "mtr", "kcr", "blank"],
        base.companyPreset);
    const companyFromPreset = {
        kmb: "KMB", lwb: "KMB", ctb: "CTB", nwfb: "CTB",
        nlb: "NLB", mtr: "MTR", kcr: "MTR"
    }[companyPreset];
    const company = ["KMB", "CTB", "NLB", "GMB", "MTR", "DB",
            "NWFB", "KCR", "CMB", "LWB"]
        .includes(input.company)
        ? input.company
        : companyFromPreset || base.company;

    const project = {
        routeNo,
        company,
        variantId: cleanId(input.variantId),
        serviceType: cleanId(input.serviceType),
        variantIdInbound: cleanId(input.variantIdInbound),
        serviceTypeInbound: cleanId(input.serviceTypeInbound),
        outboundVariantId: cleanId(input.outboundVariantId),
        outboundServiceType: cleanId(input.outboundServiceType),
        inboundVariantId: cleanId(input.inboundVariantId),
        inboundServiceType: cleanId(input.inboundServiceType),
        variantDescription: cleanString(input.variantDescription, "", 200),
        variantDescriptionInbound: cleanString(
            input.variantDescriptionInbound, "", 200),
        directionsSwapped: cleanBool(input.directionsSwapped,
            base.directionsSwapped),
        layout: cleanEnum(input.layout,
            ["dual", "single", "circular", "special"], base.layout),
        mapStyle: cleanEnum(input.mapStyle,
            (typeof ROUTE_MAP_STYLES !== "undefined"
                ? ROUTE_MAP_STYLES.map(s => s.id) : ["classic"]),
            base.mapStyle),
        signColor: cleanEnum(input.signColor,
            ["auto", "black", "red", "green", "premium", "lwbE", "lwbS", "lwbA",
             "lwbR", "lwbNA", "lwbX", "custom"], base.signColor),
        signCustomColor: sanitizeHexColor(input.signCustomColor,
            base.signCustomColor),
        sectionColors: cleanSectionColors(input.sectionColors),
        specialColor: sanitizeHexColor(input.specialColor, base.specialColor),
        terminusTop: cleanTerminus(input.terminusTop, base.terminusTop),
        terminusBottom: cleanTerminus(input.terminusBottom, base.terminusBottom),
        terminusTopLeft: cleanTerminus(input.terminusTopLeft, base.terminusTopLeft),
        terminusBottomLeft: cleanTerminus(input.terminusBottomLeft,
            base.terminusBottomLeft),
        directionTermini: {
            outbound: {
                origin: cleanTerminus(input.directionTermini &&
                    input.directionTermini.outbound &&
                    input.directionTermini.outbound.origin,
                    base.directionTermini.outbound.origin),
                dest: cleanTerminus(input.directionTermini &&
                    input.directionTermini.outbound &&
                    input.directionTermini.outbound.dest,
                    base.directionTermini.outbound.dest)
            },
            inbound: {
                origin: cleanTerminus(input.directionTermini &&
                    input.directionTermini.inbound &&
                    input.directionTermini.inbound.origin,
                    base.directionTermini.inbound.origin),
                dest: cleanTerminus(input.directionTermini &&
                    input.directionTermini.inbound &&
                    input.directionTermini.inbound.dest,
                    base.directionTermini.inbound.dest)
            }
        },
        specialLabelTop: cleanString(input.specialLabelTop,
            base.specialLabelTop, 200),
        specialLabelBottom: cleanString(input.specialLabelBottom,
            base.specialLabelBottom, 200),
        leftSign: cleanString(input.leftSign, base.leftSign, 2000, true),
        welcomeTc: cleanString(input.welcomeTc, base.welcomeTc, 200),
        welcomeEn: cleanString(input.welcomeEn, base.welcomeEn, 300),
        companyPreset,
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
        hideCommaStreet: cleanBool(input.hideCommaStreet,
            cleanBool(input.hideSupplement, base.hideSupplement)),
        hideBbiPrefix: cleanBool(input.hideBbiPrefix,
            cleanBool(input.hideSupplement, base.hideSupplement)),
        hideParenSupplement: cleanBool(input.hideParenSupplement,
            cleanBool(input.hideSupplement, base.hideSupplement)),
        hideNearbyLandmark: cleanBool(input.hideNearbyLandmark,
            base.hideNearbyLandmark),
        hideTermini: cleanBool(input.hideTermini, base.hideTermini),
        terminusSplit: cleanBool(input.terminusSplit, base.terminusSplit),
        fareText: cleanString(input.fareText, base.fareText, 20000, true),
        interchangeText: cleanString(input.interchangeText,
            base.interchangeText, 20000, true),
        fareNoteText: cleanString(input.fareNoteText, base.fareNoteText,
            20000, true),
        effectiveDate: cleanString(input.effectiveDate, base.effectiveDate, 100),
        announceText: cleanString(input.announceText, base.announceText, 200000, true),
        nightCrystal: cleanNightCrystal(input.nightCrystal),
        announceCustom: {
            welcome: cleanAnn(input.announceCustom &&
                input.announceCustom.welcome, 1000) || {},
            arrived: cleanAnn(input.announceCustom &&
                input.announceCustom.arrived, 1000) || {}
        }
    };
    /* 舊版夜水晶自訂地區標籤（站序編號|地區|English|#顏色）
       遷移入站點卡站序，成為 district 條目，之後只在站序編輯；
       按舊設定方向插入該方向第 idx 站之前（循環線跨去／回欄），
       清空舊欄避免重複遷移。格式不正確的行直接丟棄。 */
    const legacyLabels = project.nightCrystal.districtLabels || "";
    if (legacyLabels.trim()) {
        const stopTypes = ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"];
        const dirs = project.layout === "circular"
            ? ["outbound", "inbound"]
            : [project.nightCrystal.direction === "inbound"
                ? "inbound" : "outbound"];
        const parsed = legacyLabels.split("\n").map(raw => {
            const p = raw.trim().split("|").map(x => x.trim());
            const idx = Number(p[0]);
            return Number.isInteger(idx) && idx >= 0 && p[1]
                ? { idx, entry: { type: "district", tc: p[1],
                    en: p[2] || "", lat: null, long: null, stopId: "",
                    manual: true,
                    color: sanitizeHexColor(p[3], "#555555") } }
                : null;
        }).filter(Boolean).sort((a, b) => b.idx - a.idx);
        parsed.forEach(({ idx, entry }) => {
            let seen = 0, placed = false;
            for (const dir of dirs) {
                const arr = project[dir];
                for (let i = 0; i < arr.length; i++) {
                    if (!stopTypes.includes(arr[i].type)) continue;
                    if (seen === idx) {
                        if (!(arr[i - 1] && arr[i - 1].type === "district" &&
                            arr[i - 1].tc === entry.tc))
                            arr.splice(i, 0, entry);
                        placed = true;
                        break;
                    }
                    seen++;
                }
                if (placed) break;
            }
            if (!placed) project[dirs[dirs.length - 1]].push(entry);
        });
        project.nightCrystal.districtLabels = "";
    }
    return project;
}

const RouteDatabase = (() => {

    const STORAGE_KEY = "kmb-route-map-db-v1";
    const FORMAT = "kmb-route-map-db";
    /* 版本 2：資料庫鍵加入公司（必要時加 variant），
       九巴 1 與城巴 1 可並存；版本 1 檔案仍可匯入遷移 */
    const VERSION = 2;

    let migrationNeeded = false;
    let routes = loadLocal();
    /* 舊資料遷移後即寫回新格式；寫入失敗不阻擋載入，
       下次成功儲存時仍會寫入新格式 */
    if (migrationNeeded) saveLocal();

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
               不讓畸形欄位（例如 terminusTop: null）令頁面每次載入都出錯。
               清洗時按 companyPreset 補回公司，再按新鍵去重
               （同鍵保留最後一條），完成舊資料遷移。 */
            const clean = data.routes
                .map(route => sanitizeProjectData(route,
                    { requireRouteNo: true }))
                .filter(Boolean);
            const deduped = dedupeRoutes(clean);
            if (data.version !== VERSION ||
                deduped.length !== data.routes.length) {
                migrationNeeded = true;
            }
            return deduped;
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

    /* 資料庫鍵：公司＋路線號＋模式＋variant（必要時）。
       variant 只在能分辨同公司同號不同班次時加入：
       九巴特別班次（service_type 大於 1）、嶼巴 routeId、
       小巴 routeId-方向、港鐵巴士 REFERENCE_ID、愉景灣 long；
       九巴／城巴正常班次識別碼 1 視為無 variant，
       令舊資料（未有 variant）與重新搜尋的正常班次仍屬同一條。
       以去程識別碼為準（回程配對由去程決定），去程缺失才用回程。 */
    function variantDiscriminator(project) {
        const id = String(project.variantId || project.outboundVariantId ||
            project.serviceType || project.outboundServiceType ||
            project.variantIdInbound || project.inboundVariantId ||
            project.serviceTypeInbound || project.inboundServiceType || "")
            .trim();
        if (!id) return "";
        if ((project.company === "KMB" || project.company === "CTB") &&
            id === "1") return "";
        return id;
    }
    function baseKeyOf(project) {
        return `${project.company || "KMB"}|` +
            `${(project.routeNo || "").toUpperCase()}|${project.layout}`;
    }
    function keyOf(project) {
        return `${baseKeyOf(project)}|${variantDiscriminator(project)}`;
    }
    function sortRoutes(listToSort) {
        listToSort.sort((a, b) =>
            String(a.company).localeCompare(String(b.company), "en") ||
            String(a.routeNo).localeCompare(String(b.routeNo), "en",
                { numeric: true }) ||
            String(a.layout).localeCompare(String(b.layout), "en") ||
            variantDiscriminator(a).localeCompare(
                variantDiscriminator(b), "en", { numeric: true }));
        return listToSort;
    }
    /* 尋找應被 copy 更新的現有條目索引：
       先找完全同鍵；找不到時，若一方未有 variant 而另一方有，
       且同公司同號同模式只有一條未有 variant 的舊條目
       （或新資料未有 variant 而現有只有一條），視為同一條遷移更新，
       避免舊資料與新搜尋結果並存成重複兩條。 */
    function findMatchIndex(listToSearch, copy) {
        const exact = listToSearch.findIndex(r => keyOf(r) === keyOf(copy));
        if (exact >= 0) return exact;
        /* 九巴／城巴未有 variant 即正常班次（已知班次），
           特別班次必須與正常班次並存，不得接管正常班次條目；
           其餘公司未有 variant 代表舊資料未記錄，才作遷移配對 */
        if (copy.company === "KMB" || copy.company === "CTB") return -1;
        const sameBase = listToSearch
            .map((r, i) => ({ r, i }))
            .filter(({ r }) => baseKeyOf(r) === baseKeyOf(copy));
        if (!variantDiscriminator(copy)) {
            return sameBase.length === 1 ? sameBase[0].i : -1;
        }
        const legacy = sameBase.filter(
            ({ r }) => !variantDiscriminator(r));
        return legacy.length === 1 ? legacy[0].i : -1;
    }
    function findUpsertIndex(copy) {
        return findMatchIndex(routes, copy);
    }
    /* 同鍵去重：按次序逐條套用與 upsert 相同的配對規則，
       保留最後一條，令去重後條數等於實際入庫數
       （包括檔內一條未有 variant、一條有 variant 的情況） */
    function dedupeRoutes(listToDedupe) {
        const result = [];
        listToDedupe.forEach(route => {
            const idx = findMatchIndex(result, route);
            if (idx >= 0) result[idx] = route;
            else result.push(route);
        });
        return sortRoutes(result);
    }

    function list() {
        return routes.slice();
    }

    function upsertMemory(copy) {
        const idx = findUpsertIndex(copy);
        if (idx >= 0) routes[idx] = copy;
        else routes.push(copy);
        sortRoutes(routes);
        return idx >= 0 ? "updated" : "added";
    }

    /* 加入或更新一條路線（同公司＋路線號＋模式＋variant
       視為同一條，九巴 1 與城巴 1 互不覆寫）。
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
        const cleanRoutes = dedupeRoutes(routes
            .map(route => sanitizeProjectData(route, { requireRouteNo: true }))
            .filter(Boolean));
        const payload = {
            format: FORMAT,
            version: VERSION,
            source: "Waypost",
            unofficial: true,
            disclaimer: "Waypost 非官方生成，與各巴士公司無關，未獲相關公司授權、認可或背書；資料只供參考，以官方公布為準。未經授權不要當作公司正式告示張貼。",
            exportedAt,
            exportedAtLocal,
            routeCount: cleanRoutes.length,
            routes: cleanRoutes
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)],
            { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "waypost-unofficial-route-maps.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        return { exportedAt, exportedAtLocal, routeCount: cleanRoutes.length };
    }

    const COMPANY_LABELS = {
        KMB: "九巴／龍運", CTB: "城巴", NLB: "嶼巴",
        GMB: "專線小巴", MTR: "港鐵巴士", DB: "愉景灣"
    };
    const LAYOUT_LABELS = {
        dual: "雙向", single: "單向", circular: "循環線", special: "特別班"
    };
    function routeLabel(project) {
        const variant = variantDiscriminator(project);
        return `${COMPANY_LABELS[project.company] || project.company} ` +
            `${project.routeNo}（${LAYOUT_LABELS[project.layout] ||
                project.layout}${variant ? `，班次 ${variant}` : ""}）`;
    }

    /* 匯入預覽：全批清洗驗證、檔內同鍵去重（保留最後一條），
       並按現有資料庫分辨新增／覆寫，不修改任何資料。
       任何一條無效即整批拒絕，避免畸形匯入部分套用後
       再經草稿／資料庫長期毒化。 */
    function previewImport(data) {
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
        const deduped = dedupeRoutes(cleanRoutes);
        /* 逐條模擬入庫分辨新增／覆寫，令預覽數目與實際匯入一致
           （例如現有一條舊條目、檔案有兩條不同 variant 時，
           第一條覆寫舊條目、第二條為新增） */
        const simulated = routes.slice();
        const addedRoutes = [], updatedRoutes = [];
        deduped.forEach(project => {
            const idx = findMatchIndex(simulated, project);
            if (idx >= 0) {
                simulated[idx] = project;
                updatedRoutes.push(project);
            } else {
                simulated.push(project);
                addedRoutes.push(project);
            }
        });
        return {
            routes: deduped,
            /* routeCount 為去重後實際入庫數，不是檔內原始條數 */
            routeCount: deduped.length,
            fileRouteCount: data.routes.length,
            duplicateCount: data.routes.length - deduped.length,
            added: addedRoutes.map(routeLabel),
            updated: updatedRoutes.map(routeLabel)
        };
    }

    /* 匯入前頁內確認：列出新增／覆寫清單，按「確認匯入」
       才真正入庫，「取消匯入」不作任何變更。不使用原生
       confirm 對話框，自動化及手機瀏覽器均可操作。
       面板插入資料庫狀態列之後（找不到狀態列時插入頁面末端），
       所有文字經 textContent 寫入，不經 innerHTML。 */
    let pendingImportResolve = null;
    function confirmImportInPage(preview) {
        return new Promise(resolve => {
            if (typeof document === "undefined" || !document.body) {
                resolve(true);
                return;
            }
            if (pendingImportResolve) pendingImportResolve(false);
            pendingImportResolve = resolve;
            const old = document.getElementById("dbImportConfirm");
            if (old) old.remove();
            const panel = document.createElement("div");
            panel.id = "dbImportConfirm";
            panel.className = "status";
            panel.setAttribute("role", "alertdialog");
            panel.setAttribute("aria-label", "確認匯入資料庫");
            const addLine = text => {
                const p = document.createElement("p");
                p.textContent = text;
                panel.appendChild(p);
                return p;
            };
            const addList = (title, labels) => {
                addLine(`${title}（${labels.length} 條）：` +
                    (labels.length ? "" : "無"));
                if (!labels.length) return;
                const ul = document.createElement("ul");
                labels.forEach(label => {
                    const li = document.createElement("li");
                    li.textContent = label;
                    ul.appendChild(li);
                });
                panel.appendChild(ul);
            };
            addLine(`匯入前確認：檔案內含 ${preview.fileRouteCount} 條路線` +
                (preview.duplicateCount
                    ? `，其中 ${preview.duplicateCount} 條為檔內重複` +
                        `（同公司、同路線、同模式、同班次），` +
                        `實際入庫 ${preview.routeCount} 條。`
                    : `，實際入庫 ${preview.routeCount} 條。`));
            addList("新增路線", preview.added);
            addList("覆寫現有路線", preview.updated);
            addLine("確認後才會合併入資料庫；取消則不作任何變更。");
            const finish = confirmed => {
                panel.remove();
                if (pendingImportResolve === resolve)
                    pendingImportResolve = null;
                resolve(confirmed);
            };
            const confirmBtn = document.createElement("button");
            confirmBtn.type = "button";
            confirmBtn.textContent = "確認匯入";
            confirmBtn.addEventListener("click", () => finish(true));
            const cancelBtn = document.createElement("button");
            cancelBtn.type = "button";
            cancelBtn.textContent = "取消匯入";
            cancelBtn.addEventListener("click", () => finish(false));
            panel.appendChild(confirmBtn);
            panel.appendChild(cancelBtn);
            const status = document.getElementById("dbStatus");
            if (status && status.parentNode) {
                status.parentNode.insertBefore(panel, status.nextSibling);
            } else {
                document.body.appendChild(panel);
            }
            /* 焦點先落取消按鈕，避免誤按 Enter 直接覆寫 */
            cancelBtn.focus();
        });
    }

    /* import：合併入現有資料庫（同鍵覆寫，其餘保留）。
       匯入前先列新增／覆寫清單經頁內確認；
       options.confirmed 為 true 時跳過確認（供已確認的呼叫者），
       options.confirmImport 可自訂確認函數（回傳 Promise<boolean>）。
       本函數為 async，呼叫者必須 await。 */
    async function importData(data, options) {
        const preview = previewImport(data);
        const opts = options || {};
        if (!opts.confirmed) {
            const confirmFn = typeof opts.confirmImport === "function"
                ? opts.confirmImport : confirmImportInPage;
            const confirmed = await confirmFn(preview);
            if (!confirmed) {
                throw new Error("已取消匯入，資料庫未有變更。");
            }
        }
        let added = 0, updated = 0;
        preview.routes.forEach(project => {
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
            /* 實際入庫數（檔內重複鍵去重後），非檔內原始條數 */
            routeCount: preview.routeCount,
            fileRouteCount: preview.fileRouteCount,
            duplicateCount: preview.duplicateCount,
            addedRoutes: preview.added,
            updatedRoutes: preview.updated,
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
        importData, previewImport, routeKey: keyOf,
        sanitizeProject: sanitizeProjectData };
})();
