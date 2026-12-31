/* ======================================================
   app.js — 主程式：搜尋、載入、編輯、資料庫、下載
====================================================== */

const APP = {
    project: defaultProject(),
    editTarget: "outbound",
    variants: [],
    circularStops: null,
    hkbusData: null,
    hkbusApplied: null,
    hkbusImporting: false,
    hkbusAbort: null,
    searchGeneration: 0,
    hkbusGeneration: 0,
    loadGeneration: 0,
    canvas: null,
    ctx: null,
    /* 用家今次開頁揀過的路線圖款式：未重新整理頁面前，
       搜尋新路線（以至其他換路線操作）都保留，不跳回現行款；
       重新整理後回復草稿／分享連結所存款式。 */
    sessionMapStyle: null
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
    if (/^(X42C|X42P|N64P)$/.test(routeNo)) return false;
    return /^(A|E|NA)\d/.test(routeNo) ||
        /^S(1|64)/.test(routeNo) || /^R(8|33|42)$/.test(routeNo) ||
        /^X(1|33|36|40|43|47)/.test(routeNo) ||
        /^N(30|31|42|64)/.test(routeNo);
}

/* 營運公司代碼對應：company 為搜尋／實時到站／運輸署查詢所用代碼，
   preset 為歡迎牌等公司資料。龍運查詢歸九巴數據；新巴、九廣鐵路、
   中巴等現時查詢不支援，保留原代碼並明示，不冒充其他公司查詢。 */
const OPERATOR_COMPANY = {
    KMB: { company: "KMB", preset: "kmb", name: "九巴" },
    LWB: { company: "KMB", preset: "lwb", name: "龍運" },
    CTB: { company: "CTB", preset: "ctb", name: "城巴" },
    NWFB: { company: "NWFB", preset: "nwfb", name: "新巴", unsupported: true },
    NLB: { company: "NLB", preset: "nlb", name: "嶼巴" },
    MTR: { company: "MTR", preset: "mtr", name: "港鐵巴士" },
    KCR: { company: "KCR", preset: "kcr", name: "九廣鐵路", unsupported: true },
    CMB: { company: "CMB", preset: "blank", name: "中巴", unsupported: true },
    GMB: { company: "GMB", preset: "blank", name: "專線小巴" },
    DB: { company: "DB", preset: "blank", name: "愉景灣巴士" }
};
const SUPPORTED_COMPANIES = ["KMB", "CTB", "NLB", "GMB", "MTR", "DB"];
function ensureCompanyOption(code) {
    const select = $("companySelect");
    if (!select || !code) return;
    if (![...select.options].some(o => o.value === code)) {
        const info = OPERATOR_COMPANY[code];
        const option = document.createElement("option");
        option.value = code;
        option.textContent = info
            ? `${info.name} ${code}（不支援實時及運輸署查詢）`
            : `${code}（不支援實時及運輸署查詢）`;
        select.appendChild(option);
    }
}
/* 統一清除上一條路線的搜尋／匯入狀態：搜尋、匯入、資料庫載入
   互相清除 variants、方向選項、hkbus 版本選單及逐站編輯殘留，
   並令進行中的舊請求失效。keep 參數保留即將套用的新狀態。 */
function resetRouteSession(keep) {
    keep = keep || {};
    APP.searchGeneration++;
    APP.loadGeneration++;
    if (!keep.hkbus) {
        APP.hkbusGeneration++;
        if (APP.hkbusAbort) { APP.hkbusAbort.abort(); APP.hkbusAbort = null; }
        APP.hkbusData = null;
        APP.hkbusApplied = null;
        ["hkbusRouteVersion", "hkbusTtVersion", "hkbusFareVersion"]
            .forEach(id => {
                const el = $(id);
                if (el) {
                    fillSelectOptions(el,
                        [{ value: -1, label: "（未匯入）" }]);
                    el.value = "-1";
                }
            });
        APP.hkbusImporting = false;
        const btn = $("hkbusImportBtn");
        if (btn) {
            btn.disabled = false;
            btn.dataset.armed = "";
            btn.textContent = "匯入";
        }
    }
    if (!keep.variants) {
        APP.variants = [];
        ["outboundSelect", "returnSelect"].forEach(id => {
            const el = $(id);
            if (el) {
                fillSelectOptions(el,
                    [{ value: -1, label: "請先搜尋路線" }]);
                el.value = "-1";
            }
        });
    }
    APP.circularStops = null;
    const loop = $("loopPoint");
    if (loop) fillSelectOptions(loop, [{ value: "", label: "自動選擇" }]);
    APP.editTarget = "outbound";
    const editTarget = $("editTarget");
    if (editTarget) editTarget.value = "outbound";
    if (typeof setEtaOverlay === "function") setEtaOverlay(null);
    APP.etaData = null;
}
function refreshEntryRows() {
    const rows = $("entryRows");
    if (rows && !rows.hidden && APP.renderEntryRows)
        APP.renderEntryRows();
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
    initPreviewFit();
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
    const query = new URLSearchParams(location.search);
    const queryCompany = query.get("company");
    const queryRoute = (query.get("route") || "").trim().toUpperCase();
    if (queryRoute && SUPPORTED_COMPANIES.includes(queryCompany) &&
        !location.hash.includes("#p=")) {
        $("companySelect").value = queryCompany;
        $("routeInput").value = queryRoute;
        searchRoute(query.get("special") || "");
    }
});

/* 預覽顯示方式：符合高度（全圖入框）／符合寬度
   （按欄寬放大，捲動睇細字）。預設電腦符合高度、
   手機（≤980px，同版面斷點）符合寬度；用家揀過就記住，
   之後跟返用家選擇，唔再跟裝置預設。 */
function initPreviewFit() {
    const panel = document.querySelector(".preview-panel");
    if (!panel) return;
    let mode = window.innerWidth <= 980 ? "width" : "height";
    try {
        const saved = localStorage.getItem("rmg-preview-fit");
        if (saved === "width" || saved === "height") mode = saved;
    } catch (e) {}
    const apply = m => {
        panel.dataset.previewFit = m;
        panel.querySelectorAll("[data-preview-fit]").forEach(b =>
            b.setAttribute("aria-pressed",
                String(b.dataset.previewFit === m)));
        const wrap = panel.querySelector(".canvas-wrapper");
        if (wrap) wrap.scrollTop = 0;
    };
    panel.querySelectorAll("[data-preview-fit]").forEach(b =>
        b.addEventListener("click", () => {
            apply(b.dataset.previewFit);
            try {
                localStorage.setItem("rmg-preview-fit",
                    b.dataset.previewFit);
            } catch (e) {}
        }));
    apply(mode);
}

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
function syncNightCrystalUI() {
    const box = $("nightCrystalControls");
    if (!box) return;
    const isNight = routeMapStyle(APP.project).id === "night-crystal";
    box.hidden = !isNight;
    if (!isNight) return;
    if (!APP.project.nightCrystal) APP.project.nightCrystal = {};
    const nc = APP.project.nightCrystal;
    /* 事件只綁一次，但搜尋／載入會換走成個 project 同
       nightCrystal 物件；handler 必須喺操作當刻讀現行物件，
       否則改嘅係舊物件，預覽重繪都唔會變。 */
    const curNc = () => {
        if (!APP.project.nightCrystal) APP.project.nightCrystal = {};
        return APP.project.nightCrystal;
    };
    const bind = (id, event, fn) => {
        const el = $(id);
        if (el && !el.dataset.ncBound) {
            el.dataset.ncBound = "1";
            el.addEventListener(event, fn);
        }
        return el;
    };
    const circular = APP.project.layout === "circular";
    const single = APP.project.layout === "single";
    const dirWrap = $("ncDirectionWrap");
    const circWrap = $("ncCircularWrap");
    /* 循環線全程一張、單向只有一個方向，都無去／回可切換 */
    if (dirWrap) dirWrap.hidden = circular || single;
    if (circWrap) {
        circWrap.hidden = !circular && !single;
        const circInput = circWrap.querySelector("input");
        if (circInput) circInput.value = circular ? "循環線（全程）" : "單向";
    }
    /* 循環線夜水晶只生成一張全程面板，無去／回程可切換；
       內部方向固定 outbound，避免舊草稿存了 inbound 時
       「您在此」或批次檔名仍按半程方向處理。 */
    if (circular) nc.direction = "outbound";
    const dir = bind("ncDirection", "change", e => {
        if (APP.project.layout === "circular") {
            curNc().direction = "outbound";
            e.target.value = "outbound";
            return;
        }
        curNc().direction = e.target.value;
        generatePreview();
    });
    if (dir) {
        dir.disabled = circular;
        if (document.activeElement !== dir)
            dir.value = circular ? "outbound" :
                nc.direction === "inbound" ? "inbound" : "outbound";
    }
    const here = bind("ncHereStop", "change", e => {
        const opt = e.target.selectedOptions[0];
        curNc().hereStopKey = e.target.value;
        curNc().hereIndex = opt ? Number(opt.dataset.index || 0) : 0;
        generatePreview();
    });
    if (here && document.activeElement !== here &&
        typeof ncTravelStops === "function") {
        const stops = ncTravelStops(APP.project);
        const sig = stops.map(x => x.key + ":" + x.tc).join("|");
        if (here.dataset.sig !== sig) {
            here.dataset.sig = sig;
            here.replaceChildren();
            stops.forEach(stop => {
                const opt = document.createElement("option");
                opt.value = stop.key;
                opt.dataset.index = stop.index;
                opt.textContent = `${stop.index}. ${stop.tc || "（未命名站）"}`;
                here.appendChild(opt);
            });
        }
        const current = stops.find(x => x.key === nc.hereStopKey) ||
            stops[Math.min(nc.hereIndex || 0, Math.max(0, stops.length - 1))];
        if (current) here.value = current.key;
    }
    const color = bind("ncMainColor", "change", e => {
        curNc().mainColor = e.target.value;
        generatePreview();
    });
    if (color && document.activeElement !== color)
        color.value = nc.mainColor || "";
    const brand = bind("ncBrand", "change", e => {
        curNc().brand = e.target.value;
        generatePreview();
    });
    if (brand && document.activeElement !== brand)
        brand.value = nc.brand || "auto";
    const qr = bind("ncQrUrl", "input", e => {
        curNc().qrUrl = e.target.value.trim();
        schedulePreview();
    });
    if (qr && document.activeElement !== qr) qr.value = nc.qrUrl || "";
    bind("ncQrShareBtn", "click", async () => {
        const url = location.href.split("#")[0] + "#p=" +
            await encodeShare(cloneProject(APP.project));
        if (url.length > 213) {
            updateStatus("分享連結太長，未能製成可掃 QR；請改用短連結填入 QR 連結欄。", "error");
            return;
        }
        curNc().qrUrl = url;
        if (qr) qr.value = url;
        generatePreview();
    });
    const note = bind("ncNoteText", "input", e => {
        curNc().noteText = e.target.value;
        schedulePreview();
    });
    if (note && document.activeElement !== note)
        note.value = nc.noteText || "";
    const labels = bind("ncDistrictLabels", "input", e => {
        curNc().districtLabels = e.target.value;
        schedulePreview();
    });
    if (labels && document.activeElement !== labels)
        labels.value = nc.districtLabels || "";
}
function syncMapStyleUI() {
    const sel = $("mapStyleSelect");
    if (!sel) return;
    if (!sel.options.length) {
        ROUTE_MAP_STYLES.forEach(style => {
            const opt = document.createElement("option");
            opt.value = style.id;
            opt.textContent = style.label;
            sel.appendChild(opt);
        });
        sel.addEventListener("change", () => {
            APP.sessionMapStyle = sel.value;
            APP.project.mapStyle = sel.value;
            generatePreview();
        });
    }
    if (APP.sessionMapStyle)
        APP.project.mapStyle = APP.sessionMapStyle;
    sel.value = routeMapStyle(APP.project).id;
    const page = routeMapPage(APP.project);
    if (APP.canvas &&
        (APP.canvas.width !== page.width ||
         APP.canvas.height !== page.height)) {
        APP.canvas.width = page.width;
        APP.canvas.height = page.height;
    }
    const size = $("mapSizeLabel");
    if (size) size.textContent = `${page.width} × ${page.height}`;
    syncNightCrystalUI();
}
function generatePreview() {
    if (!APP.ctx) return;
    /* 夜水晶 TPU 地區資產按需載入，載入後自動重繪；
       載入失敗退回就近中心判定，不阻住生成。 */
    if (routeMapStyle(APP.project).id === "night-crystal" &&
        typeof ensureNcTpu === "function" && !ncTpuLoaded())
        ensureNcTpu().then(ok => { if (ok) generatePreview(); });
    if (!APP.loading) uiToProject();
    syncMapStyleUI();
    drawRouteMap(APP.ctx, APP.project);
    const warnBox = $("mapWarning");
    if (warnBox) {
        const warnings = typeof getDrawWarnings === "function"
            ? getDrawWarnings() : [];
        warnBox.hidden = !warnings.length;
        warnBox.textContent = warnings.map(w => w.message).join(" ");
    }
    renderMissingList();
    if (!document.activeElement ||
        !document.activeElement.classList.contains("se-field"))
        renderStopEditorMobile();
    if (!document.activeElement ||
        !document.activeElement.classList.contains("ann-field"))
        renderAnnEditor();
    if (!document.activeElement ||
        !document.activeElement.classList.contains("rs-field"))
        renderRouteSettingsMobile();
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
    p.hideCommaStreet = $("hideCommaStreet").checked;
    p.hideBbiPrefix = $("hideBbiPrefix").checked;
    p.hideParenSupplement = $("hideParenSupplement").checked;
    p.hideNearbyLandmark = $("hideNearbyLandmark").checked;
    p.hideSupplement = p.hideCommaStreet || p.hideBbiPrefix ||
        p.hideParenSupplement;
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
    const rawCompany = APP.project && APP.project.company;
    APP.project = sanitizeProjectData(APP.project) || defaultProject();
    /* 清洗會把不支援公司代碼變回九巴；保留原代碼，
       避免全線位置及運輸署查詢錯用其他公司 */
    if (rawCompany && OPERATOR_COMPANY[rawCompany] &&
        OPERATOR_COMPANY[rawCompany].unsupported)
        APP.project.company = rawCompany;
    const p = APP.project;
    ensureCompanyOption(p.company);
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
    $("hideCommaStreet").checked = !!p.hideCommaStreet;
    $("hideBbiPrefix").checked = !!p.hideBbiPrefix;
    $("hideParenSupplement").checked = !!p.hideParenSupplement;
    $("hideNearbyLandmark").checked = !!p.hideNearbyLandmark;
    $("hideTermini").checked = p.hideTermini !== false;
    $("terminusSplit").checked = !!p.terminusSplit;
    $("fareText").value = p.fareText || "";
    $("interchangeText").value = p.interchangeText || "";
    $("fareNoteText").value = p.fareNoteText || "";
    $("effectiveDate").value = p.effectiveDate || "";
    buildSectionColorUI();
    syncMapStyleUI();
    syncSpecialColorUI();
    refreshEntryRows();
    renderAnnEditor();
    renderRouteSettingsMobile();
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
            document.fonts.load('16px "Noto Sans TC"'),
            document.fonts.load('bold 16px "Noto Sans TC"'),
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
    const list = value.filter(s => s && typeof s === "object" &&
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
    return enrichStopIndexEnglish(list);
}
/* 城巴英文名多數喺「站名, 街道」嗰條索引，運輸署嗰條只有
   中文短名，兩者座標可差數十米。缺英文時向同主體、100 米內
   最近一條借用（只取逗號前英文主體），避免搜尋加站冇英文。 */
function enrichStopIndexEnglish(list) {
    const byBase = new Map();
    list.forEach(s => {
        if (!s.en) return;
        const base = stopBaseName(s.tc);
        if (!base) return;
        if (!byBase.has(base)) byBase.set(base, []);
        byBase.get(base).push(s);
    });
    list.forEach(s => {
        if (s.en) return;
        const candidates = byBase.get(stopBaseName(s.tc)) || [];
        let best = null, bestDist = 100;
        candidates.forEach(c => {
            const d = stopDistanceMeters(s, c);
            if (d <= bestDist) { best = c; bestDist = d; }
        });
        if (best) s.en = best.en.split(/[,，]/)[0].trim();
    });
    return list;
}

/* ---------- 站點搜尋：同名近距離合併、街道方向 ---------- */
/* 公司名稱統一成代碼顯示（城巴→CTB 等），未知公司保留原名 */
const STOP_COMPANY_ALIASES = {
    "城巴": "CTB", "九巴": "KMB", "九龍巴士": "KMB",
    "龍運": "LWB", "龍運巴士": "LWB", "嶼巴": "NLB",
    "新大嶼山巴士": "NLB", "新巴": "NWFB", "港鐵巴士": "港鐵巴士"
};
function stopCompanyList(co) {
    const out = [];
    String(co || "").split(/[+&/／、]/).forEach(part => {
        const name = STOP_COMPANY_ALIASES[part.trim()] || part.trim();
        if (name && !out.includes(name)) out.push(name);
    });
    return out;
}
function stopDistanceMeters(a, b) {
    const p = Math.PI / 180, R = 6371000;
    const dLat = (b.lat - a.lat) * p, dLon = (b.long - a.long) * p;
    const h = Math.sin(dLat / 2) ** 2 +
        Math.cos(a.lat * p) * Math.cos(b.lat * p) *
        Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}
/* 站名主體：去逗號後街道後綴、斜線後別名同標點空白 */
function stopBaseName(tc) {
    return String(tc || "").trim().split(/[/／]/)[0].split(/[,，]/)[0]
        .toLowerCase().replace(/[\s　\-－()（）]/g, "");
}
/* 同名（主體相同，或一邊係另一邊前綴如「弼街」與「弼街 始創中心」）
   而且相距 20 米內視為同一站合併，列出全部公司；
   對面行車線站通常相距更遠，不會誤合併。 */
function mergeNearbyStopHits(hits, limit) {
    const out = [];
    for (const s of hits) {
        const base = stopBaseName(s.tc);
        const enBase = String(s.en || "").split(/[,，]/)[0].trim()
            .toLowerCase();
        const dup = out.find(k => {
            if (stopDistanceMeters(k, s) > 20) return false;
            const kBase = stopBaseName(k.tc);
            if (base && kBase && (base === kBase ||
                (Math.min(base.length, kBase.length) >= 2 &&
                    (base.startsWith(kBase) || kBase.startsWith(base)))))
                return true;
            const kEn = String(k.en || "").split(/[,，]/)[0].trim()
                .toLowerCase();
            return !!enBase && enBase === kEn;
        });
        if (dup) {
            stopCompanyList(s.co).forEach(co => {
                if (!dup.companies.includes(co)) dup.companies.push(co);
            });
            dup.co = dup.companies.join(" & ");
            /* 顯示名取較短較乾淨嗰個，英文名缺失時借用 */
            if (s.tc.length < dup.tc.length &&
                stopBaseName(s.tc).length <= stopBaseName(dup.tc).length)
                dup.tc = s.tc;
            if (!dup.en && s.en) dup.en = s.en.split(/[,，]/)[0].trim();
            continue;
        }
        if (out.length < (limit || 12)) {
            const companies = stopCompanyList(s.co);
            out.push({ ...s, companies, co: companies.join(" & ") });
        }
    }
    return out;
}
/* 站名逗號後綴若係街道名（城巴格式「站名, 街道」）就取用；
   「近…」「…天橋」等位置描述不當街道 */
function stopStreetSuffix(tc) {
    const parts = String(tc || "").split(/[,，]/);
    if (parts.length < 2) return "";
    const suffix = parts[parts.length - 1].trim();
    if (!suffix || /^(近|對面| opposite)/i.test(suffix)) return "";
    if (/(天橋|行人橋|隧道口)$/.test(suffix)) return "";
    return /(街|道|路|公路|幹線|走廊|橋|徑|里|坊)$/.test(suffix)
        ? suffix : "";
}
/* OSM 道路名常為「中文 English」，取中文部分 */
function osmStreetTc(name) {
    const text = String(name || "").trim();
    const m = text.match(/^([^\x00-\x7F][^\x00-\x7F\s]*)\s+[A-Za-z]/);
    return m ? m[1] : text;
}
/* 行車方向向量（東=x、北=y）轉方位標籤：接近四方位用
   東／南／西／北行（如亞皆老街略斜仍稱西行），
   明顯斜向先用東北行等 */
function streetDirectionLabel(vx, vy) {
    if (!vx && !vy) return "";
    const dirs = ["東行", "東北行", "北行", "西北行",
        "西行", "西南行", "南行", "東南行"];
    const angle = ((Math.atan2(vy, vx) * 180 / Math.PI) + 360) % 360;
    const cardinal = Math.round(angle / 90) * 90;
    if (Math.abs(angle - cardinal) <= 30 ||
        Math.abs(angle - cardinal) >= 330)
        return dirs[(cardinal / 45) % 8];
    return dirs[Math.round(angle / 45) % 8];
}
/* 由 Nominatim 最近道路 + OSM way 幾何推算所在街道與行車方向。
   街道名優先用站名逗號後綴，否則用 OSM 最近道路；
   方向：單程路用 way 節點次序（oneway=-1 反轉），並驗證站喺
   行車方向左邊（香港靠左行駛，站應喺左邊行人路）；
   雙程路用站相對道路中心線邊一邊推算（南邊行人路＝西行等）。
   唔肯定（距離太遠、站貼中心線、後綴與 OSM 道路不符）只回街道名。 */
function computeStopStreetInfo(stop, reverse, wayFull) {
    const suffix = stopStreetSuffix(stop && stop.tc);
    const roadRaw = reverse && reverse.address && reverse.address.road ||
        (reverse && reverse.category === "highway" ? reverse.name : "");
    const roadTc = osmStreetTc(roadRaw);
    const street = suffix || roadTc;
    if (!street) return null;
    let direction = "";
    const suffixMatches = !suffix || !roadTc ||
        roadTc === suffix || roadTc.includes(suffix) ||
        suffix.includes(roadTc);
    if (wayFull && roadTc && suffixMatches &&
        Array.isArray(wayFull.elements)) {
        const nodes = {};
        wayFull.elements.forEach(e => {
            if (e.type === "node") nodes[e.id] = e;
        });
        const way = wayFull.elements.find(e => e.type === "way" &&
            String(e.id) === String(reverse.osm_id)) ||
            wayFull.elements.find(e => e.type === "way" &&
                e.tags && e.tags.highway);
        const coords = way ? (way.nodes || [])
            .map(id => nodes[id]).filter(Boolean) : [];
        const kx = 111320 * Math.cos(stop.lat * Math.PI / 180);
        const ky = 110540;
        let best = null;
        for (let i = 0; i + 1 < coords.length; i++) {
            const A = [(coords[i].lon - stop.long) * kx,
                (coords[i].lat - stop.lat) * ky];
            const B = [(coords[i + 1].lon - stop.long) * kx,
                (coords[i + 1].lat - stop.lat) * ky];
            const dx = B[0] - A[0], dy = B[1] - A[1];
            const len2 = dx * dx + dy * dy;
            if (!len2) continue;
            const t = Math.max(0, Math.min(1,
                (-A[0] * dx - A[1] * dy) / len2));
            const cx = A[0] + t * dx, cy = A[1] + t * dy;
            const dist = Math.hypot(cx, cy);
            if (!best || dist < best.dist)
                best = { dist, offset: [-cx, -cy], vec: [dx, dy],
                    segLen: Math.sqrt(len2) };
        }
        if (best && best.dist <= 45 && best.segLen >= 3) {
            const oneway = String(way.tags && way.tags.oneway || "")
                .toLowerCase();
            if (["yes", "true", "1", "-1"].includes(oneway)) {
                const sign = oneway === "-1" ? -1 : 1;
                let vx = best.vec[0] * sign, vy = best.vec[1] * sign;
                /* 最近路段太短時改用成條 way 首尾方向（須同向） */
                if (best.segLen < 10 && coords.length > 1) {
                    const first = coords[0], last = coords[coords.length - 1];
                    const ox = (last.lon - first.lon) * kx * sign;
                    const oy = (last.lat - first.lat) * ky * sign;
                    if (Math.hypot(ox, oy) >= 10 && ox * vx + oy * vy > 0) {
                        vx = ox; vy = oy;
                    }
                }
                /* 站應喺行車方向左邊；喺右邊代表最近嘅係對面
                   行車線，方向不可信 */
                if (vx * best.offset[1] - vy * best.offset[0] >= -2)
                    direction = streetDirectionLabel(vx, vy);
            } else if (best.dist >= 4) {
                /* 雙程路：靠左行駛，行車方向＝站偏移向量順時針轉90° */
                direction = streetDirectionLabel(
                    best.offset[1], -best.offset[0]);
            }
        }
    }
    return { street, direction, label: street + direction };
}

function updateStatus(message, type) {
    const el = $("searchStatus");
    el.innerText = message;
    el.className = "status" + (type ? ` status-${type}` : "");
}

/* ---------- 事件 ---------- */


/* ---------- 10. 報站文字自訂 ----------
   逐站朗讀／顯示文字存喺每站條目 ann，歡迎詞／結束詞存
   project.announceCustom；隨草稿、資料庫、分享連結保存，
   經 display sync 傳去乘車顯示。欄位預填自動生成稿，
   改到同自動一樣即當冇自訂。 */
const ANN_STOP_TYPES = ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"];
function annHasCustom(obj) {
    return !!(obj && ((obj.speak && Object.keys(obj.speak).length) ||
        (obj.disp && Object.keys(obj.disp).length)));
}
/* 自動分析結果（同乘車顯示同一套 led.js／tts.js 邏輯）：
   顯示含 | 同語轉頁、^ 英文分行；朗讀係完整站名。 */
function annAuto(entry) {
    const L = window.LedAnnouncer, T = window.LocalTts;
    const rawEntry = entry;
    const cleaned = L && L._supplement
        ? L._supplement(rawEntry, L._supplementOpts(APP.project || {}))
        : rawEntry;
    const tc = cleaned.tc || "", en = cleaned.en || "";
    const dispTc = L ? L._tcPages(tc).join("|") : tc;
    const dispEn = L ? L._enPages(en, tc).join("|").replace(/\n/g, "^") : en;
    const speakTc = T ? T.cleanTc(tc) : tc;
    /* 朗讀欄顯示可讀全名（唔係 TTS 拼讀改寫，改寫喺播報時先做） */
    const speakEn = T ? T.expandEnAbbr(T.parenEn(en, false, tc)) : en;
    return { dispTc, dispEn, dispZh: dispTc, speakTc, speakEn,
        speakZh: speakTc,
        abbr: dispTc.replace(/[|^]/g, "") !== tc.replace(/\s/g, "") ||
              dispEn.replace(/[|^]/g, " ").replace(/\s+/g, " ").trim()
                  .toUpperCase() !== en.replace(/\s+/g, " ").trim().toUpperCase() };
}
/* 歡迎詞／結束詞自動稿：顯示同乘車顯示 ledGroupsFor 一致，
   朗讀同 tts.js welcomeTexts／arrivedTexts 一致，編輯欄
   預填，唔留空（Lo 2026-12-28）。 */
function annAutoSpecial(kind) {
    const p = APP.project || {};
    const route = String(p.routeNo || "").toUpperCase();
    const fw = route.replace(/[A-Z0-9]/g, c =>
        String.fromCharCode(c.charCodeAt(0) + 0xFEE0));
    const plan = window.LocalTts && LocalTts.autoPlan
        ? LocalTts.autoPlan(kind, p) : [];
    const speak = {};
    plan.forEach(it => { speak[it.key] = it.text; });
    if (kind === "arrived") return {
        dispTc: "巴士總站|多謝乘搭", dispZh: "巴士總站|多謝乘搭",
        dispEn: "THANK YOU^FOR TRAVELLING",
        speakTc: speak.yue || "", speakEn: speak.en || "",
        speakZh: speak.zh || "", abbr: false };
    return { dispTc: fw, dispZh: fw, dispEn: route,
        speakTc: speak.yue || "", speakEn: speak.en || "",
        speakZh: speak.zh || "", abbr: false };
}
let annTab = "outbound", annFilter = "all", annOpen = null, annSplitZh = false;
function annIsCircular() {
    return APP.project && APP.project.layout === "circular";
}
/* 循環線合為一個大「循環線」選項（Lo 2026-12-28），唔分去回程，
   同網站上面路線模式操作統一；站序去程欄＋回程欄順序列出。 */
function annTabs() {
    return annIsCircular()
        ? [{ v: "circular", label: "循環線", big: true },
           { v: "welcome", label: "歡迎／結束" }]
        : [{ v: "outbound", label: "去程" },
           { v: "inbound", label: "回程" },
           { v: "welcome", label: "歡迎／結束" }];
}
function annItems() {
    if (annTab === "welcome") {
        const c = APP.project.announceCustom || {};
        return [{ key: "welcome", name: "歡迎詞", kind: "welcome",
                  obj: c.welcome },
                { key: "arrived", name: "結束詞", kind: "arrived",
                  obj: c.arrived }];
    }
    const dirs = annTab === "circular" ? ["outbound", "inbound"] : [annTab];
    const out = [];
    dirs.forEach(dir => (APP.project[dir] || []).forEach((e, i) => {
        if (ANN_STOP_TYPES.includes(e.type))
            out.push({ key: dir + ":" + i, dir, idx: i, entry: e,
                       name: e.tc || e.en || "（無站名）", kind: "stop" });
    }));
    return out;
}
function annObjOf(item) {
    if (item.kind === "stop") {
        if (!item.entry.ann) item.entry.ann = {};
        return item.entry.ann;
    }
    if (!APP.project.announceCustom)
        APP.project.announceCustom = { welcome: {}, arrived: {} };
    if (!APP.project.announceCustom[item.kind])
        APP.project.announceCustom[item.kind] = {};
    return APP.project.announceCustom[item.kind];
}
function annSave() {
    scheduleDraftSave();
    scheduleDisplaySync();
    const st = $("annStatus");
    if (st) st.textContent = "已保存。乘車顯示分頁按「更新資料」後套用。";
}
function annEsc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g,
        c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;",
                '"': "&quot;", "'": "&#39;" }[c]));
}
/* 清單藍字「朗讀」只喺朗讀同顯示有出入先顯示（Lo 2026-12-28）：
   分頁符 |／^、標點、空格、全半形唔算出入；中英邊樣唔同
   先列邊樣（例如顯示 BBI、朗讀 Bus-bus Interchange 只列英文）。
   用有效值比較，自訂文字改到一致一樣會收起。 */
function annNorm(s) {
    return String(s == null ? "" : s)
        .replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
        .toUpperCase()
        .replace(/[\s|^·‧・\-–—_\/\\,，、:：;；.。()（）\[\]【】「」『』'"'’‘&＋+]/g, "");
}
function annSpeakDiff(it, auto) {
    const obj = (it.entry ? it.entry.ann : it.obj) || {};
    const eff = (kind, lang, autoVal) =>
        (obj[kind] && obj[kind][lang]) || autoVal || "";
    if (it.kind !== "stop") {
        const t = eff("speak", "yue", auto.speakTc);
        return t.length > 42 ? t.slice(0, 42) + "…" : t;
    }
    const parts = [];
    const dispTc = eff("disp", "yue", auto.dispTc);
    const speakTc = eff("speak", "yue", auto.speakTc);
    if (annNorm(speakTc) !== annNorm(dispTc)) parts.push(speakTc);
    const dispZh = eff("disp", "zh", dispTc);
    const speakZh = eff("speak", "zh", speakTc);
    if (annNorm(speakZh) !== annNorm(dispZh) &&
        annNorm(speakZh) !== annNorm(speakTc))
        parts.push("普通話 " + speakZh);
    const dispEn = eff("disp", "en", auto.dispEn);
    const speakEn = eff("speak", "en", auto.speakEn);
    if (speakEn && annNorm(speakEn) !== annNorm(dispEn))
        parts.push(speakEn);
    return parts.join(" · ");
}
function annDispEff(it, auto) {
    const obj = (it.entry ? it.entry.ann : it.obj) || {};
    const eff = (kind, lang, autoVal) =>
        (obj[kind] && obj[kind][lang]) || autoVal || "";
    return { tc: eff("disp", "yue", auto.dispTc),
             en: eff("disp", "en", auto.dispEn) };
}
function renderAnnEditor() {
    const tabsEl = $("annTabs"), listEl = $("annList");
    if (!tabsEl || !listEl || !APP.project) return;
    const tabs = annTabs();
    if (!tabs.some(t => t.v === annTab)) annTab = tabs[0].v;
    tabsEl.innerHTML = tabs.map(t =>
        `<button type="button" data-ann-tab="${t.v}"` +
        ` class="${t.big ? "ann-circular " : ""}${annTab === t.v ? "active" : ""}">` +
        `${t.label}</button>`).join("");
    tabsEl.querySelectorAll("[data-ann-tab]").forEach(b =>
        b.addEventListener("click", () => {
            annTab = b.dataset.annTab; annOpen = null; renderAnnEditor();
        }));
    document.querySelectorAll("[data-ann-filter]").forEach(b => {
        b.classList.toggle("active", annFilter === b.dataset.annFilter);
        const n = annItems().filter(it => annFilterMatch(it, b.dataset.annFilter)).length;
        b.textContent = { all: "全部", abbr: "有簡稱", mod: "已修改" }[b.dataset.annFilter] + " " + n;
    });
    const q = ($("annSearch") ? $("annSearch").value : "").trim();
    const items = annItems().filter(it =>
        annFilterMatch(it, annFilter) &&
        (!q || it.name.includes(q) ||
         (it.entry && (it.entry.en || "").toLowerCase().includes(q.toLowerCase()))));
    listEl.innerHTML = items.length ? "" :
        '<div class="ann-row">沒有符合的站點。</div>';
    items.forEach((it, n) => {
        const auto = it.entry ? annAuto(it.entry)
            : annAutoSpecial(it.kind);
        const mod = annHasCustom(it.entry ? it.entry.ann : it.obj);
        const row = document.createElement("div");
        row.className = "ann-row";
        const dispEff = annDispEff(it, auto);
        const speakDiff = annSpeakDiff(it, auto);
        row.innerHTML =
            (mod ? '<span class="ann-badge">已修改</span>' : "") +
            `<div class="ann-name">${annTab === "welcome" ? "" : (n + 1) + ". "}${annEsc(it.name)}</div>` +
            `<div class="ann-auto"><span class="d">顯示 ${annEsc(dispEff.tc)}` +
                (dispEff.en ? " · " + annEsc(dispEff.en) : "") + "</span>" +
                (speakDiff
                    ? `<br><span class="s">朗讀 ${annEsc(speakDiff)}</span>`
                    : "") + "</div>";
        row.addEventListener("click", () => {
            annOpen = annOpen === it.key ? null : it.key;
            renderAnnEditor();
        });
        listEl.appendChild(row);
        if (annOpen === it.key) listEl.appendChild(annEditEl(it, auto));
    });
}
function annFilterMatch(it, f) {
    if (f === "all") return true;
    if (f === "mod") return annHasCustom(it.entry ? it.entry.ann : it.obj);
    return !!(it.entry && annAuto(it.entry).abbr);
}
function annEditEl(it, auto) {
    const obj = annObjOf(it);
    const get = (kind, lang, autoVal) =>
        (obj[kind] && obj[kind][lang]) || autoVal || "";
    const wrap = document.createElement("div");
    wrap.className = "ann-edit";
    const fields = [
        ["disp", "yue", "顯示 · 廣／普", auto && auto.dispTc],
        ["disp", "en", "顯示 · 英", auto && auto.dispEn],
        ["speak", "yue", "朗讀 · 廣／普", auto && auto.speakTc],
        ["speak", "en", "朗讀 · 英", auto && auto.speakEn]
    ];
    if (annSplitZh) {
        fields.splice(1, 0, ["disp", "zh", "顯示 · 普通話",
            (obj.disp && obj.disp.zh) || (auto && (auto.dispZh || auto.dispTc))]);
        fields.push(["speak", "zh", "朗讀 · 普通話",
            (obj.speak && obj.speak.zh) || (auto && (auto.speakZh || auto.speakTc))]);
    }
    wrap.innerHTML =
        `<div class="hint">自動分析（可直接改）</div>` +
        fields.map(([kind, lang, label, autoVal]) =>
            `<label>${label}</label>` +
            (it.kind !== "stop" && kind === "speak"
                ? `<textarea class="ann-field" rows="4" data-kind="${kind}"` +
                  ` data-lang="${lang}" data-auto="${annEsc(autoVal || "")}">` +
                  `${annEsc(get(kind, lang, autoVal))}</textarea>`
                : `<input type="text" class="ann-field" data-kind="${kind}"` +
                  ` data-lang="${lang}" data-auto="${annEsc(autoVal || "")}"` +
                  ` value="${annEsc(get(kind, lang, autoVal))}">`)).join("") +
        `<label><input type="checkbox" id="annSplitZh" ${annSplitZh ? "checked" : ""}> 分開普通話</label>` +
        `<div class="ann-btns">
            <button type="button" data-ins="|">| 同語轉頁</button>
            <button type="button" data-ins="^">^ 英文分行</button>
            <button type="button" id="annReset">還原自動</button>
            <button type="button" id="annTrial">試播</button>
            <button type="button" id="annDone">完成</button>
        </div>`;
    let lastField = null;
    wrap.querySelectorAll(".ann-field").forEach(input => {
        input.addEventListener("focus", () => { lastField = input; });
        input.addEventListener("input", () => {
            const kind = input.dataset.kind, lang = input.dataset.lang;
            const text = input.value.trim();
            /* 改到同自動一樣即當冇自訂，唔留冗餘 */
            const isAuto = text === (input.dataset.auto || "").trim();
            const setLang = (l, t) => {
                if (t) { if (!obj[kind]) obj[kind] = {}; obj[kind][l] = t; }
                else if (obj[kind]) {
                    delete obj[kind][l];
                    if (!Object.keys(obj[kind]).length) delete obj[kind];
                }
            };
            setLang(lang, isAuto ? "" : text);
            /* 廣／普合併欄：普通話跟廣東話 */
            if (!annSplitZh && lang === "yue") setLang("zh", "");
            annSave();
        });
    });
    wrap.querySelectorAll("[data-ins]").forEach(b =>
        b.addEventListener("click", () => {
            const f = lastField || wrap.querySelector(".ann-field");
            if (!f) return;
            const pos = f.selectionStart != null ? f.selectionStart : f.value.length;
            f.value = f.value.slice(0, pos) + b.dataset.ins + f.value.slice(pos);
            f.dispatchEvent(new Event("input", { bubbles: true }));
            f.focus();
        }));
    wrap.querySelector("#annSplitZh").addEventListener("change", e => {
        annSplitZh = e.target.checked; renderAnnEditor();
    });
    wrap.querySelector("#annReset").addEventListener("click", () => {
        delete obj.speak; delete obj.disp; annSave(); renderAnnEditor();
    });
    wrap.querySelector("#annDone").addEventListener("click", () => {
        annOpen = null; renderAnnEditor();
    });
    wrap.querySelector("#annTrial").addEventListener("click", () => {
        if (!("speechSynthesis" in window)) return;
        const yue = wrap.querySelector('[data-kind="speak"][data-lang="yue"]');
        const en = wrap.querySelector('[data-kind="speak"][data-lang="en"]');
        const zh = wrap.querySelector('[data-kind="speak"][data-lang="zh"]');
        speechSynthesis.cancel();
        [[yue && yue.value, "zh-HK"], [en && en.value, "en-HK"],
         [zh && zh.value, "zh-CN"]]
            .forEach(([text, lang]) => {
                if (!text || !text.trim()) return;
                const u = new SpeechSynthesisUtterance(
                    it.kind === "stop"
                        ? (lang === "zh-HK" ? "下一站係：" : "The next stop is: ") + text
                        : text);
                u.lang = lang;
                speechSynthesis.speak(u);
            });
    });
    return wrap;
}
function initAnnEditor() {
    if (!$("annList")) return;
    document.querySelectorAll("[data-ann-filter]").forEach(b =>
        b.addEventListener("click", () => {
            annFilter = b.dataset.annFilter; renderAnnEditor();
        }));
    const search = $("annSearch");
    if (search) search.addEventListener("input", renderAnnEditor);
    renderAnnEditor();
}

/* 重新搜尋同一路線：保留用家自訂報站文字，按 stopId／站名配回 */
function annSnapshot(project, routeNo, company) {
    if (!project || project.routeNo !== routeNo ||
        project.company !== company) return null;
    const stops = [];
    ["outbound", "inbound"].forEach(dir =>
        (project[dir] || []).forEach(e => {
            if (e.ann) stops.push({ dir, stopId: e.stopId || "",
                tc: e.tc || "", ann: JSON.parse(JSON.stringify(e.ann)) });
        }));
    return { custom: JSON.parse(JSON.stringify(
        project.announceCustom || {})), stops };
}
function annRestore(project, snap) {
    if (!project || !snap) return;
    project.announceCustom = snap.custom;
    const used = new Set();
    snap.stops.forEach(old => {
        const list = project[old.dir] || [];
        let idx = list.findIndex((e, i) => !used.has(old.dir + i) &&
            old.stopId && e.stopId === old.stopId);
        if (idx < 0) idx = list.findIndex((e, i) =>
            !used.has(old.dir + i) && e.tc === old.tc);
        if (idx >= 0) {
            used.add(old.dir + idx);
            list[idx].ann = old.ann;
        }
    });
}

function bindEvents() {
    initAnnEditor();
    $("searchBtn").addEventListener("click", searchRoute);
    /* ---------- 香港巴士大典路線匯入 ---------- */
    /* 逐部分套用：走線、時間表、收費分開處理，改動一項不覆寫
       其他部分的手動修改；新版本無資料的欄位明確清空並提示。 */
    const hkbusStatus = msg => { $("hkbusStatus").textContent = msg; };
    const hkbusSelected = () => {
        const data = APP.hkbusData;
        if (!data) return {};
        const pick = (id, versions) => {
            const idx = Number($(id).value);
            return idx >= 0 && versions[idx]
                ? { idx, version: versions[idx] } : { idx: -1, version: null };
        };
        return {
            data,
            route: pick("hkbusRouteVersion", data.routeVersions),
            tt: pick("hkbusTtVersion", data.timetableVersions),
            fare: pick("hkbusFareVersion", data.fareVersions)
        };
    };
    const hkbusSnapshot = part => {
        const p = APP.project;
        if (part === "route")
            return JSON.stringify([serializeEntries(p.outbound),
                serializeEntries(p.inbound),
                p.terminusTop, p.terminusBottom, p.layout]);
        if (part === "tt") return p.timetableText || "";
        if (part === "fare") return p.fareText || "";
        if (part === "interchange") return p.interchangeText || "";
        return "";
    };
    /* 呼叫前先 uiToProject 同步手動修改；套用過程中不可再同步，
       否則舊 UI 站序會覆寫剛套用的新走線 */
    const hkbusManuallyEdited = part => {
        if (!APP.hkbusApplied ||
            APP.hkbusApplied[part] == null) return false;
        return hkbusSnapshot(part) !== APP.hkbusApplied[part];
    };
    const stopEnLookup = () => {
        const map = new Map();
        [...APP.project.outbound, ...APP.project.inbound].forEach(e => {
            if (e.tc && e.en && !map.has(e.tc)) map.set(e.tc, e.en);
        });
        const data = APP.hkbusData;
        if (data) data.routeVersions.forEach(v =>
            [...v.outbound, ...v.inbound].forEach(s => {
                if (s.tc && s.en && !map.has(s.tc)) map.set(s.tc, s.en);
            }));
        return map;
    };
    /* 按收費分段在各方向插入界線；只調整界線，不動站點內容 */
    const applyFareBoundaries = fareVersion => {
        const warnings = [];
        const sections = fareVersion && fareVersion.sections
            ? fareVersion.sections : [];
        ["outbound", "inbound"].forEach(dir => {
            const entries = (APP.project[dir] || [])
                .filter(e => e.type !== "section");
            const stopTcs = entries.filter(e =>
                ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"]
                    .includes(e.type)).map(e => e.tc);
            const boundaryAt = new Set();
            sections.forEach(sec => {
                const secDir = sec.direction || "";
                if (secDir && secDir !== dir) return;
                const idx = stopTcs.indexOf(sec.from);
                if (idx > 0) boundaryAt.add(sec.from);
                else if (idx < 0 && secDir === dir)
                    warnings.push(
                        `分段站「${sec.from}」不在${dir === "outbound" ? "去程" : "回程"}站序，未能插入界線。`);
            });
            const rebuilt = [];
            entries.forEach(e => {
                if (boundaryAt.has(e.tc) &&
                    ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"]
                        .includes(e.type))
                    rebuilt.push({ type: "section", tc: "", en: "" });
                rebuilt.push(e);
            });
            APP.project[dir] = rebuilt;
        });
        return warnings;
    };
    const applyHkbusPart = (part, options) => {
        options = options || {};
        const sel = hkbusSelected();
        const data = sel.data;
        if (!data) return [];
        const p = APP.project;
        const warnings = [];
        if (!APP.hkbusApplied) APP.hkbusApplied = {};
        if (part === "route") {
            const rv = sel.route.version;
            if (!rv) {
                p.outbound = []; p.inbound = [];
                p.terminusTop = { tc: "", en: "" };
                p.terminusBottom = { tc: "", en: "" };
                warnings.push("走線版本無資料，站點及總站已清空。");
            } else {
                const toEntries = stops => stops.map(s => {
                    const e = stopToEntry(s);
                    if (s.mtr && e.type === "stop") e.type = "mtr";
                    return e;
                });
                p.outbound = toEntries(rv.outbound);
                p.inbound = toEntries(rv.inbound);
                const circ = rv.outbound.length > 2 &&
                    (/循環/.test(rv.label + data.title) ||
                     (!rv.inbound.length &&
                      rv.outbound[0].tc ===
                        rv.outbound[rv.outbound.length - 1].tc));
                p.layout = circ ? "circular"
                    : rv.inbound.length ? "dual" : "single";
                const first = rv.outbound[0] || { tc: "", en: "" };
                const last = rv.outbound[rv.outbound.length - 1] ||
                    { tc: "", en: "" };
                p.terminusTop = { tc: first.tc, en: first.en || "" };
                p.terminusBottom = { tc: last.tc, en: last.en || "" };
                p.terminusTopLeft = { tc: "", en: "" };
                p.terminusBottomLeft = { tc: "", en: "" };
                APP.circularStops = null;
                /* 收費分段先按原始站序插入，之後分欄時
                   界線隨條目去左右欄，唔好分欄後先搵唔到
                   另一半嘅分段站。 */
                warnings.push(...applyFareBoundaries(sel.fare.version));
                if (circ && rv.inbound.length) {
                    /* hkbus 已分去／回兩表嘅循環線：去程尾站
                       即循環點，繪製時只喺左欄顯示；
                       循環點下拉按全程站序畀用戶再校正。 */
                    APP.circularStops = rv.outbound
                        .concat(rv.inbound.slice(1))
                        .map(s => ({ id: s.id || "", tc: s.tc,
                            en: s.en || "", lat: s.lat, long: s.long }));
                    populateLoopPoints(rv.outbound.length - 1);
                } else if (circ) {
                    /* hkbus 單表全程循環線：按站序中點分左右欄，
                       去程尾站同回程首站同為循環點（繪製只顯示
                       左欄），尾站重複總站剔除；文字資料保留
                       喺兩欄，循環點位置請用戶喺下拉確認。 */
                    const entries = p.outbound;
                    const stopTypes = ["stop", "bbi", "hospital",
                        "hotel", "mtr", "kcr"];
                    const stopCount = entries.filter(e =>
                        stopTypes.includes(e.type)).length;
                    const loopIdx = Math.floor(stopCount / 2);
                    let seen = -1, splitAt = -1;
                    entries.forEach((e, i) => {
                        if (!stopTypes.includes(e.type)) return;
                        seen++;
                        if (seen === loopIdx) splitAt = i;
                    });
                    if (splitAt > 0) {
                        const loop = entries[splitAt];
                        p.outbound = entries.slice(0, splitAt + 1);
                        let inbound = entries.slice(splitAt);
                        const inStops = inbound.filter(e =>
                            stopTypes.includes(e.type));
                        const firstStop = entries.find(e =>
                            stopTypes.includes(e.type));
                        const lastIn = inStops[inStops.length - 1];
                        if (inStops.length > 1 && firstStop && lastIn &&
                            ((lastIn.stopId && firstStop.stopId &&
                              String(lastIn.stopId) ===
                                String(firstStop.stopId)) ||
                             lastIn.tc === firstStop.tc))
                            inbound = inbound.filter(e => e !== lastIn);
                        p.inbound = inbound;
                        p.terminusBottom = {
                            tc: (loop.tc || "")
                                .replace(/（循環線）|\(循環線\)/g, "")
                                .trim(),
                            en: loop.en || ""
                        };
                        APP.circularStops = rv.outbound.map(s => ({
                            id: s.id || "", tc: s.tc, en: s.en || "",
                            lat: s.lat, long: s.long }));
                        populateLoopPoints(loopIdx);
                        warnings.push("循環線已分左右兩欄，循環點暫按站序中點選擇，請在「循環點」確認實際位置。");
                    }
                }
            }
            const eff = rv ? data.dateOf(rv.label) : "";
            if (eff) p.effectiveDate = eff;
            else if (!options.keepEffectiveDate) {
                p.effectiveDate = "";
                warnings.push("所選走線版本未有完整日期，生效日期已清空。");
            }
            /* 轉乘優惠按走線年代配對；未有手動修改才同步套用 */
            const ii = data.pairVersionIndex(
                rv ? rv.label : "", data.interchangeVersions || []);
            if (!hkbusManuallyEdited("interchange")) {
                p.interchangeText = ii >= 0
                    ? data.interchangeVersions[ii].text : "";
                APP.hkbusApplied.interchange = p.interchangeText;
            } else if (ii >= 0) {
                warnings.push("轉乘優惠已手動修改，未有按新走線年代覆寫。");
            }
        } else if (part === "tt") {
            const tv = sel.tt.version;
            if (tv && tv.text) {
                p.timetableText = tv.text;
                p.showFreq = /\|\s*\d/.test(tv.text);
            } else {
                p.timetableText = "";
                p.showFreq = false;
                warnings.push("所選時間表版本無資料，時間表已清空。");
            }
        } else if (part === "fare") {
            const fv = sel.fare.version;
            if (fv && (fv.fullFare != null ||
                    (fv.sections && fv.sections.length))) {
                const enMap = stopEnLookup();
                const lines = [];
                const byDir = fv.fullFaresByDirection || {};
                if (fv.fullFare === 0 && !fv.sections.length) {
                    lines.push("全程 | Full Fare | 免費");
                } else if (fv.fullFare != null) {
                    lines.push(
                        `全程 | Full Fare | $${fv.fullFare.toFixed(1)}`);
                }
                (fv.sections || []).forEach(sec => {
                    const fromEn = enMap.get(sec.from) || "";
                    const toEn = sec.to ? enMap.get(sec.to) || "" : "";
                    const en = fromEn && toEn ? `${fromEn} to ${toEn}`
                        : fromEn ? `From ${fromEn}` : "";
                    const label = sec.to ? `${sec.from}往${sec.to}`
                        : `${sec.from}起`;
                    lines.push(`${label} | ${en} | $${sec.fare.toFixed(1)}`);
                });
                p.fareText = lines.join("\n");
                const dirs = new Set((fv.sections || [])
                    .map(s => s.direction).filter(Boolean));
                p.fareMode = dirs.size > 1 ||
                    (byDir.outbound != null && byDir.inbound != null &&
                     byDir.outbound !== byDir.inbound) ? "dual" : "single";
                warnings.push(...applyFareBoundaries(fv));
            } else {
                p.fareText = "";
                p.fareMode = "single";
                warnings.push(...applyFareBoundaries(null));
                warnings.push("所選收費版本無資料，收費表及分段界線已清空。");
            }
        }
        projectToUI();
        generatePreview();
        APP.hkbusApplied[part] = hkbusSnapshot(part);
        if (part === "fare")
            APP.hkbusApplied.route = hkbusSnapshot("route");
        return warnings;
    };
    const applyHkbusAll = () => {
        const warnings = [...new Set([
            ...applyHkbusPart("route", { keepEffectiveDate: true }),
            ...applyHkbusPart("tt"),
            ...applyHkbusPart("fare")
        ])];
        const sel = hkbusSelected();
        const eff = (sel.route.version &&
                sel.data.dateOf(sel.route.version.label)) ||
            (sel.tt.version && sel.data.dateOf(sel.tt.version.label)) ||
            (sel.fare.version && sel.data.dateOf(sel.fare.version.label));
        APP.project.effectiveDate = eff || "";
        if (!eff) warnings.push("所選版本未有完整日期，生效日期已清空。");
        projectToUI();
        generatePreview();
        ["route", "tt", "fare", "interchange"].forEach(part =>
            APP.hkbusApplied[part] = hkbusSnapshot(part));
        return warnings;
    };
    $("hkbusRouteVersion").addEventListener("change", () => {
        const data = APP.hkbusData;
        if (!data) return;
        uiToProject();
        const sel = hkbusSelected();
        const rv = sel.route.version;
        const warnings = [];
        /* 改走線同步配對時間表及收費；配對不到留空並警告，
           已手動修改的部分先詢問，不直接覆寫 */
        const paired = {
            tt: data.pairVersionIndex(rv ? rv.label : "",
                data.timetableVersions),
            fare: data.pairVersionIndex(rv ? rv.label : "",
                data.fareVersions)
        };
        const prevIdx = {
            tt: APP.hkbusApplied ? APP.hkbusApplied.ttIdx : -1,
            fare: APP.hkbusApplied ? APP.hkbusApplied.fareIdx : -1
        };
        const toApply = [];
        [["tt", "hkbusTtVersion", "時間表"],
         ["fare", "hkbusFareVersion", "收費"]].forEach(
            ([part, id, label]) => {
                if (paired[part] < 0) {
                    warnings.push(
                        `${label}未能按新走線年代配對，已留空，請自行選擇版本。`);
                    if (hkbusManuallyEdited(part)) {
                        $(id).value = String(prevIdx[part] != null
                            ? prevIdx[part] : -1);
                        warnings.push(
                            `${label}已手動修改，未有清空現有內容。`);
                    } else {
                        $(id).value = "-1";
                        toApply.push(part);
                    }
                    return;
                }
                if (paired[part] === prevIdx[part]) {
                    $(id).value = String(paired[part]);
                    return;
                }
                if (hkbusManuallyEdited(part) &&
                    !confirm(`走線已更改，配對的${label}版本不同。` +
                        `套用將覆寫現有${label}（包括手動修改），繼續？`)) {
                    $(id).value = String(prevIdx[part] != null
                        ? prevIdx[part] : -1);
                    warnings.push(`${label}保留現有內容，未有套用配對版本。`);
                    return;
                }
                $(id).value = String(paired[part]);
                toApply.push(part);
            });
        warnings.push(...applyHkbusPart("route"));
        toApply.forEach(part => warnings.push(...applyHkbusPart(part)));
        APP.hkbusApplied.routeIdx = sel.route.idx;
        APP.hkbusApplied.ttIdx = Number($("hkbusTtVersion").value);
        APP.hkbusApplied.fareIdx = Number($("hkbusFareVersion").value);
        hkbusStatus(warnings.length ? warnings.join(" ")
            : "已套用所選走線版本，時間表及收費已按年代配對。");
    });
    [["hkbusTtVersion", "tt", "時間表"],
     ["hkbusFareVersion", "fare", "收費"]].forEach(([id, part, label]) => {
        $(id).addEventListener("change", () => {
            if (!APP.hkbusData) return;
            uiToProject();
            if (hkbusManuallyEdited(part) &&
                !confirm(`套用所選${label}版本將覆寫現有${label}` +
                    "（包括手動修改），繼續？")) {
                const prev = APP.hkbusApplied
                    ? APP.hkbusApplied[part + "Idx"] : -1;
                $(id).value = String(prev != null ? prev : -1);
                hkbusStatus(`${label}保留現有內容，未有套用所選版本。`);
                return;
            }
            const warnings = applyHkbusPart(part);
            APP.hkbusApplied[part + "Idx"] = Number($(id).value);
            hkbusStatus(warnings.length ? warnings.join(" ")
                : `已套用所選${label}版本，其他部分保持不變。`);
        });
    });
    $("hkbusImportBtn").addEventListener("click", async () => {
        if (APP.hkbusImporting) {
            hkbusStatus("匯入進行中，請稍候。");
            return;
        }
        const url = $("hkbusUrl").value.trim();
        if (!url) { hkbusStatus("請先貼上路線頁面連結。"); return; }
        const btn = $("hkbusImportBtn");
        if (btn.dataset.armed !== url) {
            btn.dataset.armed = url;
            btn.textContent = "確認清除並匯入";
            hkbusStatus("提示：使用此功能將會直接清除現在上述項目填寫的任何資訊，並以匯入的路線資料取代。確定請再按「確認清除並匯入」。");
            return;
        }
        btn.dataset.armed = "";
        btn.textContent = "匯入";
        APP.hkbusImporting = true;
        btn.disabled = true;
        const generation = ++APP.hkbusGeneration;
        APP.searchGeneration++;
        APP.loadGeneration++;
        const controller = new AbortController();
        APP.hkbusAbort = controller;
        hkbusStatus("讀取中…");
        try {
            const data = await HkbusImport.importFromUrl(url,
                { signal: controller.signal });
            if (generation !== APP.hkbusGeneration) return;
            resetRouteSession({ hkbus: true });
            APP.hkbusData = data;
            APP.hkbusApplied = {};
            const p = defaultProject();
            p.routeNo = data.routeNo;
            /* 同步 project.company 與歡迎牌：按營運公司代碼，
               不支援查詢的公司保留原代碼並明示 */
            const codes = data.operatorCodes && data.operatorCodes.length
                ? data.operatorCodes : [data.operatorCode];
            const info = OPERATOR_COMPANY[codes[0]];
            let companyNote = "";
            if (info) {
                p.company = info.company;
                applyCompanyPreset(p, info.preset);
                if (info.unsupported)
                    companyNote = `${info.name}現時不支援全線巴士位置及運輸署查詢，已保留公司代碼 ${info.company}，不會以其他公司查詢。`;
                if (codes.length > 1)
                    companyNote += `此路線由 ${codes.join("、")} 聯營，查詢公司設為 ${info.company}。`;
            } else {
                p.company = codes[0] || "";
                applyCompanyPreset(p, "blank");
                companyNote = "未能確定營運公司，公司資料已留空，全線巴士位置及運輸署查詢不適用。";
            }
            ensureCompanyOption(p.company);
            APP.project = p;
            const fill = (id, versions) => {
                fillSelectOptions($(id),
                    [{ value: -1, label: "（未選擇／無資料）" }]
                        .concat(versions.map((v, i) =>
                            ({ value: i, label: v.label }))));
            };
            fill("hkbusRouteVersion", data.routeVersions);
            fill("hkbusTtVersion", data.timetableVersions);
            fill("hkbusFareVersion", data.fareVersions);
            $("hkbusRouteVersion").value = String(data.defaults.route);
            $("hkbusTtVersion").value = String(data.defaults.tt);
            $("hkbusFareVersion").value = String(data.defaults.fare);
            const warnings = applyHkbusAll();
            APP.hkbusApplied.routeIdx = data.defaults.route;
            APP.hkbusApplied.ttIdx = data.defaults.tt;
            APP.hkbusApplied.fareIdx = data.defaults.fare;
            loadPresetLogo();
            const rv = data.routeVersions[data.defaults.route];
            const noEn = rv ? [...rv.outbound, ...rv.inbound]
                .filter(s => !s.en).length : 0;
            hkbusStatus(`已匯入「${data.title}」：走線 ${data.routeVersions.length} 個版本、時間表 ${data.timetableVersions.length} 個、收費 ${data.fareVersions.length} 個，可在上方下拉列表逐項自選` +
                (noEn ? `；目前版本 ${noEn} 站未找到英文名` : "") +
                "。資料請自行核對。" +
                (companyNote ? " " + companyNote : "") +
                (data.warnings && data.warnings.length
                    ? " " + data.warnings.join(" ") : "") +
                (warnings.length ? " " + warnings.join(" ") : ""));
        } catch (err) {
            if (generation !== APP.hkbusGeneration) return;
            resetRouteSession();
            hkbusStatus((err.message || "匯入失敗。") +
                "舊版本選單及方向選項已清除。");
        } finally {
            if (generation === APP.hkbusGeneration) {
                APP.hkbusImporting = false;
                btn.disabled = false;
                if (APP.hkbusAbort === controller) APP.hkbusAbort = null;
            }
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
        if (!SUPPORTED_COMPANIES.includes(APP.project.company)) {
            updateStatus("目前公司不支援全線巴士位置查詢，不會以其他公司資料取代。", "error");
            if (etaOn) {
                etaOn = false;
                clearInterval(etaTimer);
                $("etaOverlayBtn").textContent = "全線巴士位置";
                $("etaInfo").hidden = true;
                setEtaOverlay(null);
            }
            return false;
        }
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
            updateStatus("請先搜尋路線，才可開啟乘車顯示。", "error");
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
        /* 開屏唔觸發全程預生成（拖垮手機）：動態屏跟隨／
           手勢先預生成歡迎＋近站 */
        if (win) { win.location.href = url; }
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
        /* 逐個來源獨立重試：單一來源網絡失敗唔好拖冧成個更新 */
        const fetchRetry = async (url, parse) => {
            let lastErr;
            for (let i = 0; i < 3; i++) {
                try {
                    const r = await fetch(url, { cache: "reload" });
                    if (!r.ok) throw new Error("HTTP " + r.status);
                    return await parse(r);
                } catch (e) {
                    lastErr = e;
                    if (i < 2) await new Promise(res =>
                        setTimeout(res, 800 * (i + 1)));
                }
            }
            throw lastErr;
        };
        const failed = [];
        const [tdText, kmb] = await Promise.all([
            fetchRetry("https://static.data.gov.hk/td/pt-headway-tc/stops.txt",
                r => r.text()).catch(() => { failed.push("運輸署站點"); return ""; }),
            fetchRetry("https://data.etabus.gov.hk/v1/transport/kmb/stop",
                r => r.json()).catch(() => { failed.push("九巴站名"); return { data: [] }; })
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
        const enrichedOut = cleanStopIndex(out);
        out.length = 0; out.push(...enrichedOut);
        let saved = false;
        if (!tdText) {
            /* 運輸署來源失敗：保留現有索引，唔用內置舊索引覆寫 */
            return { count: stopIndex.length, saved: true, failed };
        }
        if (out.length > 1000) {
            try {
                localStorage.setItem("rmg-stop-index-v3", JSON.stringify(out));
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
        return { count: out.length, saved, failed };
    };
    /* 手動更新已隱藏：公司資料改由每日快照自動更新，避免大量請求。 */
    if ($("refreshDataBtn")) $("refreshDataBtn").addEventListener("click", async () => {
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
            const failNote = stopIndexResult.failed.length
                ? "；" + stopIndexResult.failed.join("、") +
                  "暫時未能取得，已用現有資料，其餘照常更新，可稍後再按一次"
                : "";
            if (stopIndexResult.saved) {
                updateStatus("資料已更新：" + summary +
                    "；運輸署時間表／車費快取已清除，下次載入取得最新資料。" +
                    failNote, stopIndexResult.failed.length ? "error" : "success");
            } else {
                updateStatus("資料已取得：" + summary +
                    "；但全港站點索引未能儲存到瀏覽器（儲存空間可能已滿或被封鎖），" +
                    "只在目前頁面有效，重新載入後會回復舊索引。" + failNote, "error");
            }
            if ($("routeInput").value.trim()) {
                try { await searchRoute(); } catch (e) {}
            }
        } catch (err) {
            updateStatus("更新失敗：網絡連線問題，請稍後再試。", "error");
        } finally { btn.disabled = false; }
    });
    $("routeInput").addEventListener("keydown", e => {
        if (e.key === "Enter") searchRoute();
    });
    $("outboundSelect").addEventListener("change", async () => {
        APP.project.directionsSwapped = false;
        const generation = ++APP.loadGeneration;
        const returnUnused = Number($("returnSelect").value) < 0 &&
            APP.project.layout === "single";
        APP.loading = true;
        try {
            syncInboundSelection();
            /* 用家已揀回程不使用：換去程班次唔好擅自恢復雙向 */
            if (returnUnused && APP.project.layout !== "circular") {
                $("returnSelect").value = "-1";
                APP.project.layout = "single";
                $("layoutMode").value = "single";
                APP.project.inbound = [];
            }
            await loadOutbound(generation);
            if (generation !== APP.loadGeneration) return;
            if (APP.project.layout === "dual")
                await loadInbound(generation);
            if (generation !== APP.loadGeneration) return;
        } catch (err) {
            if (generation === APP.loadGeneration)
                updateStatus(`載入失敗：${err.message}`, "error");
        } finally {
            if (generation === APP.loadGeneration) APP.loading = false;
        }
        if (generation !== APP.loadGeneration) return;
        applyArchivedNotice();
        projectToUI();
        generatePreview();
        if (APP.refreshEtaIfOn) APP.refreshEtaIfOn();
    });
    $("returnSelect").addEventListener("change", async () => {
        APP.project.directionsSwapped = false;
        const generation = ++APP.loadGeneration;
        APP.loading = true;
        try {
            uiToProject();
            if (Number($("returnSelect").value) < 0) {
                /* 回程不使用即右方單向：模式同步轉 single，
                   路線圖左方綠箭嘴／回程收費底色、時間表及
                   收費表回程資料一併唔顯示（文字資料保留，
                   重新揀回程即恢復雙向顯示）。循環線除外。 */
                if (APP.project.layout !== "circular") {
                    APP.project.layout = "single";
                    APP.project.inbound = [];
                    if (APP.editTarget === "inbound") {
                        APP.editTarget = "outbound";
                        $("editTarget").value = "outbound";
                    }
                }
            } else if (APP.project.layout !== "circular") {
                APP.project.layout = "dual";
                await loadInbound(generation);
            }
            /* 循環線的 inbound 欄是全程後半段（循環點至總站），
               不是獨立回程；切換回程選單不得以 API 回程站序
               覆寫它，否則舊款分欄及夜水晶全程都會被破壞。 */
            if (generation !== APP.loadGeneration) return;
        } catch (err) {
            if (generation === APP.loadGeneration)
                updateStatus(`載入失敗：${err.message}`, "error");
        } finally {
            if (generation === APP.loadGeneration) APP.loading = false;
        }
        if (generation !== APP.loadGeneration) return;
        applyArchivedNotice();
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
     "fareMode", "showFreq", "timetableMode", "hideCommaStreet", "hideBbiPrefix", "hideParenSupplement", "hideNearbyLandmark", "hideTermini", "terminusSplit", "fareText", "interchangeText", "fareNoteText", "effectiveDate"]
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
                /* 按下時才取現行陣列：renderEntryRows／generatePreview
                   內的 uiToProject 會以 parseEntries 換上新陣列，
                   若閉包捉住繪製當刻的舊陣列，第一次操作後
                   之後的刪除／移動只會改舊陣列、畫面無反應 */
                b.addEventListener("click", () => {
                    fn(APP.project[APP.editTarget]);
                    $("entryList").value = serializeEntries(APP.project[APP.editTarget]);
                    renderEntryRows(); generatePreview(); });
                return b;
            };
            row.append(input,
                mk("↑", arr => { if (i > 0) [arr[i-1], arr[i]] = [arr[i], arr[i-1]]; }),
                mk("↓", arr => { if (i < arr.length-1) [arr[i+1], arr[i]] = [arr[i], arr[i+1]]; }),
                mk("✕", arr => arr.splice(i, 1)));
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
       同名 20 米內重複站（不同公司來源）合併顯示全部公司，
       缺英文名時借用重複站英文名 */
    const rankStopHits = (index, q) => {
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
        return mergeNearbyStopHits(hits, 12);
    };
    /* 街道方向非同步補充：搜尋結果即時顯示，停頓 500ms 後先
       逐項查 Nominatim 最近道路 + OSM way 幾何（並行上限 2，
       按座標快取），失敗靜默保留原顯示，唔阻塞搜尋 */
    const stopStreetCache = new Map();
    let stopStreetTimer = null;
    const fetchJsonTimeout = async (url, ms) => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), ms || 8000);
        try {
            const r = await fetch(url, { signal: ctrl.signal });
            if (!r.ok) throw new Error(String(r.status));
            return await r.json();
        } finally { clearTimeout(timer); }
    };
    const supplementStopStreets = (items, generation) => {
        clearTimeout(stopStreetTimer);
        stopStreetTimer = setTimeout(async () => {
            if (generation !== stopSearchGeneration) return;
            const queue = items.slice();
            const worker = async () => {
                while (queue.length) {
                    if (generation !== stopSearchGeneration) return;
                    const { s, span } = queue.shift();
                    const key = s.lat.toFixed(5) + "," + s.long.toFixed(5);
                    let info = stopStreetCache.get(key);
                    if (info === undefined) {
                        info = null;
                        try {
                            const reverse = await fetchJsonTimeout(
                                "https://nominatim.openstreetmap.org/reverse" +
                                "?format=jsonv2&zoom=17&lat=" + s.lat +
                                "&lon=" + s.long);
                            let wayFull = null;
                            if (reverse && reverse.osm_type === "way" &&
                                reverse.osm_id) {
                                try {
                                    wayFull = await fetchJsonTimeout(
                                        "https://api.openstreetmap.org/api/0.6/way/" +
                                        encodeURIComponent(reverse.osm_id) +
                                        "/full.json");
                                } catch (e) {}
                            }
                            info = computeStopStreetInfo(s, reverse, wayFull);
                        } catch (e) {}
                        stopStreetCache.set(key, info);
                    }
                    if (info && generation === stopSearchGeneration &&
                        span.isConnected)
                        span.textContent = `【${info.label}】`;
                }
            };
            await Promise.all([worker(), worker()]);
        }, 500);
    };
    let stopSearchGeneration = 0;
    $("stopSearch").addEventListener("input", async e => {
        const generation = ++stopSearchGeneration;
        const q = e.target.value.trim().toLowerCase();
        const box = $("stopResults");
        if (q.length < 1) { box.replaceChildren(); return; }
        if (!stopIndex) {
            box.textContent = "載入全港站點資料…";
            try {
                const cached = localStorage.getItem("rmg-stop-index-v3");
                stopIndex = cached ? cleanStopIndex(JSON.parse(cached)) : [];
            } catch (e) {
                stopIndex = [];
            }
            if (!stopIndex.length) {
                stopIndex = cleanStopIndex(
                    await (await fetch("assets/stop-index.json")).json());
            }
            if (generation !== stopSearchGeneration) return;
        }
        const hits = rankStopHits(stopIndex, q);
        box.replaceChildren();
        const streetItems = [];
        hits.forEach(s => {
            const b = document.createElement("button");
            b.className = "stop-result";
            b.appendChild(document.createTextNode(s.tc));
            /* 街道方向：後綴街道即時顯示，方向其後非同步補上 */
            const streetSpan = document.createElement("span");
            const suffix = stopStreetSuffix(s.tc);
            if (suffix) streetSpan.textContent = `【${suffix}】`;
            b.appendChild(streetSpan);
            streetItems.push({ s, span: streetSpan });
            if (s.en)
                b.appendChild(document.createTextNode(" " + s.en));
            const small = document.createElement("small");
            small.textContent = ` ${s.co} · ${s.lat}, ${s.long}`;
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
        if (streetItems.length)
            supplementStopStreets(streetItems, generation);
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
    $("govTimetableBtn").addEventListener("click", () => loadGovData("timetable"));
    $("govFareBtn").addEventListener("click", () => loadGovData("fare"));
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

function variantLabel(v, company) {
    const special = (company || APP.project.company) === "KMB" &&
        Number(v.service_type) > 1
        ? `（特別班次 ${v.service_type}）` : "";
    const region = v.regionLabel ? `（${v.regionLabel}）` : "";
    return `${v.orig_tc} → ${v.dest_tc}${special}${region}`;
}

/* 保存版通告時間／車費：揀除夕特別線或改道版時自動填入
   時間表及收費表（通告原文存檔，唔靠 GTFS，特別線 GTFS 無）。
   雙向兩邊都係保存版時，固定班次左右欄配對、收費雙向。 */
function applyArchivedNotice() {
    const out = selectedVariant("O");
    const inn = APP.project.layout === "dual" ? selectedVariant("I") : null;
    const notices = [out, inn].filter(v => v && v.archivedSpecial && v.notice)
        .map(v => v.notice);
    if (!notices.length) {
        /* 由保存版轉返正常班次：清走保存版時間表／收費，唔留舊資料 */
        if (/除夕|New Year's Day early/.test(APP.project.timetableText || "")) {
            APP.project.timetableText =
                "[星期一至星期五 Mondays to Fridays]\n" +
                "[星期六 Saturdays]\n" +
                "[星期日及假期 Sundays & Holidays]\n";
            APP.project.fareText = "";
            APP.project.fareMode = "single";
        }
        return "";
    }
    const times = n => String(n.timetableText || "").split("\n")
        .filter(l => /^\d{1,2}:\d{2}$/.test(l.trim()));
    if (notices.length === 2 && times(notices[0]).length &&
            times(notices[1]).length) {
        const left = times(notices[0]), right = times(notices[1]);
        const lines = ["[2027年1月1日凌晨 New Year's Day early morning]"];
        for (let i = 0; i < Math.max(left.length, right.length); i++)
            lines.push(`${left[i] || ""} || ${right[i] || ""}`.trim());
        APP.project.timetableText = lines.join("\n");
    } else {
        APP.project.timetableText = notices.map(n => n.timetableText)
            .filter(Boolean).join("\n");
    }
    APP.project.fareText = notices.map(n => n.fareText)
        .filter(Boolean).join("\n");
    APP.project.fareMode = notices.length === 2 ? "dual" : "single";
    APP.project.effectiveDate = "2026-12-31";
    const desc = notices.map(n =>
        `${n.service}${n.fare != null ? `，全程 $${Number(n.fare).toFixed(1)}` : ""}` +
        `（${n.ref}）`).join("；");
    return `通告時間及車費已填入：${desc}。`;
}

async function searchRoute(preferredSpecialId) {
    const routeNo = $("routeInput").value.trim().toUpperCase();
    if (!routeNo) {
        updateStatus("請輸入路線號碼。", "error");
        return;
    }
    const company = $("companySelect").value;
    const keepMapStyle = APP.sessionMapStyle || APP.project.mapStyle;
    const keepNightCrystal = APP.project.nightCrystal ?
        { ...APP.project.nightCrystal, hereStopKey: "", hereIndex: 0 } :
        null;
    if (!SUPPORTED_COMPANIES.includes(company)) {
        updateStatus("目前公司不支援搜尋，請先選擇支援的巴士公司。", "error");
        return;
    }
    /* 只接受最後一次搜尋結果；舊請求回來時直接丟棄 */
    const generation = ++APP.searchGeneration;
    APP.hkbusGeneration++;
    if (APP.hkbusAbort) { APP.hkbusAbort.abort(); APP.hkbusAbort = null; }
    APP.hkbusImporting = false;
    const importBtn = $("hkbusImportBtn");
    if (importBtn) importBtn.disabled = false;
    resetRouteSession();
    APP.searchGeneration = generation;
    updateStatus(`搜尋路線 ${routeNo} 中…`);
    $("searchBtn").disabled = true;
    let loadStarted = false;
    const stale = () => generation !== APP.searchGeneration;
    try {
        const variants = await BusApi.getRouteVariants(company, routeNo);
        if (stale()) return;
        if (!variants.length) {
            const similar = await BusApi.getSimilarRoutes(company, routeNo);
            if (stale()) return;
            updateStatus(`找不到路線 ${routeNo}` +
                (similar.length ? `，相近路線：${similar.join("、")}` : "。") +
                "舊方向選項及版本選單已清除。", "error");
            return;
        }
        APP.variants = variants;
        const outbound = variants.filter(v => v.bound === "O");
        const inbound = variants.filter(v => v.bound === "I");

        fillSelectOptions($("outboundSelect"),
            outbound.map((v, i) => ({ value: i,
                label: variantLabel(v, company) })));
        fillSelectOptions($("returnSelect"),
            inbound.map((v, i) => ({ value: i,
                label: variantLabel(v, company) }))
                .concat([{ value: -1, label: "不使用（單向）" }]));
        $("outboundSelect").value = outbound.length ? "0" : "-1";
        if (preferredSpecialId) {
            const archivedOut = outbound.findIndex(v => v.archivedSpecial &&
                String(v.service_type).startsWith(preferredSpecialId + "-"));
            const archivedIn = inbound.findIndex(v => v.archivedSpecial &&
                String(v.service_type).startsWith(preferredSpecialId + "-"));
            if (archivedOut >= 0) $("outboundSelect").value = String(archivedOut);
            else if (archivedIn >= 0) {
                $("outboundSelect").value = "-1";
                $("returnSelect").value = String(archivedIn);
            }
        }

        const annSnap = annSnapshot(APP.project, routeNo, company);
        /* 搜尋新路線保留已選路線圖款式：用家揀了夜水晶再搜尋
           循環線，不應被重置回舊款而看似無法生成水晶圖。
           「您在此」屬舊路線站點，必須清除。 */
        APP.project = defaultProject();
        if (keepMapStyle) APP.project.mapStyle = keepMapStyle;
        if (keepNightCrystal) APP.project.nightCrystal = keepNightCrystal;
        APP.project.routeNo = routeNo;
        APP.project.company = company;
        /* 公司資料跟 open data 來源公司自動套用：九巴數據合併
           龍運按編號特徵分辨；小巴／愉景灣無預設轉空白 */
        applyCompanyPreset(APP.project,
            company === "KMB" ? (isLwbRoute(routeNo) ? "lwb" : "kmb") :
            { CTB: "ctb", NLB: "nlb", MTR: "mtr" }[company] || "blank");
        syncInboundSelection();
        APP.project.timetableText =
            "[星期一至星期五 Mondays to Fridays]\n" +
            "[星期六 Saturdays]\n" +
            "[星期日及假期 Sundays & Holidays]\n";
        APP.project.fareText = "";

        loadStarted = true;
        APP.loading = true;
        const loadGen = ++APP.loadGeneration;
        try {
            await loadOutbound(loadGen);
            if (stale()) return;
            if (APP.project.layout === "dual" ||
                Number($("outboundSelect").value) < 0)
                await loadInbound(loadGen);
            if (stale()) return;
        } finally {
            if (!stale()) APP.loading = false;
        }
        annRestore(APP.project, annSnap);
        const noticeNote = applyArchivedNotice();
        projectToUI();
        loadPresetLogo();
        generatePreview();
        if (APP.refreshEtaIfOn) APP.refreshEtaIfOn();
        const outCount = APP.project.outbound.filter(e => e.type !== "section").length;
        const inCount = APP.project.inbound.filter(e => e.type !== "section").length;
        const loopNote = APP.project.layout === "circular" &&
            APP.loopSource && APP.loopSource !== "destination"
            ? `循環點按${{ junction: "偽去回程交界",
                farthest: "距起點最遠站",
                midpoint: "站序中點" }[APP.loopSource]}判定，請在「循環點」確認。`
            : "";
        updateStatus(`已載入路線 ${routeNo}：去程 ${outCount} 項` +
            (inCount ? `、回程 ${inCount} 項` : "") +
            `，模式：${{ dual: "雙向", single: "單向", circular: "循環線" }[APP.project.layout]}。${loopNote}${noticeNote}`, "success");
    } catch (err) {
        if (stale()) return;
        if (loadStarted) {
            try { projectToUI(); generatePreview(); } catch (e) {}
        }
        updateStatus(`載入失敗：${err.message}`, "error");
    } finally {
        if (!stale()) {
            APP.loading = false;
            $("searchBtn").disabled = false;
        }
    }
}
/* 去程同回程要同一條路線配對（小巴同號跨區唔可以撈亂） */
function syncInboundSelection() {
    const outbound = APP.variants.filter(v => v.bound === "O");
    const inbound = APP.variants.filter(v => v.bound === "I");
    const outIndex = Number($("outboundSelect").value);
    const out = outIndex >= 0 ? outbound[outIndex] : null;
    if (!out) {
        /* 只有回程站序（城巴 15B 等）：單向處理，夜水晶
           方向固定回程，不可保持 dual 令去程切換誤導。 */
        if (inbound.length) {
            if (Number($("returnSelect").value) < 0)
                $("returnSelect").value = "0";
            APP.project.layout = "single";
            $("layoutMode").value = "single";
            if (APP.project.nightCrystal)
                APP.project.nightCrystal.direction = "inbound";
        }
        return;
    }
    const pairKey = v => v.pairId || v.service_type;
    let idx = inbound.findIndex(v => pairKey(v) === pairKey(out));
    /* 特別班次去程起點同正常回程終點唔同（58M 特別起點等）
       唔好亂配第一條回程，否則夜水晶回程面板用錯站序同
       時間表；只有起訖互相對應先自動配對，其餘轉單向，
       用家可自行揀回程。 */
    if (idx < 0 && !out.pairId && inbound.length) {
        const norm = t => String(t || "").replace(/[（）()\s]/g, "");
        idx = inbound.findIndex(v =>
            norm(v.dest_tc) === norm(out.orig_tc) &&
            norm(v.orig_tc) === norm(out.dest_tc));
        if (idx < 0 && Number(out.service_type) === 1) idx = 0;
    }
    $("returnSelect").value = String(idx);
    const isCircular = !!out.circular ||
        (idx < 0 && ((out.dest_tc || "").includes("循環線") ||
            /循環/.test(out.description_tc || "") ||
            /循環線/.test(out.regionLabel || "")));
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

/* 連續相同 stopId 去重（城巴 raw 數據偶有連續重複） */
function dedupeConsecutiveStops(stops) {
    return (stops || []).filter((s, i, arr) =>
        i === 0 || !s.id || String(s.id) !== String(arr[i - 1].id));
}
function sameTerminusStop(a, b) {
    if (!a || !b) return false;
    if (a.id && b.id && String(a.id) === String(b.id)) return true;
    return a.tc && a.tc === b.tc &&
        (a.lat == null || b.lat == null ||
         Math.hypot((a.lat - b.lat) * 111000,
             (a.long - b.long) * 102000) <= 400);
}

async function loadOutbound(generation) {
    const variant = selectedVariant("O");
    if (!variant) return;
    const company = APP.project.company || "KMB";
    const routeNo = APP.project.routeNo;
    let stops = dedupeConsecutiveStops(await BusApi.getRouteStops(
        company, routeNo, "O", variant.service_type));
    APP.project.variantDescription = variant.description_tc || "";
    if (generation != null && generation !== APP.loadGeneration) return;
    /* 城巴循環線：去程／回程兩段合併成完整全程站序 */
    if (company === "CTB" && variant.circular) {
        const inboundStops = await BusApi.getRouteStops(
            company, routeNo, "I", variant.service_type)
            .catch(() => []);
        if (generation != null && generation !== APP.loadGeneration)
            return;
        stops = mergeCircularStops(stops, inboundStops);
    }
    stops = dedupeConsecutiveStops(stops);
    /* 循環站序旋轉：部分城巴循環線 route-stop 由循環點或
       中途站開始（37B／11／1M），按起點站旋轉令起點在
       首站，否則夜水晶起點在頂部、目的地在中段。 */
    if (APP.project.layout === "circular" && stops.length > 2) {
        const norm = t => String(t || "").replace(/[\s（）()・·\-－—,，]/g, "");
        const orig = norm(variant.orig_tc);
        const matches = st => norm(st.tc) === orig ||
            (orig.length >= 3 && norm(st.tc).startsWith(orig));
        /* 只在起點站落在尾段時旋轉，避免「愉景灣」前綴
           誤配中途「愉景灣道…」站。 */
        const idx = !matches(stops[0]) && matches(stops[stops.length - 1])
            ? stops.length - 1 : -1;
        if (idx > 0) stops = stops.slice(idx).concat(stops.slice(0, idx));
    }
    /* 單向但首尾同站＝實際循環線（小巴 31 條、龍運 S64P、
       愉景灣 DB02R 類）：自動轉循環，目的地即循環點。 */
    if (APP.project.layout === "single" && stops.length > 2 &&
        sameTerminusStop(stops[0], stops[stops.length - 1])) {
        APP.project.layout = "circular";
        $("layoutMode").value = "circular";
        variant.circular = true;
        variant.loop_tc = variant.loop_tc || variant.dest_tc;
        variant.loop_en = variant.loop_en || variant.dest_en;
    }
    APP.project.terminusTop = { tc: variant.orig_tc,
        en: variant.orig_en || (stops[0] && stops[0].en) || "" };
    if (!APP.project.directionTermini) APP.project.directionTermini = {};
    APP.project.directionTermini.outbound = {
        origin: { ...APP.project.terminusTop },
        dest: { tc: (variant.dest_tc || "").replace(/[（(]循環線[）)]/g, "").trim(),
            en: (variant.dest_en || "").replace(/\(CIRCULAR\)/i, "").trim() }
    };
    if (APP.project.layout === "circular") {
        APP.circularStops = stops;
        const splitLoopName = (variant.loop_tc || variant.dest_tc || "")
            .replace(/[（(]循環線[）)]/g, "").trim();
        /* 顯示目的地同英文同源（城巴 dest），GTFS loop 名
           只作分欄循環點判定，避免標題中英講不同地方。 */
        const loopName = (variant.dest_tc || splitLoopName)
            .replace(/[（(]循環線[）)]/g, "").trim();
        APP.project.terminusBottom = {
            tc: loopName,
            en: (variant.dest_en || variant.loop_en || "")
                .replace(/\(CIRCULAR\)/i, "").trim()
        };
        const split = splitCircular(stops, splitLoopName);
        APP.project.outbound = split.outbound;
        APP.project.inbound = split.inbound;
        if (!APP.project.terminusBottom.en &&
            stops[split.loopIndex])
            APP.project.terminusBottom.en = stops[split.loopIndex].en || "";
        APP.loopSource = split.loopSource;
        populateLoopPoints(split.loopIndex);
    } else {
        APP.loopSource = null;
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

async function loadInbound(generation) {
    const variant = selectedVariant("I");
    if (!variant) {
        APP.project.inbound = [];
        schedulePreview();
        return;
    }
    const company = APP.project.company || "KMB";
    const routeNo = APP.project.routeNo;
    const stops = dedupeConsecutiveStops(await BusApi.getRouteStops(
        company, routeNo, "I", variant.service_type));
    if (generation != null && generation !== APP.loadGeneration) return;
    APP.project.variantDescriptionInbound = variant.description_tc || "";
    APP.project.inbound = stops.map(stopToEntry);
    if (Number($("outboundSelect").value) < 0) {
        APP.project.terminusTop = { tc: variant.orig_tc, en: variant.orig_en || "" };
        APP.project.terminusBottom = { tc: variant.dest_tc, en: variant.dest_en || "" };
    }
    if (!APP.project.directionTermini) APP.project.directionTermini = {};
    APP.project.directionTermini.inbound = {
        origin: { tc: variant.orig_tc, en: variant.orig_en || "" },
        dest: { tc: variant.dest_tc, en: variant.dest_en || "" }
    };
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
        const osmWarnings = [];
        for (const target of targets) {
            APP.project[target] = await OsmStreets.addStreets(APP.project[target]);
            if (APP.project[target].osmWarnings)
                osmWarnings.push(...APP.project[target].osmWarnings);
            counts.push(APP.project[target]
                .filter(e => ["road", "tunnel", "highway"].includes(e.type)).length);
        }
        $("entryList").value = serializeEntries(APP.project[APP.editTarget]);
        generatePreview();
        $("osmStatus").innerText = targets.length > 1
            ? `已加入途經街道／隧道／公路：去程 ${counts[0]} 行、回程 ${counts[1]} 行，請按實際情況增刪修訂。`
            : `已加入 ${counts[0]} 行途經街道／隧道／公路，請按實際情況增刪修訂。`;
        if (osmWarnings.length)
            $("osmStatus").innerText += " " + [...new Set(osmWarnings)].join(" ");
        $("osmStatus").className = "status status-success";
    } catch (err) {
        $("osmStatus").innerText = `加入街道失敗：${err.message}`;
        $("osmStatus").className = "status status-error";
    } finally {
        btn.disabled = false;
    }
}

/* ---------- 運輸署開放數據：時間表、車費分拆載入 ---------- */

async function loadGovData(part) {
    const isFare = part === "fare";
    const status = (msg, type) => govStatus(msg, type, part);
    uiToProject();
    if (!SUPPORTED_COMPANIES.includes(APP.project.company)) {
        status("目前公司不支援運輸署查詢，不會以其他公司資料取代。", "error");
        return;
    }
    if (!APP.project.routeNo || !APP.project.outbound.length) {
        status("請先搜尋並載入路線。", "error");
        return;
    }
    const hasTimetableRows = APP.project.timetableText
        .split("\n").some(l => l.includes("|"));
    if ((isFare ? APP.project.fareText.trim() : hasTimetableRows) &&
        !confirm(`現有${isFare ? "收費表" : "時間表"}內容將被運輸署數據取代，繼續？`)) {
        return;
    }
    const btns = [$("govTimetableBtn"), $("govFareBtn")];
    btns.forEach(b => b.disabled = true);
    try {
        const result = await GovData.loadRouteData(APP.project,
            msg => status(msg), part);
        if (!isFare && result.timetableText) {
            APP.project.timetableText = result.timetableText;
            if (result.fixedOnly) APP.project.showFreq = false;
        }
        let fareNote = "";
        if (isFare && result.fares) {
            APP.project.fareText = result.fares.fareText;
            /* 按分段收費位置在去程同回程插入分段界線（取代舊界線） */
            const byDir = result.fares.sectionSeqsByDir ||
                { 1: result.fares.sectionSeqs || [], 2: [] };
            let boundaryCount = 0;
            [["outbound", 1], ["inbound", 2]].forEach(([dir, num]) => {
                const seqs = new Set(byDir[num] || []);
                const rebuilt = [];
                let stopSeq = 0;
                (APP.project[dir] || []).forEach(entry => {
                    if (entry.type === "section") return;
                    if (["stop", "bbi", "hospital", "hotel", "mtr", "kcr"].includes(entry.type)) {
                        stopSeq++;
                        /* 界線取代舊界線時同步重算 fareSection 旗，
                           否則舊旗留低、乘車顯示繼續 ding-dong；
                           首站前界線無意義，唔插入唔計數。 */
                        if (seqs.has(stopSeq) && stopSeq > 1) {
                            rebuilt.push({ type: "section", tc: "", en: "" });
                            entry.fareSection = true;
                            boundaryCount++;
                        } else delete entry.fareSection;
                    }
                    rebuilt.push(entry);
                });
                APP.project[dir] = rebuilt;
            });
            fareNote = `、分段收費 ${result.fares.fareText.split("\n").length} 行` +
                `、分段界線 ${boundaryCount} 條`;
        }
        if (isFare && result.effectiveDate) {
            APP.project.effectiveDate = result.effectiveDate;
        }
        projectToUI();
        generatePreview();
        const warnNote = (result.warnings || []).length
            ? " " + result.warnings.join(" ") : "";
        status(isFare
            ? `已自動載入收費表${fareNote}，生效日期 ${APP.project.effectiveDate || "—"}，請檢查後再修訂。${warnNote}`
            : `已自動載入時間表，請檢查後再修訂。${warnNote}`,
            warnNote ? "error" : "success");
    } catch (err) {
        status(`載入失敗：${err.message}`, "error");
    } finally {
        btns.forEach(b => b.disabled = false);
    }
}

function govStatus(message, type, part) {
    const el = $(part === "fare" ? "govFareStatus" : "govDataStatus");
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
            resetRouteSession();
            APP.project = sanitizeProjectData(route,
                { requireRouteNo: true }) || defaultProject();
            projectToUI();
            generatePreview();
            updateStatus(`已由資料庫載入路線 ${route.routeNo}。`, "success");
            const controlPanel = document.querySelector(".control-panel");
            if (controlPanel) controlPanel.scrollTo({ top: 0, behavior: "smooth" });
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
    /* 摺疊外常用掣連狀態：狀態先移，掣後移，次序先掣後狀態 */
    ["hideCommaStreet", "hideTermini", "terminusSplit",
     "osmStatus", "osmBtn", "govDataStatus", "govTimetableBtn",
     "govFareStatus", "govFareBtn"].forEach(id => {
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

/* ---------- 4. 站點編輯手機版（預想圖；電腦版不變） ---------- */
const SE = { mode: "rows", filter: "all", expanded: null,
    selected: null, search: "", help: false, typeOpen: false };
const SE_TYPES = [["stop","車站"],["road","街道"],["tunnel","隧道"],
    ["highway","公路"],["bbi","轉車站"],["hospital","醫院"],
    ["hotel","酒店"],["mtr","港鐵"],["kcr","九廣鐵路"],
    ["section","分段界線"],["special","特殊框"]];
function seItems() {
    const p = APP.project;
    if (p.layout === "circular")
        return [...(p.outbound||[]).map((e,i)=>({key:"outbound",i,e})),
                ...(p.inbound||[]).map((e,i)=>({key:"inbound",i,e}))];
    const key = p.layout === "single" ? "outbound" : APP.editTarget;
    return (p[key]||[]).map((e,i)=>({key,i,e}));
}
function seSync(key) {
    APP.editTarget = key;
    const sel = $("editTarget"); if (sel) sel.value = key;
    $("entryList").value = serializeEntries(APP.project[key]);
}
function seCommit(key) { seSync(key); generatePreview(); }
function seInsert(type) {
    uiToProject();
    const items = seItems();
    let key = APP.project.layout === "single" ? "outbound" : APP.editTarget;
    let at = (APP.project[key]||[]).length;
    if (SE.selected) {
        const it = items.find(x => x.key===SE.selected.key && x.i===SE.selected.i);
        if (it) { key = it.key; at = it.i + 1; }
    }
    const entry = type === "section" ? {type:"section",tc:"",en:""}
        : {type: type==="special" ? "stop" : type,
           tc: type==="road" ? "新街道" : "新站", en:"", manual:true};
    if (type === "special") entry.special = true;
    APP.project[key].splice(at, 0, entry);
    SE.selected = {key, i:at}; SE.expanded = {key, i:at};
    SE.filter = "all"; SE.mode = "rows";
    seCommit(key);
}
function renderStopEditorMobile() {
    const box = $("stopEditorMobile");
    if (!box || !APP.project) return;
    if (window.innerWidth > 980) { box.replaceChildren(); return; }
    const p = APP.project, items = seItems();
    const roads = items.filter(x=>x.e.type==="road").length;
    const sections = items.filter(x=>x.e.type==="section").length;
    const missing = items.filter(x=>x.e.type==="stop" &&
        (!x.e.en || !(x.e.lat && x.e.long))).length;
    box.replaceChildren();
    const el = (tag, cls, text) => { const n=document.createElement(tag);
        if (cls) n.className=cls; if (text!=null) n.textContent=text; return n; };
    const btn = (text, fn, cls) => { const b=el("button",cls,text);
        b.type="button"; b.addEventListener("click",fn); return b; };
    /* 方向分段掣 */
    const tabs = el("div","se-tabs");
    if (p.layout === "circular") {
        const b = btn("循環線",()=>{},"active"); tabs.appendChild(b);
    } else if (p.layout === "single") {
        tabs.appendChild(btn("去程（右欄）",()=>{},"active"));
    } else {
        [["outbound","去程（右欄）"],["inbound","回程（左欄）"]].forEach(([k,label])=>{
            tabs.appendChild(btn(label,()=>{
                uiToProject(); SE.expanded=null; SE.selected=null; seSync(k);
                generatePreview();
            }, APP.editTarget===k ? "active" : ""));
        });
    }
    box.appendChild(tabs);
    /* 摘要＋模式 */
    const sum = el("div","se-summary");
    sum.appendChild(el("span","",`${items.length} 項 · 街道 ${roads} · 分段 ${sections}`));
    const mode = el("div","se-mode");
    [["rows","逐站"],["text","文字"]].forEach(([m,label])=>{
        mode.appendChild(btn(label,()=>{ SE.mode=m; renderStopEditorMobile(); },
            SE.mode===m ? "active" : ""));
    });
    sum.appendChild(mode); box.appendChild(sum);
    /* 搜尋加站（加入途經街道掣已放摺疊外，不重複） */
    const sr = el("div","se-searchrow");
    const search = el("input","se-field"); search.type="text";
    search.placeholder="搜尋全港站名加入…"; search.value=SE.search;
    const results = el("div","se-results");
    const mirrorResults = () => {
        const sig = [...$("stopResults").children]
            .map(n=>n.textContent).join("\u0001") ||
            $("stopResults").textContent.trim();
        if (results.dataset.sig === sig) return;
        results.dataset.sig = sig;
        results.replaceChildren();
        [...$("stopResults").children].forEach(orig=>{
            if (orig.tagName !== "BUTTON") {
                results.appendChild(el("div","se-status",orig.textContent)); return;
            }
            const c = btn(orig.textContent, ()=>{
                const before = (APP.project[APP.editTarget]||[]).length;
                orig.click();
                /* 原搜尋加到欄末尾；有所選項目就移去其後 */
                if (SE.selected && APP.project[APP.editTarget].length > before) {
                    const arr = APP.project[APP.editTarget];
                    const [added] = arr.splice(arr.length-1,1);
                    const at = SE.selected.key===APP.editTarget
                        ? SE.selected.i+1 : arr.length;
                    arr.splice(at,0,added);
                    SE.selected={key:APP.editTarget,i:at};
                    SE.expanded={key:APP.editTarget,i:at};
                    seCommit(APP.editTarget);
                }
            });
            c.addEventListener("click",()=>{ SE.search=""; }, true);
            results.appendChild(c);
        });
        if (!results.children.length && $("stopResults").textContent.trim())
            results.appendChild(el("div","se-status",$("stopResults").textContent.trim()));
    };
    search.addEventListener("input",()=>{
        SE.search = search.value;
        const legacy = $("stopSearch");
        legacy.value = search.value;
        clearTimeout(SE.searchTimer);
        SE.searchTimer = setTimeout(()=>{
            legacy.dispatchEvent(new Event("input",{bubbles:true}));
            setTimeout(mirrorResults, 80);
        }, 180);
    });
    sr.append(search);
    box.append(sr, results);
    if (SE.search) setTimeout(mirrorResults, 60);
    /* 插入類型 */
    const ins = el("div","se-insert");
    [["road","＋街道"],["section","＋分段"],["bbi","＋轉車站"],["mtr","＋港鐵"],
     ["tunnel","＋隧道"],["highway","＋公路"],["hospital","＋醫院"],
     ["hotel","＋酒店"],["kcr","＋九廣"],["special","＋特殊框"]]
     .forEach(([t,label])=>ins.appendChild(btn(label,()=>seInsert(t))));
    box.appendChild(ins);
    const note = el("div","se-note");
    note.appendChild(el("span","","插入位置：所選項目之後（未選＝欄末尾）"));
    note.appendChild(btn("?",()=>{ SE.help=!SE.help; renderStopEditorMobile(); }));
    box.appendChild(note);
    if (SE.help) box.appendChild(el("div","se-help",
        "每行一項：中文 | English，可加 | 緯度,經度。沒有符號＝車站；@街道；^隧道；#公路；&轉車站；+醫院；%酒店；=港鐵；~九廣鐵路；---分段界線；[[說明…]]框起特殊站。"));
    if (SE.mode === "text") {
        const keys = p.layout==="circular" ? ["outbound","inbound"]
            : [p.layout==="single" ? "outbound" : APP.editTarget];
        keys.forEach(k=>{
            if (keys.length>1) box.appendChild(el("div","se-hide-title",
                k==="outbound" ? "去程欄" : "回程欄"));
            const ta = el("textarea","se-text se-field");
            ta.value = serializeEntries(p[k]);
            ta.placeholder="搜尋路線後站點會自動載入至此，可自由增刪街道、隧道、分段界線";
            ta.addEventListener("input",()=>{
                APP.project[k] = parseEntries(ta.value, APP.project[k]);
                seSync(k); schedulePreview();
            });
            box.appendChild(ta);
        });
    } else {
        /* 篩選 */
        const fil = el("div","se-filters");
        [["all","全部"],["missing",`缺資料 ${missing}`],
         ["road","街道"],["section","分段"]].forEach(([f,label])=>{
            fil.appendChild(btn(label,()=>{ SE.filter=f; renderStopEditorMobile(); },
                SE.filter===f ? "active" : ""));
        });
        box.appendChild(fil);
        const list = el("div","se-list");
        let stopNo = 0;
        const shown = items.filter(x=>{
            if (x.e.type==="stop") x.no = ++stopNo;
            if (SE.filter==="missing") return x.e.type==="stop" &&
                (!x.e.en || !(x.e.lat && x.e.long));
            if (SE.filter==="road") return x.e.type==="road";
            if (SE.filter==="section") return x.e.type==="section";
            return true;
        });
        if (!shown.length) list.appendChild(el("div","se-row","沒有項目"));
        shown.forEach(x=>{
            const e = x.e;
            const isSel = SE.selected && SE.selected.key===x.key && SE.selected.i===x.i;
            const row = el("div","se-row"+(isSel?" selected":"")+(e.manual?" manual":""));
            const badge = e.type==="section" ? "---"
                : e.type==="road" ? "@" : (x.no || "·");
            row.appendChild(el("span","se-badge "+e.type,String(badge)));
            const names = el("div","se-names");
            names.appendChild(el("div","tc",
                e.type==="section" ? "分段界線" : (e.tc||"（未填）")));
            if (e.en) names.appendChild(el("div","en",e.en));
            if (e.type==="stop" && (!e.en || !(e.lat && e.long)))
                names.appendChild(el("div","se-miss",
                    [!e.en&&"缺英文",!(e.lat&&e.long)&&"缺座標"].filter(Boolean).join("、")));
            row.append(names, el("span","","›"));
            row.addEventListener("click",()=>{
                const open = SE.expanded && SE.expanded.key===x.key && SE.expanded.i===x.i;
                SE.selected={key:x.key,i:x.i};
                SE.expanded = open ? null : {key:x.key,i:x.i};
                SE.typeOpen=false; renderStopEditorMobile();
            });
            list.appendChild(row);
            if (SE.expanded && SE.expanded.key===x.key && SE.expanded.i===x.i) {
                const ed = el("div","se-edit");
                const field = (label, value, fn) => {
                    ed.appendChild(el("label","",label));
                    const inp = el("input","se-field"); inp.type="text"; inp.value=value||"";
                    inp.addEventListener("change",()=>{ fn(inp.value.trim()); seCommit(x.key); });
                    ed.appendChild(inp);
                };
                if (e.type !== "section") {
                    field("中文", e.tc, v=>{ APP.project[x.key][x.i].tc=v; });
                    field("English", e.en, v=>{ APP.project[x.key][x.i].en=v; });
                    field("座標", (e.lat&&e.long)?`${e.lat},${e.long}`:"", v=>{
                        const m=v.match(/^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/);
                        const c=m?normalizeLatLong(m[1],m[2]):{lat:null,long:null};
                        APP.project[x.key][x.i].lat=c.lat;
                        APP.project[x.key][x.i].long=c.long;
                    });
                }
                const btns = el("div","se-btns");
                const move = d => () => {
                    const arr=APP.project[x.key], j=x.i+d;
                    if (j<0||j>=arr.length) return;
                    [arr[x.i],arr[j]]=[arr[j],arr[x.i]];
                    SE.selected={key:x.key,i:j}; SE.expanded={key:x.key,i:j};
                    seCommit(x.key);
                };
                btns.append(btn("↑ 上移",move(-1)), btn("↓ 下移",move(1)),
                    btn("改類型",()=>{ SE.typeOpen=!SE.typeOpen; renderStopEditorMobile(); }),
                    btn("刪除",()=>{
                        APP.project[x.key].splice(x.i,1);
                        SE.expanded=null; SE.selected=null; seCommit(x.key);
                    },"se-del"));
                ed.appendChild(btns);
                if (SE.typeOpen) {
                    const types = el("div","se-types");
                    SE_TYPES.forEach(([t,label])=>{
                        const cur = t==="special" ? !!e.special : e.type===t;
                        types.appendChild(btn(label,()=>{
                            const en2=APP.project[x.key][x.i];
                            if (t==="special") { en2.type="stop"; en2.special=true; }
                            else { en2.type=t; if (t!=="stop") delete en2.special; }
                            SE.typeOpen=false; seCommit(x.key);
                        }, cur?"active":""));
                    });
                    ed.appendChild(types);
                }
                ed.appendChild(btn("完成",()=>{ SE.expanded=null; renderStopEditorMobile(); }));
                list.appendChild(ed);
            }
        });
        box.appendChild(list);
    }
    /* 路線圖顯示開關 */
    const hideTitle = el("div","se-hide-title hide-title-row");
    hideTitle.appendChild(el("span","","路線圖顯示"));
    const hideInfoBtn = btn("",()=>{},"hide-info-btn");
    hideInfoBtn.type = "button";
    hideInfoBtn.setAttribute("aria-label","路線圖顯示開關說明");
    hideInfoBtn.setAttribute("aria-expanded","false");
    hideInfoBtn.setAttribute("aria-controls","hideInfoPanel");
    hideInfoBtn.title = "開關說明";
    hideInfoBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16.5"/><circle cx="12" cy="7.8" r="0.6" fill="currentColor"/></svg>';
    hideTitle.appendChild(hideInfoBtn);
    box.appendChild(hideTitle);
    const hides = el("div","se-hides");
    [["hideTermini","隱藏首尾總站"],["hideCommaStreet","逗號後街道"],
     ["hideBbiPrefix","轉車站前綴"],["hideParenSupplement","括號補充"],
     ["hideNearbyLandmark","附近地標"]].forEach(([id,label])=>{
        const cb = $(id), on = cb && cb.checked;
        const b = btn("",()=>{
            cb.checked=!cb.checked;
            cb.dispatchEvent(new Event("input",{bubbles:true}));
            renderStopEditorMobile();
        }, on?"on":"");
        const dot=el("span","dot"); b.append(dot, document.createTextNode(label));
        hides.appendChild(b);
    });
    box.appendChild(hides);
    const st = $("osmStatus");
    if (st && st.textContent.trim())
        box.appendChild(el("div","se-status",st.textContent.trim()));
}
window.addEventListener("resize", () => {
    if (window.innerWidth <= 980) renderStopEditorMobile();
});

/* ---------- 2. 路線設定手機版（預想圖；電腦版不變） ---------- */
const RS = { colorIndex: null };
/* 頂底互換：唔只換總站名，去／回程站序、時間表左右欄、
   收費方向、班次識別同實時到站方向全部按新去回程重新生成，
   令路線圖、時間表、收費表、報站同動態屏一致。循環線頂為
   起點、底為循環點，唔對稱，不提供互換。 */
function swapTopBottomDirections() {
    uiToProject();
    const p = APP.project;
    if (p.layout === "circular") return;
    const oldTop = { ...p.terminusTop }, oldBottom = { ...p.terminusBottom };
    const pairs = [[oldTop.tc, oldBottom.tc], [oldTop.en, oldBottom.en],
        [(oldTop.en || "").toUpperCase(), (oldBottom.en || "").toUpperCase()]]
        .filter(([a, b]) => a && b && a !== b);
    const swapNames = text => {
        if (!text) return text;
        let out = String(text);
        pairs.forEach(([a, b], i) => {
            out = out.split(a).join("\uE000" + i + "A\uE001");
            out = out.split(b).join("\uE000" + i + "B\uE001");
        });
        pairs.forEach(([a, b], i) => {
            out = out.split("\uE000" + i + "A\uE001").join(b);
            out = out.split("\uE000" + i + "B\uE001").join(a);
        });
        return out;
    };
    /* 時間表：左右欄（頂開／底開）對調；班次本身物理方向不變，
       文字內總站名不對調，欄首總站由新頂／底自動生成 */
    p.timetableText = (p.timetableText || "").split("\n").map(line => {
        const at = line.indexOf(" || ");
        return at >= 0
            ? line.slice(at + 4) + " || " + line.slice(0, at) : line;
    }).join("\n");
    /* 收費表：原回程行（往頂）變新去程行排先，原去程行（往底）
       變新回程行排後，全程／其他行保持在前；每行物理方向及
       目的地名不變，只係去／回程分類改變 */
    const fareLines = (p.fareText || "").split("\n").filter(l => l.trim());
    const destOf = line => {
        if ((oldTop.tc && line.includes(oldTop.tc)) ||
            (oldTop.en && line.includes(oldTop.en))) return "top";
        if ((oldBottom.tc && line.includes(oldBottom.tc)) ||
            (oldBottom.en && line.includes(oldBottom.en))) return "bottom";
        return "";
    };
    p.fareText = [...fareLines.filter(l => !destOf(l)),
        ...fareLines.filter(l => destOf(l) === "top"),
        ...fareLines.filter(l => destOf(l) === "bottom")]
        .join("\n");
    const swapCustom = obj => {
        if (!obj || typeof obj !== "object") return;
        Object.keys(obj).forEach(k => {
            if (typeof obj[k] === "string") obj[k] = swapNames(obj[k]);
            else swapCustom(obj[k]);
        });
    };
    swapCustom(p.announceCustom);
    if (p.layout === "single") {
        /* 單向只有一邊站序：逆序即新方向站序 */
        p.outbound = [...(p.outbound || [])].reverse();
        if (p.directionTermini && p.directionTermini.outbound)
            p.directionTermini.outbound = {
                origin: p.directionTermini.outbound.dest,
                dest: p.directionTermini.outbound.origin };
    } else {
        [p.outbound, p.inbound] = [p.inbound || [], p.outbound || []];
        if (p.directionTermini)
            [p.directionTermini.outbound, p.directionTermini.inbound] =
                [p.directionTermini.inbound, p.directionTermini.outbound];
        [["variantId", "variantIdInbound"],
         ["serviceType", "serviceTypeInbound"],
         ["outboundVariantId", "inboundVariantId"],
         ["outboundServiceType", "inboundServiceType"]].forEach(([a, b]) => {
            [p[a], p[b]] = [p[b] || "", p[a] || ""];
        });
        if (p.layout === "special") {
            [p.terminusTopLeft, p.terminusBottomLeft] =
                [p.terminusBottomLeft, p.terminusTopLeft];
            [p.specialLabelTop, p.specialLabelBottom] =
                [p.specialLabelBottom, p.specialLabelTop];
        }
        APP.editTarget = APP.editTarget === "inbound" ? "outbound" : "inbound";
        const et = $("editTarget"); if (et) et.value = APP.editTarget;
    }
    p.terminusTop = oldBottom;
    p.terminusBottom = oldTop;
    /* 公司 API 方向定義不變：標記已互換，ETA 按原方向查詢 */
    p.directionsSwapped = !p.directionsSwapped;
    projectToUI();
    generatePreview();
    if (APP.refreshEtaIfOn) APP.refreshEtaIfOn();
    updateStatus("已頂底互換：去／回程站序、時間表、收費表及報站資料已按新方向重新生成。", "success");
}

function renderRouteSettingsMobile() {
    const box = $("routeSettingsMobile");
    if (!box || !APP.project) return;
    if (window.innerWidth > 980) { box.replaceChildren(); return; }
    const p = APP.project;
    const mode = $("layoutMode").value || p.layout || "dual";
    box.replaceChildren();
    const el = (tag, cls, text) => { const n = document.createElement(tag);
        if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const btn = (text, fn, cls) => { const b = el("button", cls, text);
        b.type = "button"; b.addEventListener("click", fn); return b; };
    const fire = (id, type) => $(id).dispatchEvent(
        new Event(type || "input", { bubbles: true }));
    const mirror = (id, placeholder) => {
        const inp = el("input", "rs-field"); inp.type = "text";
        inp.placeholder = placeholder || ""; inp.value = $(id).value;
        inp.addEventListener("input", () => { $(id).value = inp.value; fire(id); });
        return inp;
    };
    const label = text => box.appendChild(el("div", "rs-label", text));

    /* 路線模式分段掣 */
    label("路線模式");
    const modes = el("div", "rs-modes");
    [["dual", "雙向"], ["single", "單向"], ["circular", "循環線"],
     ["special", "早晚特別"]].forEach(([value, text]) => {
        modes.appendChild(btn(text, () => {
            if ($("layoutMode").value === value) return;
            $("layoutMode").value = value;
            fire("layoutMode", "change");
            renderRouteSettingsMobile();
        }, mode === value ? "active" : ""));
    });
    box.appendChild(modes);

    /* 循環點：只在循環線出現一行 */
    if (mode === "circular") {
        const sel = el("select", "rs-field");
        [...$("loopPoint").options].forEach(opt => {
            const o = el("option", "", "循環點：" + opt.textContent);
            o.value = opt.value; o.selected = opt.selected;
            sel.appendChild(o);
        });
        sel.value = $("loopPoint").value;
        sel.addEventListener("change", () => {
            $("loopPoint").value = sel.value;
            fire("loopPoint", "change");
            renderRouteSettingsMobile();
        });
        box.appendChild(sel);
    }

    /* 總站兩行，中英並排 */
    label("總站");
    [["頂", "terminusTopTC", "terminusTopEN"],
     ["底", "terminusBottomTC", "terminusBottomEN"]].forEach(([tag, tc, en]) => {
        const row = el("div", "rs-term-row");
        row.append(el("span", "rs-term-tag", tag),
            mirror(tc, "中文"), mirror(en, "English"));
        box.appendChild(row);
    });

    /* 早晚特別：左欄總站＋標籤壓成三行 */
    if (mode === "special") {
        label("左欄總站及特別班標籤");
        [["terminusTopLeftTC", "左頂中文", "terminusTopLeftEN", "Left Top EN"],
         ["terminusBottomLeftTC", "左底中文", "terminusBottomLeftEN", "Left Bottom EN"],
         ["specialLabelTop", "早上特別班", "specialLabelBottom", "下午特別班"]]
        .forEach(([a, pa, b, pb]) => {
            const row = el("div", "rs-pair-row");
            row.append(mirror(a, pa), mirror(b, pb));
            box.appendChild(row);
        });
    }
    /* 單向：左側大字牌兩行 */
    if (mode === "single") {
        label("左側大字牌（可留空）");
        const ta = el("textarea", "rs-field rs-leftsign");
        ta.rows = 2; ta.value = $("leftSign").value;
        ta.placeholder = "特別班次往目的地\nExpress Service to Destination";
        ta.addEventListener("input", () => {
            $("leftSign").value = ta.value; fire("leftSign");
        });
        box.appendChild(ta);
    }

    /* 中英分左右開關＋頂底互換 */
    const opts = el("div", "rs-opts");
    const splitOn = $("terminusSplit").checked;
    const splitBtn = btn("", () => {
        $("terminusSplit").checked = !$("terminusSplit").checked;
        fire("terminusSplit");
        renderRouteSettingsMobile();
    }, "rs-toggle" + (splitOn ? " on" : ""));
    splitBtn.append(el("span", "dot"),
        document.createTextNode("總站中英分左右兩行"));
    if (mode !== "circular") {
        const swapBtn = btn("↑↓", swapTopBottomDirections, "rs-swap");
        swapBtn.title = "頂底互換";
        swapBtn.setAttribute("aria-label", "頂底互換");
        opts.appendChild(swapBtn);
    }
    box.appendChild(opts);

    /* 路線牌底色色片掣 */
    label("路線牌底色");
    const sign = $("signColor").value;
    const chips = el("div", "rs-chips");
    [["auto", "自動", null], ["black", "黑", "#000"], ["red", "紅", "#c0272d"],
     ["green", "綠", "#0a7a42"], ["premium", "香檳金", "#b9975b"],
     ["lwbE", "龍運E橙", "#f26522"], ["lwbS", "龍運S橙", "#f26522"],
     ["lwbA", "龍運A深藍", "#003087"], ["lwbR", "龍運R淺藍", "#0096d6"],
     ["lwbNA", "龍運NA黑黃", "#111111"], ["lwbX", "龍運X紫", "#6d1f8c"],
     ["custom", "自訂", null]].forEach(([value, text, dot]) => {
        const b = btn("", () => {
            $("signColor").value = value;
            fire("signColor");
            renderRouteSettingsMobile();
        }, sign === value ? "active" : "");
        if (dot) { const d = el("span", "rs-dot");
            d.style.background = dot; b.appendChild(d); }
        b.appendChild(document.createTextNode(text));
        chips.appendChild(b);
    });
    box.appendChild(chips);
    const cmykRow = (name, colorId, ids, onColor) => {
        const row = el("div", "rs-color-edit");
        row.appendChild(el("span", "rs-color-name", name));
        const color = el("input", "rs-field"); color.type = "color";
        color.value = sanitizeHexColor($(colorId).value, "#000000");
        color.addEventListener("input", () => onColor(color.value, row));
        row.appendChild(color);
        ids.forEach((id, i) => {
            row.appendChild(el("span", "rs-cmyk-label", "CMYK"[i]));
            const inp = el("input", "rs-field rs-cmyk");
            inp.type = "number"; inp.min = "0"; inp.max = "100";
            inp.value = $(id).value;
            inp.addEventListener("input", () => {
                $(id).value = inp.value; fire(id);
                color.value = sanitizeHexColor($(colorId).value, "#000000");
            });
            row.appendChild(inp);
        });
        return row;
    };
    if (sign === "custom") {
        box.appendChild(cmykRow("自訂底色", "signCustomColor",
            ["signC", "signM", "signY", "signK"], (hex, row) => {
                $("signCustomColor").value = hex; fire("signCustomColor");
                const c = hexToCmyk(hex);
                row.querySelectorAll(".rs-cmyk").forEach((inp, i) => {
                    inp.value = c["cmyk"[i]];
                });
            }));
    }

    /* 分段顏色色點列：點邊隻先出該色編輯行 */
    label("分段顏色");
    const colors = (Array.isArray(p.sectionColors) && p.sectionColors.length
        ? p.sectionColors : SECTION_COLORS).slice(0, 32);
    const dots = el("div", "rs-dots");
    const dotBtns = [];
    colors.forEach((hex, i) => {
        const b = btn("", () => {
            RS.colorIndex = RS.colorIndex === i ? null : i;
            renderRouteSettingsMobile();
        }, "rs-swatch" + (RS.colorIndex === i ? " active" : ""));
        b.style.background = sanitizeHexColor(hex,
            SECTION_COLORS[i % SECTION_COLORS.length]);
        b.title = `第${i + 1}段 ${SECTION_COLOR_NAMES[i] || ""}`;
        b.setAttribute("aria-label", b.title);
        dotBtns.push(b); dots.appendChild(b);
    });
    box.appendChild(dots);
    const colorActions = el("div", "rs-color-actions");
    colorActions.appendChild(btn("還原官方色", () => {
        $("resetSectionColors").click();
        renderRouteSettingsMobile();
    }));
    const specialBtn = btn("", () => {
        RS.colorIndex = RS.colorIndex === -1 ? null : -1;
        renderRouteSettingsMobile();
    }, "rs-special" + (RS.colorIndex === -1 ? " active" : ""));
    const sd = el("span", "rs-dot");
    sd.style.background = sanitizeHexColor(p.specialColor, "#d9d9d9");
    specialBtn.append(sd, document.createTextNode("特殊站框"));
    colorActions.appendChild(specialBtn);
    box.appendChild(colorActions);

    if (RS.colorIndex != null && RS.colorIndex >= 0 &&
        RS.colorIndex < colors.length) {
        const i = RS.colorIndex;
        const row = el("div", "rs-color-edit");
        row.appendChild(el("span", "rs-color-name",
            `第${i + 1}段 ${SECTION_COLOR_NAMES[i] || ""}`));
        const color = el("input", "rs-field"); color.type = "color";
        color.value = sanitizeHexColor(colors[i], "#c6e2a4");
        const cmykInputs = [];
        color.addEventListener("input", () => {
            APP.project.sectionColors[i] = color.value;
            if (dotBtns[i]) dotBtns[i].style.background = color.value;
            const c = hexToCmyk(color.value);
            cmykInputs.forEach((inp, j) => { inp.value = c["cmyk"[j]]; });
            buildSectionColorUI(); schedulePreview();
        });
        row.appendChild(color);
        const cmyk = hexToCmyk(color.value);
        ["c", "m", "y", "k"].forEach(ch => {
            row.appendChild(el("span", "rs-cmyk-label", ch.toUpperCase()));
            const inp = el("input", "rs-field rs-cmyk");
            inp.type = "number"; inp.min = "0"; inp.max = "100";
            inp.value = cmyk[ch];
            inp.addEventListener("input", () => {
                const vals = cmykInputs.map(x => x.value);
                const hex = cmykToHex(vals[0], vals[1], vals[2], vals[3]);
                APP.project.sectionColors[i] = hex;
                color.value = hex;
                if (dotBtns[i]) dotBtns[i].style.background = hex;
                buildSectionColorUI(); schedulePreview();
            });
            cmykInputs.push(inp); row.appendChild(inp);
        });
        box.appendChild(row);
    } else if (RS.colorIndex === -1) {
        box.appendChild(cmykRow("特殊站框底色", "specialColor",
            ["specialC", "specialM", "specialY", "specialK"], (hex, row) => {
                $("specialColor").value = hex; fire("specialColor");
                sd.style.background = hex;
                const c = hexToCmyk(hex);
                row.querySelectorAll(".rs-cmyk").forEach((inp, i) => {
                    inp.value = c["cmyk"[i]];
                });
            }));
    }
}
window.addEventListener("resize", () => {
    if (window.innerWidth <= 980) renderRouteSettingsMobile();
});

/* 「路線圖顯示」大 i 提示（Lo 2027-01-01）：電腦 hover／鍵盤
   focus 即顯示，手機點按開關；點按可釘住面板慢慢睇，
   再點 i、點面板外或按 Esc 關閉。面板內容喺 routemap.html。 */
(function setupHideInfo() {
    const panel = document.getElementById("hideInfoPanel");
    if (!panel) return;
    let hover = false, pinned = false, hideTimer = null;
    const sync = () => {
        const open = hover || pinned;
        panel.hidden = !open;
        document.querySelectorAll(".hide-info-btn").forEach(b =>
            b.setAttribute("aria-expanded", open ? "true" : "false"));
    };
    const inZone = t => t && t.closest &&
        (t.closest(".hide-info-btn") || t.closest("#hideInfoPanel"));
    document.addEventListener("mouseover", e => {
        if (!inZone(e.target)) return;
        clearTimeout(hideTimer); hover = true; sync();
    });
    document.addEventListener("mouseout", e => {
        if (!inZone(e.target) || inZone(e.relatedTarget)) return;
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => { hover = false; sync(); }, 250);
    });
    document.addEventListener("focusin", e => {
        if (e.target.closest && e.target.closest(".hide-info-btn")) {
            hover = true; sync();
        }
    });
    document.addEventListener("focusout", e => {
        if (e.target.closest && e.target.closest(".hide-info-btn") &&
            !inZone(e.relatedTarget)) { hover = false; sync(); }
    });
    document.addEventListener("click", e => {
        if (e.target.closest && e.target.closest(".hide-info-btn")) {
            pinned = !pinned; sync();
        } else if (e.target.closest &&
                   e.target.closest(".hide-info-close")) {
            pinned = false; hover = false; sync();
        } else if (pinned && !inZone(e.target)) {
            pinned = false; sync();
        }
    });
    document.addEventListener("keydown", e => {
        if (e.key === "Escape" && (pinned || hover)) {
            pinned = false; hover = false; sync();
        }
    });
})();
