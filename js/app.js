/* ======================================================
   app.js — 主程式：搜尋、載入、編輯、資料庫、下載
====================================================== */

const APP = {
    project: defaultProject(),
    editTarget: "outbound",
    variants: [],
    circularStops: null,
    canvas: null,
    ctx: null
};

const $ = id => document.getElementById(id);

const COMPANY_PRESETS = {
    kmb: { welcomeTc: "歡迎乘搭九龍巴士", welcomeEn: "Welcome aboard",
        hotlineNumber: "2745 4466", websiteText: "www.kmb.hk",
        logo: "assets/kmb-logo.svg" },
    lwb: { welcomeTc: "歡迎乘搭龍運巴士", welcomeEn: "Welcome aboard",
        hotlineNumber: "2261 2791", websiteText: "www.lwb.hk",
        logo: "assets/lwb-logo.png" },
    ctb: { welcomeTc: "歡迎乘搭城巴", welcomeEn: "Welcome aboard",
        hotlineNumber: "2136 8888", websiteText: "www.citybus.com.hk",
        logo: "assets/citybus-logo.svg" },
    nwfb: { welcomeTc: "歡迎乘搭新巴", welcomeEn: "Welcome aboard",
        hotlineNumber: "2136 8888", websiteText: "www.nwfb.com.hk",
        logo: "assets/nwfb-logo.svg" },
    nlb: { welcomeTc: "歡迎乘搭新大嶼山巴士", welcomeEn: "Welcome aboard",
        hotlineNumber: "2984 9848", websiteText: "www.nlb.com.hk",
        logo: "assets/nlb-logo.png" },
    mtr: { welcomeTc: "歡迎乘搭港鐵巴士", welcomeEn: "Welcome aboard",
        hotlineNumber: "2881 8888", websiteText: "www.mtr.com.hk",
        logo: "assets/mtr-logo.svg" },
    kcr: { welcomeTc: "歡迎乘搭九廣鐵路巴士", welcomeEn: "Welcome aboard",
        hotlineNumber: "2929 3399", websiteText: "www.kcrc.com",
        logo: "assets/kcr-logo.svg" }
};

/* 套用公司預設：吻合公司填歡迎牌/logo/熱線/網址；
   讀唔到公司（key 無效）轉空白，唔留九巴 */
function applyCompanyPreset(p, key) {
    const preset = COMPANY_PRESETS[key];
    if (!preset) {
        p.companyPreset = "blank";
        p.welcomeTc = ""; p.welcomeEn = "";
        p.hotlineTc = ""; p.hotlineEn = "";
        p.hotlineNumber = ""; p.websiteText = "";
        p.logoBlank = true;
        return;
    }
    p.companyPreset = key;
    p.welcomeTc = preset.welcomeTc; p.welcomeEn = preset.welcomeEn;
    p.hotlineTc = "乘客諮詢熱線";
    p.hotlineEn = "Passenger Enquiry Hotline";
    p.hotlineNumber = preset.hotlineNumber;
    p.websiteText = preset.websiteText;
    p.logoBlank = false;
}
/* 九巴開放數據合併龍運：龍運機場／北大嶼山路線編號特徵 */
function isLwbRoute(routeNo) {
    return /^(A|E|NA)\d/.test(routeNo) ||
        /^S(1|64)/.test(routeNo) || /^R(8|33|42)$/.test(routeNo) ||
        /^X(1|33|36|40|42|43|47)/.test(routeNo) ||
        /^N(42|64)/.test(routeNo);
}

/* ---------- localStorage 寫入失敗提示 ----------
   草稿／資料庫／站點索引任何一項寫入失敗（配額滿或被封鎖）
   都要在頁頂橫額明示，成功寫入後才清除該項警告；
   不得在寫入失敗時報告儲存成功。 */
const storageWarnings = new Map();
function setStorageWarning(source, message) {
    if (message) storageWarnings.set(source, message);
    else storageWarnings.delete(source);
    const el = $("storageStatus");
    if (!el) return;
    el.textContent = Array.from(storageWarnings.values()).join(" ");
    el.hidden = storageWarnings.size === 0;
}
function storageFailureText(what) {
    return `${what}未能儲存到瀏覽器（儲存空間可能已滿或被封鎖），` +
        "重新載入頁面後可能消失；請先匯出資料庫檔案備份。";
}

window.addEventListener("DOMContentLoaded", async () => {
    APP.canvas = $("routeCanvas");
    APP.canvas.width = PAGE.width;
    APP.canvas.height = PAGE.height;
    APP.ctx = APP.canvas.getContext("2d");
    bindEvents();
    APP.loading = true;
    let restoreWarning = "";
    try {
        const restored = await restoreDraftOrShare();
        restoreWarning = restored.warning || "";
        if (restored.restored) projectToUI();
    } catch (err) {
        /* 草稿／分享連結載入失敗：回復空白項目，不留畸形狀態，
           亦不讓 loading 旗標卡住令之後所有編輯被忽略 */
        APP.project = defaultProject();
        try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
        try { projectToUI(); } catch (e) {}
        restoreWarning = "草稿或分享連結資料已損壞，已清除並回復空白路線圖。";
    } finally {
        APP.loading = false;
    }
    if (restoreWarning) {
        updateStatus(restoreWarning, "error");
    } else if (APP.project.routeNo) {
        const st = $("searchStatus");
        if (st) st.textContent = `已回復草稿：路線 ${APP.project.routeNo}。`;
    }
    buildSectionColorUI();
    loadDefaultLogo();
    loadPresetLogo();
    generatePreview();
    renderDatabaseList();
});

let previewTimer = null;
function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(generatePreview, 200);
}

function renderMissingList() {
    const box = document.getElementById("missingList");
    if (!box || !APP.project) return;
    const items = [];
    [["outbound", "右欄"], ["inbound", "左欄"]].forEach(([key, label]) => {
        (APP.project[key] || []).forEach((e, i) => {
            if (e.type !== "stop") return;
            const miss = [!e.en && "缺英文", !(e.lat && e.long) && "缺座標"]
                .filter(Boolean);
            if (miss.length) items.push({ key, label, i, tc: e.tc, miss });
        });
    });
    box.replaceChildren();
    if (!items.length) return;
    const head = document.createElement("div");
    head.className = "missing-head";
    head.textContent = `資料未齊（${items.length} 站，點按跳至逐站編輯）：`;
    box.appendChild(head);
    items.forEach(it => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "missing-item";
        b.textContent = `${it.label} ${it.tc}（${it.miss.join("、")}）`;
        b.addEventListener("click", () => {
            APP.editTarget = it.key;
            document.getElementById("editTarget").value = it.key;
            document.getElementById("entryList").value =
                serializeEntries(APP.project[it.key]);
            const rows = document.getElementById("entryRows");
            rows.hidden = false;
            document.getElementById("entryList").hidden = true;
            document.getElementById("entryModeBtn").textContent = "文字編輯";
            if (APP.renderEntryRows) APP.renderEntryRows();
            const row = rows.children[it.i];
            if (row) {
                row.scrollIntoView({ behavior: "smooth", block: "center" });
                row.classList.add("highlight");
                const input = row.querySelector("input");
                if (input) input.focus();
                setTimeout(() => row.classList.remove("highlight"), 2000);
            }
        });
        box.appendChild(b);
    });
}
function generatePreview() {
    if (!APP.ctx) return;
    if (!APP.loading) uiToProject();
    drawRouteMap(APP.ctx, APP.project);
    renderMissingList();
    scheduleDraftSave();
    scheduleDisplaySync();
}

/* ---------- 草稿自動儲存／分享連結 ---------- */
const DRAFT_KEY = "rmg-draft-v1";
let draftTimer = null;
/* 動態顯示屏同步：網站修改後寫入 localStorage 並經
   BroadcastChannel 通知已開啟的動態屏分頁；動態屏按下
   「更新資料」才套用，跟隨計時不重置。 */
const DISPLAY_SYNC_KEY = "rmg-display-latest-v1";
let displaySessionId = null;
let displaySyncTimer = null;
let displayChannel = null;
try { displayChannel = new BroadcastChannel("rmg-display"); } catch (e) {}
function publishDisplaySync(savedAt) {
    const clean = sanitizeProjectData(APP.project, { requireRouteNo: true });
    if (!clean) return null;
    const payload = {
        savedAt: savedAt || Date.now(),
        sessionId: displaySessionId,
        project: clean
    };
    try { localStorage.setItem(DISPLAY_SYNC_KEY, JSON.stringify(payload)); }
    catch (e) {}
    try { if (displayChannel) displayChannel.postMessage(payload); } catch (e) {}
    return payload;
}
function scheduleDisplaySync() {
    if (APP.loading) return;
    clearTimeout(displaySyncTimer);
    displaySyncTimer = setTimeout(() => publishDisplaySync(), 400);
}
function scheduleDraftSave() {
    if (APP.loading) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
        /* 只儲存清洗後的項目，畸形欄位不會經草稿長期毒化 */
        const clean = sanitizeProjectData(APP.project,
            { requireRouteNo: true });
        try {
            if (!clean) {
                localStorage.removeItem(DRAFT_KEY);
            } else {
                localStorage.setItem(DRAFT_KEY, JSON.stringify({
                    savedAt: Date.now(), project: clean
                }));
            }
            setStorageWarning("draft", null);
        } catch (e) {
            setStorageWarning("draft", storageFailureText("草稿"));
        }
    }, 600);
}
function loadPresetLogo() {
    const preset = COMPANY_PRESETS[APP.project.companyPreset];
    if (!preset) return;
    const img = new Image();
    img.onload = () => { setLogoImage(img); generatePreview(); };
    img.src = preset.logo;
}
async function encodeShare(project) {
    const clean = sanitizeProjectData(project) || defaultProject();
    const bytes = new TextEncoder().encode(JSON.stringify(clean));
    if (window.CompressionStream) {
        const stream = new Blob([bytes]).stream()
            .pipeThrough(new CompressionStream("gzip"));
        const buf = new Uint8Array(await new Response(stream).arrayBuffer());
        return "g." + btoa(String.fromCharCode(...buf))
            .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }
    return "r." + btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function decodeShare(text) {
    if (typeof text !== "string" || text.length > 2000000 ||
        !/^[gr]\.[A-Za-z0-9_-]+$/.test(text)) {
        throw new Error("invalid share link");
    }
    const [kind, data] = [text.slice(0, 1), text.slice(2)];
    const bin = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    let jsonText;
    if (kind === "g") {
        /* 邊解壓邊計大小，超限即中止，避免解壓炸彈耗盡記憶體 */
        const stream = new Blob([bytes]).stream()
            .pipeThrough(new DecompressionStream("gzip"));
        const reader = stream.getReader();
        const chunks = [];
        let total = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > 5000000) {
                try { await reader.cancel(); } catch (e) {}
                throw new Error("share link too large");
            }
            chunks.push(value);
        }
        const merged = new Uint8Array(total);
        let offset = 0;
        chunks.forEach(chunk => { merged.set(chunk, offset); offset += chunk.byteLength; });
        jsonText = new TextDecoder().decode(merged);
    } else {
        if (bytes.byteLength > 5000000) throw new Error("share link too large");
        jsonText = new TextDecoder().decode(bytes);
    }
    const clean = sanitizeProjectData(JSON.parse(jsonText),
        { requireRouteNo: true });
    if (!clean) throw new Error("invalid share project");
    return clean;
}

/* 回傳 { restored, warning }：分享連結損壞時退回草稿；
   草稿損壞時清除草稿並警告，之後每次開啟不再重複失敗。 */
async function restoreDraftOrShare() {
    let warning = "";
    const m = location.hash.match(/#p=([gr]\.[A-Za-z0-9_-]+)/);
    if (m) {
        try {
            APP.project = await decodeShare(m[1]);
            return { restored: true, warning: "" };
        } catch (e) {
            warning = "分享連結資料不正確或已損壞，未有載入。";
        }
    }
    let raw = null;
    try {
        raw = localStorage.getItem(DRAFT_KEY);
    } catch (e) {
        return { restored: false,
            warning: warning || "瀏覽器儲存空間無法讀取，草稿未有回復。" };
    }
    if (!raw) return { restored: false, warning };
    try {
        const draft = JSON.parse(raw);
        const clean = draft && typeof draft === "object" &&
            !Array.isArray(draft)
            ? sanitizeProjectData(draft.project, { requireRouteNo: true })
            : null;
        if (!clean) throw new Error("invalid draft");
        APP.project = clean;
        return { restored: true, warning };
    } catch (e) {
        try { localStorage.removeItem(DRAFT_KEY); } catch (err) {}
        APP.project = defaultProject();
        return { restored: false,
            warning: (warning ? warning + " " : "") +
                "草稿資料已損壞，已清除並回復空白路線圖。" };
    }
}

/* ---------- UI <-> project ---------- */

function uiToProject() {
    const p = APP.project;
    p.routeNo = $("routeInput").value.trim().toUpperCase();
    p.company = $("companySelect").value;
    p.layout = $("layoutMode").value;
    p.signColor = $("signColor").value;
    p.terminusTop = { tc: $("terminusTopTC").value.trim(), en: $("terminusTopEN").value.trim() };
    p.terminusBottom = { tc: $("terminusBottomTC").value.trim(), en: $("terminusBottomEN").value.trim() };
    p.terminusTopLeft = { tc: $("terminusTopLeftTC").value.trim(), en: $("terminusTopLeftEN").value.trim() };
    p.terminusBottomLeft = { tc: $("terminusBottomLeftTC").value.trim(), en: $("terminusBottomLeftEN").value.trim() };
    p.specialLabelTop = $("specialLabelTop").value;
    p.specialLabelBottom = $("specialLabelBottom").value;
    p.leftSign = $("leftSign").value;
    p.welcomeTc = $("welcomeTc").value;
    p.welcomeEn = $("welcomeEn").value;
    p.companyPreset = $("companyPreset").value;
    p.hotlineTc = $("hotlineTc").value;
    p.hotlineEn = $("hotlineEn").value;
    p.hotlineNumber = $("hotlineNumber").value;
    p.websiteText = $("websiteText").value;
    p[APP.editTarget] = parseEntries($("entryList").value, p[APP.editTarget]);
    p.timetableText = $("timetableText").value;
    p.fareMode = $("fareMode").value;
    p.showFreq = $("showFreq").checked;
    p.timetableMode = $("timetableMode").value;
    p.hideSupplement = $("hideSupplement").checked;
    p.hideTermini = $("hideTermini").checked;
    p.terminusSplit = $("terminusSplit").checked;
    p.fareText = $("fareText").value;
    p.interchangeText = $("interchangeText").value;
    p.fareNoteText = $("fareNoteText").value;
    p.effectiveDate = $("effectiveDate").value;
}

function projectToUI() {
    /* 入 UI 前一律清洗：匯入／草稿／分享連結的畸形欄位
       （terminusTop: null、sectionColors 惡意字串等）在此歸一化 */
    APP.project = sanitizeProjectData(APP.project) || defaultProject();
    const p = APP.project;
    $("routeInput").value = p.routeNo || "";
    $("companySelect").value = p.company || "KMB";
    $("layoutMode").value = p.layout;
    $("loopPointRow").hidden = p.layout !== "circular";
    $("signColor").value = p.signColor;
    if (typeof syncSignColorUI === "function") syncSignColorUI();
    $("terminusTopTC").value = p.terminusTop.tc || "";
    $("terminusTopEN").value = p.terminusTop.en || "";
    $("terminusBottomTC").value = p.terminusBottom.tc || "";
    $("terminusBottomEN").value = p.terminusBottom.en || "";
    $("terminusTopLeftTC").value = (p.terminusTopLeft || {}).tc || "";
    $("terminusTopLeftEN").value = (p.terminusTopLeft || {}).en || "";
    $("terminusBottomLeftTC").value = (p.terminusBottomLeft || {}).tc || "";
    $("terminusBottomLeftEN").value = (p.terminusBottomLeft || {}).en || "";
    $("specialLabelTop").value = p.specialLabelTop != null ? p.specialLabelTop : "早上特別班（Morning）";
    $("specialLabelBottom").value = p.specialLabelBottom != null ? p.specialLabelBottom : "下午特別班（Evening）";
    $("leftSign").value = p.leftSign || "";
    $("welcomeTc").value = p.welcomeTc != null ? p.welcomeTc : "歡迎乘搭九龍巴士";
    $("welcomeEn").value = p.welcomeEn != null ? p.welcomeEn : "Welcome aboard";
    $("companyPreset").value = p.companyPreset || "blank";
    $("hotlineTc").value = p.hotlineTc != null ? p.hotlineTc : "乘客諮詢熱線";
    $("hotlineEn").value = p.hotlineEn != null ? p.hotlineEn : "Passenger Enquiry Hotline";
    $("hotlineNumber").value = p.hotlineNumber != null ? p.hotlineNumber : "2745 4466";
    $("websiteText").value = p.websiteText != null ? p.websiteText : "www.kmb.hk";
    $("entryList").value = serializeEntries(p[APP.editTarget]);
    $("timetableText").value = p.timetableText || "";
    $("fareMode").value = p.fareMode || "single";
    $("showFreq").checked = p.showFreq !== false;
    $("timetableMode").value = p.timetableMode || "auto";
    $("hideSupplement").checked = !!p.hideSupplement;
    $("hideTermini").checked = p.hideTermini !== false;
    $("terminusSplit").checked = !!p.terminusSplit;
    $("fareText").value = p.fareText || "";
    $("interchangeText").value = p.interchangeText || "";
    $("fareNoteText").value = p.fareNoteText || "";
    $("effectiveDate").value = p.effectiveDate || "";
    buildSectionColorUI();
    syncSpecialColorUI();
}

/* ---------- 分段顏色（官方常用色＋自訂 CMYK） ---------- */

function buildSectionColorUI() {
    const box = $("sectionColors");
    if (!box) return;
    /* 顏色先驗證為 #rrggbb 才入 DOM，並以 DOM API 建立節點，
       匯入的惡意字串（例如 "><img onerror=...>）永不拼入 innerHTML */
    const rawColors = Array.isArray(APP.project.sectionColors) &&
        APP.project.sectionColors.length
        ? APP.project.sectionColors.slice(0, 32) : SECTION_COLORS;
    const colors = rawColors.map((color, i) => sanitizeHexColor(color,
        SECTION_COLORS[i % SECTION_COLORS.length]));
    APP.project.sectionColors = colors;
    box.replaceChildren();
    colors.forEach((hex, i) => {
        const cmyk = hexToCmyk(hex);
        const row = document.createElement("div");
        row.className = "color-row";
        const name = document.createElement("span");
        name.className = "color-name";
        name.textContent = `第${i + 1}段 ${SECTION_COLOR_NAMES[i] || ""}`;
        const colorInput = document.createElement("input");
        colorInput.type = "color";
        colorInput.value = hex;
        colorInput.setAttribute("aria-label", `第${i + 1}段顏色`);
        row.append(name, colorInput);
        ["c", "m", "y", "k"].forEach(ch => {
            const label = document.createElement("span");
            label.className = "cmyk-label";
            label.textContent = ch.toUpperCase();
            const input = document.createElement("input");
            input.className = "cmyk";
            input.type = "number";
            input.min = "0";
            input.max = "100";
            input.value = cmyk[ch];
            input.dataset.ch = ch;
            row.append(label, input);
        });
        colorInput.addEventListener("input", () => {
            APP.project.sectionColors[i] = colorInput.value;
            const c2 = hexToCmyk(colorInput.value);
            row.querySelectorAll(".cmyk").forEach(inp => { inp.value = c2[inp.dataset.ch]; });
            schedulePreview();
        });
        row.querySelectorAll(".cmyk").forEach(inp => {
            inp.addEventListener("input", () => {
                const vals = {};
                row.querySelectorAll(".cmyk").forEach(x => { vals[x.dataset.ch] = x.value; });
                const newHex = cmykToHex(vals.c, vals.m, vals.y, vals.k);
                APP.project.sectionColors[i] = newHex;
                colorInput.value = newHex;
                schedulePreview();
            });
        });
        box.appendChild(row);
    });
}

function syncSignColorUI() {
    const hex = sanitizeHexColor(APP.project.signCustomColor, "#000000");
    APP.project.signCustomColor = hex;
    $("signCustomColor").value = hex;
    const cmyk = hexToCmyk(hex);
    $("signC").value = cmyk.c;
    $("signM").value = cmyk.m;
    $("signY").value = cmyk.y;
    $("signK").value = cmyk.k;
}

function syncSpecialColorUI() {
    const hex = sanitizeHexColor(APP.project.specialColor, "#d9d9d9");
    APP.project.specialColor = hex;
    $("specialColor").value = hex;
    const cmyk = hexToCmyk(hex);
    $("specialC").value = cmyk.c;
    $("specialM").value = cmyk.m;
    $("specialY").value = cmyk.y;
    $("specialK").value = cmyk.k;
}

/* ---------- Logo（預設 repo 內 KMB.svg；上載只限今次瀏覽） ---------- */

function loadDefaultLogo() {
    const img = new Image();
    img.onload = () => { setLogoImage(img); generatePreview(); };
    img.src = "assets/kmb-logo.svg";
    const bbiImg = new Image();
    bbiImg.onload = () => { setBbiImage(bbiImg); generatePreview(); };
    bbiImg.src = "assets/bbi-logo.svg";
    if (document.fonts && document.fonts.load) {
        Promise.all([
            document.fonts.load('16px "Noto Serif TC"'),
            document.fonts.load('bold 16px "Noto Serif TC"'),
            document.fonts.load('96px "FZZJ-XZJB"')
        ]).then(() => generatePreview()).catch(() => {});
    }
    const hwImg = new Image();
    hwImg.onload = () => { setHighwayImage(hwImg); generatePreview(); };
    [["tunnel", "assets/tunnel.svg"], ["hospital", "assets/hospital.svg"],
     ["hotel", "assets/hotel.svg"], ["mtr", "assets/mtr-logo.svg"],
     ["kcr", "assets/kcr-logo.svg"]]
        .forEach(([type, src]) => {
            const img = new Image();
            img.onload = () => { setIconImage(type, img); generatePreview(); };
            img.src = src;
        });
    hwImg.src = "assets/highway-sign.png";
}

/* 動態選項一律以 DOM + textContent 建立，外部資料（API／匯入）
   的文字永不拼入 innerHTML */
function fillSelectOptions(select, items) {
    select.replaceChildren();
    items.forEach(item => {
        const option = document.createElement("option");
        option.value = String(item.value);
        option.textContent = String(item.label);
        if (item.selected) option.selected = true;
        select.appendChild(option);
    });
}

/* 站點索引（快取或檔案）逐項驗證型別，畸形項目丟棄 */
function cleanStopIndex(value) {
    if (!Array.isArray(value)) return [];
    return value.filter(s => s && typeof s === "object" &&
        !Array.isArray(s) && typeof s.tc === "string" && s.tc.trim() &&
        typeof s.lat === "number" && Number.isFinite(s.lat) &&
        Math.abs(s.lat) <= 90 &&
        typeof s.long === "number" && Number.isFinite(s.long) &&
        Math.abs(s.long) <= 180)
        .map(s => ({
            tc: s.tc.trim().slice(0, 300),
            en: typeof s.en === "string" ? s.en.trim().slice(0, 500) : "",
            co: typeof s.co === "string" ? s.co.trim().slice(0, 100) : "",
            lat: s.lat, long: s.long
        }));
}

function updateStatus(message, type) {
    const el = $("searchStatus");
    el.innerText = message;
    el.className = "status" + (type ? ` status-${type}` : "");
}

/* ---------- 事件 ---------- */

function bindEvents() {
    const themeBtn = $("themeToggle");
    const syncThemeBtn = () => {
        const dark = document.documentElement.dataset.theme === "dark";
        const sun = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
        const moon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
        themeBtn.innerHTML =
            `<span class="theme-icon${dark ? "" : " active"}">${sun}</span>` +
            `<span class="theme-track"><span class="theme-knob${dark ? " on" : ""}"></span></span>` +
            `<span class="theme-icon${dark ? " active" : ""}">${moon}</span>`;
        themeBtn.title = dark ? "淺色模式" : "深色模式";
        themeBtn.setAttribute("aria-label", themeBtn.title);
    };
    syncThemeBtn();
    themeBtn.addEventListener("click", () => {
        const next = document.documentElement.dataset.theme === "dark"
            ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem("rmg-theme", next); } catch (e) {}
        syncThemeBtn();
    });
    $("searchBtn").addEventListener("click", searchRoute);
    /* ---------- 香港巴士大典已取消路線匯入 ---------- */
    const applyHkbusVersions = () => {
        const data = APP.hkbusData;
        if (!data) return;
        const rv = data.routeVersions[+$("hkbusRouteVersion").value || 0];
        const tv = data.timetableVersions[+$("hkbusTtVersion").value || 0];
        const fv = data.fareVersions[+$("hkbusFareVersion").value || 0];
        const p = APP.project;
        const toEntries = stops => {
            const entries = [];
            stops.forEach(s => {
                if (fv && fv.section && s.tc === fv.section.from &&
                    /分段/.test(s.remark || ""))
                    entries.push({ type: "section", tc: "", en: "" });
                const e = stopToEntry(s);
                if (s.mtr && e.type === "stop") e.type = "mtr";
                entries.push(e);
            });
            return entries;
        };
        p.outbound = toEntries(rv.outbound);
        p.inbound = toEntries(rv.inbound);
        const circ = !rv.inbound.length && rv.outbound.length > 2 &&
            (rv.outbound[0].tc === rv.outbound[rv.outbound.length - 1].tc ||
             /循環/.test(rv.label + data.title));
        p.layout = rv.inbound.length ? "dual" : circ ? "circular" : "single";
        const first = rv.outbound[0];
        const last = rv.outbound[rv.outbound.length - 1];
        p.terminusTop = { tc: first.tc, en: first.en || "" };
        p.terminusBottom = { tc: last.tc, en: last.en || "" };
        if (tv) {
            p.timetableText = tv.text;
            p.showFreq = /\|\s*\d/.test(tv.text);
        }
        if (fv && fv.fullFare != null) {
            p.fareText = fv.fullFare === 0
                ? "全程 | Full Fare | 免費"
                : `全程 | Full Fare | $${fv.fullFare.toFixed(1)}`;
            if (fv.sections && fv.sections.length) {
                fv.sections.forEach(sec => {
                    p.fareText += `\n${sec.from}往${sec.to} | ${sec.from} | $${sec.fare.toFixed(1)}`;
                });
            } else if (fv.section) {
                const fromStop = rv.outbound.find(s => s.tc === fv.section.from);
                p.fareText += `\n${fv.section.from}往${last.tc} | From ${fromStop && fromStop.en ? fromStop.en : fv.section.from} | $${fv.section.fare.toFixed(1)}`;
            }
        }
        if (data.interchangeText) p.interchangeText = data.interchangeText;
        const eff = data.dateOf(rv.label) || (tv && data.dateOf(tv.label)) ||
            (fv && data.dateOf(fv.label));
        if (eff) p.effectiveDate = eff;
        projectToUI();
        generatePreview();
    };
    $("hkbusRouteVersion").addEventListener("change", () => {
        /* 走線版本日期同步揀返同年代時間表 */
        const data = APP.hkbusData;
        if (data) {
            const rv = data.routeVersions[+$("hkbusRouteVersion").value || 0];
            const date = data.dateOf(rv.label);
            const ti = data.timetableVersions.findIndex(v =>
                data.dateOf(v.label) === date);
            if (ti >= 0) $("hkbusTtVersion").value = ti;
        }
        applyHkbusVersions();
    });
    ["hkbusTtVersion", "hkbusFareVersion"].forEach(id =>
        $(id).addEventListener("change", applyHkbusVersions));
    $("hkbusImportBtn").addEventListener("click", async () => {
        const url = $("hkbusUrl").value.trim();
        const status = $("hkbusStatus");
        if (!url) { status.textContent = "請先貼上路線頁面連結。"; return; }
        const btn = $("hkbusImportBtn");
        if (btn.dataset.armed !== url) {
            btn.dataset.armed = url;
            btn.textContent = "確認清除並匯入";
            status.textContent = "提示：使用此功能將會直接清除現在上述項目填寫的任何資訊，並以匯入的已取消路線資料取代。確定請再按「確認清除並匯入」。";
            return;
        }
        btn.dataset.armed = "";
        btn.textContent = "匯入";
        status.textContent = "讀取中…";
        try {
            const data = await HkbusImport.importFromUrl(url);
            APP.hkbusData = data;
            const p = defaultProject();
            p.routeNo = data.routeNo;
            /* 營運公司：hkbus data 代碼優先，其次標題／內文；
               唔吻合網站預設（中巴等）轉空白，唔預設九巴 */
            const codeMap = { KMB: "kmb", LWB: "lwb", CTB: "ctb",
                NWFB: "nwfb", NLB: "nlb", MTR: "mtr", KCR: "kcr" };
            const presetKey = codeMap[data.operatorCode] ||
                (/龍運/.test(data.title) ? "lwb" :
                 /城巴/.test(data.title) ? "ctb" :
                 /新巴/.test(data.title) ? "nwfb" :
                 /嶼巴|新大嶼山/.test(data.title) ? "nlb" :
                 /港鐵/.test(data.title) ? "mtr" :
                 /九廣/.test(data.title) ? "kcr" :
                 /九巴/.test(data.title) ? "kmb" : "blank");
            applyCompanyPreset(p, presetKey);
            APP.project = p;
            APP.circularStops = null;
            APP.editTarget = "outbound";
            $("editTarget").value = "outbound";
            const fill = (id, versions) => {
                fillSelectOptions($(id), versions.length
                    ? versions.map((v, i) => ({ value: i, label: v.label }))
                    : [{ value: 0, label: "（無資料）" }]);
            };
            fill("hkbusRouteVersion", data.routeVersions);
            fill("hkbusTtVersion", data.timetableVersions);
            fill("hkbusFareVersion", data.fareVersions);
            if (data.defaults) {
                $("hkbusRouteVersion").value = data.defaults.route;
                $("hkbusTtVersion").value = data.defaults.tt;
                $("hkbusFareVersion").value = data.defaults.fare;
            }
            applyHkbusVersions();
            loadPresetLogo();
            const rv = data.routeVersions[data.defaults ? data.defaults.route : 0];
            const noEn = [...rv.outbound, ...rv.inbound]
                .filter(s => !s.en).length;
            status.textContent = `已匯入「${data.title}」：走線 ${data.routeVersions.length} 個版本、時間表 ${data.timetableVersions.length} 個、收費 ${data.fareVersions.length} 個，可在上方下拉列表自選` +
                (noEn ? `；目前版本 ${noEn} 站未找到英文名` : "") +
                "。生效日期已按所選版本同步。資料請自行核對。";
        } catch (err) {
            status.textContent = err.message || "匯入失敗。";
        }
    });

    let etaTimer = null, etaBlinkTimer = null, etaOn = false;
    APP.refreshEtaIfOn = async () => {
        if (!etaOn) return;
        setEtaOverlay(null); /* 切換路線即刻清舊數據，唔錯配 */
        generatePreview();
        await refreshEta();
    };
    /* 全線實時到站：兩方向所有巴士推算位置，唔使揀站 */
    const updateEtaFocus = () => {
        if (!APP.etaData) return;
        let buses;
        if (APP.project.layout === "circular" &&
            APP.etaData.outbound.length >
                EtaApi.stopEntries(APP.project.outbound).length) {
            /* 循環線全程一條站序推算，再按位置分左右欄 */
            const n = EtaApi.stopEntries(APP.project.outbound).length;
            buses = { outbound: [], inbound: [] };
            EtaApi.busPositions(APP.etaData.outbound).forEach(b => {
                if (b.pos < n - 0.5) buses.outbound.push(b);
                else buses.inbound.push({ ...b, pos: b.pos - (n - 1) });
            });
        } else {
            buses = {
                outbound: EtaApi.busPositions(APP.etaData.outbound),
                inbound: EtaApi.busPositions(APP.etaData.inbound)
            };
        }
        setEtaOverlay(buses);
        $("etaInfo").hidden = false;
        $("etaInfo").textContent =
            "全線巴士位置測試中，位置按各站實時到站資料推算，非 GPS，資料不保證準確。";
    };
    const refreshEta = async () => {
        uiToProject();
        if (!APP.project.routeNo || !APP.project.outbound.length) {
            updateStatus("請先搜尋路線，才可顯示全線巴士位置。", "error");
            return false;
        }
        try {
            const data = await EtaApi.fetchEtas(APP.project,
                selectedVariant("O"), selectedVariant("I"));
            APP.etaData = data;
            updateEtaFocus();
            const now = new Date();
            $("etaUpdatedAt").textContent =
                `最近更新 ${String(now.getHours()).padStart(2, "0")}:` +
                `${String(now.getMinutes()).padStart(2, "0")}:` +
                `${String(now.getSeconds()).padStart(2, "0")}`;
            generatePreview();
            return true;
        } catch (err) {
            updateStatus("全線巴士位置載入失敗：" + err.message, "error");
            return false;
        }
    };
    $("displayBtn").addEventListener("click", async () => {
        uiToProject();
        if (!APP.project.routeNo || !APP.project.outbound.length) {
            updateStatus("請先搜尋路線，才可開啟動態顯示屏。", "error");
            return;
        }
        /* 先同步開新分頁再編碼：await 之後才 window.open，
           手機 Safari 會當彈出視窗封鎖 */
        const win = window.open("", "_blank");
        displaySessionId = Date.now().toString(36) + "-" +
            Math.random().toString(36).slice(2, 10);
        const openedAt = Date.now();
        publishDisplaySync(openedAt);
        const url = "display.html#p=" +
            await encodeShare(cloneProject(APP.project)) +
            "&d=" + displaySessionId + "&at=" + openedAt;
        if (win) win.location.href = url;
        else updateStatus("瀏覽器封鎖了新分頁，請允許此網站開啟彈出視窗後再試。", "error");
    });
    $("etaRefreshBtn").addEventListener("click", async () => {
        if (!etaOn) { $("etaOverlayBtn").click(); return; }
        await refreshEta();
    });
    $("etaOverlayBtn").addEventListener("click", async () => {
        etaOn = !etaOn;
        $("etaOverlayBtn").textContent = etaOn
            ? "關閉巴士位置" : "全線巴士位置";
        if (etaOn) {
            if (!(await refreshEta())) { etaOn = false;
                $("etaOverlayBtn").textContent = "全線巴士位置"; return; }
            etaTimer = setInterval(refreshEta, 15000);
        } else {
            clearInterval(etaTimer);
            $("etaInfo").hidden = true;
            setEtaOverlay(null);
            $("etaUpdatedAt").textContent = "";
            generatePreview();
        }
    });
    const refreshStopIndex = async () => {
        const [tdText, kmb] = await Promise.all([
            fetch("https://static.data.gov.hk/td/pt-headway-tc/stops.txt")
                .then(r => r.text()),
            fetch("https://data.etabus.gov.hk/v1/transport/kmb/stop")
                .then(r => r.json())
        ]);
        const enByTc = {};
        (kmb.data || []).forEach(s => {
            if (!enByTc[s.name_tc])
                enByTc[s.name_tc] = s.name_en.toLowerCase()
                    .replace(/\b\w/g, c => c.toUpperCase());
        });
        const out = [], seen = new Set();
        tdText.split("\n").slice(1).forEach(line => {
            const m = line.match(/^(\d+),"(.*)",([\d.]+),([\d.]+),/);
            if (!m) return;
            m[2].split("|").forEach(part => {
                const pm = part.trim().match(/^\[([^\]]+)\]\s*(.*)$/);
                if (!pm) return;
                const tc = pm[2].split(",")[0].replace(/<BR>/g, "").trim();
                const key = tc + m[3].slice(0, 7) + m[4].slice(0, 8);
                if (!tc || seen.has(key)) return;
                seen.add(key);
                out.push({ tc, en: enByTc[tc] || "", co: pm[1],
                    lat: +m[3], long: +m[4] });
            });
        });
        /* 與內置完整索引合併，避免更新後遺失小巴／城巴／嶼巴站 */
        try {
            const base = await (await fetch("assets/stop-index.json")).json();
            const have = new Set(out.map(x => x.tc + x.lat.toFixed(4) + x.long.toFixed(4)));
            cleanStopIndex(base).forEach(x => {
                const k = x.tc + (+x.lat).toFixed(4) + (+x.long).toFixed(4);
                if (!have.has(k)) out.push(x);
            });
        } catch (e) {}
        let saved = false;
        if (out.length > 1000) {
            try {
                localStorage.setItem("rmg-stop-index-v2", JSON.stringify(out));
                saved = true;
                setStorageWarning("stopIndex", null);
            } catch (e) {
                setStorageWarning("stopIndex",
                    storageFailureText("全港站點索引"));
            }
            stopIndex = out;
        } else {
            setStorageWarning("stopIndex",
                "全港站點索引資料不完整，未有儲存，現有索引保持不變。");
        }
        return { count: out.length, saved };
    };
    $("refreshDataBtn").addEventListener("click", async () => {
        const btn = $("refreshDataBtn");
        btn.disabled = true;
        updateStatus("更新資料中…");
        try {
            const counts = await BusApi.refreshAll();
            await GovData.clearCache();
            const stopIndexResult = await refreshStopIndex();
            counts["全港站點"] = stopIndexResult.count;
            const summary = Object.entries(counts)
                .map(([k, v]) => `${k} ${v}`).join("、");
            if (stopIndexResult.saved) {
                updateStatus("資料已更新：" + summary +
                    "；運輸署時間表／車費快取已清除，下次載入取得最新資料。", "success");
            } else {
                updateStatus("資料已取得：" + summary +
                    "；但全港站點索引未能儲存到瀏覽器（儲存空間可能已滿或被封鎖），" +
                    "只在目前頁面有效，重新載入後會回復舊索引。", "error");
            }
            if ($("routeInput").value.trim()) await searchRoute();
        } catch (err) {
            updateStatus("更新失敗：" + err.message, "error");
        } finally { btn.disabled = false; }
    });
    $("routeInput").addEventListener("keydown", e => {
        if (e.key === "Enter") searchRoute();
    });
    $("outboundSelect").addEventListener("change", async () => {
        APP.loading = true;
        try {
            syncInboundSelection();
            await loadOutbound();
            if (APP.project.layout === "dual") await loadInbound();
        } catch (err) {
            updateStatus(`載入失敗：${err.message}`, "error");
        } finally {
            /* 部分失敗（例如去程成功、回程失敗）都要重置，
               否則之後編輯／草稿儲存會被 loading 旗標擋住 */
            APP.loading = false;
        }
        projectToUI();
        generatePreview();
        if (APP.refreshEtaIfOn) APP.refreshEtaIfOn();
    });
    $("returnSelect").addEventListener("change", async () => {
        APP.loading = true;
        try {
            await loadInbound();
        } catch (err) {
            updateStatus(`載入失敗：${err.message}`, "error");
        } finally {
            APP.loading = false;
        }
        projectToUI();
        generatePreview();
        if (APP.refreshEtaIfOn) APP.refreshEtaIfOn();
    });
    $("loopPoint").addEventListener("change", () => {
        const idx = Number($("loopPoint").value);
        if (APP.circularStops && idx > 0) {
            applyCircularSplit(idx);
            projectToUI();
            generatePreview();
        }
    });
    $("layoutMode").addEventListener("change", () => {
        uiToProject();
        $("loopPointRow").hidden = APP.project.layout !== "circular";
        if (APP.project.layout === "circular" &&
            APP.project.outbound.length > 2) {
            enableCircular();
            return;
        }
        if (APP.project.layout === "special") {
            if (!APP.project.terminusTopLeft.tc)
                APP.project.terminusTopLeft = { ...APP.project.terminusTop };
            if (!APP.project.terminusBottomLeft.tc)
                APP.project.terminusBottomLeft = { ...APP.project.terminusBottom };
            projectToUI();
        }
        generatePreview();
    });
    ["signColor", "terminusTopTC", "terminusTopEN", "terminusBottomTC",
     "terminusBottomEN", "terminusTopLeftTC", "terminusTopLeftEN",
     "terminusBottomLeftTC", "terminusBottomLeftEN", "specialLabelTop",
     "specialLabelBottom", "leftSign", "welcomeTc", "welcomeEn",
     "hotlineTc", "hotlineEn", "hotlineNumber", "websiteText", "entryList", "timetableText",
     "fareMode", "showFreq", "timetableMode", "hideSupplement", "hideTermini", "terminusSplit", "fareText", "interchangeText", "fareNoteText", "effectiveDate"]
        .forEach(id => $(id).addEventListener("input", schedulePreview));

    const renderEntryRows = APP.renderEntryRows = () => {
        uiToProject();
        const box = $("entryRows");
        box.replaceChildren();
        APP.project[APP.editTarget].forEach((entry, i) => {
            const row = document.createElement("div");
            row.className = "entry-row" + (entry.manual ? " manual" : "");
            const input = document.createElement("input");
            input.type = "text";
            input.value = serializeEntries([entry]).replace(/\n/g, " ");
            input.addEventListener("change", () => {
                const parsed = parseEntries(input.value, [entry]);
                if (parsed.length) APP.project[APP.editTarget][i] = parsed[0];
                $("entryList").value = serializeEntries(APP.project[APP.editTarget]);
                generatePreview();
            });
            const mk = (label, fn) => {
                const b = document.createElement("button");
                b.textContent = label;
                b.className = "entry-icon-btn";
                b.title = label === "↑" ? "上移" : label === "↓" ? "下移" : "刪除";
                b.setAttribute("aria-label", b.title);
                b.addEventListener("click", () => { fn();
                    $("entryList").value = serializeEntries(APP.project[APP.editTarget]);
                    renderEntryRows(); generatePreview(); });
                return b;
            };
            const arr = APP.project[APP.editTarget];
            row.append(input,
                mk("↑", () => { if (i > 0) [arr[i-1], arr[i]] = [arr[i], arr[i-1]]; }),
                mk("↓", () => { if (i < arr.length-1) [arr[i+1], arr[i]] = [arr[i], arr[i+1]]; }),
                mk("✕", () => arr.splice(i, 1)));
            box.appendChild(row);
        });
        const add = document.createElement("button");
        add.textContent = "加入一站";
        add.addEventListener("click", () => {
            APP.project[APP.editTarget].push({ type: "stop", tc: "新站", en: "" });
            $("entryList").value = serializeEntries(APP.project[APP.editTarget]);
            renderEntryRows(); generatePreview();
        });
        box.appendChild(add);
    };
    let stopIndex = null;
    /* 站點搜尋排序：完全相同／開頭相同優先，有英文名優先，
       同名近距離重複站（不同公司來源）合併顯示，缺英文名時借用重複站英文名 */
    const rankStopHits = (index, q) => {
        const norm = s => (s || "").toLowerCase()
            .replace(/[\s　,，/／\-－()（）]/g, "");
        const baseName = tc => norm((tc || "").trim().split("/")[0]
            .split(/[,，]/)[0]);
        const score = s => {
            const tc = (s.tc || "").trim().toLowerCase();
            const en = (s.en || "").trim().toLowerCase();
            const one = v => !v ? 9 : v === q ? 0 :
                v.startsWith(q) ? 1 : v.includes(q) ? 2 : 9;
            return Math.min(one(tc), one(en));
        };
        const hits = index
            .filter(s => (s.tc || "").toLowerCase().includes(q) ||
                (s.en || "").toLowerCase().includes(q))
            .map(s => ({ ...s, tc: (s.tc || "").trim(),
                en: (s.en || "").trim() }))
            .sort((a, b) => score(a) - score(b) ||
                (a.en ? 0 : 1) - (b.en ? 0 : 1) ||
                a.tc.length - b.tc.length ||
                a.tc.localeCompare(b.tc, "zh-Hant"));
        const out = [];
        for (const s of hits) {
            const dup = out.find(k => baseName(k.tc) === baseName(s.tc) &&
                Math.abs(k.lat - s.lat) < 0.001 &&
                Math.abs(k.long - s.long) < 0.001);
            if (dup) {
                if (!dup.en && s.en)
                    dup.en = s.en.split(",")[0].trim();
                continue;
            }
            if (out.length < 12) out.push(s);
        }
        return out;
    };
    $("stopSearch").addEventListener("input", async e => {
        const q = e.target.value.trim().toLowerCase();
        const box = $("stopResults");
        if (q.length < 1) { box.replaceChildren(); return; }
        if (!stopIndex) {
            box.textContent = "載入全港站點資料…";
            try {
                const cached = localStorage.getItem("rmg-stop-index-v2");
                stopIndex = cached ? cleanStopIndex(JSON.parse(cached)) : [];
            } catch (e) {
                stopIndex = [];
            }
            if (!stopIndex.length) {
                stopIndex = cleanStopIndex(
                    await (await fetch("assets/stop-index.json")).json());
            }
        }
        const hits = rankStopHits(stopIndex, q);
        box.replaceChildren();
        hits.forEach(s => {
            const b = document.createElement("button");
            b.className = "stop-result";
            b.textContent = `${s.tc}${s.en ? " " + s.en : ""} `;
            const small = document.createElement("small");
            small.textContent = `${s.co} · ${s.lat}, ${s.long}`;
            b.appendChild(small);
            b.addEventListener("click", () => {
                uiToProject();
                APP.project[APP.editTarget].push({ type: "stop",
                    tc: s.tc, en: s.en || "", lat: s.lat, long: s.long,
                    manual: true });
                $("entryList").value =
                    serializeEntries(APP.project[APP.editTarget]);
                generatePreview();
                if (!$("entryRows").hidden) renderEntryRows();
                box.replaceChildren();
                e.target.value = "";
            });
            box.appendChild(b);
        });
        if (!hits.length) box.textContent = "找不到相符站點。";
    });
    $("entryModeBtn").addEventListener("click", () => {
        const rows = $("entryRows"), ta = $("entryList");
        const showRows = rows.hidden;
        rows.hidden = !showRows;
        ta.hidden = showRows;
        $("entryModeBtn").textContent = showRows ? "文字編輯" : "逐站編輯";
        if (showRows) renderEntryRows();
    });
    $("editTarget").addEventListener("change", e => {
        uiToProject();
        APP.editTarget = e.target.value;
        $("entryList").value = serializeEntries(APP.project[APP.editTarget]);
        if (!$("entryRows").hidden) renderEntryRows();
        generatePreview();
    });

    document.querySelectorAll(".insert-btn").forEach(btn => {
        btn.addEventListener("click", () => insertMarker(btn.dataset.prefix));
    });

    $("signCustomColor").addEventListener("input", e => {
        APP.project.signCustomColor = e.target.value;
        APP.project.signColor = "custom";
        $("signColor").value = "custom";
        syncSignColorUI();
        schedulePreview();
    });
    ["signC", "signM", "signY", "signK"].forEach(id => {
        $(id).addEventListener("input", () => {
            APP.project.signCustomColor = cmykToHex(
                $("signC").value, $("signM").value,
                $("signY").value, $("signK").value);
            APP.project.signColor = "custom";
            $("signColor").value = "custom";
            $("signCustomColor").value = APP.project.signCustomColor;
            schedulePreview();
        });
    });
    $("specialColor").addEventListener("input", e => {
        APP.project.specialColor = e.target.value;
        syncSpecialColorUI();
        schedulePreview();
    });
    ["specialC", "specialM", "specialY", "specialK"].forEach(id => {
        $(id).addEventListener("input", () => {
            APP.project.specialColor = cmykToHex(
                $("specialC").value, $("specialM").value,
                $("specialY").value, $("specialK").value);
            $("specialColor").value = APP.project.specialColor;
            schedulePreview();
        });
    });
    $("resetSectionColors").addEventListener("click", () => {
        APP.project.sectionColors = SECTION_COLORS.slice();
        buildSectionColorUI();
        generatePreview();
    });
    $("companyPreset").addEventListener("change", e => {
        applyCompanyPreset(APP.project, e.target.value);
        projectToUI();
        loadPresetLogo();
        generatePreview();
    });
    $("logoUpload").addEventListener("change", e => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const img = new Image();
        img.onload = () => {
            APP.project.logoBlank = false;
            setLogoImage(img);
            generatePreview();
            updateStatus("已更換 Logo（只限今次瀏覽，不會隨 JSON export 保存，匯入後需重新上載）。", "success");
        };
        img.onerror = () => updateStatus("Logo 圖片讀取失敗，請用 SVG 或 PNG。", "error");
        /* 上載 SVG 無 width/height 時瀏覽器當 300x150，
           長寬比錯會拉伸：按 viewBox 補尺寸，contain 置中 */
        if (/svg/i.test(file.type) || /\.svg$/i.test(file.name)) {
            file.text().then(text => {
                const vb = text.match(/viewBox\s*=\s*["'][\d.\-\s,]+\s([\d.]+)[\s,]+([\d.]+)["']/);
                if (vb && !/<svg[^>]*\swidth\s*=/.test(text))
                    text = text.replace(/<svg/, `<svg width="${vb[1]}" height="${vb[2]}" preserveAspectRatio="xMidYMid meet"`);
                img.src = URL.createObjectURL(
                    new Blob([text], { type: "image/svg+xml" }));
            }).catch(() => { img.src = URL.createObjectURL(file); });
        } else img.src = URL.createObjectURL(file);
    });
    $("resetLogo").addEventListener("click", () => {
        APP.project.logoBlank = false;
        $("logoUpload").value = "";
        loadDefaultLogo();
    });

    $("osmBtn").addEventListener("click", addOsmStreets);
    $("govDataBtn").addEventListener("click", loadGovData);
    const downloadClean = fn => {
        uiToProject();
        setEtaOverlay(null); /* 匯出唔包實時 Overlay */
        drawRouteMap(APP.ctx, APP.project);
        fn(APP.canvas, APP.project.routeNo);
        if (APP.etaData && $("etaOverlayBtn").textContent.includes("關閉"))
            updateEtaFocus();
        generatePreview();
    };
    $("downloadSvgBtn").addEventListener("click", () => {
        uiToProject();
        setEtaOverlay(null);
        downloadVectorSVG(APP.project, APP.project.routeNo);
        if (APP.etaData && $("etaOverlayBtn").textContent.includes("關閉"))
            updateEtaFocus();
        generatePreview();
    });
    $("shareLinkBtn").addEventListener("click", async () => {
        uiToProject();
        const url = location.origin + location.pathname +
            "#p=" + await encodeShare(cloneProject(APP.project));
        try {
            await navigator.clipboard.writeText(url);
            $("shareStatus").textContent = "分享連結已複製，開啟連結即可還原此路線圖。";
        } catch (e) {
            $("shareStatus").textContent = url;
        }
    });
    $("downloadPngBtn").addEventListener("click", () => downloadClean(() => downloadPNG(APP.project, APP.project.routeNo)));
    $("downloadPdfBtn").addEventListener("click", () => downloadClean(() => downloadPDF1200(APP.project, APP.project.routeNo)));

    $("dbAddBtn").addEventListener("click", () => {
        uiToProject();
        if (!APP.project.routeNo) {
            dbStatus("請先輸入路線號碼。", "error");
            return;
        }
        let result;
        try {
            result = RouteDatabase.upsert(APP.project);
        } catch (err) {
            dbStatus(err.message, "error");
            return;
        }
        renderDatabaseList();
        reportDatabaseSave(result.saved, result.action === "added"
            ? `已加入路線 ${APP.project.routeNo} 到資料庫。`
            : `已更新資料庫內的路線 ${APP.project.routeNo}。`);
    });
    $("dbBatchPngBtn").addEventListener("click", async () => {
        const routes = RouteDatabase.list();
        if (!routes.length) { dbStatus("資料庫是空的。", "error"); return; }
        dbStatus(`正在匯出 ${routes.length} 條路線…`);
        await downloadBatchPNG(routes.map(r =>
            sanitizeProjectData(r, { requireRouteNo: true })).filter(Boolean));
        dbStatus(`已匯出 ${routes.length} 條路線 PNG。`, "success");
    });
    $("dbBatchPdfBtn").addEventListener("click", async () => {
        const routes = RouteDatabase.list();
        if (!routes.length) { dbStatus("資料庫是空的。", "error"); return; }
        dbStatus(`正在匯出 ${routes.length} 條路線 PDF…`);
        await downloadBatchPDF(routes.map(r =>
            sanitizeProjectData(r, { requireRouteNo: true })).filter(Boolean));
        dbStatus(`已匯出 ${routes.length} 條路線 PDF。`, "success");
    });
    $("dbExportBtn").addEventListener("click", () => {
        uiToProject();
        let saved = true;
        if (APP.project.routeNo && APP.project.outbound.length) {
            try {
                saved = RouteDatabase.upsert(APP.project).saved;
            } catch (err) {
                dbStatus(err.message, "error");
                return;
            }
            renderDatabaseList();
        }
        if (!RouteDatabase.list().length) {
            dbStatus("資料庫是空的，請先加入至少一條路線。", "error");
            return;
        }
        const exported = RouteDatabase.exportFile();
        reportDatabaseSave(saved,
            `已匯出資料庫檔案：共 ${exported.routeCount} 條路線，匯出時間 ${exported.exportedAtLocal}。`,
            `資料庫檔案已匯出（共 ${exported.routeCount} 條路線），` +
            "但瀏覽器內的資料庫未能儲存，重新載入後可能回復舊版本；請保留剛匯出的檔案。");
    });
    $("dbImportBtn").addEventListener("click", () => $("dbImportFile").click());
    $("dbImportFile").addEventListener("change", async e => {
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        try {
            const result = await RouteDatabase.importFile(file);
            renderDatabaseList();
            reportDatabaseSave(result.saved,
                `匯入完成：該 JSON 內含 ${result.routeCount} 條路線，匯出時間 ${result.exportedAtText}；新增 ${result.added} 條、更新 ${result.updated} 條，資料庫現有 ${result.total} 條路線。`,
                `已讀取該 JSON（內含 ${result.routeCount} 條路線；新增 ${result.added} 條、更新 ${result.updated} 條），但未能儲存到瀏覽器，重新載入後會消失；請立即匯出資料庫檔案備份。`);
        } catch (err) {
            dbStatus(err.message, "error");
        }
    });
    const importDatabaseFromUrl = async () => {
        const input = $("dbImportUrl");
        const btn = $("dbImportUrlBtn");
        const url = input.value.trim();
        if (!url) {
            dbStatus("請先貼上 JSON 直接檔案網址。", "error");
            input.focus();
            return;
        }
        btn.disabled = true;
        dbStatus("正在由網址讀取 JSON 資料庫…");
        try {
            const result = await RouteDatabase.importUrl(url);
            input.value = "";
            renderDatabaseList();
            reportDatabaseSave(result.saved,
                `匯入完成：該 JSON 內含 ${result.routeCount} 條路線，匯出時間 ${result.exportedAtText}；新增 ${result.added} 條、更新 ${result.updated} 條，資料庫現有 ${result.total} 條路線。`,
                `已讀取該 JSON（內含 ${result.routeCount} 條路線；新增 ${result.added} 條、更新 ${result.updated} 條），但未能儲存到瀏覽器，重新載入後會消失；請立即匯出資料庫檔案備份。`);
        } catch (err) {
            dbStatus(err.message || "由網址讀取失敗。", "error");
        } finally {
            btn.disabled = false;
        }
    };
    $("dbImportUrlBtn").addEventListener("click", importDatabaseFromUrl);
    $("dbImportUrl").addEventListener("keydown", e => {
        if (e.key === "Enter") importDatabaseFromUrl();
    });
}

function insertMarker(prefix) {
    const ta = $("entryList");
    const start = ta.selectionStart;
    if (prefix === "---") {
        const lineStart = ta.value.lastIndexOf("\n", start - 1) + 1;
        ta.value = ta.value.slice(0, lineStart) + "---\n" + ta.value.slice(lineStart);
        ta.focus();
        ta.selectionStart = ta.selectionEnd = lineStart + 4;
    } else {
        const lineStart = ta.value.lastIndexOf("\n", start - 1) + 1;
        const existing = ta.value[lineStart];
        if (["@", "^", "#", "&", "+", "="].includes(existing)) {
            ta.value = ta.value.slice(0, lineStart) + prefix + ta.value.slice(lineStart + 1);
        } else {
            ta.value = ta.value.slice(0, lineStart) + prefix + ta.value.slice(lineStart);
        }
        ta.focus();
        ta.selectionStart = ta.selectionEnd = start + 1;
    }
    schedulePreview();
}

/* ---------- 搜尋與載入 ---------- */

function variantLabel(v) {
    const special = APP.project.company === "KMB" && Number(v.service_type) > 1
        ? `（特別班次 ${v.service_type}）` : "";
    const region = v.regionLabel ? `（${v.regionLabel}）` : "";
    return `${v.orig_tc} → ${v.dest_tc}${special}${region}`;
}

async function searchRoute() {
    const routeNo = $("routeInput").value.trim().toUpperCase();
    if (!routeNo) {
        updateStatus("請輸入路線號碼。", "error");
        return;
    }
    updateStatus(`搜尋路線 ${routeNo} 中…`);
    $("searchBtn").disabled = true;
    let loadStarted = false;
    try {
        const company = $("companySelect").value;
        const variants = await BusApi.getRouteVariants(company, routeNo);
        if (!variants.length) {
            const similar = await BusApi.getSimilarRoutes(company, routeNo);
            updateStatus(`找不到路線 ${routeNo}` +
                (similar.length ? `，相近路線：${similar.join("、")}` : "。"), "error");
            return;
        }
        APP.variants = variants;
        const outbound = variants.filter(v => v.bound === "O");
        const inbound = variants.filter(v => v.bound === "I");

        fillSelectOptions($("outboundSelect"),
            outbound.map((v, i) => ({ value: i, label: variantLabel(v) })));
        fillSelectOptions($("returnSelect"),
            inbound.map((v, i) => ({ value: i, label: variantLabel(v) }))
                .concat([{ value: -1, label: "不使用（單向）" }]));

        APP.project = defaultProject();
        APP.project.routeNo = routeNo;
        APP.project.company = company;
        /* 公司資料跟 open data 來源公司自動套用：九巴數據合併
           龍運按編號特徵分辨；小巴／愉景灣無預設轉空白 */
        applyCompanyPreset(APP.project,
            company === "KMB" ? (isLwbRoute(routeNo) ? "lwb" : "kmb") :
            { CTB: "ctb", NLB: "nlb", MTR: "mtr" }[company] || "blank");
        syncInboundSelection();
        APP.circularStops = null;
        /* 新路線清除舊時間表／車費，避免撈錯上一條 */
        APP.project.timetableText =
            "[星期一至星期五 Mondays to Fridays]\n" +
            "[星期六 Saturdays]\n" +
            "[星期日及假期 Sundays & Holidays]\n";
        APP.project.fareText = "";
        APP.editTarget = "outbound";
        $("editTarget").value = "outbound";

        loadStarted = true;
        APP.loading = true;
        try {
            await loadOutbound();
            if (APP.project.layout === "dual") await loadInbound();
        } finally {
            APP.loading = false;
        }
        projectToUI();
        loadPresetLogo();
        generatePreview();
        if (APP.refreshEtaIfOn) APP.refreshEtaIfOn();
        const outCount = APP.project.outbound.filter(e => e.type !== "section").length;
        const inCount = APP.project.inbound.filter(e => e.type !== "section").length;
        updateStatus(`已載入路線 ${routeNo}：去程 ${outCount} 項` +
            (inCount ? `、回程 ${inCount} 項` : "") +
            `，模式：${{ dual: "雙向", single: "單向", circular: "循環線" }[APP.project.layout]}。`, "success");
    } catch (err) {
        /* 部分失敗（例如去程成功、回程 API 失敗）：先把已載入
           部分同步到 UI 再預覽，避免舊 UI 內容覆寫新項目 */
        if (loadStarted) {
            try { projectToUI(); generatePreview(); } catch (e) {}
        }
        updateStatus(`載入失敗：${err.message}`, "error");
    } finally {
        APP.loading = false;
        $("searchBtn").disabled = false;
    }
}

/* 去程同回程要同一條路線配對（小巴同號跨區唔可以撈亂） */
function syncInboundSelection() {
    const outbound = APP.variants.filter(v => v.bound === "O");
    const inbound = APP.variants.filter(v => v.bound === "I");
    const out = outbound[Number($("outboundSelect").value)] || outbound[0];
    if (!out) return;
    const pairKey = v => v.pairId || v.service_type;
    let idx = inbound.findIndex(v => pairKey(v) === pairKey(out));
    if (idx < 0 && !out.pairId && inbound.length) idx = 0;
    $("returnSelect").value = String(idx);
    const isCircular = idx < 0 && (out.dest_tc || "").includes("循環線");
    APP.project.layout = isCircular ? "circular" : idx >= 0 ? "dual" : "single";
    $("layoutMode").value = APP.project.layout;
    if (APP.project.layout !== "dual") APP.project.inbound = [];
}

function selectedVariant(bound) {
    const list = APP.variants.filter(v => v.bound === bound);
    const select = bound === "O" ? $("outboundSelect") : $("returnSelect");
    const idx = Number(select.value);
    return idx >= 0 ? list[idx] : null;
}

async function loadOutbound() {
    const variant = selectedVariant("O");
    if (!variant) return;
    const stops = await BusApi.getRouteStops(
        APP.project.company || "KMB", APP.project.routeNo, "O", variant.service_type);
    APP.project.terminusTop = { tc: variant.orig_tc, en: variant.orig_en };
    if (APP.project.layout === "circular") {
        APP.circularStops = stops;
        const loopName = (variant.dest_tc || "").replace("（循環線）", "").trim();
        APP.project.terminusBottom = {
            tc: loopName,
            en: (variant.dest_en || "").replace(/\(CIRCULAR\)/i, "").trim()
        };
        const split = splitCircular(stops, loopName);
        APP.project.outbound = split.outbound;
        APP.project.inbound = split.inbound;
        populateLoopPoints(split.loopIndex);
    } else {
        /* 非循環線：清除之前循環點選項 */
        APP.circularStops = null;
        fillSelectOptions($("loopPoint"),
            [{ value: "", label: "自動選擇" }]);
        APP.project.terminusBottom = { tc: variant.dest_tc, en: variant.dest_en };
        APP.project.outbound = stops.map(stopToEntry);
    }
    if (APP.editTarget === "outbound") {
        $("entryList").value = serializeEntries(APP.project.outbound);
    }
    $("terminusTopTC").value = APP.project.terminusTop.tc;
    $("terminusTopEN").value = APP.project.terminusTop.en;
    $("terminusBottomTC").value = APP.project.terminusBottom.tc;
    $("terminusBottomEN").value = APP.project.terminusBottom.en;
    schedulePreview();
}

async function loadInbound() {
    const variant = selectedVariant("I");
    if (!variant) {
        APP.project.inbound = [];
        schedulePreview();
        return;
    }
    const stops = await BusApi.getRouteStops(
        APP.project.company || "KMB", APP.project.routeNo, "I", variant.service_type);
    APP.project.inbound = stops.map(stopToEntry);
    if (APP.editTarget === "inbound") {
        $("entryList").value = serializeEntries(APP.project.inbound);
    }
    schedulePreview();
}

/* 手動開啟循環線：起終點相同，站序分兩欄 */
function enableCircular() {
    let entries = APP.project.outbound.filter(e => e.type !== "section");
    const inboundEntries = APP.project.inbound.filter(e => e.type !== "section");
    if (inboundEntries.length && !APP.circularStops)
        entries = entries.concat(inboundEntries.slice(1));
    if (entries.length < 3) {
        updateStatus("請先搜尋並載入路線，才可開啟循環線。", "error");
        return;
    }
    APP.project.layout = "circular";
    APP.project.terminusBottom = { ...APP.project.terminusTop };
    const stops = entries.map(e => ({
        id: e.stopId, tc: e.tc, en: e.en, lat: e.lat, long: e.long
    }));
    APP.circularStops = stops;
    const split = splitCircular(stops, "");
    APP.project.outbound = split.outbound;
    APP.project.inbound = split.inbound;
    populateLoopPoints(split.loopIndex);
    projectToUI();
    generatePreview();
    updateStatus("已手動開啟循環線：底部總站與頂部相同，請在「循環點」選擇分欄位置。", "success");
}

function populateLoopPoints(selectedIndex) {
    if (!APP.circularStops) return;
    fillSelectOptions($("loopPoint"), APP.circularStops.map((s, i) => ({
        value: i, label: s.tc || "", selected: i === selectedIndex
    })));
}

function applyCircularSplit(idx) {
    const entries = APP.circularStops.map(stopToEntry);
    APP.project.outbound = entries.slice(0, idx + 1);
    let inbound = entries.slice(idx);
    if (inbound.length > 1 &&
        inbound[inbound.length - 1].stopId &&
        inbound[inbound.length - 1].stopId === entries[0].stopId) {
        inbound = inbound.slice(0, -1);
    }
    APP.project.inbound = inbound;
    APP.project.terminusBottom = {
        tc: entries[idx].tc.replace("（循環線）", "").trim(),
        en: entries[idx].en
    };
}

/* ---------- OSM 街道 ---------- */

async function addOsmStreets() {
    uiToProject();
    const targets = APP.project.inbound.length
        ? ["outbound", "inbound"] : ["outbound"];
    const existing = targets.reduce((sum, t) => sum + APP.project[t]
        .filter(e => ["road", "tunnel", "highway"].includes(e.type)).length, 0);
    if (existing && !confirm(`現有 ${existing} 行街道／隧道／公路將被 OSM 結果取代，繼續？`)) {
        return;
    }
    const btn = $("osmBtn");
    btn.disabled = true;
    $("osmStatus").innerText = "向 OpenStreetMap 查詢行車路徑中…";
    $("osmStatus").className = "status";
    try {
        const counts = [];
        for (const target of targets) {
            APP.project[target] = await OsmStreets.addStreets(APP.project[target]);
            counts.push(APP.project[target]
                .filter(e => ["road", "tunnel", "highway"].includes(e.type)).length);
        }
        $("entryList").value = serializeEntries(APP.project[APP.editTarget]);
        generatePreview();
        $("osmStatus").innerText = targets.length > 1
            ? `已加入途經街道／隧道／公路：去程 ${counts[0]} 行、回程 ${counts[1]} 行，請按實際情況增刪修訂。`
            : `已加入 ${counts[0]} 行途經街道／隧道／公路，請按實際情況增刪修訂。`;
        $("osmStatus").className = "status status-success";
    } catch (err) {
        $("osmStatus").innerText = `加入街道失敗：${err.message}`;
        $("osmStatus").className = "status status-error";
    } finally {
        btn.disabled = false;
    }
}

/* ---------- 運輸署開放數據：時間表＋車費 ---------- */

async function loadGovData() {
    uiToProject();
    if (!APP.project.routeNo || !APP.project.outbound.length) {
        govStatus("請先搜尋並載入路線。", "error");
        return;
    }
    const hasTimetableRows = APP.project.timetableText
        .split("\n").some(l => l.includes("|"));
    if ((hasTimetableRows || APP.project.fareText.trim()) &&
        !confirm("現有時間表／收費表內容將被運輸署數據取代，繼續？")) {
        return;
    }
    const btn = $("govDataBtn");
    btn.disabled = true;
    try {
        const result = await GovData.loadRouteData(APP.project,
            msg => govStatus(msg));
        if (result.timetableText) {
            APP.project.timetableText = result.timetableText;
            if (result.fixedOnly) APP.project.showFreq = false;
        }
        let fareNote = "";
        if (result.fares) {
            APP.project.fareText = result.fares.fareText;
            /* 按分段收費位置在去程同回程插入分段界線（取代舊界線） */
            const byDir = result.fares.sectionSeqsByDir ||
                { 1: result.fares.sectionSeqs || [], 2: [] };
            let boundaryCount = 0;
            [["outbound", 1], ["inbound", 2]].forEach(([dir, num]) => {
                const seqs = new Set(byDir[num] || []);
                boundaryCount += seqs.size;
                const rebuilt = [];
                let stopSeq = 0;
                (APP.project[dir] || []).forEach(entry => {
                    if (entry.type === "section") return;
                    if (["stop", "bbi", "hospital", "hotel", "mtr", "kcr"].includes(entry.type)) {
                        stopSeq++;
                        if (seqs.has(stopSeq)) {
                            rebuilt.push({ type: "section", tc: "", en: "" });
                        }
                    }
                    rebuilt.push(entry);
                });
                APP.project[dir] = rebuilt;
            });
            fareNote = `、分段收費 ${result.fares.fareText.split("\n").length} 行` +
                `、分段界線 ${boundaryCount} 條`;
        }
        if (result.effectiveDate) {
            APP.project.effectiveDate = result.effectiveDate;
        }
        projectToUI();
        generatePreview();
        govStatus(`已自動載入時間表${fareNote}，生效日期 ${APP.project.effectiveDate || "—"}，請檢查後再修訂。`, "success");
    } catch (err) {
        govStatus(`載入失敗：${err.message}`, "error");
    } finally {
        btn.disabled = false;
    }
}

function govStatus(message, type) {
    const el = $("govDataStatus");
    el.innerText = message;
    el.className = "status" + (type ? ` status-${type}` : "");
}

/* ---------- 資料庫 UI ---------- */

function dbStatus(message, type) {
    const el = $("dbStatus");
    el.innerText = message;
    el.className = "status" + (type ? ` status-${type}` : "");
}

/* 資料庫寫入結果統一回報：saved=false 時顯示警告並掛頁頂橫額，
   絕不以成功訊息掩蓋配額／封鎖造成的未儲存 */
function reportDatabaseSave(saved, successMessage, failureMessage) {
    if (saved) {
        setStorageWarning("database", null);
        dbStatus(successMessage, "success");
    } else {
        setStorageWarning("database", storageFailureText("資料庫"));
        dbStatus(failureMessage ||
            "已在目前頁面更新資料庫，但未能儲存到瀏覽器（儲存空間可能已滿或被封鎖），" +
            "重新載入後會消失；請立即匯出資料庫檔案備份。", "error");
    }
}

function renderDatabaseList() {
    const routes = RouteDatabase.list();
    const container = $("dbList");
    if (!routes.length) {
        container.innerText = "資料庫暫時是空的。";
        return;
    }
    container.replaceChildren();
    routes.forEach((rawRoute, i) => {
        const route = sanitizeProjectData(rawRoute,
            { requireRouteNo: true });
        if (!route) return;
        const item = document.createElement("div");
        item.className = "db-item";
        const layoutName = { dual: "雙向", single: "單向", circular: "循環線", special: "早晚特別班" }[route.layout] || "";
        const routeEl = document.createElement("span");
        routeEl.className = "db-route";
        routeEl.textContent = route.routeNo;
        const descEl = document.createElement("span");
        descEl.className = "db-desc";
        descEl.textContent =
            `${route.terminusTop.tc} ⇄ ${route.terminusBottom.tc}（${layoutName}）`;
        const loadBtn = document.createElement("button");
        loadBtn.textContent = "載入";
        loadBtn.addEventListener("click", () => {
            APP.project = sanitizeProjectData(route,
                { requireRouteNo: true }) || defaultProject();
            APP.circularStops = null;
            APP.variants = [];
            projectToUI();
            generatePreview();
            updateStatus(`已由資料庫載入路線 ${route.routeNo}。`, "success");
            window.scrollTo({ top: 0, behavior: "smooth" });
        });
        const deleteBtn = document.createElement("button");
        deleteBtn.textContent = "刪除";
        deleteBtn.addEventListener("click", () => {
            if (confirm(`刪除資料庫內的路線 ${route.routeNo}？`)) {
                const result = RouteDatabase.remove(i);
                renderDatabaseList();
                reportDatabaseSave(result.saved,
                    `已刪除資料庫內的路線 ${route.routeNo}。`,
                    `已在目前頁面刪除路線 ${route.routeNo}，但未能儲存到瀏覽器，重新載入後可能再次出現。`);
            }
        });
        item.append(routeEl, descEl, loadBtn, deleteBtn);
        container.appendChild(item);
    });
}

/* 精簡介面：備註變 i hover、卡片預設摺疊（搜尋路線同 Preview 除外） */
(function () {
    document.querySelectorAll(".hint").forEach(h => {
        if (!h.textContent.trim() || h.id) return;
        const i = document.createElement("span");
        i.className = "info-i";
        i.textContent = "i";
        i.dataset.tip = h.textContent.trim().replace(/\s+/g, " ");
        /* i 放喺備註原位，唔塞入 select／label／標題入面：
           撳唔會開檔案選擇器、唔摺卡、唔俾狀態文字洗走。
           點擊顯示／收起說明（手機無 hover） */
        const prev = h.previousElementSibling;
        if (prev && prev.tagName === "H2") i.classList.add("keep-visible");
        i.setAttribute("role", "button");
        i.setAttribute("aria-label", "說明");
        i.addEventListener("click", e => {
            e.preventDefault(); e.stopPropagation();
            document.querySelectorAll(".info-i.show").forEach(o => {
                if (o !== i) o.classList.remove("show");
            });
            i.classList.toggle("show");
        });
        h.replaceWith(i);
    });
    ["hideSupplement", "hideTermini", "terminusSplit", "osmBtn", "govDataBtn"].forEach(id => {
        const btn = document.getElementById(id);
        if (!btn) return;
        const el = btn.closest("label") || btn;
        el.classList.add("keep-visible");
        const card = btn.closest(".card");
        const h2 = card && card.querySelector("h2");
        if (h2) h2.after(el);
    });
    document.querySelectorAll(".control-panel .card").forEach((card, idx) => {
        if (idx === 0 || idx === 6) return; /* 搜尋同下載保持展開 */
        card.classList.add("collapsible");
        const h2 = card.querySelector("h2");
        if (h2) h2.addEventListener("click", () => card.classList.toggle("open"));
    });
})();
