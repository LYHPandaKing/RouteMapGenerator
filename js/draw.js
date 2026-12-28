/* ======================================================
   draw.js — 復刻九巴舊版車廂路線圖（954×1320）
   左：雙線路線圖（右線去程啡紅向下／左線回程橄欖綠向上）
   右：歡迎牌＋路線牌、時間表、收費表、生效日期、熱線
====================================================== */

/* 左方站名用明體；其他地方（收費、說明、時間表英文數字等）用回原本黑體 */
const FONT = '"PingFang TC","Microsoft JhengHei","Noto Sans TC",sans-serif';
const FONT_MING = '"Noto Serif TC","PMingLiU","MingLiU","Songti TC",serif';
const ROUTE_FONT = '"FZZJ-XZJB","Noto Serif TC",serif';
const COL = {
    brown: "#8a4b2a",
    lineDown: "#8f3a1d",
    lineUp: "#5c7028",
    roadRed: "#c8102e",
    olive: "#a5b682",
    signBlack: "#000000",
    signRed: "#e60012",
    signGreen: "#009a44",
    signPremium: "#9a6248"
};

/* 繪圖警告機制：內容因空間不足未能完整顯示時不可靜默遺失。
   警告同時（1）畫在圖上（見 drawFareTable 警告條）、
   （2）存入 lastDrawWarnings 供介面讀取 getDrawWarnings()、
   （3）如 ctx 提供 onWarning 回呼即時通知、（4）寫入 console。
   每次 drawRouteMap 開始時清空，反映最近一次繪圖。 */
let lastDrawWarnings = [];
function getDrawWarnings() {
    return lastDrawWarnings.slice();
}
function reportDrawWarning(ctx, warning) {
    if (lastDrawWarnings.some(w => w.type === warning.type &&
        w.message === warning.message)) return;
    lastDrawWarnings.push(warning);
    if (ctx && typeof ctx.onWarning === "function") {
        try { ctx.onWarning(warning); } catch (e) { /* 回呼失敗不阻擋繪圖 */ }
    }
    if (typeof console !== "undefined" && console.warn)
        console.warn("[路線圖] " + warning.message);
}

function setFont(ctx, size, weight, ming) {
    ctx.font = `${weight || ""} ${size}px ${ming ? FONT_MING : FONT}`.trim();
}

function fitFontSize(ctx, text, maxWidth, baseSize, weight, minSize, ming) {
    let size = baseSize;
    setFont(ctx, size, weight, ming);
    while (size > (minSize || 9) && ctx.measureText(text).width > maxWidth) {
        size -= 1;
        setFont(ctx, size, weight, ming);
    }
    return size;
}

function wrapLines(ctx, text, maxWidth) {
    const lines = [];
    String(text || "").split("\n").forEach(paragraph => {
        if (!paragraph) { lines.push(""); return; }
        /* 中文字逐字、英文逐詞斷行，避免英文單字中間斷開 */
        const tokens = paragraph.match(/[A-Za-z0-9][A-Za-z0-9'’.-]*\s?|\s+|./g) || [];
        let line = "";
        tokens.forEach(token => {
            if (ctx.measureText(line + token).width > maxWidth && line.trim()) {
                lines.push(line.trimEnd());
                line = token.trimStart();
            } else {
                line += token;
            }
        });
        if (line.trim()) lines.push(line.trimEnd());
    });
    return lines;
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

/* ---------------- 圖標 ---------------- */

let bbiImage = null;
function setBbiImage(img) { bbiImage = img; }
let highwayImage = null;
function setHighwayImage(img) { highwayImage = img; }
const iconImages = {};
function setIconImage(type, img) { iconImages[type] = img; }

function drawIcon(ctx, type, cx, cy, size) {
    const s = size;
    ctx.save();
    if (type === "tunnel" && iconImages.tunnel &&
        iconImages.tunnel.complete && iconImages.tunnel.naturalWidth) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - s * 0.56, cy - s * 0.56, s * 1.12, s * 1.12);
        ctx.drawImage(iconImages.tunnel, cx - s * 0.56, cy - s * 0.56,
            s * 1.12, s * 1.12);
    } else if (type === "tunnel") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - s * 0.52, cy - s * 0.52, s * 1.04, s * 1.04);
        ctx.strokeStyle = "#111";
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.46, cy + s * 0.48);
        ctx.lineTo(cx - s * 0.46, cy - s * 0.18);
        ctx.lineTo(cx - s * 0.24, cy - s * 0.46);
        ctx.lineTo(cx + s * 0.24, cy - s * 0.46);
        ctx.lineTo(cx + s * 0.46, cy - s * 0.18);
        ctx.lineTo(cx + s * 0.46, cy + s * 0.48);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(cx, cy + s * 0.16, s * 0.27, Math.PI, 0);
        ctx.lineTo(cx + s * 0.27, cy + s * 0.48);
        ctx.moveTo(cx - s * 0.27, cy + s * 0.48);
        ctx.lineTo(cx - s * 0.27, cy + s * 0.16);
        ctx.stroke();
    } else if (type === "highway") {
        /* 運輸署公路標誌（已移除紅邊，白底紅圖案，assets/highway-sign.png） */
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - s * 0.56, cy - s * 0.56, s * 1.12, s * 1.12);
        if (highwayImage && highwayImage.complete && highwayImage.naturalWidth) {
            ctx.drawImage(highwayImage, cx - s * 0.54, cy - s * 0.53,
                s * 1.08, s * 1.06);
        } else {
            ctx.fillStyle = "#e60012";
            ctx.fillRect(cx - s * 0.52, cy - s * 0.16, s * 1.04, s * 0.20);
            ctx.fillRect(cx - s * 0.30, cy - s * 0.48, s * 0.20, s * 0.34);
            ctx.fillRect(cx + s * 0.10, cy - s * 0.48, s * 0.20, s * 0.34);
            ctx.fillRect(cx - s * 0.34, cy + s * 0.04, s * 0.26, s * 0.46);
            ctx.fillRect(cx + s * 0.08, cy + s * 0.04, s * 0.26, s * 0.46);
        }
    } else if (type === "bbi") {
        /* 巴士轉車站官方 BBI logo（assets/bbi-logo.svg） */
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - s * 0.72, cy - s * 0.52, s * 1.44, s * 1.04);
        if (bbiImage && bbiImage.complete && bbiImage.naturalWidth) {
            const dw = s * 1.36, dh = dw * 242.92 / 405.34;
            ctx.drawImage(bbiImage, cx - dw / 2, cy - dh / 2, dw, dh);
        } else {
            ctx.strokeStyle = "#1a8a3c";
            ctx.lineWidth = s * 0.16;
            ctx.strokeRect(cx - s * 0.34, cy - s * 0.34, s * 0.68, s * 0.68);
        }
    } else if (type === "hospital" && iconImages.hospital &&
        iconImages.hospital.complete && iconImages.hospital.naturalWidth) {
        /* 跟港鐵 logo 同高 */
        ctx.drawImage(iconImages.hospital, cx - s * 0.39, cy - s * 0.39,
            s * 0.78, s * 0.78);
    } else if (type === "hospital") {
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = COL.roadRed;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(cx, cy, s * 0.5, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = COL.roadRed;
        ctx.fillRect(cx - s * 0.11, cy - s * 0.34, s * 0.22, s * 0.68);
        ctx.fillRect(cx - s * 0.34, cy - s * 0.11, s * 0.68, s * 0.22);
    } else if (type === "hotel" && iconImages.hotel &&
        iconImages.hotel.complete && iconImages.hotel.naturalWidth) {
        /* 跟港鐵 logo 同高 */
        ctx.drawImage(iconImages.hotel, cx - s * 0.39, cy - s * 0.39,
            s * 0.78, s * 0.78);
    } else if (type === "hotel") {
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#1a3a8a";
        ctx.lineWidth = 2;
        ctx.fillRect(cx - s * 0.42, cy - s * 0.42, s * 0.84, s * 0.84);
        ctx.strokeRect(cx - s * 0.42, cy - s * 0.42, s * 0.84, s * 0.84);
        ctx.fillStyle = "#1a3a8a";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        setFont(ctx, s * 0.72, "bold");
        ctx.fillText("H", cx, cy + 1);
    } else if (type === "mtr" && iconImages.mtr &&
        iconImages.mtr.complete && iconImages.mtr.naturalWidth) {
        const dw = s * 0.98, dh = dw * 52 / 65;
        ctx.drawImage(iconImages.mtr, cx - dw / 2, cy - dh / 2, dw, dh);
    } else if (type === "kcr" && iconImages.kcr &&
        iconImages.kcr.complete && iconImages.kcr.naturalWidth) {
        ctx.drawImage(iconImages.kcr, cx - s * 0.55, cy - s * 0.55,
            s * 1.1, s * 1.1);
    } else if (type === "mtr") {
        ctx.strokeStyle = COL.roadRed;
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.arc(cx, cy, s * 0.44, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.44, cy); ctx.lineTo(cx + s * 0.44, cy);
        ctx.moveTo(cx, cy - s * 0.44); ctx.lineTo(cx, cy + s * 0.44);
        ctx.lineWidth = 2.6;
        ctx.stroke();
    }
    ctx.restore();
}

/* ---------------- 左邊路線圖 ---------------- */

function drawTerminusBand(ctx, x, y, w, h, terminus, circularLabel, position) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#222";
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = "#000";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    /* 總站跟補充資料開關（地標／括號等）；「（循環線）」保留 */
    const shownTerm = displayEntry(terminus);
    const tc = shownTerm.tc || "";
    const en = (shownTerm.en || "").toUpperCase();
    /* 官方：頂部總站文字靠上貼邊、底部靠下貼邊，唔畀箭頭覆蓋 */
    let textY = position === "bottom" ? y + h - 18 : y + 18;
    if (circularLabel) {
        setFont(ctx, 17, "bold", true);
        ctx.fillText("（循環線） CIRCULAR", x + w / 2, y + 24);
        textY = y + h - 20;
    }
    const oneLine = [tc, en].filter(Boolean).join("  ");
    if (!oneLine) return;
    /* 分左右兩行：左中文、右英文，各按括號分行。
       循環線底部同樣生效，循環標籤置於分欄文字上方。 */
    if (terminusSplit && tc && en) {
        const splitAt = (t, mark) => {
            const i = t.indexOf(mark);
            return i > 0 ? [t.slice(0, i).trim(), t.slice(i).trim()] : [t];
        };
        const tcLines = splitAt(tc, "（").length > 1
            ? splitAt(tc, "（") : splitAt(tc, "(");
        const enLines = splitAt(en, "(");
        const drawLines = (lines, cx, maxW) => {
            const size = Math.min(...lines.map(l =>
                fitFontSize(ctx, l, maxW, 26, "", 12, true)));
            setFont(ctx, size, "", true);
            const lh = size * 1.12;
            const centerY = circularLabel ? y + 36 + (h - 36) / 2 : y + h / 2;
            const startY = centerY - lh * (lines.length - 1) / 2;
            lines.forEach((l, i) => ctx.fillText(l, cx, startY + i * lh));
        };
        drawLines(tcLines, x + w * 0.25, w / 2 - 30);
        drawLines(enLines, x + w * 0.75, w / 2 - 30);
        return;
    }
    const size = fitFontSize(ctx, oneLine, w - 70, 30, "", 14, true);
    /* 檢測箭頭覆蓋：箭頭三角佔白框貼邊 21px，兩行排法第二行會入
       箭頭區而且文字橫跨箭頭位置時，改壓字一行放喺安全區 */
    const arrowOverlap = tc && en && size < 19 && h <= 60 && !circularLabel;
    if (arrowOverlap) {
        const fontSize = 24;
        setFont(ctx, fontSize, "", true);
        const textW = ctx.measureText(oneLine).width;
        const scaleX = Math.min(1, (w - 24) / textW);
        ctx.save();
        ctx.translate(x + w / 2, position === "bottom" ? y + h - 17 : y + 17);
        ctx.scale(scaleX, 1);
        ctx.fillText(oneLine, 0, 0);
        ctx.restore();
    } else if (size >= 19 || !en || !tc) {
        setFont(ctx, size, "", true);
        ctx.fillText(oneLine, x + w / 2, textY);
    } else if (circularLabel) {
        /* 標籤佔白框上段，中英兩行置於標籤下方，互不重疊 */
        const s1 = fitFontSize(ctx, tc, w - 70, 20, "", 13, true);
        setFont(ctx, s1, "", true);
        ctx.fillText(tc, x + w / 2, y + 46);
        const s2 = fitFontSize(ctx, en, w - 70, 15, "", 11, true);
        setFont(ctx, s2, "", true);
        ctx.fillText(en, x + w / 2, y + 64);
    } else {
        const s1 = fitFontSize(ctx, tc, w - 70, 24, "", 13, true);
        setFont(ctx, s1, "", true);
        const dir = position === "bottom" ? -1 : 1;
        ctx.fillText(tc, x + w / 2, textY + (dir > 0 ? -2 : -22));
        const s2 = fitFontSize(ctx, en, w - 70, 18, "", 11, true);
        setFont(ctx, s2, "", true);
        ctx.fillText(en, x + w / 2, textY + (dir > 0 ? 20 : 0));
    }
}

/* 條目排版計劃：官方做法係密集時縮小行距、盡量保持文字大小。
   每項按一行／兩行佔不同高度權重，總高度平均分配。 */
let hideSupplement = false;
let supplementOpts = null;
let terminusSplit = false;
/* 收起站名補充資料：逗號後所在街道、轉車站前綴
   （文字框保留原文；「（循環線）」字眼唔收起） */
function displayEntry(entry) {
    const opts = supplementOpts ||
        (window.LedAnnouncer ? LedAnnouncer._supplementOpts(
            { hideSupplement }) : null);
    if (!opts || !window.LedAnnouncer) return entry;
    return LedAnnouncer._supplement(entry, opts);
}

function planColumn(ctx, entries, maxW, height, isRight, forcedFont) {
    const drawable = entries.filter(e => e.type !== "section");
    if (!drawable.length) return { items: [], font: 16, unit: height };
    const decide = font => drawable.map(rawEntry => {
        const entry = displayEntry(rawEntry);
        const tc = entry.tc || "", en = entry.en || "";
        const oneLine = isRight
            ? [tc, en].filter(Boolean).join(" ")
            : [en, tc].filter(Boolean).join(" ");
        setFont(ctx, font);
        const fits = !en || !tc || ctx.measureText(oneLine).width <= maxW;
        return { entry, oneLine, twoLines: !fits, weight: fits ? 1 : 1.55 };
    });
    let items = decide(15);
    let unit = height / items.reduce((s, i) => s + i.weight, 0);
    /* 字體盡量保持官方大小；只有極端密集、一行壓一行先稍稍縮細，
       有返空間即回復正常大小，唔會無故縮 */
    const font = forcedFont ||
        Math.max(7.5, Math.min(17.5, unit * 0.92));
    items = decide(font);
    const totalWeight = items.reduce((s, i) => s + i.weight, 0);
    unit = height / totalWeight;
    /* 首項文字頂緊貼上方總站白框、尾項文字底緊貼下方白框，
       不論行數多少都唔留空隙；中間按權重平均分配 */
    /* 以實際文字頂／底計：兩行中英窄行距，頂底都唔被白框食 */
    const halfText = item =>
        item.twoLines ? font * 0.96 : font / 2;
    let cum = 0;
    items.forEach(item => {
        item.centerW = cum + item.weight / 2;
        cum += item.weight;
    });
    const first = items[0], last = items[items.length - 1];
    const topCy = halfText(first) + 1;
    const bottomCy = height - halfText(last) - 1;
    const spanW = Math.max(0.001, last.centerW - first.centerW);
    items.forEach(item => {
        item.cy = items.length === 1 ? height / 2
            : topCy + (item.centerW - first.centerW) / spanW * (bottomCy - topCy);
        item.top = item.cy - unit * item.weight / 2;
    });
    return { items, font, unit };
}

let etaOverlay = null; /* {outbound:[[...]], inbound:[[...]]} 分鐘 */
let etaBlinkPhase = 0;
function setEtaOverlay(data) { etaOverlay = data; }
function setEtaBlinkPhase(p) { etaBlinkPhase = p; }

function drawEntryColumn(ctx, entries, opts) {
    const isRight = opts.side === "right";
    const labelX = isRight ? opts.lineX + 17 : opts.lineX - 17;
    const maxW = isRight
        ? (opts.mapX + opts.mapW - 6) - labelX
        : labelX - (opts.mapX + 6);
    const plan = opts.plan || planColumn(ctx, entries, maxW, opts.height, isRight);
    const tcSize = plan.font;
    const enSize = Math.max(9.5, tcSize * 0.86);

    const stopPositions = [];
    /* 隱藏條目（循環線右欄循環點）仍保留版面位置：
       其他站位置、收費分段界線同 ETA 小數站序對齊不變，
       只唔畫站名、黃點同圖標。 */
    const hiddenEntries = opts.hiddenEntries || null;
    const isHidden = entry => !!(hiddenEntries &&
        hiddenEntries.has(entry));
    /* 隧道／公路／轉車站標誌位置：只喺互相重疊時先縮細嗰幾個 */
    const lineIconCys = plan.items
        .filter(it => !isHidden(it.entry) &&
            ["tunnel", "highway", "bbi"].includes(it.entry.type))
        .map(it => opts.top + it.cy);
    let stopIdx = -1;
    plan.items.forEach(item => {
        const entry = item.entry;
        const cy = opts.top + item.cy;
        if (["stop", "hospital", "hotel", "mtr", "kcr", "bbi"].includes(entry.type)) {
            stopIdx++;
            stopPositions.push({ cy, idx: stopIdx });
        }
        if (isHidden(entry)) return;
        const isRoadLike = ["road", "tunnel", "highway"].includes(entry.type);
        const color = isRoadLike ? COL.roadRed : "#000000";

        /* 黃點完整喺箭頭線上（中心同線重合） */
        if (["stop", "hospital", "hotel", "mtr", "kcr", "bbi"].includes(entry.type)) {
            ctx.fillStyle = "#ffe600";
            ctx.beginPath();
            ctx.arc(opts.lineX, cy, 6.2, 0, Math.PI * 2);
            ctx.fill();
        }
        const sideIcon = ["hospital", "hotel", "mtr", "kcr"].includes(entry.type);
        if (sideIcon) {
            /* 官方：極細標誌（約中文字 2/3 高）喺黃點同站名中間，
               站名位置同黃點位置維持不變 */
            const iconSize = tcSize * 0.66;
            drawIcon(ctx, entry.type,
                opts.lineX + (isRight ? 11 : -11), cy, iconSize);
        } else if (["tunnel", "highway", "bbi"].includes(entry.type)) {
            /* 標誌跟隨文字大小（基準 21），唔因單雙行放大縮細；
               只有同相鄰標誌重疊時，嗰幾個先縮到唔重疊為止 */
            const iconScale = entry.type === "bbi" ? 1.04 : 1.12;
            let nearest = Infinity;
            lineIconCys.forEach(other => {
                if (other !== cy) nearest = Math.min(nearest,
                    Math.abs(other - cy));
            });
            const iconH = Math.min(21, nearest * 0.92 / iconScale);
            drawIcon(ctx, entry.type, opts.lineX, cy, iconH);
        }
        const textX = labelX;
        const textMaxW = maxW;

        ctx.fillStyle = color;
        ctx.textBaseline = "middle";
        ctx.textAlign = isRight ? "left" : "right";
        const disp = displayEntry(entry);
        const tc = disp.tc || "";
        const en = titleCaseEn(disp.en || "");
        if (!item.twoLines) {
            const oneLine = isRight
                ? [tc, en].filter(Boolean).join(" ")
                : [en, tc].filter(Boolean).join(" ");
            const size = fitFontSize(ctx, oneLine, textMaxW, tcSize, "", 10, true);
            setFont(ctx, size, "", true);
            ctx.fillText(oneLine, textX, cy);
        } else {
            /* 密集時同站中英行距再收窄，站與站之間留返空間，
               避免誤讀成上英下中 */
            const dense = plan.unit * item.weight < tcSize * 1.9;
            const lineGap = Math.min(plan.unit * item.weight * 0.52,
                tcSize * (dense ? 0.76 : 0.92));
            const s1 = fitFontSize(ctx, tc, textMaxW, tcSize, "", 10, true);
            setFont(ctx, s1, "", true);
            ctx.fillText(tc, textX, cy - lineGap / 2);
            const s2 = fitFontSize(ctx, en, textMaxW, enSize, "", 9, true);
            setFont(ctx, s2, "", true);
            ctx.fillText(en, textX, cy + lineGap / 2 + 1);
        }
    });

    /* 實時到站：全線巴士推算位置（小數站序），未開出用空心 */
    if (opts.etaBuses && opts.etaBuses.length) {
        const travel = opts.travelUp
            ? stopPositions.slice().reverse() : stopPositions;
        let runNo = 0;
        opts.etaBuses.forEach(bus => {
            if (bus.pos >= -0.3) runNo++;
            if (!travel.length) return;
            const rawPos = bus.pos - (opts.etaOffset || 0);
            const pos = Math.max(0, Math.min(travel.length - 1, rawPos));
            const lo = Math.floor(pos), hi = Math.min(travel.length - 1, lo + 1);
            let y = travel[lo].cy +
                (travel[hi].cy - travel[lo].cy) * (pos - lo);
            /* 已到總站／總站準備開出：顯示喺白色總站框內 */
            const total = opts.etaTotal || travel.length;
            if (bus.pos <= 0.05 && opts.etaOriginY != null) y = opts.etaOriginY;
            else if (bus.pos >= total - 1.05 && opts.etaDestY != null)
                y = opts.etaDestY;
            const notDeparted = bus.pos < -0.3;
            ctx.beginPath();
            ctx.arc(opts.lineX, y, 10, 0, Math.PI * 2);
            ctx.fillStyle = notDeparted ? "#ffffff" : "#e60012";
            ctx.fill();
            ctx.strokeStyle = notDeparted ? "#e60012" : "#ffffff";
            ctx.lineWidth = 2.5;
            ctx.stroke();
            ctx.fillStyle = notDeparted ? "#e60012" : "#ffffff";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            setFont(ctx, 11, "bold");
            ctx.fillText(notDeparted
                ? String(Math.max(0, Math.round(bus.eta)))
                : String(runNo), opts.lineX, y + 0.5);
        });
    }
    return plan;
}

function EtaStopCount(entries) {
    return (entries || []).filter(e =>
        ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"].includes(e.type)).length;
}

function drawRouteDiagram(ctx, project, x, y, w, bottomY) {
    if (ctx.setGroup) ctx.setGroup("站名路線圖");
    const special = project.layout === "special";
    const topBandH = special ? 84 : 54;
    const bottomBandH = project.layout === "circular"
        ? (terminusSplit ? 100 : 74)
        : special ? 84 : 54;
    const mapTop = y + topBandH;
    const mapBottom = bottomY - bottomBandH;
    const mapH = mapBottom - mapTop;
    /* 首尾總站同上下白框重複：路線圖隱藏，文字編輯保留。
       只隱藏同總站名脗合嘅首／尾站，手動路線唔誤隱藏。 */
    const normName = t => String(t || "").replace(/[\s（）()・·\-－—]/g, "");
    const termini = [project.terminusTop, project.terminusBottom,
        project.terminusTopLeft, project.terminusBottomLeft]
        .filter(t => t && (t.tc || t.en));
    const isTerminusStop = e => {
        const n = normName(e.tc);
        const en = normName(e.en).toLowerCase();
        return termini.some(t => {
            const tn = normName(t.tc);
            const ten = normName(t.en).toLowerCase();
            /* 中文互相包含（港澳碼頭 ⊂ 中環（港澳碼頭））；
               短名至少 3 字防誤判；英文同理至少 5 字母 */
            if (n && tn && (n === tn ||
                (Math.min(n.length, tn.length) >= 3 &&
                    (n.includes(tn) || tn.includes(n))))) return true;
            if (en && ten && Math.min(en.length, ten.length) >= 5 &&
                (en.includes(ten) || ten.includes(en))) return true;
            return false;
        });
    };
    const visible = (entries, hideLast = true) => {
        if (project.hideTermini === false) return entries;
        const stops = entries.filter(e =>
            ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"].includes(e.type));
        if (stops.length < 3) return entries;
        return entries.filter(e => {
            if (e === stops[0] && isTerminusStop(e)) return false;
            /* 循環線左欄循環點唔隱藏：下方白框係地區稱呼，
               唔代替站名同黃色站點；右欄同一循環點按官方
               只隱藏繪製（見下方 hiddenLoopEntry），
               版面位置保留作分段／ETA 對齊。 */
            if (hideLast && e === stops[stops.length - 1] &&
                isTerminusStop(e)) return false;
            return true;
        });
    };
    const circular = project.layout === "circular";
    const outbound = visible(project.outbound || [], !circular);
    const inboundRev = visible((project.inbound || []).slice().reverse(),
        !circular);
    /* 官方循環線：循環點只喺左欄出現。搜尋／手動分欄同
       hkbus 匯入都係去程尾站＝回程首站＝循環點；右欄嗰個
       只唔畫名／黃點／圖標，文字編輯資料同版面位置保留。
       左欄無同一站（例如用戶已刪左欄循環點）就唔隱藏右欄，
       避免循環點完全消失；唔受「隱藏首尾總站」開關影響。 */
    const stopTypes = ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"];
    const sameLoopStop = (a, b) => {
        if (!a || !b) return false;
        if (a.stopId && b.stopId &&
            String(a.stopId) === String(b.stopId)) return true;
        const nameHit = (x, y, min) => {
            const nx = normName(x), ny = normName(y);
            return !!(nx && ny && (nx === ny ||
                (Math.min(nx.length, ny.length) >= min &&
                    (nx.includes(ny) || ny.includes(nx)))));
        };
        if (nameHit(a.tc, b.tc, 3) ||
            nameHit(String(a.en || "").toLowerCase(),
                String(b.en || "").toLowerCase(), 5)) return true;
        const latA = Number(a.lat), longA = Number(a.long);
        const latB = Number(b.lat), longB = Number(b.long);
        if ([latA, longA, latB, longB].every(isFinite) &&
            !(latA === 0 && longA === 0) &&
            !(latB === 0 && longB === 0)) {
            const dLat = (latA - latB) * 111320;
            const dLong = (longA - longB) * 111320 *
                Math.cos(latA * Math.PI / 180);
            /* 同一站補充資料不同：座標近乎重合而且站名有
               部分脗合先當同一站；座標相同但站名完全不同
               （資料誤差／另一站）唔誤認做循環點。 */
            if (Math.hypot(dLat, dLong) <= 10 &&
                (nameHit(a.tc, b.tc, 2) ||
                 nameHit(String(a.en || "").toLowerCase(),
                     String(b.en || "").toLowerCase(), 4) ||
                 !a.tc || !b.tc)) return true;
        }
        return false;
    };
    let hiddenLoopEntry = null;
    if (circular) {
        const outStops = outbound.filter(e => stopTypes.includes(e.type));
        const inStops = (project.inbound || [])
            .filter(e => stopTypes.includes(e.type));
        const rightLoop = outStops[outStops.length - 1];
        const leftLoop = inStops[0];
        /* 左欄循環點必須真係會畫出（喺 inboundRev 入面），
           先隱藏右欄嗰個。 */
        /* 分欄時兩邊循環點可以係同一物件參照，隱藏集合
           只傳入右欄繪製，左欄照常顯示。 */
        if (rightLoop && leftLoop &&
            inboundRev.includes(leftLoop) &&
            sameLoopStop(rightLoop, leftLoop))
            hiddenLoopEntry = rightLoop;
    }
    const hiddenLoopEntries = hiddenLoopEntry
        ? new Set([hiddenLoopEntry]) : null;
    const firstHidden = entries => {
        if (project.hideTermini === false) return 0;
        const stops = entries.filter(e =>
            ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"].includes(e.type));
        return stops.length >= 3 && isTerminusStop(stops[0]) ? 1 : 0;
    };
    const outEtaOffset = firstHidden(project.outbound || []);
    const inEtaOffset = firstHidden(project.inbound || []);

    const leftLineX = x + w * 0.465;
    const rightLineX = x + w * 0.535;
    const singleLineX = x + w * 0.485;
    const lineW = 13;
    const rightMaxW = (x + w - 6) - (rightLineX + 17);
    const leftMaxW = (leftLineX - 17) - (x + 6);
    const singleMaxW = (x + w - 6) - (singleLineX + 17);

    /* 先排版兩欄（同一字體大小，按較密一欄），分段底色跟排版位置 */
    let outPlan, inPlan;
    if (project.layout === "single") {
        outPlan = planColumn(ctx, outbound, singleMaxW, mapH, true);
    } else {
        outPlan = planColumn(ctx, outbound, rightMaxW, mapH, true);
        inPlan = planColumn(ctx, inboundRev, leftMaxW, mapH, false);
        const sharedFont = Math.min(outPlan.font, inPlan.font);
        if (outPlan.font !== sharedFont) {
            outPlan = planColumn(ctx, outbound, rightMaxW, mapH, true, sharedFont);
        }
        if (inPlan.font !== sharedFont) {
            inPlan = planColumn(ctx, inboundRev, leftMaxW, mapH, false, sharedFont);
        }
    }

    /* 分段底色按各自方向：右邊去程、左邊回程，兩線中間全白。
       顏色同收費表對應：全程第1段色，去程分段依次第2、3…段色，
       回程第一段同全程色，其後分段用去程之後嘅段色（如粉橙、紫）。 */
    const palette = project.sectionColors && project.sectionColors.length
        ? project.sectionColors : SECTION_COLORS;
    const colorAt = i => palette[i % palette.length];
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, mapTop, w, mapH);

    /* 去程界線（顯示次序由上至下） */
    const outBoundaries = [];
    let drawableIdx = 0;
    outbound.forEach(e => {
        if (e.type === "section") {
            const item = outPlan.items[drawableIdx];
            if (item) outBoundaries.push(mapTop + item.top);
        } else drawableIdx++;
    });
    const outSegCount = outBoundaries.length + 1;
    const outEdges = [mapTop, ...outBoundaries, mapBottom];
    for (let i = 0; i < outEdges.length - 1; i++) {
        ctx.fillStyle = colorAt(i);
        const bh = outEdges[i + 1] - outEdges[i];
        if (project.layout === "single") {
            /* 底色唔超過向下箭嘴左邊 */
            ctx.fillRect(singleLineX - 6.5, outEdges[i],
                x + w - (singleLineX - 6.5), bh);
        } else {
            ctx.fillRect(rightLineX, outEdges[i], x + w - rightLineX, bh);
        }
    }

    /* 回程界線：inbound 按行車次序儲存，顯示倒序；
       界線在分段站條目頂邊，段色由底至上推算 */
    if (project.layout !== "single" && inPlan) {
        const inBoundaries = [];
        let lastItem = null;
        let idx = 0;
        inboundRev.forEach(e => {
            if (e.type === "section") {
                /* 分段站本身屬新段（上方），界線在其條目底邊 */
                if (lastItem) inBoundaries.push(
                    mapTop + lastItem.top + inPlan.unit * lastItem.weight);
            } else {
                lastItem = inPlan.items[idx++];
            }
        });
        inBoundaries.sort((a, b) => a - b);
        const inSegCount = inBoundaries.length + 1;
        const inEdges = [mapTop, ...inBoundaries, mapBottom];
        for (let i = 0; i < inEdges.length - 1; i++) {
            /* i 由上至下；回程段序由底至上：底段=全程色 */
            const segFromBottom = inSegCount - 1 - i;
            const colorIdx = segFromBottom === 0
                ? 0
                : outSegCount + segFromBottom - 1;
            ctx.fillStyle = colorAt(colorIdx);
            ctx.fillRect(x, inEdges[i], leftLineX - x,
                inEdges[i + 1] - inEdges[i]);
        }
    }
    ctx.strokeStyle = "#222";
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x, mapTop, w, mapH);

    /* 特殊站框：框住連續特殊條目，底色可改，說明直書外側 */
    const drawSpecialBoxes = (plan, boxX, boxW, noteSide, hidden) => {
        if (!plan) return;
        let start = null;
        const flush = endIdx => {
            if (start === null) return;
            const first = plan.items[start];
            const last = plan.items[endIdx];
            const top = mapTop + first.top - 4;
            const bottom = mapTop + last.top + last.weight * plan.unit + 4;
            ctx.fillStyle = project.specialColor || "#d9d9d9";
            ctx.fillRect(boxX, top, boxW, bottom - top);
            const noteEntry = plan.items.slice(start, endIdx + 1)
                .find(it => it.entry.specialNote);
            const note = noteEntry ? noteEntry.entry.specialNote : "";
            if (note) {
                ctx.fillStyle = "#000";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                setFont(ctx, 13.5);
                const chars = note.split("");
                const perCol = Math.max(1, Math.floor((bottom - top - 12) / 15));
                chars.forEach((ch, i) => {
                    const col = Math.floor(i / perCol);
                    const row = i % perCol;
                    const nx = noteSide === "left"
                        ? boxX + 13 + col * 16
                        : boxX + boxW - 13 - col * 16;
                    ctx.fillText(ch, nx, top + 14 + row * 15);
                });
            }
            start = null;
        };
        plan.items.forEach((item, i) => {
            const special = item.entry.special &&
                !(hidden && hidden.has(item.entry));
            if (special && start === null) start = i;
            if (!special && start !== null) flush(i - 1);
        });
        flush(plan.items.length - 1);
    };
    if (project.layout === "single") {
        drawSpecialBoxes(outPlan, singleLineX, x + w - singleLineX, "right");
    } else {
        drawSpecialBoxes(outPlan, rightLineX, x + w - rightLineX, "right",
            hiddenLoopEntries);
        drawSpecialBoxes(inPlan, x, leftLineX - x, "left");
    }

    const drawLine = (lx, color, toY) => {
        ctx.fillStyle = color;
        ctx.fillRect(lx - lineW / 2, mapTop, lineW, (toY || mapBottom) - mapTop);
    };
    const drawArrow = (lx, color, dir) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        /* 整個箭嘴喺白色總站之上：三角底邊越過黑框少少，
           三角同箭身之間唔見黑框線 */
        if (dir === "down") {
            ctx.moveTo(lx - 16, mapBottom - 2);
            ctx.lineTo(lx + 16, mapBottom - 2);
            ctx.lineTo(lx, mapBottom + 21);
        } else {
            ctx.moveTo(lx - 16, mapTop + 2);
            ctx.lineTo(lx + 16, mapTop + 2);
            ctx.lineTo(lx, mapTop - 21);
        }
        ctx.closePath();
        ctx.fill();
    };

    if (project.layout === "single") {
        drawLine(singleLineX, COL.lineDown);
        if (project.leftSign && project.leftSign.trim()) {
            /* 官方單向紫牌：只在文字底部，其餘左方白色 */
            const bx = x + 12, bw = singleLineX - x - 42;
            const lines = project.leftSign.split("\n").map(s => s.trim()).filter(Boolean);
            const size = 54;
            const boxH = Math.min(mapH - 24, lines.length * size * 1.18 + 36);
            ctx.fillStyle = "#2e1a5e";
            ctx.fillRect(bx, mapTop + 10, bw, boxH);
            ctx.fillStyle = "#ffffff";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            lines.forEach((line, i) => {
                const s = fitFontSize(ctx, line, bw - 20, size, "", 16, true);
                setFont(ctx, s);
                ctx.fillText(line, bx + bw / 2,
                    mapTop + 10 + 24 + size / 2 + i * size * 1.18);
            });
        }
        drawEntryColumn(ctx, outbound, {
            lineX: singleLineX, side: "right", top: mapTop, height: mapH,
            mapX: x, mapW: w, plan: outPlan,
            etaBuses: etaOverlay ? etaOverlay.outbound : null, etaOffset: outEtaOffset, etaOriginY: y + topBandH / 2, etaDestY: mapBottom + bottomBandH / 2, etaTotal: EtaStopCount(project.outbound),
            centerX: x + w / 2
        });
    } else if (project.layout === "circular") {
        /* 循環線：兩線直落踩入白色總站橫額，橫條喺白底入面連接 */
        drawLine(leftLineX, COL.lineUp, mapBottom + 13);
        drawLine(rightLineX, COL.lineDown, mapBottom + 13);
        drawEntryColumn(ctx, outbound, {
            lineX: rightLineX, side: "right", top: mapTop, height: mapH,
            mapX: x, mapW: w, plan: outPlan,
            hiddenEntries: hiddenLoopEntries,
            etaBuses: etaOverlay ? etaOverlay.outbound : null, etaOffset: outEtaOffset, etaOriginY: y + topBandH / 2, etaDestY: mapBottom + bottomBandH / 2, etaTotal: EtaStopCount(project.outbound),
            centerX: x + w / 2
        });
        drawEntryColumn(ctx, inboundRev, {
            lineX: leftLineX, side: "left", top: mapTop, height: mapH,
            mapX: x, mapW: w, plan: inPlan,
            etaBuses: etaOverlay ? etaOverlay.inbound : null, etaOffset: inEtaOffset, etaOriginY: mapBottom + bottomBandH / 2, etaDestY: y + topBandH / 2, etaTotal: EtaStopCount(project.inbound),
            travelUp: true, centerX: x + w / 2
        });
    } else {
        drawLine(leftLineX, COL.lineUp);
        drawLine(rightLineX, COL.lineDown);
        drawEntryColumn(ctx, outbound, {
            lineX: rightLineX, side: "right", top: mapTop, height: mapH,
            mapX: x, mapW: w, plan: outPlan,
            etaBuses: etaOverlay ? etaOverlay.outbound : null, etaOffset: outEtaOffset, etaOriginY: y + topBandH / 2, etaDestY: mapBottom + bottomBandH / 2, etaTotal: EtaStopCount(project.outbound),
            centerX: x + w / 2
        });
        drawEntryColumn(ctx, inboundRev, {
            lineX: leftLineX, side: "left", top: mapTop, height: mapH,
            mapX: x, mapW: w, plan: inPlan,
            etaBuses: etaOverlay ? etaOverlay.inbound : null, etaOffset: inEtaOffset, etaOriginY: mapBottom + bottomBandH / 2, etaDestY: y + topBandH / 2, etaTotal: EtaStopCount(project.inbound),
            travelUp: true, centerX: x + w / 2
        });
    }

    if (!outbound.length && !(project.inbound || []).length) {
        ctx.fillStyle = "rgba(0,0,0,.45)";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        setFont(ctx, 22);
        ctx.fillText("搜尋路線後，站點會自動載入", x + w / 2, mapTop + mapH / 2 - 16);
        setFont(ctx, 16);
        ctx.fillText("Search a route to load its stops", x + w / 2, mapTop + mapH / 2 + 16);
    }

    if (special) {
        /* 左右欄各自總站：頂左／頂右（連標籤）、底左（連標籤）／底右 */
        const half = w / 2;
        drawTerminusBand(ctx, x, y, half, topBandH,
            project.terminusTopLeft || {}, false, "top");
        drawTerminusBand(ctx, x + half, y, half, topBandH,
            project.terminusTop, false, "top");
        drawTerminusBand(ctx, x, mapBottom, half, bottomBandH,
            project.terminusBottomLeft || {}, false, "top");
        drawTerminusBand(ctx, x + half, mapBottom, half, bottomBandH,
            project.terminusBottom, false, "bottom");
        ctx.fillStyle = "#000";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        setFont(ctx, 16, "", true);
        if (project.specialLabelTop)
            ctx.fillText(project.specialLabelTop, x + half + half / 2, y + topBandH - 18);
        if (project.specialLabelBottom)
            ctx.fillText(project.specialLabelBottom, x + half / 2, mapBottom + bottomBandH - 18);
    } else {
        drawTerminusBand(ctx, x, y, w, topBandH, project.terminusTop, false, "top");
        drawTerminusBand(ctx, x, mapBottom, w, bottomBandH, project.terminusBottom,
            project.layout === "circular", "bottom");
    }

    if (ctx.setGroup) ctx.setGroup("路線箭嘴");
    if (project.layout === "single") {
        drawArrow(singleLineX, COL.lineDown, "down");
    } else if (project.layout === "circular") {
        drawArrow(leftLineX, COL.lineUp, "up");
        /* 綠紅橫線踩入白色總站位置（喺白底之上、文字之上方） */
        ctx.fillStyle = COL.lineUp;
        ctx.fillRect(leftLineX - lineW / 2, mapBottom + 2,
            (rightLineX - leftLineX) / 2 + lineW / 2, 11);
        ctx.fillStyle = COL.lineDown;
        ctx.fillRect((leftLineX + rightLineX) / 2, mapBottom + 2,
            (rightLineX - leftLineX) / 2 + lineW / 2, 11);
        /* 線身踩入白底部分（總站橫額畫完之後補返） */
        ctx.fillStyle = COL.lineUp;
        ctx.fillRect(leftLineX - lineW / 2, mapBottom, lineW, 13);
        ctx.fillStyle = COL.lineDown;
        ctx.fillRect(rightLineX - lineW / 2, mapBottom, lineW, 13);
    } else {
        drawArrow(rightLineX, COL.lineDown, "down");
        drawArrow(leftLineX, COL.lineUp, "up");
    }

    if (ctx.setGroup) ctx.setGroup("圖例");
    /* 底部橄欖綠圖例條 */
    const legendY = bottomY + 6;
    ctx.fillStyle = COL.olive;
    ctx.fillRect(x, legendY, w, 34);
    /* 官方：左右兩組各置中，中文明體上、英文粗體下 */
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = COL.roadRed;
    setFont(ctx, 15, "", true);
    ctx.fillText("紅字表示途經街道，", x + w / 4, legendY + 10);
    setFont(ctx, 11.5, "bold");
    ctx.fillText("Roads observed are shown in red,", x + w / 4, legendY + 25);
    ctx.fillStyle = "#000";
    setFont(ctx, 15, "", true);
    ctx.fillText("黑字表示途經車站名稱", x + w * 3 / 4, legendY + 10);
    setFont(ctx, 11.5, "bold");
    ctx.fillText("bus stops observed are shown in black.", x + w * 3 / 4, legendY + 25);
}

/* ---------------- 右邊資料欄 ---------------- */

let logoImage = null;
function setLogoImage(img) { logoImage = img; }

/* 批次匯出逐條改全域繪圖狀態（各路線 Logo、停用實時到站
   紅圈）之前先快照，完結或失敗時還原，避免匯出後預覽
   沿用最後一條路線的 Logo／補充資料／總站分行設定。 */
function snapshotDrawState() {
    return { hideSupplement, supplementOpts, terminusSplit, logoImage, etaOverlay };
}
function restoreDrawState(state) {
    if (!state) return;
    hideSupplement = !!state.hideSupplement;
    supplementOpts = state.supplementOpts || null;
    terminusSplit = !!state.terminusSplit;
    logoImage = state.logoImage || null;
    etaOverlay = state.etaOverlay || null;
}

function drawRightHeader(ctx, project, x, y, w) {
    if (ctx.setGroup) ctx.setGroup("標題");
    const h = 126;
    ctx.fillStyle = COL.brown;
    ctx.fillRect(x, y, 182, 46);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const welcomeTc = project.welcomeTc != null ? project.welcomeTc : "歡迎乘搭九龍巴士";
    const welcomeEn = project.welcomeEn != null ? project.welcomeEn : "Welcome aboard";
    const wSize = fitFontSize(ctx, welcomeTc, 162, 19, "bold", 8);
    setFont(ctx, wSize, "bold");
    ctx.textAlign = "center";
    ctx.fillText(welcomeTc, x + 91, y + 14);
    const weSize = fitFontSize(ctx, welcomeEn, 162, 15, "", 7);
    setFont(ctx, weSize);
    ctx.textAlign = "center";
    ctx.fillText(welcomeEn, x + 91, y + 34);
    if (project.logoBlank) {
        /* 空白預設：唔畫 Logo */
    } else if (logoImage && logoImage.complete && logoImage.naturalWidth) {
        /* 整個 SVG 連原裝口號（特殊字體），唔再另外畫口號 */
        const boxW = 156, boxH = 64; /* 縮細留白，唔好太迫 */
        const scale = Math.min(boxW / logoImage.naturalWidth,
            boxH / logoImage.naturalHeight);
        const dw = logoImage.naturalWidth * scale;
        const dh = logoImage.naturalHeight * scale;
        ctx.drawImage(logoImage, x + 14 + (boxW - dw) / 2,
            y + 54 + (boxH - dh) / 2, dw, dh);
    } else {
        ctx.fillStyle = COL.signRed;
        setFont(ctx, 42, "bold italic");
        ctx.fillText("九巴KMB", x + 2, y + 88);
        ctx.fillStyle = "#000";
        setFont(ctx, 16, "bold");
        ctx.fillText("九巴服務  日日進步", x + 4, y + 116);
    }
    const signX = x + 190, signW = w - 190;
    const colorName = resolveSignColor(project);
    ctx.fillStyle = colorName === "custom"
        ? (project.signCustomColor || "#000000")
        : colorName === "red" ? COL.signRed
        : colorName === "green" ? COL.signGreen
        : colorName === "premium" ? COL.signPremium : COL.signBlack;
    ctx.fillRect(signX, y, signW, h);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    const routeNo = project.routeNo || "—";
    /* 路線號碼：方正字迹-学贞简帛繁体（子集 webfont）；
       數字後英文字母高度約數字 2/3，數字前字母同數字一樣大 */
    const m = routeNo.match(/^([A-Za-z]*)(.*?)([A-Za-z]+)$/);
    const parts = m && /\d/.test(m[2])
        ? [{ t: m[1] + m[2], r: 1 }, { t: m[3], r: 2 / 3 }]
        : [{ t: routeNo, r: 1 }];
    const totalW = size => parts.reduce((sum, p) => {
        ctx.font = `${size * p.r}px ${ROUTE_FONT}`;
        return sum + ctx.measureText(p.t).width;
    }, 0);
    let size = 114;
    while (size > 30 && totalW(size) > signW - 18) size -= 2;
    let px = signX + (signW - totalW(size)) / 2;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    parts.forEach(p => {
        ctx.font = `${size * p.r}px ${ROUTE_FONT}`;
        ctx.fillText(p.t, px, y + h / 2 + size * 0.36);
        px += ctx.measureText(p.t).width;
    });
    ctx.textBaseline = "middle";
    return h;
}


/* 逐班時間：左至右、上至下排滿欄位，善用空間 */
function packedTimes(sec) {
    const rows = sec.rows.filter(r => r.kind === "row");
    if (rows.length < 7) return null;
    const ok = half => !half || (/^\d{2}:\d{2}$/.test(half.time) && !half.freq);
    if (!rows.every(r => ok(r.left) && ok(r.right))) return null;
    const left = rows.map(r => r.left && r.left.time).filter(Boolean);
    const right = rows.map(r => r.right && r.right.time).filter(Boolean);
    const maxN = Math.max(left.length, right.length);
    const cols = maxN > 40 ? 5 : 4;
    return { left, right, cols };
}

/* 時間表行高（未縮放）：packed 逐班時間與一般行同用此行高繪畫，
   量度與繪畫必須共用同一計算，否則 packed 高度會被低估而溢出框外。
   （舊版量度以每 packed 行 15px 計、繪畫卻以 21px 行高排，
   行數愈多低估愈嚴重，scale 亦因此計錯。） */
const TIMETABLE_ROW_H = 21;
function packedRowCount(packed, dual) {
    const n = dual
        ? Math.max(packed.left.length, packed.right.length)
        : packed.left.length;
    return Math.ceil(n / packed.cols);
}
/* 備註／提示文字換行：以未縮放字體量度並把行數計入高度，
   長備註不再單行溢出框外。縮放後字體只會相同或更細
   （備註下限 11px、提示下限 13px），故按未縮放量度的
   換行在繪畫時仍然放得下。結果存於 row._lines 供繪畫共用，
   量度與繪畫不可各算一套。 */
function timetableTextLines(ctx, row, w) {
    if (!ctx) return [row.text];
    if (row.kind === "remark") {
        setFont(ctx, 12.5);
        return wrapLines(ctx, row.text, (w || 390) - 24);
    }
    if (row.kind === "notice") {
        const ming = /[\u4e00-\u9fff]/.test(row.text);
        setFont(ctx, 13, ming ? "" : "bold", ming);
        if (ctx.measureText(row.text).width <= (w || 390) - 36)
            return [row.text];
        return wrapLines(ctx, row.text, (w || 390) - 36);
    }
    return [row.text];
}
function timetableRowHeight(row) {
    const lines = row._lines ? row._lines.length : 1;
    if (row.kind === "notice") return 34 + (lines - 1) * 22;
    if (row.kind === "remark") return lines * 20;
    return TIMETABLE_ROW_H;
}
/* 回傳 { height, titles }：height 為未縮放內容高度；
   每個標題繪畫時另有 2px 固定間距（不隨 scale 縮放），
   故 titles 另計，供量度與 scale 計算扣除。 */
function timetableSectionsHeight(sections, dual, ctx, w) {
    let height = 0, titles = 0;
    sections.forEach(sec => {
        if (sec.title) { height += 25; titles++; }
        sec.rows.forEach(r => {
            if (r.kind !== "row")
                r._lines = timetableTextLines(ctx, r, w);
        });
        const packed = packedTimes(sec);
        if (packed) {
            height += packedRowCount(packed, dual) * TIMETABLE_ROW_H;
            sec.rows.filter(r => r.kind !== "row").forEach(r => {
                height += timetableRowHeight(r);
            });
        } else sec.rows.forEach(r => {
            height += timetableRowHeight(r);
        });
        height += 6;
    });
    return { height, titles };
}
function timetableIsDual(project) {
    return project.layout === "dual" || project.layout === "special";
}
/* 總站名太長會撞「班次」：跟官方做法將「班次」移上（raised），
   標題區由 42px 增至 64px；量度與繪畫共用此判斷。 */
function timetableOriginRaised(ctx, project, w) {
    if (!ctx || project.showFreq === false) return false;
    const colW = w / 2;
    const originLong = terminus => {
        if (!terminus) return false;
        setFont(ctx, 15, "bold");
        const tcW = ctx.measureText(`${terminus.tc || ""}開`).width;
        setFont(ctx, 11.5);
        const enW = ctx.measureText(
            `From ${(terminus.en || "").toUpperCase()}`).width;
        /* 撞到先移：中文放不下、或英文縮到最細都放不下才移上 */
        return tcW > colW - 86 || enW > (colW - 76) * 11.5 / 7;
    };
    if (originLong(project.terminusTop)) return true;
    if (!timetableIsDual(project)) return false;
    return originLong(project.layout === "special"
        ? (project.terminusBottomLeft || project.terminusBottom)
        : project.terminusBottom);
}

function measureTimetable(project, ctx, w) {
    const sections = parseTimetable(project.timetableText);
    const { height, titles } =
        timetableSectionsHeight(sections, timetableIsDual(project),
            ctx, w || 390);
    const originH = timetableOriginRaised(ctx, project, w || 390) ? 64 : 42;
    /* 46 標題列 + 總站區 + 內容 + 每標題 2px 固定間距 + 8 底部留白 */
    const h = 46 + originH + height + titles * 2 + 8;
    return Math.max(240, Math.min(640, h));
}

function drawTimetable(ctx, project, x, y, w, h) {
    if (ctx.setGroup) ctx.setGroup("時間表");
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = COL.brown;
    ctx.lineWidth = 2.2;
    roundRect(ctx, x, y, w, h, 8);
    ctx.stroke();

    /* 官方：標題同說明底色只到文字，其餘露出時間表白色底 */
    ctx.fillStyle = COL.brown;
    ctx.fillRect(x + 6, y + 6, 106, 40);
    ctx.fillStyle = "#f7ec9d";
    ctx.fillRect(x + 118, y + 6, w - 124, 40);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    setFont(ctx, 19, "bold");
    ctx.fillText("時間表", x + 12, y + 17);
    setFont(ctx, 14, "bold");
    ctx.fillText("TIMETABLE", x + 12, y + 37);
    ctx.fillStyle = "#000";
    setFont(ctx, 10.5);
    const notice = wrapLines(ctx,
        "編定班次隨時因交通情況或車務調動而作適當調整，恕不另行通知 Scheduled departures may be adjusted subject to traffic conditions without prior notice",
        w - 132);
    notice.slice(0, 3).forEach((line, i) => {
        ctx.fillText(line, x + 124, y + 13 + i * 13);
    });

    const dual = timetableIsDual(project);
    /* 單向／循環都只用左半欄，唔溢出右邊（跟官方） */
    const colW = w / 2;
    let cy = y + 46;

    ctx.fillStyle = "#000";
    const showFreq = project.showFreq !== false;
    const raised = timetableOriginRaised(ctx, project, w);
    const drawOrigin = (ox, terminus) => {
        const nameW = (raised || !showFreq) ? colW - 20 : colW - 76;
        const tcY = raised ? cy + 37 : cy + 13;
        const enY = raised ? cy + 53 : cy + 31;
        ctx.textAlign = "left";
        const tcText = `${terminus.tc || ""}開`;
        setFont(ctx, fitFontSize(ctx, tcText, nameW, 15, "bold", 10), "bold");
        ctx.fillText(tcText, ox + 10, tcY);
        const enText = `From ${(terminus.en || "").toUpperCase()}`;
        setFont(ctx, fitFontSize(ctx, enText, nameW, 11.5, "", 7));
        ctx.fillText(enText, ox + 10, enY);
        if (showFreq) {
            ctx.textAlign = "right";
            setFont(ctx, 11.5);
            ctx.fillText("班次（分）", ox + colW - 10, raised ? cy + 10 : cy + 13);
            setFont(ctx, 10.5);
            ctx.fillText("Freq (mins)", ox + colW - 10, raised ? cy + 24 : cy + 29);
        }
    };
    drawOrigin(x, project.terminusTop);
    if (dual) drawOrigin(x + colW, project.layout === "special"
        ? (project.terminusBottomLeft || project.terminusBottom)
        : project.terminusBottom);
    cy += raised ? 64 : 42;

    const sections = parseTimetable(project.timetableText);
    if (!sections.length) {
        ctx.fillStyle = "rgba(0,0,0,.4)";
        ctx.textAlign = "center";
        setFont(ctx, 16);
        ctx.fillText("（時間表未填寫）", x + w / 2, cy + 40);
        return;
    }

    /* 與 measureTimetable 共用同一高度計算（packed 行高同為 21px）；
       標題另有每題 2px 固定間距不隨 scale 縮放，計算 scale 時先扣除，
       確保縮放後內容不超出框底。
       最低可讀縮放 0.65：行高 13.65px 仍容得下各字體下限
       （班次 12.8px、備註 11px、提示 13px／行距 14.3px），
       再縮細字體會互相重疊。內容過密時停在最低縮放，
       只畫放得下的部分，餘下在圖上警告條寫明並經
       reportDrawWarning 通知，不可靜默疊字或遺失。 */
    const TIMETABLE_MIN_SCALE = 0.65, TIMETABLE_WARN_H = 24;
    const { height: needed, titles } =
        timetableSectionsHeight(sections, dual, ctx, w);
    const avail = y + h - cy - 8;
    const rawScale = Math.min(1,
        Math.max(0, avail - titles * 2) / Math.max(needed, 1));
    const truncated = rawScale < TIMETABLE_MIN_SCALE;
    const scale = truncated ? TIMETABLE_MIN_SCALE : rawScale;
    const rowH = TIMETABLE_ROW_H * scale;
    const bottom = y + h - 8 - (truncated ? TIMETABLE_WARN_H + 4 : 0);
    let hidden = 0, stopped = false;
    const sectionUnits = sec => {
        const packed = packedTimes(sec);
        if (!packed) return sec.rows.length;
        return packed.left.length + (dual ? packed.right.length : 0) +
            sec.rows.filter(r => r.kind !== "row").length;
    };
    const remainingFrom = idx => sections.slice(idx)
        .reduce((sum, sec) => sum + sectionUnits(sec), 0);

    sections.forEach((sec, secIdx) => {
        if (stopped) return;
        if (sec.title) {
            if (cy + 25 * scale + 2 > bottom + 0.5) {
                hidden += remainingFrom(secIdx);
                stopped = true;
                return;
            }
            ctx.fillStyle = timetableTitleColor(sec.title);
            ctx.fillRect(x + 4, cy, w - 8, 23 * scale + 2);
            ctx.fillStyle = "#ffffff";
            ctx.textAlign = "center";
            const size = Math.min(fitFontSize(ctx, sec.title, w - 30, 16, "bold", 11), Math.max(8, 16 * scale));
            setFont(ctx, size, "bold");
            ctx.fillText(sec.title, x + w / 2, cy + (23 * scale + 2) / 2 + 1);
            cy += 25 * scale + 2;
        }
        const packed = packedTimes(sec);
        if (packed) {
            const rowsN = packedRowCount(packed, dual);
            /* 過密時只畫放得下的整行逐班時間，餘下計入警告 */
            const rowsFit = Math.max(0, Math.min(rowsN,
                Math.floor((bottom - cy + 0.5) / rowH)));
            ctx.fillStyle = "#000";
            setFont(ctx, Math.min(14.5, (colW - 14) / packed.cols / 2.75,
                Math.max(7.5, rowH * 0.85)));
            ctx.textAlign = "left";
            const drawPacked = (ox, times) => {
                times.forEach((time, i) => {
                    const col = i % packed.cols;
                    const rowIdx = Math.floor(i / packed.cols);
                    if (rowIdx >= rowsFit) return;
                    ctx.fillText(time, ox + 8 + col * ((colW - 14) / packed.cols),
                        cy + rowIdx * rowH + rowH / 2);
                });
            };
            drawPacked(x, packed.left);
            if (dual) {
                ctx.strokeStyle = "#bbb";
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(x + colW, cy);
                ctx.lineTo(x + colW, cy + rowsFit * rowH);
                ctx.stroke();
                drawPacked(x + colW, packed.right);
            }
            cy += rowsFit * rowH;
            if (rowsFit < rowsN) {
                const hiddenTimes = times => times.filter((time, i) =>
                    Math.floor(i / packed.cols) >= rowsFit).length;
                hidden += hiddenTimes(packed.left) +
                    (dual ? hiddenTimes(packed.right) : 0) +
                    sec.rows.filter(r => r.kind !== "row").length +
                    remainingFrom(secIdx + 1);
                stopped = true;
                return;
            }
        }
        sec.rows.forEach((row, rowIdx) => {
            if (stopped || (packed && row.kind === "row")) return;
            if (cy + timetableRowHeight(row) * scale > bottom + 0.5) {
                hidden += sec.rows.slice(rowIdx)
                    .filter(r => !(packed && r.kind === "row")).length +
                    remainingFrom(secIdx + 1);
                stopped = true;
                return;
            }
            if (row.kind === "notice") {
                ctx.fillStyle = COL.roadRed;
                ctx.textAlign = "center";
                const ming = /[\u4e00-\u9fff]/.test(row.text);
                const lines = row._lines || [row.text];
                const size = lines.length > 1 ? 13
                    : fitFontSize(ctx, row.text, w - 36, 23,
                        ming ? "" : "bold", 13, ming);
                setFont(ctx, size, ming ? "" : "bold", ming);
                lines.forEach((line, i) => {
                    ctx.fillText(line, x + w / 2,
                        cy + 17 * scale + i * 22 * scale);
                });
                cy += timetableRowHeight(row) * scale;
            } else if (row.kind === "remark") {
                ctx.fillStyle = "#333";
                ctx.textAlign = "left";
                setFont(ctx, Math.max(11, 12.5 * scale));
                (row._lines || [row.text]).forEach((line, i) => {
                    ctx.fillText(line, x + 12,
                        cy + 10 * scale + i * 20 * scale);
                });
                cy += timetableRowHeight(row) * scale;
            } else {
                ctx.fillStyle = "#000";
                const drawHalf = (ox, half) => {
                    if (!half) return;
                    setFont(ctx, Math.max(12.8, 15.5 * scale)); /* 密集時縮行距、保持字體 */
                    ctx.textAlign = "left";
                    ctx.fillText(half.time, ox + 12, cy + rowH / 2);
                    if (showFreq) {
                        ctx.textAlign = "right";
                        ctx.fillText(half.freq, ox + colW - 14, cy + rowH / 2);
                    }
                };
                drawHalf(x, row.left);
                if (dual) {
                    ctx.strokeStyle = "#bbb";
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.moveTo(x + colW, cy);
                    ctx.lineTo(x + colW, cy + rowH);
                    ctx.stroke();
                    drawHalf(x + colW, row.right);
                }
                cy += rowH;
            }
        });
        if (!stopped) cy += 6 * scale;
    });
    if (hidden > 0) {
        const message =
            `警告：尚有 ${hidden} 項時間表內容因空間不足未顯示`;
        const warnY = y + h - TIMETABLE_WARN_H - 4;
        ctx.fillStyle = COL.signRed;
        ctx.fillRect(x + 3, warnY, w - 6, TIMETABLE_WARN_H);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        setFont(ctx, fitFontSize(ctx, message, w - 24, 15, "bold", 10,
            true), "bold", true);
        ctx.fillText(message, x + w / 2, warnY + TIMETABLE_WARN_H / 2 + 1);
        reportDrawWarning(ctx, {
            type: "timetable-overflow", hidden,
            message: message + "，請縮減時間表內容後再匯出。"
        });
    }
}


/* 單向（回程不使用）收費表：只顯示去程資料。
   回程分段行（由X往頂部總站／X往頂部總站）隱藏；
   雙向 <-> 行若分段站屬去程，改寫成去程寫法保留，
   只屬回程則隱藏；雙向分段提示框亦唔顯示。
   原 fareText 唔改，恢復雙向即照舊顯示。 */
function visibleFareRows(project) {
    const fares = parseFares(project.fareText);
    if (project.layout !== "single") return fares;
    const norm = t => String(t || "").replace(/[\s　]/g, "");
    const normEn = t => String(t || "").toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
    const topTc = norm(project.terminusTop && project.terminusTop.tc);
    const bottomTc = norm(project.terminusBottom &&
        project.terminusBottom.tc);
    const topEn = normEn(project.terminusTop && project.terminusTop.en);
    const bottomEn = normEn(project.terminusBottom &&
        project.terminusBottom.en);
    if (!topTc || topTc === bottomTc) return fares;
    const stopNames = entries => new Set((entries || [])
        .filter(e => e && e.tc).map(e => norm(e.tc)));
    const outStops = stopNames(project.outbound);
    const inStops = stopNames(project.inbound);
    const destIsTop = dest => {
        const d = norm(dest);
        return d && (d === topTc || topTc.includes(d) || d.includes(topTc));
    };
    const destIsBottom = dest => {
        const d = norm(dest);
        return d && bottomTc &&
            (d === bottomTc || bottomTc.includes(d) || d.includes(bottomTc));
    };
    const out = [];
    fares.forEach(fare => {
        const tc = String(fare.tc || "").trim();
        if (tc.includes("<->")) {
            const from = tc.split("<->")[0].trim();
            if (inStops.has(norm(from)) && !outStops.has(norm(from)))
                return;
            const enFrom = String(fare.en || "").split("<->")[0].trim();
            out.push({ ...fare,
                tc: `由${from}往${project.terminusBottom.tc || ""}`,
                en: enFrom
                    ? `From ${enFrom} to ${project.terminusBottom.en || ""}`
                    : fare.en });
            return;
        }
        const m = tc.match(/^(?:由)?(.+?)往(.+)$/);
        if (m) {
            if (destIsTop(m[2]) && !destIsBottom(m[2])) return;
            out.push(fare);
            return;
        }
        const enM = String(fare.en || "").match(/^From\s+(.+?)\s+to\s+(.+)$/i);
        if (enM) {
            const d = normEn(enM[2]);
            if (d && topEn && (d === topEn || topEn.includes(d) ||
                d.includes(topEn)) &&
                !(bottomEn && (d === bottomEn || bottomEn.includes(d))))
                return;
            out.push(fare);
            return;
        }
        const startM = tc.match(/^(.+?)起$/);
        if (startM && inStops.has(norm(startM[1])) &&
            !outStops.has(norm(startM[1]))) return;
        out.push(fare);
    });
    return out;
}
function fareDualNoticeShown(project) {
    return project.fareMode === "dual" && project.layout !== "single";
}

function drawFareTable(ctx, project, x, y, w, h) {
    if (ctx.setGroup) ctx.setGroup("收費表");
    ctx.fillStyle = "#f9e784";
    roundRect(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = COL.brown;
    ctx.lineWidth = 2.2;
    roundRect(ctx, x, y, w, h, 8);
    ctx.stroke();

    /* 官方：標題同說明底色只到文字，其餘露出收費表黃色底 */
    ctx.fillStyle = COL.brown;
    ctx.fillRect(x + 6, y + 6, 106, 42);
    ctx.fillStyle = "#f2b879";
    ctx.fillRect(x + 118, y + 6, w - 124, 42);

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    setFont(ctx, 19, "bold", true);
    ctx.fillText("收費表", x + 12, y + 19);
    setFont(ctx, 14, "bold");
    ctx.fillText("FARETABLE", x + 12, y + 39);
    ctx.fillStyle = "#000";
    setFont(ctx, 11, "", true);
    const half = wrapLines(ctx,
        "十二歲以下小童及六十五歲或以上長者，可獲半價乘車優惠。Half fare for persons aged below 12 or aged 65 or above.",
        w - 132);
    half.slice(0, 3).forEach((line, i) => {
        ctx.fillText(line, x + 124, y + 13 + i * 14);
    });

    const fares = visibleFareRows(project);
    let cy = y + 54;
    /* 收費表上方白框備註：留空唔顯示，白底只到文字所及 */
    let fareNoteH = 0;
    if (project.fareNoteText && project.fareNoteText.trim()) {
        setFont(ctx, 15, "", true);
        const noteLines = wrapLines(ctx, project.fareNoteText.trim(), w - 64);
        const noteW = Math.min(w - 28,
            Math.max(...noteLines.map(l => ctx.measureText(l).width)) + 28);
        fareNoteH = noteLines.length * 20 + 22;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x + (w - noteW) / 2, cy + 8, noteW, fareNoteH - 14);
        ctx.fillStyle = "#555";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        noteLines.forEach((line, i) => {
            ctx.fillText(line, x + w / 2, cy + 8 + 14 + i * 20);
        });
        cy += fareNoteH;
    }
    /* 雙向分段收費提示白框 */
    let noticeH = 0;
    if (fareDualNoticeShown(project)) {
        noticeH = 66;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x + 14, cy + 8, w - 28, noticeH - 14);
        ctx.fillStyle = "#1a2a6b";
        ctx.textAlign = "center";
        setFont(ctx, 21, "bold", true);
        ctx.fillText("本線設有雙向分段收費", x + w / 2, cy + 26);
        setFont(ctx, 19, "bold", true);
        ctx.fillText("祇適用於現金繳付車資", x + w / 2, cy + 50);
        cy += noticeH;
    }
    if (!fares.length) {
        ctx.fillStyle = "rgba(0,0,0,.4)";
        ctx.textAlign = "center";
        setFont(ctx, 15);
        ctx.fillText("（收費表未填寫）", x + w / 2, cy + 34);
    }
    /* 行高按可用空間縮放；若縮至最細行高仍放不下所有收費行，
       不可靜默不畫：預留警告條位置，只畫放得下的行，
       其餘行數在圖上警告條寫明，並經 reportDrawWarning 通知
       （getDrawWarnings()／ctx.onWarning／console）。
       可用高度先扣除轉乘說明預留，避免收費行佔用其位置。 */
    const interchangeReserve = project.interchangeText &&
        project.interchangeText.trim() ? 90 : 8;
    const FARE_MIN_ROW_H = 36, FARE_MAX_ROW_H = 52, FARE_WARN_H = 24;
    const headerOverflow = cy > y + h - 4;
    const rowsAvail = (y + h - 4 - interchangeReserve) - cy;
    let rowH = fares.length
        ? Math.min(FARE_MAX_ROW_H, rowsAvail / fares.length)
        : FARE_MAX_ROW_H;
    let visibleFares = fares.length;
    if (fares.length && rowH < FARE_MIN_ROW_H) {
        rowH = FARE_MIN_ROW_H;
        visibleFares = Math.max(0, Math.min(fares.length,
            Math.floor((rowsAvail - FARE_WARN_H) / rowH)));
    }
    const hiddenFares = fares.length - visibleFares;
    const drawFareWarning = message => {
        const warnY = Math.max(y + 4,
            Math.min(cy, y + h - FARE_WARN_H - 4));
        ctx.fillStyle = COL.signRed;
        ctx.fillRect(x + 3, warnY, w - 6, FARE_WARN_H);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        setFont(ctx, fitFontSize(ctx, message, w - 24, 15, "bold", 10, true),
            "bold", true);
        ctx.fillText(message, x + w / 2, warnY + FARE_WARN_H / 2 + 1);
        cy = Math.max(cy, warnY + FARE_WARN_H);
    };
    let truncatedEn = 0;
    fares.slice(0, visibleFares).forEach((fare, i) => {
        const palette = project.sectionColors && project.sectionColors.length
            ? project.sectionColors : SECTION_COLORS;
        ctx.fillStyle = palette[i % palette.length];
        ctx.fillRect(x + 3, cy, w - 6, rowH);
        ctx.fillStyle = "#000";
        ctx.textAlign = "left";
        const descW = w - 130;
        /* 說明文字明體、跟底色置頂（唔置中）；金額數字維持黑體 */
        const tcSize = fitFontSize(ctx, fare.tc, descW, 16.5, i === 0 ? "bold" : "", 12, true);
        setFont(ctx, tcSize, i === 0 ? "bold" : "", true);
        ctx.fillText(fare.tc, x + 12, cy + 12);
        if (fare.en) {
            setFont(ctx, 11.5, "", true);
            const enLinesAll = wrapLines(ctx, titleCaseEn(fare.en), descW);
            if (enLinesAll.length > 2) truncatedEn++;
            enLinesAll.slice(0, 2).forEach((line, li) => {
                ctx.fillText(line, x + 12, cy + 28 + li * 13.5);
            });
        }
        ctx.textAlign = "right";
        const amtSize = fitFontSize(ctx, fare.amount, 118,
            Math.min(36, rowH * 0.72), "bold", 18);
        setFont(ctx, amtSize, "bold");
        ctx.fillText(fare.amount, x + w - 12, cy + rowH / 2 + 2);
        cy += rowH;
    });
    if (hiddenFares > 0) {
        const message =
            `警告：尚有 ${hiddenFares} 行收費因空間不足未顯示`;
        drawFareWarning(message);
        reportDrawWarning(ctx, {
            type: "fare-overflow", hidden: hiddenFares,
            total: fares.length,
            message: message + "，請縮減收費行數或內容後再匯出。"
        });
    }
    if (headerOverflow) {
        const message = "警告：收費表備註超出可用空間";
        if (!hiddenFares) drawFareWarning(message);
        reportDrawWarning(ctx, {
            type: "fare-header-overflow",
            message: message + "，請縮減備註內容後再匯出。"
        });
    }
    if (truncatedEn > 0) {
        reportDrawWarning(ctx, {
            type: "fare-en-truncated", hidden: truncatedEn,
            message: `警告：有 ${truncatedEn} 行收費英文說明超出兩行被截斷，請縮短英文說明。`
        });
    }

    if (project.interchangeText && project.interchangeText.trim()) {
        const boxY = cy + 10;
        const availH = y + h - boxY - 10;
        if (availH > 40) {
            /* 白底只到文字所及；盡量唔壓字，上下空間不足先縮細，
               文字唔可以溢出白底 */
            let size = 13.5, lines = [];
            while (size >= 9) {
                setFont(ctx, size, "", true);
                lines = wrapLines(ctx, project.interchangeText.trim(), w - 44);
                if (lines.length * (size * 1.4) + 18 <= availH) break;
                size -= 0.5;
            }
            const usedSize = Math.max(size, 9);
            const lineH = usedSize * 1.4;
            const boxH = Math.min(availH, lines.length * lineH + 18);
            setFont(ctx, usedSize, "", true);
            const boxW = Math.min(w - 24,
                Math.max(...lines.map(l => ctx.measureText(l).width)) + 20);
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(x + 12, boxY, boxW, boxH);
            ctx.fillStyle = "#000";
            ctx.textAlign = "left";
            ctx.textBaseline = "top";
            const shownLines = lines.slice(0,
                Math.max(0, Math.floor((boxH - 14) / lineH)));
            shownLines.forEach((line, i) => {
                ctx.fillText(line, x + 22, boxY + 9 + i * lineH);
            });
            ctx.textBaseline = "middle";
            if (shownLines.length < lines.length) {
                reportDrawWarning(ctx, {
                    type: "interchange-truncated",
                    hidden: lines.length - shownLines.length,
                    message: `警告：轉乘優惠說明有 ${lines.length - shownLines.length} 行因空間不足未顯示，請縮減內容。`
                });
            }
        } else {
            const message = "警告：轉乘優惠說明因空間不足未顯示";
            if (!hiddenFares && !headerOverflow) drawFareWarning(message);
            reportDrawWarning(ctx, {
                type: "interchange-overflow",
                message: message + "，請縮減收費行數或內容後再匯出。"
            });
        }
    }
}

function drawRightColumn(ctx, project, x, y, w, bottomY) {
    const headerH = drawRightHeader(ctx, project, x, y, w);
    let cy = y + headerH + 8;

    const hasDate = !!(project.effectiveDate && project.effectiveDate.trim());
    /* 黃點說明格底與左方白底總站齊底（bottomY）；
       熱線／網址底與左方綠色說明齊底（bottomY+40） */
    const bottomFixed = (hasDate ? 62 + 6 : 0) + 6 + 34;
    const avail = bottomY - cy - bottomFixed;
    const fareRows = visibleFareRows(project).length;
    /* 收費表上方備註高度亦須計入，否則備註會擠走收費行 */
    let fareNoteNeeded = 0;
    if (project.fareNoteText && project.fareNoteText.trim()) {
        setFont(ctx, 15, "", true);
        fareNoteNeeded =
            wrapLines(ctx, project.fareNoteText.trim(), w - 64).length * 20 + 22;
    }
    const fareNeeded = 54 + fareNoteNeeded +
        (fareDualNoticeShown(project) ? 66 : 0) + fareRows * 44 +
        (project.interchangeText && project.interchangeText.trim() ? 90 : 8);
    const timetableH = Math.min(measureTimetable(project, ctx, w),
        Math.max(240, avail - Math.max(220, fareNeeded)));
    drawTimetable(ctx, project, x, cy, w, timetableH);
    cy += timetableH + 8;
    const fareH = bottomY - bottomFixed - cy;
    drawFareTable(ctx, project, x, cy, w, fareH);
    cy += fareH + 6;
    if (ctx.setGroup) ctx.setGroup("生效日期及熱線");

    if (hasDate) {
        ctx.fillStyle = COL.signRed;
        ctx.fillRect(x, cy, w, 62);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const label = "本路線資料生效日期： ";
        const dateText = project.effectiveDate.trim();
        const size = fitFontSize(ctx, label + dateText, w - 24, 21, "", 13, true);
        setFont(ctx, size, "", true);
        ctx.fillText(label, x + 12, cy + 18);
        const labelW = ctx.measureText(label).width;
        setFont(ctx, size);
        ctx.fillText(dateText, x + 12 + labelW, cy + 18);
        cy += 62 + 6;
    }

    cy = bottomY - 34;
    ctx.fillStyle = COL.olive;
    ctx.fillRect(x, cy, w, 34);
    ctx.fillStyle = "#ffe600";
    ctx.beginPath();
    ctx.arc(x + 18, cy + 17, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#000";
    ctx.textAlign = "left";
    setFont(ctx, 13.5);
    ctx.fillText("表示此街道或地點附近有中途站", x + 34, cy + 11);
    setFont(ctx, 10.5);
    ctx.fillText("Indicates there is an en-route stop on this road or close to this landmark.", x + 34, cy + 25);
    cy = bottomY + 6;

    ctx.strokeStyle = "#222";
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x, cy, w - 132, 34);
    ctx.fillStyle = "#000";
    setFont(ctx, 12);
    ctx.fillText(project.hotlineTc != null ? project.hotlineTc : "乘客諮詢熱線", x + 8, cy + 11);
    setFont(ctx, 9.5);
    ctx.fillText(project.hotlineEn != null ? project.hotlineEn : "Passenger Enquiry Hotline", x + 8, cy + 26);
    ctx.textAlign = "right";
    setFont(ctx, 19, "bold");
    ctx.fillText(project.hotlineNumber != null ? project.hotlineNumber : "2745 4466", x + w - 142, cy + 18);
    ctx.fillStyle = COL.brown;
    ctx.fillRect(x + w - 126, cy, 126, 34);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    const websiteText = project.websiteText != null ? project.websiteText : "www.kmb.hk";
    setFont(ctx, fitFontSize(ctx, websiteText, 118, 17, "bold", 10), "bold");
    ctx.fillText(websiteText, x + w - 63, cy + 18);
}

/* ---------------- 主繪圖 ---------------- */

function drawClassicRouteMap(ctx, project) {
    drawRouteDiagram(ctx, project, 8, 8, 540, 1262);
    drawRightColumn(ctx, project, 556, 8, 390, 1262);
}


/* ---------------- 九巴夜水晶款（試行） ----------------
   單向面板：終點在上、起點在下、車站由下至上；
   左欄開出時間／轉乘優惠，右欄站序＋地區標籤＋車資欄。
   主色按目的地地區：新界西綠、九龍西紫、九龍東藍、
   新界東橙、港島紅（網友評價＋實物圖互證）。 */
const NC_DISTRICTS = [
    { color: "#009a44", names: { "荃灣":"Tsuen Wan","葵涌":"Kwai Chung","青衣":"Tsing Yi","屯門":"Tuen Mun","元朗":"Yuen Long","天水圍":"Tin Shui Wai","深井":"Sham Tseng","汀九":"Ting Kau","小欖":"Siu Lam","大欖":"Tai Lam","掃管笏":"So Kwun Wat","洪水橋":"Hung Shui Kiu","錦田":"Kam Tin","石崗":"Shek Kong","青山灣":"Castle Peak Bay","黃金海岸":"Gold Coast","麗城":"Belvedere","荃威":"Allway","海濱":"Riviera","灣景":"Bayview" } },
    { color: "#7d3c98", names: { "深水埗":"Sham Shui Po","長沙灣":"Cheung Sha Wan","荔枝角":"Lai Chi Kok","美孚":"Mei Foo","旺角":"Mong Kok","太子":"Prince Edward","油麻地":"Yau Ma Tei","佐敦":"Jordan","尖沙咀":"Tsim Sha Tsui","大角咀":"Tai Kok Tsui","石硤尾":"Shek Kip Mei","奧運":"Olympic","南昌":"Nam Cheong","柯士甸":"Austin","西九龍":"West Kowloon","九龍塘":"Kowloon Tong","又一城":"Festival Walk","長荔街":"Cheung Lai St.","昌華街":"Cheung Wah St.","元州邨":"Un Chau Estate","蘇屋":"So Uk","白田":"Pak Tin","澤安":"Chak On" } },
    { color: "#2e6fb7", names: { "觀塘":"Kwun Tong","九龍灣":"Kowloon Bay","牛頭角":"Ngau Tau Kok","藍田":"Lam Tin","油塘":"Yau Tong","鑽石山":"Diamond Hill","黃大仙":"Wong Tai Sin","秀茂坪":"Sau Mau Ping","順利":"Shun Lee","彩虹":"Choi Hung","樂富":"Lok Fu","九龍城":"Kowloon City","土瓜灣":"To Kwa Wan","紅磡":"Hung Hom","何文田":"Ho Man Tin","啟德":"Kai Tak","新蒲崗":"San Po Kong","慈雲山":"Tsz Wan Shan","竹園":"Chuk Yuen","橫頭磡":"Wang Tau Hom","坪石":"Ping Shek","麗港城":"Laguna City","茶果嶺":"Cha Kwo Ling","將軍澳":"Tseung Kwan O","坑口":"Hang Hau","寶琳":"Po Lam","調景嶺":"Tiu Keng Leng","康城":"LOHAS Park","平田":"Ping Tin","安達":"On Tat","安泰":"On Tai","德福":"Telford","淘大":"Amoy","啟業":"Kai Yip","麗晶":"Richland","宏照道":"Wang Chiu Rd." } },
    { color: "#f28c28", names: { "沙田":"Sha Tin","馬鞍山":"Ma On Shan","大埔":"Tai Po","粉嶺":"Fanling","上水":"Sheung Shui","大圍":"Tai Wai","火炭":"Fo Tan","石門":"Shek Mun","烏溪沙":"Wu Kai Sha","西貢":"Sai Kung","大學":"University","太和":"Tai Wo","第一城":"City One","禾輋":"Wo Che","瀝源":"Lek Yuen","黃泥頭":"Wong Nai Tau","廣源":"Kwong Yuen","愉翠":"Yu Chui","耀安":"Yiu On","恆安":"Heng On","頌安":"Chung On","利安":"Lee On","錦英":"Kam Ying","錦龍":"Kam Lung","海栢":"Bayshore","富安":"Chevalier","亞公角":"A Kung Kok","欣安":"Yan On","帝堡城":"Castello","小瀝源":"Siu Lek Yuen","水泉澳":"Shui Chuen O","顯徑":"Hin Keng","秦石":"Chun Shek","新翠":"Sun Chui","隆亨":"Lung Hang","美林":"May Shing","美田":"Mei Tin","大埔墟":"Tai Po Market","廣福":"Kwong Fuk","富善":"Fu Shin","富亨":"Fu Heng","富蝶":"Fu Tip","皇后山":"Queen's Hill","聯和墟":"Luen Wo Hui","清河":"Ching Ho","祥華":"Cheung Wah","華明":"Wah Ming","雍盛":"Yung Shing","太平邨":"Tin Ping Estate","天平":"Tin Ping" } },
    { color: "#e60012", names: { "中環":"Central","上環":"Sheung Wan","西環":"Sai Wan","堅尼地城":"Kennedy Town","灣仔":"Wan Chai","銅鑼灣":"Causeway Bay","天后":"Tin Hau","北角":"North Point","鰂魚涌":"Quarry Bay","太古":"Tai Koo","筲箕灣":"Shau Kei Wan","柴灣":"Chai Wan","杏花邨":"Heng Fa Chuen","金鐘":"Admiralty","香港仔":"Aberdeen","鴨脷洲":"Ap Lei Chau","海怡":"South Horizons","黃竹坑":"Wong Chuk Hang","香港大學":"HKU","西營盤":"Sai Ying Pun","會展":"Exhibition Centre","跑馬地":"Happy Valley","大坑":"Tai Hang","掃桿埔":"So Kon Po","勵德":"Lai Tak","薄扶林":"Pok Fu Lam","置富":"Chi Fu","華富":"Wah Fu","田灣":"Tin Wan","石排灣":"Shek Pai Wan","利東":"Lei Tung","海怡半島":"South Horizons","海洋公園":"Ocean Park","赤柱":"Stanley","淺水灣":"Repulse Bay","小西灣":"Siu Sai Wan","愛秩序灣":"Aldrich Bay","西灣河":"Sai Wan Ho","炮台山":"Fortress Hill","寶馬山":"Braemar Hill","雲景道":"Cloud View Rd.","港澳碼頭":"Macau Ferry","渡輪碼頭":"Ferry Piers","香港站":"Hong Kong Station" } }
];
function ncDistrictOf(tc) {
    const name = String(tc || "");
    let best = null;
    NC_DISTRICTS.forEach(d => {
        Object.keys(d.names).forEach(k => {
            if (name.includes(k) && (!best || k.length > best.tc.length))
                best = { tc: k, en: d.names[k], color: d.color };
        });
    });
    return best;
}
function ncQrPattern(ctx, x, y, s, seedText) {
    /* 裝飾用 QR 圖案（連結未定，唔冒充官方連結） */
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, y, s, s);
    const n = 25, cell = s / n;
    let seed = 7;
    String(seedText || "").split("").forEach(c => {
        seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
    });
    const rnd = () => {
        seed = (seed * 1103515245 + 12345) >>> 0;
        return (seed >> 16) & 1;
    };
    ctx.fillStyle = "#1a8a3c";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        const finder = (r < 8 && c < 8) || (r < 8 && c >= n - 8) ||
            (r >= n - 8 && c < 8);
        if (!finder && rnd())
            ctx.fillRect(x + c * cell, y + r * cell, cell, cell);
    }
    const finderAt = (fx, fy) => {
        ctx.fillStyle = "#1a8a3c";
        ctx.fillRect(x + fx * cell, y + fy * cell, 7 * cell, 7 * cell);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x + (fx + 1) * cell, y + (fy + 1) * cell, 5 * cell, 5 * cell);
        ctx.fillStyle = "#1a8a3c";
        ctx.fillRect(x + (fx + 2) * cell, y + (fy + 2) * cell, 3 * cell, 3 * cell);
    };
    finderAt(0, 0); finderAt(n - 7, 0); finderAt(0, n - 7);
}

/* 夜水晶字體：英文／數字 Helvetica（Windows Arial／Arial Narrow），
   中文思源黑體（Noto Sans CJK TC）／蒙納黑體（MHei）；逐字 fallback，
   中英混排時英文仍用 Helvetica、中文仍用黑體，不用明體。 */
const NC_FONT = 'Helvetica,"Helvetica Neue",Arial,"Arial Narrow",' +
    '"Noto Sans CJK TC","Noto Sans TC","MHei HK","MHei",' +
    '"Microsoft JhengHei","PingFang TC",sans-serif';
function setNcFont(ctx, size, weight) {
    ctx.font = `${weight || ""} ${size}px ${NC_FONT}`.trim();
}
function fitNcFontSize(ctx, text, maxWidth, baseSize, weight, minSize) {
    let size = baseSize;
    setNcFont(ctx, size, weight);
    while (size > (minSize || 9) && ctx.measureText(text).width > maxWidth) {
        size -= 1;
        setNcFont(ctx, size, weight);
    }
    return size;
}


/* 夜水晶方向／站序行／時間表組別：高度計算與繪圖共用，
   確保預覽、PNG、SVG、A4 PDF 尺寸一致。 */
function ncEntries(project) {
    let entries = (project.outbound || []).slice();
    let origin = project.terminusTop || { tc: "", en: "" };
    let dest = project.terminusBottom || { tc: "", en: "" };
    if (!entries.length && (project.inbound || []).length) {
        entries = project.inbound.slice();
        origin = project.terminusBottom || origin;
        dest = project.terminusTop || dest;
    }
    if (project.layout === "circular" && (project.inbound || []).length)
        entries = entries.concat(project.inbound.slice(1));
    return { entries, origin, dest };
}
function ncRows(entries) {
    const stopTypes = ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"];
    const travel = [];
    const boundaries = [];
    entries.forEach(e => {
        if (e.type === "section") { boundaries.push(travel.length); return; }
        travel.push(e);
    });
    const showLabels = travel.length <= 55;
    const rows = [];
    let lastDistrict = null;
    travel.forEach((e, i) => {
        const d = stopTypes.includes(e.type) ? ncDistrictOf(e.tc) : null;
        if (showLabels && d && lastDistrict && d.tc !== lastDistrict.tc)
            rows.push({ kind: "label", district: d, travelIdx: i });
        if (d) lastDistrict = d;
        rows.push({ kind: "stop", entry: e, travelIdx: i, district: d });
    });
    if (showLabels && lastDistrict &&
        (!rows.length || rows[rows.length - 1].kind !== "label"))
        rows.push({ kind: "label", district: lastDistrict,
            travelIdx: travel.length });
    rows.reverse();
    return { travel, boundaries, rows };
}
function ncTimetableGroups(project) {
    const sections = parseTimetable(project.timetableText);
    const ttHalfKey = (!(project.outbound || []).length &&
        (project.inbound || []).length &&
        project.layout !== "circular") ? "right" : "left";
    const ttHalf = r => (r[ttHalfKey] && r[ttHalfKey].time)
        ? r[ttHalfKey] : r.left;
    const sectionItems = sections.map(sec => {
        const items = [];
        let lastEnd = "";
        sec.rows.forEach(r => {
            if (r.kind !== "row") { items.push(r); return; }
            const half = ttHalf(r);
            if (!half || !half.time) return;
            items.push({ kind: "row", half });
            const m = half.time.match(/-\s*(\d{1,2}:\d{2})\s*$/);
            lastEnd = (half.freq && m) ? m[1] : "";
        });
        if (lastEnd && !items.some(it => it.kind === "row" &&
            it.half.time.replace(/\s*-.*$/, "").trim() === lastEnd))
            items.push({ kind: "end", time: lastEnd });
        return { sec, items,
            hasFreq: items.some(it => it.kind === "row" && it.half.freq) };
    });
    const normTtTitle = t => String(t || "").replace(
        /(星期[一二三四五六日])至星期([一二三四五六日])/g, "$1至$2");
    const ttSig = s => JSON.stringify(s.items.map(it =>
        it.kind === "row" ? ["r", it.half.time, it.half.freq || ""]
        : it.kind === "end" ? ["e", it.time] : [it.kind, it.text || ""]));
    const mergedItems = [];
    sectionItems.forEach(s => {
        const title = normTtTitle(s.sec.title);
        if (/星期六[、，]日及/.test(title)) {
            mergedItems.push({ ...s, titles: [
                "星期六 Saturdays",
                "星期日及假期 Sundays & Holidays"] });
            return;
        }
        const prev = mergedItems[mergedItems.length - 1];
        if (prev && prev.titles.length === 1 &&
            /星期六/.test(prev.titles[0]) && !/星期日/.test(prev.titles[0]) &&
            /星期日/.test(title) && ttSig(prev) === ttSig(s)) {
            prev.titles.push(title);
            return;
        }
        mergedItems.push({ ...s, titles: title ? [title] : [] });
    });
    return mergedItems;
}
/* 夜水晶高度：介乎舊款 1320 與 2000 之間，按內容動態決定。
   站少向 1320 縮；站多／左欄時間表長向 2000 伸。
   理想行高 38px（字體約 17px）；縮至 1320 仍有空間時，
   繪圖將行高平均拉開填滿，不在底部留一大片空白。 */
const NC_MIN_H = 1320, NC_MAX_H = 2000, NC_IDEAL_ROW_H = 38;
function ncTimetableHeight(groups, ttRowH) {
    return 58 + groups.reduce((n, s) =>
        n + 34 * Math.max(1, s.titles.length) +
        (s.hasFreq ? 42 : 6) +
        s.items.reduce((m, it) => m + (it.kind === "remark" ? 34 : ttRowH), 0) +
        10, 0) + Math.max(0, groups.length - 1) * 12 + 8;
}
function ncHeight(project) {
    const { entries } = ncEntries(project);
    const { rows } = ncRows(entries);
    const overhead = 192 + 52; /* 標題列以上＋底部小字 */
    const rowsNeeded = rows.length * NC_IDEAL_ROW_H;
    const ttNeeded = ncTimetableHeight(ncTimetableGroups(project), 28);
    const interchange = String(project.interchangeText || "").trim();
    const leftNeeded = ttNeeded + (interchange ? 14 + 220 : 0) + 76;
    const bodyNeeded = Math.max(rowsNeeded, leftNeeded, NC_MIN_H - overhead);
    return Math.max(NC_MIN_H,
        Math.min(NC_MAX_H, Math.round(bodyNeeded + overhead)));
}

function drawNightCrystalRouteMap(ctx, project) {
    if (ctx.setGroup) ctx.setGroup("夜水晶路線圖");
    /* 闊 954，高度 1320–2000 按站數／左欄內容動態決定。 */
    const W = 954, H = ncHeight(project), M = 28;
    /* 方向：去程為主（終點＝底部總站）；無去程用回程 */
    const { entries, origin, dest } = ncEntries(project);
    const destDistrict = ncDistrictOf(dest.tc);
    const mainColor = destDistrict ? destDistrict.color : "#009a44";

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = "middle";

    /* 頂部熱線列 */
    ctx.fillStyle = "#1a3a8a";
    ctx.textAlign = "right";
    setNcFont(ctx, 17, "bold");
    ctx.fillText(project.hotlineTc || "顧客服務熱線", W - M - 330, 34);
    setNcFont(ctx, 12);
    ctx.fillText("Customer Service Hotline", W - M - 330, 54);
    ctx.fillStyle = "#1a3a8a";
    setNcFont(ctx, 34, "bold");
    ctx.fillText(project.hotlineNumber || "2745 4466", W - M - 150, 44);
    if (!project.logoBlank && logoImage && logoImage.complete &&
        logoImage.naturalWidth) {
        const dw = 140, dh = dw * logoImage.naturalHeight /
            logoImage.naturalWidth;
        ctx.drawImage(logoImage, W - M - dw, 44 - dh / 2, dw, dh);
    } else if (!project.logoBlank) {
        ctx.fillStyle = COL.signRed;
        ctx.textAlign = "right";
        setNcFont(ctx, 38, "bold italic");
        ctx.fillText("KMB", W - M, 44);
    }
    ctx.strokeStyle = COL.signRed;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(M, 70); ctx.lineTo(W - M, 70); ctx.stroke();

    /* 標題列：路線號碼白框＋目的地＋QR */
    const titleY = 78, titleH = 100;
    ctx.fillStyle = mainColor;
    roundRect(ctx, M, titleY, W - M * 2, titleH, 10);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, M + 8, titleY + 8, 252, titleH - 16, 8);
    ctx.fill();
    ctx.fillStyle = "#000";
    ctx.textAlign = "center";
    const routeNo = project.routeNo || "";
    setNcFont(ctx, fitNcFontSize(ctx, routeNo, 236, 76, "bold", 30), "bold");
    ctx.fillText(routeNo, M + 134, titleY + titleH / 2 + 2);
    const shownDest = displayEntry(dest);
    ctx.fillStyle = "#ffffff";
    const destTc = shownDest.tc || "";
    setNcFont(ctx, fitNcFontSize(ctx, destTc, 430, 58, "bold", 24),
        "bold");
    ctx.fillText(destTc, M + 268 + 225, titleY + 36);
    const destEn = titleCaseEn(shownDest.en || "");
    setNcFont(ctx, fitNcFontSize(ctx, destEn, 430, 27, "", 13));
    ctx.fillText(destEn, M + 268 + 225, titleY + 76);
    ncQrPattern(ctx, W - M - 96, titleY + 9, 82, routeNo + destTc);

    const bodyY = titleY + titleH + 14;
    const bodyBottom = H - 52;
    const leftX = M, leftW = 272;
    const rightX = M + leftW + 16, rightW = W - M - rightX;
    const fareW = 128;
    const stopAreaW = rightW - fareW;
    const lineX = rightX + stopAreaW - 34;

    /* 站序行（由上至下＝終點至起點）＋地區標籤 */
    const { travel, boundaries, rows } = ncRows(entries);
    const stopTypes = ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"];
    /* 行高平均分佈填滿全高：縮至 1320 仍有空間時站距拉開，
       不在底部留空白；極少站時行高封頂 72 並上下置中，
       避免白色站帶過分誇張。 */
    const availH = bodyBottom - bodyY;
    const rowH = Math.min(72, availH / Math.max(1, rows.length));
    const rowTop = bodyY + (availH - rowH * rows.length) / 2;
    const fontTc = Math.max(10, Math.min(20, rowH * 0.46));
    const rowY = i => rowTop + i * rowH;
    const travelRowCenter = {};
    rows.forEach((r, i) => {
        if (r.kind === "stop") travelRowCenter[r.travelIdx] = rowY(i) + rowH / 2;
    });

    /* 右欄底色＋車資欄 */
    ctx.fillStyle = "#dcebc8";
    roundRect(ctx, rightX, bodyY, rightW, bodyBottom - bodyY, 8);
    ctx.fill();
    const fareX = rightX + stopAreaW;
    ctx.fillStyle = "#f4f8fc";
    ctx.fillRect(fareX, bodyY, fareW, bodyBottom - bodyY);
    ctx.strokeStyle = "#7fb2d9";
    ctx.lineWidth = 2;
    ctx.strokeRect(fareX, bodyY, fareW, bodyBottom - bodyY);
    ctx.fillStyle = "#1a3a8a";
    ctx.textAlign = "center";
    setNcFont(ctx, 15, "bold");
    ctx.fillText("車資 Fare", fareX + fareW / 2, bodyY + 16);
    ctx.fillText("車資 Fare", fareX + fareW / 2, bodyBottom - 16);

    /* 路線直線：本站（預設起點）以上紅色、以下灰色 */
    const hereIdx = 0;
    const hereY = travelRowCenter[hereIdx] != null
        ? travelRowCenter[hereIdx] : bodyBottom - rowH / 2;
    ctx.strokeStyle = "#b9b9b9";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(lineX, hereY); ctx.lineTo(lineX, bodyBottom - 6); ctx.stroke();
    ctx.strokeStyle = COL.signRed;
    ctx.beginPath();
    ctx.moveTo(lineX, bodyY + 8); ctx.lineTo(lineX, hereY); ctx.stroke();
    /* 頂部箭嘴 */
    ctx.fillStyle = COL.signRed;
    ctx.beginPath();
    ctx.moveTo(lineX, bodyY - 2);
    ctx.lineTo(lineX - 9, bodyY + 16);
    ctx.lineTo(lineX + 9, bodyY + 16);
    ctx.closePath(); ctx.fill();

    /* 車站列 */
    rows.forEach((r, i) => {
        const y = rowY(i), cy = y + rowH / 2;
        if (r.kind === "label") {
            const d = r.district;
            ctx.fillStyle = d.color;
            const labelW = Math.min(320, stopAreaW - 90);
            ctx.beginPath();
            ctx.moveTo(rightX, y + 3);
            ctx.lineTo(rightX + labelW - rowH / 2, y + 3);
            ctx.arc(rightX + labelW - rowH / 2, cy, rowH / 2 - 3,
                -Math.PI / 2, Math.PI / 2);
            ctx.lineTo(rightX, y + rowH - 3);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.textAlign = "left";
            setNcFont(ctx, Math.min(24, rowH * 0.55), "bold");
            ctx.fillText(d.tc, rightX + 14, cy + 1);
            const tcW = ctx.measureText(d.tc).width;
            setNcFont(ctx, Math.min(19, rowH * 0.44));
            ctx.fillText(d.en, rightX + 22 + tcW, cy + 1);
            return;
        }
        const e = displayEntry(r.entry);
        const isStop = stopTypes.includes(r.entry.type);
        if (isStop) {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(rightX + 26, y + rowH * 0.14,
                stopAreaW - 26 - 44, rowH * 0.72);
        }
        ctx.fillStyle = "#000";
        ctx.textAlign = "left";
        const tc = e.tc || "";
        setNcFont(ctx, fitNcFontSize(ctx, tc, stopAreaW * 0.44, fontTc, "", 8),
            "");
        ctx.fillText(tc, rightX + 36, cy + 1);
        const en = titleCaseEn(e.en || "");
        if (en) {
            ctx.textAlign = "right";
            setNcFont(ctx, fitNcFontSize(ctx, en, stopAreaW * 0.46,
                fontTc * 0.78, "", 7));
            ctx.fillText(en, lineX - 26, cy + 1);
        }
        if (r.entry.type === "mtr" || isMtrStationName(r.entry.tc))
            drawIcon(ctx, "mtr", rightX + 13, cy, Math.min(24, rowH * 0.7));
        if (!isStop && ["tunnel", "highway", "bbi"].includes(r.entry.type))
            drawIcon(ctx, r.entry.type, lineX, cy, Math.min(26, rowH * 0.8));
        if (isStop) {
            ctx.fillStyle = "#000";
            ctx.beginPath();
            ctx.moveTo(lineX - 17, cy + 7);
            ctx.lineTo(lineX - 17, cy - 7);
            ctx.lineTo(lineX - 5, cy);
            ctx.closePath(); ctx.fill();
        }
        if (r.travelIdx === hereIdx && isStop) {
            ctx.fillStyle = COL.signRed;
            ctx.beginPath();
            ctx.arc(lineX, cy, 13, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#ffd400";
            ctx.beginPath();
            ctx.arc(lineX, cy, 8, 0, Math.PI * 2); ctx.fill();
        }
    });

    /* 車資分段：金額置於該段中間 */
    const fares = parseFares(project.fareText);
    const amounts = fares.map(f => f.amount).filter(Boolean);
    const segEdgesTravel = [0, ...boundaries.filter(b => b > 0 &&
        b < travel.length), travel.length];
    const segCount = segEdgesTravel.length - 1;
    const segAmounts = amounts.slice(0, segCount);
    while (segAmounts.length < segCount) segAmounts.push("");
    for (let s = 0; s < segCount; s++) {
        const fromIdx = segEdgesTravel[s], toIdx = segEdgesTravel[s + 1] - 1;
        const yBottom = travelRowCenter[fromIdx] != null
            ? travelRowCenter[fromIdx] + rowH / 2 : bodyBottom;
        const yTop = travelRowCenter[toIdx] != null
            ? travelRowCenter[toIdx] - rowH / 2 : bodyY;
        if (s > 0) {
            ctx.strokeStyle = "#7fb2d9";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(fareX, yBottom); ctx.lineTo(fareX + fareW, yBottom);
            ctx.stroke();
        }
        if (segAmounts[s]) {
            ctx.fillStyle = "#333";
            ctx.textAlign = "center";
            setNcFont(ctx, Math.max(20, Math.min(32, rowH * 1.1)));
            ctx.fillText(segAmounts[s], fareX + fareW / 2,
                (yTop + yBottom) / 2);
        }
    }

    /* 左欄：開出時間（時鐘右方直接寫 xxx開出／From xxx，
       無「服務時間」字眼；中文 regular，不用 bold）。
       時間表按實物圖：星期一至五／星期六／星期日及假期
       各自一個白底格仔，標題中英文完整（Mondays to Fridays、
       Sundays & Holidays），格內有小時鐘＋班次（分鐘）／
       Freq. (minutes) 表頭。 */
    let ly = bodyY;
    const shownOrigin = displayEntry(origin);
    const interchange = String(project.interchangeText || "").trim();
    /* 標題拆中英：英文由第一個英文字母起整段保留，
       不可逐字 split（舊版只剩 Mondays／Sundays） */
    const splitTtTitle = title => {
        const t = String(title || "").trim();
        const i = t.search(/[A-Za-z]/);
        if (i < 0) return { tc: t, en: "" };
        return { tc: t.slice(0, i).trim(), en: t.slice(i).trim() };
    };
    const mergedItems = ncTimetableGroups(project);
    const ttHeaderH = 34, ttSubH = 42, ttGap = 12;
    /* 星期標題幾何（跟原版）：中文首三字剛好去到格內小時鐘
       12 點分針（即時鐘中心），時鐘中心同時對正下方具體時間
       xx:xx 的冒號；英文高度為中文四分之三，底線與中文對齊。
       中文基準 18px、英文 13.5px；標題太長時整組按比例縮細，
       三者關係不變。 */
    const ttBoxX = leftX + 8, ttBoxW = leftW - 16;
    let ttTitleTcSize = 18;
    mergedItems.forEach(({ titles }) => titles.forEach(title => {
        const { tc, en } = splitTtTitle(title);
        setNcFont(ctx, 18);
        const tcW18 = ctx.measureText(tc).width;
        setNcFont(ctx, 13.5);
        const enW12 = en ? ctx.measureText(en).width : 0;
        const total18 = tcW18 + (en ? 6 + enW12 : 0);
        if (total18 > ttBoxW - 20)
            ttTitleTcSize = Math.min(ttTitleTcSize,
                18 * (ttBoxW - 20) / total18);
    }));
    ttTitleTcSize = Math.max(11, ttTitleTcSize);
    const ttTitleEnSize = ttTitleTcSize * 3 / 4;
    const ttClockCx = ttBoxX + 10 + ttTitleTcSize * 3;
    let ttRowH = 32;
    /* 時間表欄高跟隨動態高度：預留轉乘優惠與「您在此」，
       行高可由 32 縮至 23 遷就較短的圖。 */
    const ttAvail = Math.max(220,
        bodyBottom - bodyY - 76 - (interchange ? 190 : 0));
    const calcTtH = () => ncTimetableHeight(mergedItems, ttRowH);
    while (calcTtH() > ttAvail && ttRowH > 23) ttRowH -= 1;
    const ttH = Math.min(ttAvail, calcTtH());
    ctx.fillStyle = "#ededed";
    roundRect(ctx, leftX, ly, leftW, ttH, 8);
    ctx.fill();
    ctx.strokeStyle = "#b9b9b9";
    ctx.lineWidth = 1.6;
    roundRect(ctx, leftX, ly, leftW, ttH, 8);
    ctx.stroke();
    const originTc = `${shownOrigin.tc || ""}開出`;
    const originTcSize = fitNcFontSize(ctx, originTc, leftW - 70, 20, "", 11);
    ctx.strokeStyle = "#c8102e";
    /* 時鐘線條粗幼與右方「xxx開出」regular 字體筆劃相若：
       約字號 15%（20px 字約 3px），長名縮字時同步略減 */
    ctx.lineWidth = Math.max(2.2, originTcSize * 0.15);
    ctx.lineCap = "round";
    roundRect(ctx, leftX + 10, ly + 10, 40, 40, 7);
    ctx.stroke();
    /* 時鐘圓貼近外方框（間距少），時分針指 9:00：
       分針向上（長）、時針向左（短） */
    ctx.beginPath();
    ctx.arc(leftX + 30, ly + 30, 17, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(leftX + 30, ly + 30); ctx.lineTo(leftX + 30, ly + 17);
    ctx.moveTo(leftX + 30, ly + 30); ctx.lineTo(leftX + 21, ly + 30);
    ctx.stroke();
    ctx.lineCap = "butt";
    ctx.fillStyle = "#000";
    ctx.textAlign = "left";
    setNcFont(ctx, originTcSize);
    ctx.fillText(originTc, leftX + 58, ly + 23);
    const originEn = `From ${titleCaseEn(shownOrigin.en || "")}`;
    setNcFont(ctx, fitNcFontSize(ctx, originEn, leftW - 70, 14, "", 9));
    ctx.fillText(originEn, leftX + 58, ly + 43);
    let ty = ly + 58;
    const ttBottom = ly + ttH - 8;
    mergedItems.forEach(({ titles, items, hasFreq }, secIdx) => {
        const boxX = ttBoxX, boxW = ttBoxW;
        const headH = ttHeaderH * Math.max(1, titles.length);
        const boxH = headH + (hasFreq ? ttSubH : 6) +
            items.reduce((m, it) => m + (it.kind === "remark" ? 34 : ttRowH), 0) + 10;
        if (ty + 40 > ttBottom) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(boxX, ty, boxW, Math.min(boxH, ttBottom - ty));
        ctx.strokeStyle = "#a8a8a8";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(boxX, ty, boxW, Math.min(boxH, ttBottom - ty));
        let cy = ty;
        titles.forEach(title => {
            const { tc, en } = splitTtTitle(title);
            ctx.fillStyle = timetableTitleColor(title);
            ctx.textAlign = "left";
            setNcFont(ctx, ttTitleTcSize);
            ctx.fillText(tc, boxX + 10, cy + ttHeaderH / 2 + 1);
            const tcW = ctx.measureText(tc).width;
            if (en) {
                /* 英文高度＝中文四分之三，底線與中文對齊 */
                setNcFont(ctx, ttTitleEnSize);
                ctx.fillText(en, boxX + 16 + tcW,
                    cy + ttHeaderH / 2 + 1 +
                    (ttTitleTcSize - ttTitleEnSize) * 0.35);
            }
            cy += ttHeaderH;
        });
        if (titles.length) {
            ctx.strokeStyle = "#c4c4c4";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(boxX, cy);
            ctx.lineTo(boxX + boxW, cy);
            ctx.stroke();
        }
        if (!titles.length) cy += ttHeaderH;
        const freqX = boxX + 118, freqW = boxW - 130;
        if (hasFreq) {
            /* 小時鐘（9:00）＋班次（分鐘）／Freq. (minutes)；
               時鐘中心＝星期中文首三字末端，亦對正時間冒號 */
            ctx.strokeStyle = "#555";
            ctx.lineWidth = 1.4;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.arc(ttClockCx, cy + ttSubH / 2, 11, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(ttClockCx, cy + ttSubH / 2);
            ctx.lineTo(ttClockCx, cy + ttSubH / 2 - 8);
            ctx.moveTo(ttClockCx, cy + ttSubH / 2);
            ctx.lineTo(ttClockCx - 6, cy + ttSubH / 2);
            ctx.stroke();
            ctx.lineCap = "butt";
            ctx.fillStyle = "#000";
            ctx.textAlign = "center";
            setNcFont(ctx, 17);
            ctx.fillText("班次（分鐘）", freqX + freqW / 2, cy + 13);
            setNcFont(ctx, 12.5);
            ctx.fillText("Freq. (minutes)", freqX + freqW / 2, cy + 31);
            cy += ttSubH;
        } else {
            cy += 6;
        }
        let alt = false;
        items.forEach(it => {
            if (cy + ttRowH > ttBottom + 4) return;
            if (it.kind === "notice") {
                ctx.fillStyle = "#d40000";
                ctx.textAlign = "left";
                setNcFont(ctx, fitNcFontSize(ctx, it.text, boxW - 20, 16, "", 10));
                ctx.fillText(it.text, boxX + 10, cy + ttRowH / 2);
                cy += ttRowH;
                return;
            }
            if (it.kind === "remark") {
                ctx.fillStyle = "#444";
                ctx.textAlign = "left";
                setNcFont(ctx, 12.5);
                wrapLines(ctx, it.text, boxW - 20).slice(0, 2).forEach(line => {
                    ctx.fillText(line, boxX + 10, cy + 10);
                    cy += 17;
                });
                return;
            }
            const half = it.kind === "end" ? { time: it.time, freq: "" } : it.half;
            if (half.freq && alt) {
                ctx.fillStyle = "#e3e3e3";
                ctx.fillRect(freqX, cy + 1, freqW, ttRowH - 2);
            }
            if (half.freq) alt = !alt;
            const timeText = half.time.replace(/\s*-\s*.*$/, "").trim();
            ctx.fillStyle = "#000";
            ctx.textAlign = "left";
            setNcFont(ctx, ttRowH < 28 ? 17 : 19);
            /* 時間冒號中心對正上方小時鐘中心（分針垂直線） */
            const colonIdx = timeText.indexOf(":");
            const timeX = colonIdx >= 0
                ? ttClockCx -
                    ctx.measureText(timeText.slice(0, colonIdx)).width -
                    ctx.measureText(":").width / 2
                : boxX + 30;
            if (/^0[0-3]:/.test(timeText)) {
                const moonX = Math.max(boxX + 5,
                    Math.min(boxX + 16, timeX - 24));
                ctx.fillStyle = "#1b2a6b";
                roundRect(ctx, moonX, cy + ttRowH / 2 - 8, 16, 16, 3);
                ctx.fill();
                ctx.fillStyle = "#ffd400";
                ctx.beginPath();
                ctx.arc(moonX + 8, cy + ttRowH / 2, 5.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#1b2a6b";
                ctx.beginPath();
                ctx.arc(moonX + 11, cy + ttRowH / 2 - 1.5, 4.6,
                    0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#000";
            }
            ctx.fillText(timeText, timeX, cy + ttRowH / 2 + 1);
            if (half.freq) {
                ctx.textAlign = "center";
                setNcFont(ctx, ttRowH < 28 ? 21 : 25);
                ctx.fillText(half.freq.replace(/-/g, " - "),
                    freqX + freqW / 2, cy + ttRowH / 2 + 1);
            }
            cy += ttRowH;
        });
        ty += boxH + ttGap;
    });
    ly += ttH + 14;

    /* 左欄：八達通轉乘優惠 */
    if (interchange && ly < bodyBottom - 170) {
        const boxH = Math.min(bodyBottom - 76 - ly, 360);
        ctx.strokeStyle = "#b9b9b9";
        ctx.lineWidth = 1.6;
        roundRect(ctx, leftX, ly, leftW, boxH, 8);
        ctx.stroke();
        ctx.fillStyle = "#000";
        ctx.textAlign = "left";
        setNcFont(ctx, 20, "bold");
        ctx.fillText("八達通轉乘優惠", leftX + 12, ly + 24);
        setNcFont(ctx, 13);
        ctx.fillText("Octopus Interchange Discount", leftX + 12, ly + 46);
        setNcFont(ctx, 14.5);
        let iy = ly + 72;
        interchange.split("\n").forEach(raw => {
            wrapLines(ctx, raw.trim(), leftW - 24).forEach(line => {
                if (iy < ly + boxH - 16) ctx.fillText(line, leftX + 12, iy);
                iy += 19;
            });
        });
        ly += boxH + 14;
    }

    /* 您在此＋生效日期 */
    const hereBaseY = bodyBottom - 30;
    ctx.fillStyle = COL.signRed;
    ctx.beginPath();
    ctx.arc(leftX + 14, hereBaseY, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffd400";
    ctx.beginPath();
    ctx.arc(leftX + 14, hereBaseY, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#000";
    ctx.textAlign = "left";
    setNcFont(ctx, 18, "bold");
    ctx.fillText("您在此", leftX + 34, hereBaseY - 8);
    setNcFont(ctx, 12);
    ctx.fillText("You are here", leftX + 34, hereBaseY + 12);
    if (project.effectiveDate) {
        setNcFont(ctx, 14);
        ctx.fillText(`生效日期 ${project.effectiveDate}`,
            leftX + 128, hereBaseY - 8);
        setNcFont(ctx, 11);
        ctx.fillText("Effective Date", leftX + 128, hereBaseY + 12);
    }

    /* 底部小字 */
    ctx.fillStyle = "#444";
    ctx.textAlign = "left";
    setNcFont(ctx, 12);
    ctx.fillText("十二歲以下小童可獲半價乘車優惠  Half fare for persons aged below 12",
        M, H - 30);
    ctx.fillText("編定班次將因交通情況或車務調動而作適當調整，恕不另行通知  Scheduled departures may be adjusted subject to traffic conditions without prior notice",
        M, H - 12);
}

/* 路線圖款式註冊表：新增款式只需在此登記 id／名稱／尺寸／繪圖函數，
   預覽選擇器、草稿、資料庫、分享及下載會自動跟隨；1–10 部份不變。
   未知 id（例如舊版開啟新款資料）一律退回現行款，不出錯。 */
const ROUTE_MAP_STYLES = [
    { id: "classic", label: "現行款", width: PAGE.width,
      height: PAGE.height, draw: drawClassicRouteMap },
    { id: "night-crystal", label: "九巴夜水晶（試行）", width: 954,
      height: NC_MAX_H, dynamicHeight: ncHeight,
      draw: drawNightCrystalRouteMap }
];
function routeMapStyle(project) {
    const id = project && project.mapStyle;
    return ROUTE_MAP_STYLES.find(s => s.id === id) || ROUTE_MAP_STYLES[0];
}
function routeMapPage(project) {
    const s = routeMapStyle(project);
    return { width: s.width,
        height: s.dynamicHeight ? s.dynamicHeight(project) : s.height };
}

function drawRouteMap(ctx, project) {
    lastDrawWarnings = [];
    hideSupplement = !!project.hideSupplement;
    supplementOpts = window.LedAnnouncer
        ? LedAnnouncer._supplementOpts(project) : null;
    terminusSplit = !!project.terminusSplit;
    const style = routeMapStyle(project);
    const page = routeMapPage(project);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, page.width, page.height);
    style.draw(ctx, project);
}
