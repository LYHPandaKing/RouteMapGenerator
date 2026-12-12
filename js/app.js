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

window.addEventListener("DOMContentLoaded", () => {
    APP.canvas = $("routeCanvas");
    APP.canvas.width = PAGE.width;
    APP.canvas.height = PAGE.height;
    APP.ctx = APP.canvas.getContext("2d");
    bindEvents();
    buildSectionColorUI();
    loadDefaultLogo();
    renderDatabaseList();
    generatePreview();
});

let previewTimer = null;
function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(generatePreview, 200);
}

function generatePreview() {
    if (!APP.ctx) return;
    if (!APP.loading) uiToProject();
    drawRouteMap(APP.ctx, APP.project);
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
    p.fareText = $("fareText").value;
    p.interchangeText = $("interchangeText").value;
    p.fareNoteText = $("fareNoteText").value;
    p.effectiveDate = $("effectiveDate").value;
}

function projectToUI() {
    const p = APP.project;
    $("routeInput").value = p.routeNo || "";
    $("companySelect").value = p.company || "KMB";
    $("layoutMode").value = p.layout;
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
    $("companyPreset").value = p.companyPreset || "kmb";
    $("hotlineTc").value = p.hotlineTc != null ? p.hotlineTc : "乘客諮詢熱線";
    $("hotlineEn").value = p.hotlineEn != null ? p.hotlineEn : "Passenger Enquiry Hotline";
    $("hotlineNumber").value = p.hotlineNumber != null ? p.hotlineNumber : "2745 4466";
    $("websiteText").value = p.websiteText != null ? p.websiteText : "www.kmb.hk";
    $("entryList").value = serializeEntries(p[APP.editTarget]);
    $("timetableText").value = p.timetableText || "";
    $("fareMode").value = p.fareMode || "single";
    $("fareText").value = p.fareText || "";
    $("interchangeText").value = p.interchangeText || "";
    $("fareNoteText").value = p.fareNoteText || "";
    $("effectiveDate").value = p.effectiveDate || "";
    if (!p.sectionColors || !p.sectionColors.length) {
        p.sectionColors = SECTION_COLORS.slice();
    }
    if (!p.specialColor) p.specialColor = "#d9d9d9";
    buildSectionColorUI();
    syncSpecialColorUI();
}

/* ---------- 分段顏色（官方常用色＋自訂 CMYK） ---------- */

function buildSectionColorUI() {
    const box = $("sectionColors");
    if (!box) return;
    const colors = APP.project.sectionColors && APP.project.sectionColors.length
        ? APP.project.sectionColors : SECTION_COLORS;
    box.innerHTML = "";
    colors.forEach((hex, i) => {
        const cmyk = hexToCmyk(hex);
        const row = document.createElement("div");
        row.className = "color-row";
        row.innerHTML =
            `<span class="color-name">第${i + 1}段 ${SECTION_COLOR_NAMES[i] || ""}</span>` +
            `<input type="color" value="${hex}" aria-label="第${i + 1}段顏色">` +
            ["c", "m", "y", "k"].map(ch =>
                `<span class="cmyk-label">${ch.toUpperCase()}</span>` +
                `<input class="cmyk" type="number" min="0" max="100" value="${cmyk[ch]}" data-ch="${ch}">`
            ).join("");
        const colorInput = row.querySelector('input[type="color"]');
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
    const hex = APP.project.signCustomColor || "#000000";
    $("signCustomColor").value = hex;
    const cmyk = hexToCmyk(hex);
    $("signC").value = cmyk.c;
    $("signM").value = cmyk.m;
    $("signY").value = cmyk.y;
    $("signK").value = cmyk.k;
}

function syncSpecialColorUI() {
    const hex = APP.project.specialColor || "#d9d9d9";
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
    hwImg.src = "assets/highway-sign.png";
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
        themeBtn.textContent =
            document.documentElement.dataset.theme === "dark" ? "☀️ 日間" : "🌙 夜間";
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
    $("routeInput").addEventListener("keydown", e => {
        if (e.key === "Enter") searchRoute();
    });
    $("outboundSelect").addEventListener("change", async () => {
        syncInboundSelection();
        await loadOutbound();
        if (APP.project.layout === "dual") await loadInbound();
        projectToUI();
        generatePreview();
    });
    $("returnSelect").addEventListener("change", () => loadInbound());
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
        if (APP.project.layout === "circular" &&
            !APP.project.inbound.length && APP.project.outbound.length > 2) {
            enableCircular();
            return;
        }
        generatePreview();
    });
    $("enableCircular").addEventListener("click", () => {
        uiToProject();
        enableCircular();
    });
    $("enableSpecial").addEventListener("click", () => {
        uiToProject();
        APP.project.layout = "special";
        /* 左欄總站預填回程起訖，之後可改 */
        if (!APP.project.terminusTopLeft.tc)
            APP.project.terminusTopLeft = { ...APP.project.terminusTop };
        if (!APP.project.terminusBottomLeft.tc)
            APP.project.terminusBottomLeft = { ...APP.project.terminusBottom };
        projectToUI();
        generatePreview();
        updateStatus("已開啟早晚特別班模式：右欄去程、左欄回程，請填左欄總站同標籤。");
    });
    ["signColor", "terminusTopTC", "terminusTopEN", "terminusBottomTC",
     "terminusBottomEN", "terminusTopLeftTC", "terminusTopLeftEN",
     "terminusBottomLeftTC", "terminusBottomLeftEN", "specialLabelTop",
     "specialLabelBottom", "leftSign", "welcomeTc", "welcomeEn",
     "hotlineTc", "hotlineEn", "hotlineNumber", "websiteText", "entryList", "timetableText",
     "fareMode", "fareText", "interchangeText", "fareNoteText", "effectiveDate"]
        .forEach(id => $(id).addEventListener("input", schedulePreview));

    $("editTarget").addEventListener("change", e => {
        uiToProject();
        APP.editTarget = e.target.value;
        $("entryList").value = serializeEntries(APP.project[APP.editTarget]);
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
        nlb: { welcomeTc: "歡迎乘搭新大嶼山巴士", welcomeEn: "Welcome aboard",
            hotlineNumber: "2984 9848", websiteText: "www.nlb.com.hk",
            logo: "assets/nlb-logo.png" }
    };
    $("companyPreset").addEventListener("change", e => {
        const p = APP.project;
        const preset = COMPANY_PRESETS[e.target.value];
        if (!preset) {
            p.welcomeTc = ""; p.welcomeEn = "";
            p.hotlineTc = ""; p.hotlineEn = "";
            p.hotlineNumber = ""; p.websiteText = "";
            p.logoBlank = true;
        } else {
            p.welcomeTc = preset.welcomeTc; p.welcomeEn = preset.welcomeEn;
            p.hotlineTc = "乘客諮詢熱線";
            p.hotlineEn = "Passenger Enquiry Hotline";
            p.hotlineNumber = preset.hotlineNumber;
            p.websiteText = preset.websiteText;
            p.logoBlank = false;
            const img = new Image();
            img.onload = () => { setLogoImage(img); generatePreview(); };
            img.src = preset.logo;
        }
        p.companyPreset = e.target.value;
        projectToUI();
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
        img.src = URL.createObjectURL(file);
    });
    $("resetLogo").addEventListener("click", () => {
        APP.project.logoBlank = false;
        $("logoUpload").value = "";
        loadDefaultLogo();
    });

    $("osmBtn").addEventListener("click", addOsmStreets);
    $("govDataBtn").addEventListener("click", loadGovData);
    $("downloadPngBtn").addEventListener("click", () => {
        uiToProject();
        drawRouteMap(APP.ctx, APP.project);
        downloadPNG(APP.canvas, APP.project.routeNo);
    });
    $("downloadPdfBtn").addEventListener("click", () => {
        uiToProject();
        drawRouteMap(APP.ctx, APP.project);
        downloadPDF(APP.canvas, APP.project.routeNo);
    });

    $("dbAddBtn").addEventListener("click", () => {
        uiToProject();
        if (!APP.project.routeNo) {
            dbStatus("請先輸入路線號碼。", "error");
            return;
        }
        const result = RouteDatabase.upsert(APP.project);
        renderDatabaseList();
        dbStatus(result === "added"
            ? `已加入路線 ${APP.project.routeNo} 到資料庫。`
            : `已更新資料庫內的路線 ${APP.project.routeNo}。`, "success");
    });
    $("dbExportBtn").addEventListener("click", () => {
        uiToProject();
        if (APP.project.routeNo && APP.project.outbound.length) {
            RouteDatabase.upsert(APP.project);
            renderDatabaseList();
        }
        if (!RouteDatabase.list().length) {
            dbStatus("資料庫是空的，請先加入至少一條路線。", "error");
            return;
        }
        RouteDatabase.exportFile();
        dbStatus(`已 export 資料庫檔案（共 ${RouteDatabase.list().length} 條路線）。`, "success");
    });
    $("imgImportBtn").addEventListener("click", () => $("imgImportFile").click());
    $("imgImportFile").addEventListener("change", async e => {
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        const status = $("imgImportStatus");
        status.textContent = "分析截圖中（首次要下載 OCR 語言包）…";
        try {
            const r = await ImageImport.analyze(file, pct => {
                status.textContent = `OCR 識別中… ${pct}%`;
            });
            const p = APP.project;
            if (r.routeNo) p.routeNo = r.routeNo;
            if (r.terminusTop) p.terminusTop = r.terminusTop;
            if (r.terminusBottom) p.terminusBottom = r.terminusBottom;
            if (r.outbound.length) p.outbound = r.outbound;
            if (r.inbound.length) p.inbound = r.inbound;
            p.layout = r.inbound.length ? "dual" : "single";
            if (r.timetableText) p.timetableText = r.timetableText;
            if (r.fareText) p.fareText = r.fareText;
            projectToUI();
            generatePreview();
            /* 認到路線號碼就用開放數據重構，準確過逐字 OCR；
               搵唔到（已取消路線）先保留 OCR 草稿 */
            if (r.routeNo) {
                $("routeInput").value = r.routeNo;
                status.textContent = `認到路線 ${r.routeNo}，用開放數據重構中…`;
                await searchRoute();
                if (APP.project.routeNo === r.routeNo &&
                    APP.project.outbound.length > r.outbound.length) {
                    await loadGovData();
                    status.textContent =
                        `已按截圖路線 ${r.routeNo} 用開放數據重構站點、時間表同收費表。` +
                        "街道可再撳 OSM 加入；核對後加入資料庫 export JSON。";
                    return;
                }
                /* 開放數據搵唔到：還原 OCR 草稿 */
                Object.assign(APP.project, {
                    routeNo: r.routeNo,
                    outbound: r.outbound, inbound: r.inbound,
                    layout: r.inbound.length ? "dual" : "single"
                });
                if (r.terminusTop) APP.project.terminusTop = r.terminusTop;
                if (r.terminusBottom) APP.project.terminusBottom = r.terminusBottom;
                projectToUI();
                generatePreview();
            }
            status.textContent =
                `OCR 草稿重構：路線 ${r.routeNo || "（未認到）"}、去程 ${r.outbound.length} 項、` +
                `回程 ${r.inbound.length} 項。請逐項核對修正，再加入資料庫 export JSON。`;
        } catch (err) {
            status.textContent = "分析失敗：" + err.message;
        }
    });
    $("dbImportBtn").addEventListener("click", () => $("dbImportFile").click());
    $("dbImportFile").addEventListener("change", async e => {
        const file = e.target.files[0];
        e.target.value = "";
        if (!file) return;
        try {
            const result = await RouteDatabase.importFile(file);
            renderDatabaseList();
            dbStatus(`Import 完成：新增 ${result.added} 條、更新 ${result.updated} 條，資料庫現有 ${result.total} 條路線。`, "success");
        } catch (err) {
            dbStatus(err.message, "error");
        }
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

        $("outboundSelect").innerHTML = outbound.map((v, i) =>
            `<option value="${i}">${variantLabel(v)}</option>`).join("");
        $("returnSelect").innerHTML =
            inbound.map((v, i) => `<option value="${i}">${variantLabel(v)}</option>`).join("") +
            `<option value="-1">不使用（單向）</option>`;

        APP.project = defaultProject();
        APP.project.routeNo = routeNo;
        APP.project.company = company;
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

        APP.loading = true;
        await loadOutbound();
        if (APP.project.layout === "dual") await loadInbound();
        APP.loading = false;
        projectToUI();
        generatePreview();
        const outCount = APP.project.outbound.filter(e => e.type !== "section").length;
        const inCount = APP.project.inbound.filter(e => e.type !== "section").length;
        updateStatus(`已載入路線 ${routeNo}：去程 ${outCount} 項` +
            (inCount ? `、回程 ${inCount} 項` : "") +
            `，模式：${{ dual: "雙向", single: "單向", circular: "循環線" }[APP.project.layout]}。`, "success");
    } catch (err) {
        updateStatus(`載入失敗：${err.message}`, "error");
    } finally {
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
    const entries = APP.project.outbound.filter(e => e.type !== "section");
    if (entries.length < 3) {
        updateStatus("請先搜尋並載入路線，先可以開啟循環線。", "error");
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
    updateStatus("已手動開啟循環線：底部總站跟頂部相同，請喺「循環點」揀啱分欄位置。", "success");
}

function populateLoopPoints(selectedIndex) {
    if (!APP.circularStops) return;
    $("loopPoint").innerHTML = APP.circularStops.map((s, i) =>
        `<option value="${i}"${i === selectedIndex ? " selected" : ""}>${s.tc}</option>`).join("");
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
                    if (["stop", "bbi", "hospital", "hotel", "mtr"].includes(entry.type)) {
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

function renderDatabaseList() {
    const routes = RouteDatabase.list();
    const container = $("dbList");
    if (!routes.length) {
        container.innerText = "資料庫暫時是空的。";
        return;
    }
    container.innerHTML = "";
    routes.forEach((route, i) => {
        const item = document.createElement("div");
        item.className = "db-item";
        const layoutName = { dual: "雙向", single: "單向", circular: "循環線" }[route.layout] || "";
        item.innerHTML =
            `<span class="db-route"></span>` +
            `<span class="db-desc"></span>` +
            `<button data-action="load">載入</button>` +
            `<button data-action="delete">刪除</button>`;
        item.querySelector(".db-route").innerText = route.routeNo;
        item.querySelector(".db-desc").innerText =
            `${route.terminusTop.tc} ⇄ ${route.terminusBottom.tc}（${layoutName}）`;
        item.querySelector('[data-action="load"]').addEventListener("click", () => {
            APP.project = Object.assign(defaultProject(), cloneProject(route));
            APP.circularStops = null;
            APP.variants = [];
            projectToUI();
            generatePreview();
            updateStatus(`已由資料庫載入路線 ${route.routeNo}。`, "success");
            window.scrollTo({ top: 0, behavior: "smooth" });
        });
        item.querySelector('[data-action="delete"]').addEventListener("click", () => {
            if (confirm(`刪除資料庫內的路線 ${route.routeNo}？`)) {
                RouteDatabase.remove(i);
                renderDatabaseList();
            }
        });
        container.appendChild(item);
    });
}
