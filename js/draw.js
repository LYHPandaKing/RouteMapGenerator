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
    signChampagne: "#b9975b",
    lwbOrange: "#f26522",
    lwbBlue: "#003087",
    lwbYellow: "#ffe600",
    lwbLightBlue: "#0096d6",
    lwbPurple: "#6d1f8c"
};
/* 龍運系列路線牌底色／字色，站牌格仔用同一色值 */
const LWB_SIGN_STYLES = {
    lwbE: { bg: COL.lwbOrange, fg: "#ffffff" },
    lwbS: { bg: COL.lwbOrange, fg: COL.lwbBlue },
    lwbA: { bg: COL.lwbBlue, fg: COL.lwbYellow },
    lwbR: { bg: COL.lwbLightBlue, fg: "#ffffff" },
    lwbNA: { bg: "#111111", fg: COL.lwbYellow },
    lwbX: { bg: COL.lwbPurple, fg: COL.lwbYellow }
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
    const drawable = entries.filter(e =>
        e.type !== "section" && e.type !== "district");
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
        } else if (e.type !== "district") drawableIdx++;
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
            } else if (e.type !== "district") {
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
    const lwbStyle = LWB_SIGN_STYLES[colorName];
    ctx.fillStyle = colorName === "custom"
        ? (project.signCustomColor || "#000000")
        : lwbStyle ? lwbStyle.bg
        : colorName === "red" ? COL.signRed
        : colorName === "green" ? COL.signGreen
        : colorName === "premium" ? COL.signChampagne : COL.signBlack;
    ctx.fillRect(signX, y, signW, h);
    ctx.fillStyle = lwbStyle ? lwbStyle.fg : "#ffffff";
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


/* ---------------- 九巴夜水晶款 ----------------
   單向面板：終點在上、起點在下、車站由下至上；
   左欄開出時間／備註／轉乘優惠，右欄站序＋地區標籤＋車資欄。
   主色按目的地地區：新界西綠、九龍西紫、九龍東藍、
   新界東橙、港島紅。方向、「您在此」、地區標籤、QR、
   備註存於 project.nightCrystal，不影響 1–10 部份；一律標準款。 */
const NC_DISTRICTS = [
    { color: "#009a44", names: { "荃灣":"Tsuen Wan","葵涌":"Kwai Chung","青衣":"Tsing Yi","屯門":"Tuen Mun","元朗":"Yuen Long","天水圍":"Tin Shui Wai","深井":"Sham Tseng","汀九":"Ting Kau","小欖":"Siu Lam","大欖":"Tai Lam","掃管笏":"So Kwun Wat","洪水橋":"Hung Shui Kiu","錦田":"Kam Tin","石崗":"Shek Kong","黃金海岸":"Gold Coast","機場":"Airport","東涌":"Tung Chung","迪士尼":"Disneyland","港珠澳大橋":"HZMB","落馬洲":"Lok Ma Chau","皇崗":"Huanggang","古洞":"Kwu Tung","錦上路":"Kam Sheung Road","八鄉":"Pat Heung","青龍頭":"Tsing Lung Tau","馬灣":"Ma Wan","梅窩":"Mui Wo","大澳":"Tai O","昂坪":"Ngong Ping","塘福":"Tong Fuk","貝澳":"Pui O","長沙":"Cheung Sha","石壁":"Shek Pik","愉景灣":"Discovery Bay","欣澳":"Sunny Bay","深圳灣":"Shenzhen Bay","流浮山":"Lau Fau Shan","龍鼓灘":"Lung Kwu Tan","青嶼幹線":"Lantau Link","曾咀":"Tsang Tsui","南丫島":"Lamma Island","長洲":"Cheung Chau","索罟群島":"Soko Islands","分流":"Fan Lau","大澳":"Tai O","小蠔灣":"Siu Ho Wan" },
      centres: { "荃灣":[22.37171,114.11598],"葵涌":[22.36631,114.13101],"青衣":[22.35374,114.10672],"屯門":[22.3906,113.97536],"元朗":[22.44519,114.02776],"天水圍":[22.452,114.00299],"深井":[22.36693,114.0592],"汀九":[22.3703,114.07937],"小欖":[22.36628,114.01126],"大欖":[22.42013,114.06342],"掃管笏":[22.37334,114.00224],"洪水橋":[22.43421,113.99779],"錦田":[22.44029,114.06189],"石崗":[22.42643,114.10889],"黃金海岸":[22.3705,113.9925],"機場":[22.31337,113.93779],"東涌":[22.28932,113.93882],"迪士尼":[22.31639,114.04572],"港珠澳大橋":[22.31576,113.95040],"落馬洲":[22.51500,114.06692],"皇崗":[22.52318,114.06833],"古洞":[22.50192,114.10245],"錦上路":[22.43387,114.06377],"八鄉":[22.44054,114.07760],"青龍頭":[22.36094,114.04747],"馬灣":[22.36534,114.05671],"梅窩":[22.2647,113.9972],"大澳":[22.2547,113.8638],"昂坪":[22.2560,113.9055],"塘福":[22.2380,113.9350],"貝澳":[22.2390,113.9760],"長沙":[22.2340,113.9500],"石壁":[22.2320,113.9150],"愉景灣":[22.2953,114.0175],"欣澳":[22.3329,114.0285],"深圳灣":[22.4970,113.9460],"流浮山":[22.4680,113.9830],"龍鼓灘":[22.3910,113.9210],"青嶼幹線":[22.3500,114.0550] } },
    { color: "#7d3c98", names: { "深水埗":"Sham Shui Po","長沙灣":"Cheung Sha Wan","荔枝角":"Lai Chi Kok","美孚":"Mei Foo","旺角":"Mong Kok","太子":"Prince Edward","油麻地":"Yau Ma Tei","佐敦":"Jordan","尖沙咀":"Tsim Sha Tsui","大角咀":"Tai Kok Tsui","石硤尾":"Shek Kip Mei","奧運":"Olympic","南昌":"Nam Cheong","柯士甸":"Austin","西九龍":"West Kowloon","九龍塘":"Kowloon Tong","蘇屋":"So Uk","白田":"Pak Tin" },
      centres: { "深水埗":[22.32987,114.16127],"長沙灣":[22.33673,114.15298],"荔枝角":[22.33731,114.14837],"美孚":[22.33709,114.14037],"旺角":[22.3198,114.16955],"油麻地":[22.31192,114.17099],"佐敦":[22.30583,114.16884],"尖沙咀":[22.29712,114.17395],"大角咀":[22.32179,114.16195],"石硤尾":[22.33243,114.16676],"奧運":[22.31855,114.16054],"南昌":[22.32752,114.15688],"柯士甸":[22.30334,114.16879],"九龍塘":[22.33571,114.17878],"太子":[22.3243,114.1685],"西九龍":[22.3048,114.1605],"蘇屋":[22.33978,114.15702],"白田":[22.33627,114.16594] } },
    { color: "#2e6fb7", names: { "觀塘":"Kwun Tong","九龍灣":"Kowloon Bay","牛頭角":"Ngau Tau Kok","藍田":"Lam Tin","油塘":"Yau Tong","鑽石山":"Diamond Hill","黃大仙":"Wong Tai Sin","秀茂坪":"Sau Mau Ping","順利":"Shun Lee","彩虹":"Choi Hung","樂富":"Lok Fu","九龍城":"Kowloon City","土瓜灣":"To Kwa Wan","紅磡":"Hung Hom","何文田":"Ho Man Tin","啟德":"Kai Tak","新蒲崗":"San Po Kong","慈雲山":"Tsz Wan Shan","竹園":"Chuk Yuen","橫頭磡":"Wang Tau Hom","將軍澳":"Tseung Kwan O","坑口":"Hang Hau","寶琳":"Po Lam","調景嶺":"Tiu Keng Leng","康城":"LOHAS Park","清水灣":"Clear Water Bay","蒲台島":"Po Toi Island" },
      centres: { "觀塘":[22.31373,114.22218],"九龍灣":[22.32365,114.2086],"牛頭角":[22.32001,114.21634],"藍田":[22.30756,114.23388],"油塘":[22.29696,114.23845],"鑽石山":[22.34078,114.20226],"黃大仙":[22.34157,114.19462],"秀茂坪":[22.31911,114.23328],"順利":[22.33153,114.22499],"彩虹":[22.33597,114.20413],"樂富":[22.33846,114.1874],"九龍城":[22.32628,114.19101],"土瓜灣":[22.31749,114.18773],"紅磡":[22.30755,114.18724],"何文田":[22.31632,114.18096],"啟德":[22.32888,114.20388],"新蒲崗":[22.33805,114.20049],"慈雲山":[22.34955,114.1998],"竹園":[22.3451,114.19029],"橫頭磡":[22.33971,114.18714],"將軍澳":[22.31016,114.26014],"坑口":[22.31773,114.26916],"寶琳":[22.32123,114.25233],"調景嶺":[22.30512,114.25294],"康城":[22.29642,114.26843] } },
    { color: "#f28c28", names: { "沙田":"Sha Tin","馬鞍山":"Ma On Shan","大埔":"Tai Po","粉嶺":"Fanling","上水":"Sheung Shui","大圍":"Tai Wai","火炭":"Fo Tan","烏溪沙":"Wu Kai Sha","西貢":"Sai Kung","太和":"Tai Wo","北潭涌":"Pak Tam Chung","黃石碼頭":"Wong Shek Pier","沙頭角":"Sha Tau Kok","打鼓嶺":"Ta Kwu Ling","文錦渡":"Man Kam To","大美督":"Tai Mei Tuk","烏蛟騰":"Wu Kau Tang","白石角":"Pak Shek Kok","科學園":"Science Park","馬料水":"Ma Liu Shui","西沙灣":"Sai Sha","皇后山":"Queen's Hill","聯和墟":"Luen Wo Hui","香園圍":"Heung Yuen Wai","船灣":"Shuen Wan","汀角":"Ting Kok","林村":"Lam Tsuen","新田":"San Tin","牛潭尾":"Ngau Tam Mei","古洞":"Kwu Tung","河上鄉":"Ho Sheung Heung","塱原":"Long Valley","馬草壟":"Ma Tso Lung","蓮麻坑":"Lin Ma Hang","新娘潭":"Bride's Pool","洞梓":"Tung Tsz","東平洲":"Tung Ping Chau","萬宜水庫":"High Island Reservoir","糧船灣":"High Island","大浪灣":"Tai Long Wan" },
      centres: { "沙田":[22.38216,114.19584],"馬鞍山":[22.42248,114.23153],"大埔":[22.45134,114.16935],"粉嶺":[22.49292,114.1397],"上水":[22.50213,114.1275],"大圍":[22.37301,114.17802],"火炭":[22.39575,114.19666],"烏溪沙":[22.42828,114.24062],"西貢":[22.38073,114.26872],"太和":[22.45087,114.161],"北潭涌":[22.39719,114.31927],"黃石碼頭":[22.43475,114.33674],"沙頭角":[22.54555,114.22333],"打鼓嶺":[22.55308,114.15556],"文錦渡":[22.53464,114.13175],"大美督":[22.47236,114.23287],"烏蛟騰":[22.50591,114.24179],"白石角":[22.43149,114.20151],"科學園":[22.42466,114.21240],"馬料水":[22.41591,114.21378],"西沙灣":[22.42639,114.26704],"皇后山":[22.50425,114.15647],"聯和墟":[22.50035,114.14363],"香園圍":[22.55159,114.15391],"船灣":[22.46351,114.20738],"汀角":[22.47036,114.21958],"林村":[22.45766,114.14293] } },
    { color: "#e60012", names: { "中環":"Central","上環":"Sheung Wan","西環":"Sai Wan","堅尼地城":"Kennedy Town","灣仔":"Wan Chai","銅鑼灣":"Causeway Bay","天后":"Tin Hau","北角":"North Point","鰂魚涌":"Quarry Bay","太古":"Tai Koo","筲箕灣":"Shau Kei Wan","柴灣":"Chai Wan","杏花邨":"Heng Fa Chuen","金鐘":"Admiralty","香港仔":"Aberdeen","鴨脷洲":"Ap Lei Chau","黃竹坑":"Wong Chuk Hang","西營盤":"Sai Ying Pun","會展":"Exhibition Centre","跑馬地":"Happy Valley","薄扶林":"Pok Fu Lam","置富":"Chi Fu","華富":"Wah Fu","田灣":"Tin Wan","赤柱":"Stanley","淺水灣":"Repulse Bay","小西灣":"Siu Sai Wan","西灣河":"Sai Wan Ho","炮台山":"Fortress Hill","寶馬山":"Braemar Hill","石澳":"Shek O" },
      centres: { "中環":[22.28601,114.15696],"上環":[22.28598,114.1491],"西環":[22.2868,114.1320],"堅尼地城":[22.2851,114.13109],"灣仔":[22.27965,114.17635],"銅鑼灣":[22.28012,114.18606],"天后":[22.28798,114.19185],"北角":[22.28902,114.2015],"鰂魚涌":[22.28473,114.21199],"太古":[22.28467,114.21029],"筲箕灣":[22.27903,114.22622],"柴灣":[22.26619,114.23466],"杏花邨":[22.27526,114.24123],"金鐘":[22.27864,114.16469],"香港仔":[22.24808,114.15573],"鴨脷洲":[22.24363,114.15329],"黃竹坑":[22.24949,114.1702],"西營盤":[22.28602,114.13993],"會展":[22.28161,114.17548],"跑馬地":[22.27141,114.18068],"薄扶林":[22.26926,114.13449],"置富":[22.25841,114.13956],"華富":[22.25227,114.13652],"田灣":[22.25059,114.14953],"赤柱":[22.21983,114.21297],"淺水灣":[22.23798,114.19799],"小西灣":[22.26444,114.24915],"西灣河":[22.28235,114.2224],"炮台山":[22.28817,114.19365],"寶馬山":[22.28356,114.19886] } }
];
const NC_STOP_TYPES = ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"];
function ncSettings(project) {
    const src = project && project.nightCrystal &&
        typeof project.nightCrystal === "object" ? project.nightCrystal : {};
    return {
        direction: src.direction === "inbound" ? "inbound" : "outbound",
        hereStopKey: String(src.hereStopKey || ""),
        hereIndex: Number.isFinite(Number(src.hereIndex))
            ? Math.max(0, Math.floor(Number(src.hereIndex))) : 0,
        districtLabels: String(src.districtLabels || ""),
        qrUrl: String(src.qrUrl || "").trim(),
        mainColor: /^#[0-9a-f]{6}$/i.test(String(src.mainColor || ""))
            ? String(src.mainColor).toLowerCase() : "",
        noteText: String(src.noteText || ""),
        /* 一律標準款：忽略舊草稿 auto／express／overnight */
        brand: "standard"
    };
}
function ncNorm(t) {
    return String(t || "").replace(/巿/g, "市")
        .replace(/[\s　（）()・·\-－—,，]/g, "");
}
function ncNameMatches(a, b, depth) {
    depth = depth || 0;
    const x = ncNorm(a), y = ncNorm(b);
    if (!x || !y) return false;
    if (x === y) return true;
    /* 兩字總站名（美孚／樂華／彩福／寶達等）與站名
       「美孚巴士總站／樂華總站／彩福邨」必須配對，否則
       終點會在站序頂部重複（全九巴審計 466 個方向）。
       只接受總站類尾綴，避免短名誤配其他站。 */
    const short = x.length <= y.length ? x : y;
    const long = x.length <= y.length ? y : x;
    if (short.length >= 2 && long.startsWith(short) &&
        /^(巴士總站|總站|轉車站|轉乘站|邨|苑|站|碼頭|中心)/.test(
            long.slice(short.length)))
        return true;
    /* 地區（屋苑）式目的地：荃灣（荃威花園）對荃威花園總站、
       青衣（長亨邨）對長亨巴士總站、屯門（良景邨）對良景邨
       總站，括號內地名先係總站本體。 */
    const parenTokens = t => [...String(t || "")
        .matchAll(/[（(]([^）)]+)[）)]/g)]
        .map(m => ncNorm(m[1])).filter(tok => tok.length >= 2);
    for (const tok of [...parenTokens(a), ...parenTokens(b)]) {
        const other = parenTokens(a).includes(tok) ? y : x;
        if (other.startsWith(tok) &&
            /^(巴士總站|總站|轉車站|轉乘站|邨|苑|站|碼頭|中心|$)/.test(
                other.slice(tok.length)))
            return true;
        const stripped = tok.replace(/(邨|苑)$/, "");
        if (stripped.length >= 2 && other.startsWith(stripped) &&
            /^(巴士總站|總站|邨|苑|站|$)/.test(other.slice(stripped.length)))
            return true;
    }
    /* 坪石／彩虹站式雙名目的地，任一部分同總站名脗合即算 */
    const slashTokens = t => String(t || "").split(/[/／]/)
        .map(ncNorm).filter(tok => tok.length >= 2);
    if (slashTokens(a).length > 1 || slashTokens(b).length > 1) {
        for (const tok of slashTokens(a))
            if (depth < 2 && ncNameMatches(tok, b, depth + 1)) return true;
        for (const tok of slashTokens(b))
            if (depth < 2 && ncNameMatches(a, tok, depth + 1)) return true;
    }
    /* 青衣轉車站－長安總站：括號地名在站名尾段 */
    for (const tok of [...parenTokens(a), ...parenTokens(b)]) {
        const other = parenTokens(a).includes(tok) ? y : x;
        const stripped = tok.replace(/(邨|苑)$/, "");
        if (stripped.length >= 2 &&
            new RegExp(stripped + "(巴士總站|總站|轉車站)$").test(other))
            return true;
    }
    /* 金鐘站（東）對金鐘（東）總站 */
    const noStation = t => t.replace(/站(?=[（(])/, "");
    if (noStation(String(a || "")) !== String(a || "") ||
        noStation(String(b || "")) !== String(b || ""))
        return depth < 2 && ncNameMatches(noStation(a), noStation(b), depth + 1);
    const stripPrefix = t => t.replace(/^只往/, "");
    if (stripPrefix(x) !== x || stripPrefix(y) !== y)
        return depth < 2 && ncNameMatches(stripPrefix(a), stripPrefix(b), depth + 1);
    return Math.min(x.length, y.length) >= 3 &&
        (x.includes(y) || y.includes(x));
}
/* 主色地區後備：鄉郊／邊境／機場目的地未入 TPU 對照時，
   按座標大區判定，唔好成張圖變灰色（審計 132 個方向）。
   只決定主色，不生成地區標籤。 */
function ncRegionColorOfCoord(lat, lng) {
    if (lat == null || lng == null) return "";
    if (lat < 22.30 && lng > 114.05) return "#e60012"; /* 港島 */
    if (lat >= 22.35) return lng >= 114.12 ? "#f28c28" : "#009a44";
    if (lng < 114.10) return "#009a44"; /* 新界西／機場／東涌 */
    if (lng >= 114.19) return "#2e6fb7"; /* 九龍東／將軍澳 */
    return "#7d3c98"; /* 九龍西 */
}
/* 地區判定：座標就近地區中心優先；無座標才用嚴格站名規則
   （站名以地區名開頭，或地區名＋站／總站／碼頭等），
   避免「沙田坳道」含沙田、海濱／大學等泛稱誤判。 */
function ncDistrictOfName(tc) {
    const name = String(tc || "").trim();
    let best = null;
    NC_DISTRICTS.forEach(d => {
        Object.keys(d.names).forEach(k => {
            const rest = name.startsWith(k) ? name.slice(k.length) : null;
            const strict = rest !== null &&
                (rest === "" || /^[站總碼頭邨市中心廣場街道路里巷]/.test(rest) ||
                 /^（/.test(rest));
            const exactSuffix = name === k + "站" || name === k + "總站";
            if ((strict || exactSuffix) &&
                (!best || k.length > best.tc.length))
                best = { tc: k, en: d.names[k], color: d.color };
        });
    });
    return best;
}
/* TPU 地區識別：規劃署 2021 小規劃統計區多邊形（292 區）
   離線對照到夜水晶地方名，資產按需載入（只揀夜水晶先下載）。
   對照係按路線圖用途嘅編輯決定，唔係政府地方界線；292 區
   已全數對照（鄉郊／離島按差餉署分區名、地政地名同區內
   巴士站名逐區決定），載入失敗時退回就近中心／嚴格站名。
   資料來源：規劃署、香港特別行政區政府及 DATA.GOV.HK。 */
let ncTpuData = null, ncTpuLoading = null;
function ncTpuLoaded() { return !!ncTpuData; }
function ensureNcTpu() {
    if (ncTpuData) return Promise.resolve(true);
    if (ncTpuLoading) return ncTpuLoading;
    if (typeof fetch !== "function") return Promise.resolve(false);
    ncTpuLoading = fetch("assets/night-crystal-tpu.json?v=453")
        .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(data => {
            const list = [];
            Object.entries(data.tpu || {}).forEach(([code, d]) => {
                (d.polys || []).forEach(poly => {
                    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
                    poly[0].forEach(pt => {
                        minX = Math.min(minX, pt[0]); maxX = Math.max(maxX, pt[0]);
                        minY = Math.min(minY, pt[1]); maxY = Math.max(maxY, pt[1]);
                    });
                    list.push({ code, tc: d.tc, en: d.en, color: d.color,
                        poly, minX, maxX, minY, maxY });
                });
            });
            ncTpuData = { version: data.version || "", list };
            return true;
        })
        .catch(() => { ncTpuLoading = null; return false; });
    return ncTpuLoading;
}
function ncPointInRing(lat, lng, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1];
        const xj = ring[j][0], yj = ring[j][1];
        if ((yi > lat) !== (yj > lat) &&
            lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)
            inside = !inside;
    }
    return inside;
}
function ncDistrictOfCoord(lat, lng) {
    if (!ncTpuData || lat === null || lat === undefined) return null;
    for (const d of ncTpuData.list) {
        if (lng < d.minX || lng > d.maxX || lat < d.minY || lat > d.maxY)
            continue;
        if (ncPointInRing(lat, lng, d.poly[0]) &&
            !d.poly.slice(1).some(h => ncPointInRing(lat, lng, h)))
            return { tc: d.tc, en: d.en, color: d.color, tpu: d.code };
    }
    return null;
}
function ncDistrictOfEntry(entry) {
    if (!entry) return null;
    const coord = typeof normalizeLatLong === "function"
        ? normalizeLatLong(entry.lat, entry.long)
        : { lat: entry.lat, long: entry.long };
    if (coord.lat !== null && coord.lat !== undefined) {
        const byTpu = ncDistrictOfCoord(coord.lat, coord.long);
        if (byTpu) return byTpu;
        let best = null;
        NC_DISTRICTS.forEach(d => {
            Object.entries(d.centres || {}).forEach(([tc, c]) => {
                const dy = (coord.lat - c[0]) * 111000;
                const dx = (coord.long - c[1]) * 102000;
                const dist = Math.hypot(dx, dy);
                if (!best || dist < best.dist)
                    best = { tc, en: d.names[tc], color: d.color, dist };
            });
        });
        if (best && best.dist <= 2200) return best;
    }
    return ncDistrictOfName(entry.tc);
}
function ncDistrictOf(tc) { return ncDistrictOfName(tc); }

/* ---------- 真 QR（Byte 模式、糾錯級 M、版本 1–10） ----------
   未設定連結時留白標示，絕不畫不可掃的裝飾圖案。 */
const NC_QR_TABLE = [
    null,
    { total: 26, ec: 10, groups: [[1, 16]], align: [], rem: 0 },
    { total: 44, ec: 16, groups: [[1, 28]], align: [6, 18], rem: 7 },
    { total: 70, ec: 26, groups: [[1, 44]], align: [6, 22], rem: 7 },
    { total: 100, ec: 18, groups: [[2, 32]], align: [6, 26], rem: 7 },
    { total: 134, ec: 24, groups: [[2, 43]], align: [6, 30], rem: 7 },
    { total: 172, ec: 16, groups: [[4, 27]], align: [6, 34], rem: 7 },
    { total: 196, ec: 18, groups: [[4, 31]], align: [6, 22, 38], rem: 0 },
    { total: 242, ec: 22, groups: [[2, 38], [2, 39]], align: [6, 24, 42], rem: 0 },
    { total: 292, ec: 22, groups: [[3, 36], [2, 37]], align: [6, 26, 46], rem: 0 },
    { total: 346, ec: 26, groups: [[4, 43], [1, 44]], align: [6, 28, 50], rem: 0 }
];
function ncQrMatrix(text) {
    const bytes = Array.from(new TextEncoder().encode(String(text || "")));
    if (!bytes.length) return null;
    let version = 0, spec = null, dataCap = 0;
    for (let v = 1; v <= 10; v++) {
        const s = NC_QR_TABLE[v];
        const dc = s.groups.reduce((n, g) => n + g[0] * g[1], 0);
        const header = v >= 10 ? 20 : 12;
        if (bytes.length <= Math.floor((dc * 8 - header) / 8)) {
            version = v; spec = s; dataCap = dc; break;
        }
    }
    if (!version) return null;
    /* 資料位元流 */
    const bits = [];
    const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(bytes.length, version >= 10 ? 16 : 8);
    bytes.forEach(b => pushBits(b, 8));
    const capBits = dataCap * 8;
    pushBits(0, Math.min(4, capBits - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8)
        data.push(bits.slice(i, i + 8).reduce((n, b) => n * 2 + b, 0));
    for (let pad = 0xec; data.length < dataCap; pad ^= 0xec ^ 0x11)
        data.push(pad);
    /* Reed–Solomon（GF(256)，生成多項式 0x11d） */
    const EXP = new Array(512), LOG = new Array(256);
    for (let i = 0, x = 1; i < 255; i++) {
        EXP[i] = x; LOG[x] = i;
        x <<= 1; if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
    const gfMul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;
    const rsDivisor = degree => {
        let poly = [1];
        for (let i = 0; i < degree; i++) {
            const next = new Array(poly.length + 1).fill(0);
            poly.forEach((coef, j) => {
                next[j] ^= gfMul(coef, EXP[i]);
                next[j + 1] ^= coef;
            });
            poly = next;
        }
        /* 上面逐項乘出係升冪次序；餘式除法要降冪（首項係數 1）。 */
        return poly.reverse();
    };
    const rsRemainder = (msg, divisor) => {
        const result = new Array(divisor.length - 1).fill(0);
        msg.forEach(b => {
            const factor = b ^ result.shift();
            result.push(0);
            divisor.forEach((coef, i) => {
                if (i) result[i - 1] ^= gfMul(coef, factor);
            });
        });
        return result;
    };
    const divisor = rsDivisor(spec.ec);
    const blocks = [];
    let offset = 0;
    spec.groups.forEach(([count, dc]) => {
        for (let i = 0; i < count; i++) {
            const block = data.slice(offset, offset + dc);
            offset += dc;
            blocks.push({ data: block, ec: rsRemainder(block, divisor) });
        }
    });
    const codewords = [];
    const maxDc = Math.max(...blocks.map(b => b.data.length));
    for (let i = 0; i < maxDc; i++)
        blocks.forEach(b => { if (i < b.data.length) codewords.push(b.data[i]); });
    for (let i = 0; i < spec.ec; i++)
        blocks.forEach(b => codewords.push(b.ec[i]));
    const finalBits = [];
    codewords.forEach(b => pushBitsInto(finalBits, b, 8));
    function pushBitsInto(arr, val, len) {
        for (let i = len - 1; i >= 0; i--) arr.push((val >> i) & 1);
    }
    for (let i = 0; i < spec.rem; i++) finalBits.push(0);

    const size = version * 4 + 17;
    const build = mask => {
        const mod = Array.from({ length: size }, () => new Array(size).fill(null));
        const set = (x, y, v) => {
            if (x >= 0 && x < size && y >= 0 && y < size) mod[y][x] = v;
        };
        const finder = (x, y) => {
            for (let dy = -1; dy <= 7; dy++) for (let dx = -1; dx <= 7; dx++) {
                const xx = x + dx, yy = y + dy;
                if (xx < 0 || xx >= size || yy < 0 || yy >= size) continue;
                const inside = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
                const ring = inside &&
                    (dx === 0 || dx === 6 || dy === 0 || dy === 6);
                const core = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
                set(xx, yy, ring || core ? 1 : 0);
            }
        };
        finder(0, 0); finder(size - 7, 0); finder(0, size - 7);
        for (let i = 8; i < size - 8; i++) {
            set(i, 6, i % 2 === 0 ? 1 : 0);
            set(6, i, i % 2 === 0 ? 1 : 0);
        }
        spec.align.forEach(cy => spec.align.forEach(cx => {
            const nearFinder = (cx <= 8 && cy <= 8) ||
                (cx >= size - 9 && cy <= 8) || (cx <= 8 && cy >= size - 9);
            if (nearFinder) return;
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
                set(cx + dx, cy + dy,
                    Math.max(Math.abs(dx), Math.abs(dy)) === 1 ? 0 : 1);
        }));
        /* 預留格式／版本資訊 */
        for (let i = 0; i < 9; i++) {
            if (mod[8][i] === null) mod[8][i] = 0;
            if (mod[i][8] === null) mod[i][8] = 0;
        }
        for (let i = 0; i < 8; i++) {
            mod[8][size - 1 - i] = 0;
            mod[size - 1 - i][8] = 0;
        }
        mod[size - 8][8] = 1;
        if (version >= 7) {
            for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
                mod[i][size - 11 + j] = 0;
                mod[size - 11 + j][i] = 0;
            }
        }
        /* 資料放置（右下起，兩欄一組向上） */
        const maskBit = (x, y) => {
            switch (mask) {
                case 0: return (x + y) % 2 === 0;
                case 1: return y % 2 === 0;
                case 2: return x % 3 === 0;
                case 3: return (x + y) % 3 === 0;
                case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
                case 5: return (x * y) % 2 + (x * y) % 3 === 0;
                case 6: return ((x * y) % 2 + (x * y) % 3) % 2 === 0;
                default: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
            }
        };
        let bitIdx = 0;
        for (let right = size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let vert = 0; vert < size; vert++) {
                for (let j = 0; j < 2; j++) {
                    const x = right - j;
                    const upward = ((right + 1) & 2) === 0;
                    const y = upward ? size - 1 - vert : vert;
                    if (mod[y][x] !== null) continue;
                    let bit = bitIdx < finalBits.length ? finalBits[bitIdx++] : 0;
                    if (maskBit(x, y)) bit ^= 1;
                    mod[y][x] = bit;
                }
            }
        }
        /* 格式資訊：糾錯級 M = 00 */
        let fmtData = mask;
        let fmtRem = fmtData;
        for (let i = 0; i < 10; i++)
            fmtRem = (fmtRem << 1) ^ ((fmtRem >> 9) * 0x537);
        const fmt = ((fmtData << 10) | fmtRem) ^ 0x5412;
        const fmtBit = i => (fmt >> i) & 1;
        for (let i = 0; i <= 5; i++) mod[i][8] = fmtBit(i);
        mod[7][8] = fmtBit(6);
        mod[8][8] = fmtBit(7);
        mod[8][7] = fmtBit(8);
        for (let i = 9; i < 15; i++) mod[8][14 - i] = fmtBit(i);
        for (let i = 0; i < 8; i++) mod[8][size - 1 - i] = fmtBit(i);
        for (let i = 8; i < 15; i++) mod[size - 15 + i][8] = fmtBit(i);
        mod[size - 8][8] = 1;
        if (version >= 7) {
            let rem = version;
            for (let i = 0; i < 12; i++)
                rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
            const vinfo = (version << 12) | rem;
            for (let i = 0; i < 18; i++) {
                const bit = (vinfo >> i) & 1;
                mod[Math.floor(i / 3)][size - 11 + i % 3] = bit;
                mod[size - 11 + i % 3][Math.floor(i / 3)] = bit;
            }
        }
        return mod;
    };
    const penalty = mod => {
        let score = 0;
        const lineScore = line => {
            let s = 0, run = 1;
            for (let i = 1; i <= line.length; i++) {
                if (i < line.length && line[i] === line[i - 1]) run++;
                else {
                    if (run >= 5) s += 3 + run - 5;
                    run = 1;
                }
            }
            return s;
        };
        for (let y = 0; y < size; y++) {
            score += lineScore(mod[y]);
            score += lineScore(mod.map(r => r[y]));
        }
        for (let y = 0; y < size - 1; y++)
            for (let x = 0; x < size - 1; x++)
                if (mod[y][x] === mod[y][x + 1] &&
                    mod[y][x] === mod[y + 1][x] &&
                    mod[y][x] === mod[y + 1][x + 1]) score += 3;
        const dark = mod.flat().filter(Boolean).length;
        score += Math.abs(dark * 100 / (size * size) - 50) * 2;
        return score;
    };
    let best = null, bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
        const mod = build(mask);
        const score = penalty(mod);
        if (score < bestScore) { bestScore = score; best = mod; }
    }
    return best;
}
function ncDrawQr(ctx, x, y, s, url) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, y, s, s);
    const matrix = url ? ncQrMatrix(url) : null;
    if (!matrix) {
        ctx.strokeStyle = "#999";
        ctx.lineWidth = 1.4;
        ctx.strokeRect(x + 3, y + 3, s - 6, s - 6);
        ctx.fillStyle = "#666";
        ctx.textAlign = "center";
        setNcFont(ctx, 13, "bold");
        ctx.fillText("QR", x + s / 2, y + s / 2 - 10);
        setNcFont(ctx, 11);
        ctx.fillText(url ? "連結太長" : "未設定", x + s / 2, y + s / 2 + 12);
        return false;
    }
    const n = matrix.length, quiet = 4;
    const cell = s / (n + quiet * 2);
    ctx.fillStyle = "#000";
    matrix.forEach((row, ry) => row.forEach((v, rx) => {
        if (!v) return;
        /* 用準確分數邊界，唔好向上取整重疊；高解像重繪／SVG
           放大時模組比例先至維持正確。 */
        ctx.fillRect(x + (rx + quiet) * cell,
            y + (ry + quiet) * cell, cell, cell);
    }));
    return true;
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
/* 長文字先橫向壓縮（最少 0.62），仍放不下才縮字，避免縮至 7–8px */
function ncDrawTextFit(ctx, text, x, y, maxWidth, baseSize, weight, align) {
    const t = String(text || "");
    if (!t) return;
    let size = baseSize;
    setNcFont(ctx, size, weight);
    let w = ctx.measureText(t).width;
    while (w * 0.62 > maxWidth && size > 9.5) {
        size -= 1;
        setNcFont(ctx, size, weight);
        w = ctx.measureText(t).width;
    }
    const scaleX = Math.max(0.45,
        Math.min(1, maxWidth / Math.max(1, w)));
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scaleX, 1);
    ctx.textAlign = align || "left";
    ctx.fillText(t, 0, 0);
    ctx.restore();
}
/* 夜水晶站名英文：太長先分兩行，字級不變；揀最平衡嘅
   分行點，兩行都放不下先由繪圖時橫向壓字。 */
function ncWrapEnTwoLines(ctx, text, maxWidth, size) {
    const t = String(text || "").trim();
    if (!t) return [];
    setNcFont(ctx, size);
    if (ctx.measureText(t).width <= maxWidth) return [t];
    const words = t.split(/\s+/);
    if (words.length < 2) return [t, ""].filter(Boolean);
    let best = null;
    for (let i = 1; i < words.length; i++) {
        const a = words.slice(0, i).join(" ");
        const b = words.slice(i).join(" ");
        const wa = ctx.measureText(a).width;
        const wb = ctx.measureText(b).width;
        let score = Math.max(wa, wb);
        if (/[-–—(/]$/.test(a)) score += maxWidth;
        if (/^[)\],.]/.test(b)) score += maxWidth;
        /* 兩行都放得落時，優先喺名稱構成邊界分行 */
        if (wa <= maxWidth && wb <= maxWidth) {
            if (/,$/.test(a)) score -= maxWidth * 0.3;
            if (/^[-–—(]/.test(b)) score -= maxWidth * 0.3;
        }
        if (!best || score < best.score) best = { lines: [a, b], score };
    }
    return best.lines;
}
function ncDrawEnLine(ctx, text, x, y, maxWidth, size) {
    if (!text) return;
    setNcFont(ctx, size);
    const w = ctx.measureText(text).width;
    const scaleX = Math.min(1, maxWidth / Math.max(1, w));
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scaleX, 1);
    ctx.textAlign = "left";
    ctx.fillText(text, 0, 0);
    ctx.restore();
}
function ncEstLines(text, width, fontSize) {
    let lines = 0;
    String(text || "").split("\n").forEach(par => {
        if (!par.trim()) return;
        let w = 0, count = 1;
        for (const ch of par) {
            const cw = /[\u2e80-\uffff]/.test(ch)
                ? fontSize : fontSize * 0.52;
            if (w + cw > width && w > 0) { count++; w = cw; }
            else w += cw;
        }
        lines += count;
    });
    return lines;
}

/* 夜水晶方向：按設定選去程／回程；循環線全程（起點＝終點），
   早晚特別回程用左欄總站；所選方向無站序時退回另一方向並警告。 */
function ncEntries(project) {
    const settings = ncSettings(project);
    const top = project.terminusTop || { tc: "", en: "" };
    const bottom = project.terminusBottom || { tc: "", en: "" };
    const topLeft = project.terminusTopLeft || top;
    const bottomLeft = project.terminusBottomLeft || bottom;
    let direction = settings.direction;
    let warning = "";
    if (project.layout === "circular") {
        /* 循環線在不同來源有不同存法，夜水晶必須全部生成
           同一張全程面板：
           1. 搜尋／分欄：outbound＝總站至循環點，
              inbound＝循環點至總站（首站重複循環點）；
           2. hkbus／手動：inbound 首站未必重複循環點；
           3. 全程只存 outbound（尾站或未有尾站重複總站）；
           4. 全程只存 inbound，或去／回兩欄各存全程反向。
           舊寫法一律 inbound.slice(1)：第 2 種會刪走一站，
           第 4 種會把反向全程再接一次，令站序重複甚至
           看似無法生成。以下按站序關係合併，不按方向設定。 */
        const clean = list => (Array.isArray(list) ? list : [])
            .filter(e => e && typeof e === "object");
        const out = clean(project.outbound);
        const inn = clean(project.inbound);
        const stopList = list => list.filter(e =>
            NC_STOP_TYPES.includes(e.type));
        /* 兩邊都有 stopId 而唔同就係唔同站，唔可以靠名稱
           相似合併：5M 起點「啟德（德朗邨）」同尾站
           「德朗邨停車場」名稱配對過寬曾誤刪尾站。無 id
           先用名稱，座標相距太遠亦唔當同一站。 */
        const sameStop = (a, b) => {
            if (!a || !b) return false;
            if (a.stopId && b.stopId &&
                String(a.stopId) === String(b.stopId)) return true;
            /* 首尾同名不同 id（嶼巴／港鐵巴士／小巴總站）：
               名稱全等加座標相近判同一站；名稱只是相似
               （啟德（德朗邨）vs 德朗邨停車場）不算，避 5M 誤刪。 */
            if (a.tc && a.tc === b.tc) {
                const ca2 = typeof normalizeLatLong === "function"
                    ? normalizeLatLong(a.lat, a.long) : a;
                const cb2 = typeof normalizeLatLong === "function"
                    ? normalizeLatLong(b.lat, b.long) : b;
                if (ca2.lat == null || cb2.lat == null ||
                    Math.hypot((cb2.lat - ca2.lat) * 111000,
                        (cb2.long - ca2.long) * 102000) <= 400)
                    return true;
            }
            if (a.stopId && b.stopId) return false;
            if (!ncNameMatches(a.tc, b.tc)) return false;
            const ca = typeof normalizeLatLong === "function"
                ? normalizeLatLong(a.lat, a.long) : a;
            const cb = typeof normalizeLatLong === "function"
                ? normalizeLatLong(b.lat, b.long) : b;
            if (ca.lat != null && cb.lat != null &&
                Math.hypot((cb.lat - ca.lat) * 111000,
                    (cb.long - ca.long) * 102000) > 400)
                return false;
            return true;
        };
        const outStops = stopList(out), inStops = stopList(inn);
        const outFullLoop = outStops.length > 2 &&
            sameStop(outStops[0], outStops[outStops.length - 1]);
        const inFullLoop = inStops.length > 2 &&
            sameStop(inStops[0], inStops[inStops.length - 1]);
        let entries;
        let loopEntry = null;
        let loopIndex = -1;
        if (!outStops.length) entries = inn.slice();
        else if (!inStops.length || outFullLoop) entries = out.slice();
        else if (inFullLoop && !sameStop(outStops[outStops.length - 1],
            inStops[0])) {
            /* outbound 只是前半段、inbound 才是全程時用 inbound；
               兩欄同為全程反向時上面的 outFullLoop 已先取 outbound。 */
            entries = inn.slice();
        } else {
            /* 分欄存法：去程尾站即用戶／搜尋判定嘅循環點，
               係權威位置，唔再按站名或中點估。 */
            loopEntry = outStops[outStops.length - 1];
            loopIndex = outStops.length - 1;
            entries = out.slice();
            let rest = inn.slice();
            if (sameStop(outStops[outStops.length - 1], inStops[0])) {
                /* 只刪重複的循環點本身，保留它前後的街道／
                   分段／地區標籤條目。 */
                let removed = false;
                rest = rest.filter(e => {
                    if (!removed && NC_STOP_TYPES.includes(e.type) &&
                        sameStop(e, inStops[0])) {
                        removed = true;
                        return false;
                    }
                    return true;
                });
            }
            entries = entries.concat(rest);
        }
        /* 尾站重複起點時剔除該站，終點即起點總站；同時
           清除合併接駁位可能出現的連續重複站。 */
        const deduped = [];
        let lastStop = null;
        entries.forEach(e => {
            if (NC_STOP_TYPES.includes(e.type)) {
                if (lastStop && sameStop(lastStop, e)) return;
                lastStop = e;
            }
            deduped.push(e);
        });
        entries = deduped;
        const stops = stopList(entries);
        if (stops.length > 2 &&
            sameStop(stops[stops.length - 1], stops[0])) {
            /* 按位置刪尾站，不按物件參照：同一條目物件被
               同時用作起點及尾站時，參照刪除會連起點一併刪走。 */
            let seen = 0;
            entries = entries.filter(e => {
                if (!NC_STOP_TYPES.includes(e.type)) return true;
                seen++;
                return seen < stops.length;
            });
        }
        const finalStops = stopList(entries);
        const first = finalStops[0];
        const origin = first && top.tc &&
            (ncNameMatches(top.tc, first.tc) ||
             ncNameMatches(top.tc, stops[stops.length - 1]?.tc))
            ? top : first ? { tc: first.tc || top.tc || "",
                en: first.en || top.en || "" } : top;
        /* 循環點：分欄存法以去程尾站為權威；全程單欄存法
           先配 terminusBottom（經典款底部循環點名），配唔到
           先用距總站最遠站，再退回站序中點。 */
        if (loopEntry) {
            let bestDist = Infinity;
            finalStops.forEach((st, i) => {
                if (i <= 0 || i >= finalStops.length - 1) return;
                if (!sameStop(st, loopEntry)) return;
                const d = Math.abs(i - loopIndex);
                if (d < bestDist) { bestDist = d; loopIndex = i; }
            });
        }
        if (loopIndex <= 0 || loopIndex >= finalStops.length - 1) {
            loopIndex = -1;
            if (bottom.tc) {
                const hits = finalStops.map((st, i) => i)
                    .filter(i => i > 0 && i < finalStops.length - 1 &&
                        ncNameMatches(bottom.tc, finalStops[i].tc));
                if (hits.length) loopIndex = hits.reduce((best, i) =>
                    Math.abs(i - finalStops.length / 2) <
                    Math.abs(best - finalStops.length / 2) ? i : best,
                    hits[0]);
            }
        }
        if (loopIndex <= 0 || loopIndex >= finalStops.length - 1) {
            let farthest = -1, farDist = -1;
            finalStops.forEach((st, i) => {
                if (i <= 0 || i >= finalStops.length - 1 ||
                    !first || st.lat == null || first.lat == null) return;
                const d = Math.hypot((st.lat - first.lat) * 111000,
                    (st.long - first.long) * 102000);
                if (d > farDist) { farDist = d; farthest = i; }
            });
            loopIndex = farthest > 0 ? farthest
                : Math.max(1, Math.floor(finalStops.length / 2));
        }
        const loopStop = finalStops[loopIndex] || {};
        const loopTerminus = bottom.tc
            ? { tc: bottom.tc, en: bottom.en || loopStop.en || "" }
            : { tc: loopStop.tc || "", en: loopStop.en || "" };
        /* 2027-01-02 Lo 更正（預想圖已批准）：夜水晶循環線
           左右分欄，清客總站永遠在上（標題），循環點在下
           （站序下方橫額）；右欄由清客總站向下行至循環點，
           左欄由循環點向上行返清客總站。dest＝上方清客總站，
           主色仍按循環點地區（預想圖紫色）。 */
        return { entries, origin, dest: origin, loopTerminus,
            loopIndex, direction: "circular", ttSide: "left", warning };
    }
    const pick = dir => {
        const dt = (project.directionTermini || {})[dir] || {};
        const hasDt = dt.origin && dt.origin.tc && dt.dest && dt.dest.tc;
        return dir === "inbound"
        ? { entries: (project.inbound || []).slice(),
            origin: hasDt ? dt.origin
                : project.layout === "special" ? bottomLeft : bottom,
            dest: hasDt ? dt.dest
                : project.layout === "special" ? topLeft : top,
            ttSide: "right" }
        : { entries: (project.outbound || []).slice(),
            origin: hasDt ? dt.origin : top,
            dest: hasDt ? dt.dest : bottom, ttSide: "left" };
    };
    let chosen = pick(direction);
    if (!chosen.entries.length) {
        const other = direction === "inbound" ? "outbound" : "inbound";
        const fallback = pick(other);
        if (fallback.entries.length) {
            warning = `夜水晶所選${direction === "inbound" ? "回程" : "去程"}未有站序，暫以${other === "inbound" ? "回程" : "去程"}生成。`;
            direction = other;
            chosen = fallback;
        }
    }
    return { ...chosen, direction, warning };
}
function ncStopKey(entry, index) {
    /* 同一 stopId 中途重複出現時要分辨第幾次 */
    return `${entry && entry.stopId ? String(entry.stopId)
        : (entry ? entry.tc || "" : "")}#${index}`;
}
function ncTravelStops(project) {
    const { entries } = ncEntries(project);
    const stops = [];
    entries.forEach(e => {
        if (NC_STOP_TYPES.includes(e.type))
            stops.push({ entry: e, index: stops.length,
                key: ncStopKey(e, stops.length), tc: e.tc || "" });
    });
    return stops;
}
function ncParseCustomLabels(project, warnings) {
    const labels = new Map();
    String(ncSettings(project).districtLabels || "").split("\n")
        .forEach(raw => {
            const line = raw.trim();
            if (!line) return;
            const p = line.split("|").map(x => x.trim());
            const idx = Number(p[0]);
            if (!Number.isInteger(idx) || idx < 0 || !p[1]) {
                if (warnings) warnings.push(
                    `自訂地區標籤格式不正確：「${line}」，應為站序編號|地區|English|#顏色。`);
                return;
            }
            const known = ncDistrictOfName(p[1]);
            labels.set(idx, {
                tc: p[1], en: p[2] || (known ? known.en : ""),
                color: /^#[0-9a-f]{6}$/i.test(p[3] || "")
                    ? p[3].toLowerCase() : (known ? known.color : "#555555"),
                custom: true
            });
        });
    return labels;
}
/* 站序行：地區標籤在進入地區的首站之前（行車次序），
   反轉顯示後標籤在該地區站群下方；終點站不在站序重複；
   經過但不停站的地區按座標走廊推斷；用家在站點卡插入的
   district 條目按其站序位置顯示，並取代該站自動標籤。
   開出總站本身不顯示所屬地區標籤，直至駛入新區才出現
   （原圖如 58X 良景邨總站下方無「屯門」標籤）。 */
function ncRows(project, warnings) {
    const info = ncEntries(project);
    const travelAll = [];
    const stops = [];
    const boundaries = [];
    const manualAt = new Map();
    info.entries.forEach(e => {
        if (e.type === "district") {
            if (!e.tc) return;
            const known = ncDistrictOfName(e.tc);
            const at = stops.length;
            if (!manualAt.has(at)) manualAt.set(at, []);
            manualAt.get(at).push({
                tc: e.tc, en: e.en || (known ? known.en : ""),
                color: /^#[0-9a-f]{6}$/i.test(e.color || "")
                    ? e.color.toLowerCase()
                    : (known ? known.color : "#555555"),
                custom: true
            });
            return;
        }
        if (e.type === "section") {
            if (stops.length) boundaries.push(stops.length);
            return;
        }
        const isStop = NC_STOP_TYPES.includes(e.type);
        const item = { entry: e, isStop,
            stopIndex: isStop ? stops.length : -1,
            travelStopIndex: stops.length };
        travelAll.push(item);
        if (isStop) stops.push(item);
    });
    const settings = ncSettings(project);
    let hereIndex = stops.findIndex((s, i) =>
        ncStopKey(s.entry, i) === settings.hereStopKey);
    if (hereIndex < 0)
        hereIndex = Math.min(settings.hereIndex,
            Math.max(0, stops.length - 1));
    const custom = ncParseCustomLabels(project, warnings);
    const districts = stops.map(s => ncDistrictOfEntry(s.entry));
    /* 序列平滑：A→B→A 短段視為邊界／子區噪音，唔好跳標籤
       （全九巴審計 202 個方向出現 A-B-A，如長沙灣→蘇屋→
       長沙灣、尖沙咀→柯士甸→尖沙咀）。B 段最多 3 站而且
       同色先平滑；真正離開再返入（長段／換色）保留。 */
    for (let i = 1; i < districts.length; i++) {
        if (!districts[i - 1] || !districts[i] ||
            districts[i].tc === districts[i - 1].tc) continue;
        let j = i;
        while (j < districts.length && districts[j] &&
            districts[j].tc === districts[i].tc) j++;
        if (j < districts.length && districts[j] &&
            districts[j].tc === districts[i - 1].tc &&
            districts[i].color === districts[i - 1].color &&
            j - i <= 3) {
            for (let k = i; k < j; k++) districts[k] = districts[i - 1];
            i = j - 1;
        }
    }
    /* 經過地區：相鄰兩站座標連線近地區中心而兩端皆非該區 */
    const passing = new Map();
    const segDist = (a, b, c) => {
        const ax = a.long * 102000, ay = a.lat * 111000;
        const bx = b.long * 102000, by = b.lat * 111000;
        const cx = c[1] * 102000, cy = c[0] * 111000;
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 ? Math.max(0, Math.min(1,
            ((cx - ax) * dx + (cy - ay) * dy) / len2)) : 0;
        return Math.hypot(cx - (ax + t * dx), cy - (ay + t * dy));
    };
    for (let i = 1; i < stops.length; i++) {
        const a = stops[i - 1].entry, b = stops[i].entry;
        const ca = typeof normalizeLatLong === "function"
            ? normalizeLatLong(a.lat, a.long) : a;
        const cb = typeof normalizeLatLong === "function"
            ? normalizeLatLong(b.lat, b.long) : b;
        if (ca.lat === null || ca.lat === undefined ||
            cb.lat === null || cb.lat === undefined) continue;
        if (Math.hypot((cb.lat - ca.lat) * 111000,
            (cb.long - ca.long) * 102000) < 1200) continue;
        /* 兩端同色（同一大區）唔插入經過標籤：直線取樣會
           穿過山／海灣對岸地區（N290 畢架山花園曾同時掛
           荔枝角／大圍／美孚／石硤尾四個標籤），官方唔會
           喺同區站群中間插異區標籤。 */
        if (districts[i - 1] && districts[i] &&
            districts[i - 1].color === districts[i].color) continue;
        if (ncTpuData) {
            /* 沿相鄰站直線每約 150 米取樣 TPU，只加入連續
               穿過一段合理距離嘅地方，避免擦邊誤加。 */
            const segLen = Math.hypot((cb.lat - ca.lat) * 111000,
                (cb.long - ca.long) * 102000);
            const steps = Math.min(40, Math.max(2, Math.round(segLen / 150)));
            const runs = [];
            for (let k = 1; k < steps; k++) {
                const d = ncDistrictOfCoord(
                    ca.lat + (cb.lat - ca.lat) * k / steps,
                    ca.long + (cb.long - ca.long) * k / steps);
                if (!d) continue;
                if (districts[i - 1] && districts[i - 1].tc === d.tc) continue;
                if (districts[i] && districts[i].tc === d.tc) continue;
                const last = runs[runs.length - 1];
                if (last && last.tc === d.tc) last.count++;
                else runs.push({ ...d, count: 1 });
            }
            /* 經過地區顏色必須同起／訖站其中一邊大區相同，
               否則多數係直線穿山／穿海灣嘅假經過（N290
               荔景至畢架山直線擦過大圍，實際行龍翔道唔經）。 */
            const foundTpu = runs.filter(r => r.count >= 3 &&
                (!districts[i - 1] || r.color === districts[i - 1].color ||
                 !districts[i] || r.color === districts[i].color ||
                 (segLen >= 4500 && r.count >= 6)))
                .slice(0, 2);
            if (foundTpu.length) passing.set(i, foundTpu);
            continue;
        }
        const found = [];
        NC_DISTRICTS.forEach(d => {
            Object.entries(d.centres || {}).forEach(([tc, c]) => {
                if (districts[i - 1] && districts[i - 1].tc === tc) return;
                if (districts[i] && districts[i].tc === tc) return;
                if (segDist(ca, cb, c) <= 650)
                    found.push({ tc, en: d.names[tc], color: d.color });
            });
        });
        const foundOk = found.filter(d =>
            !districts[i - 1] || d.color === districts[i - 1].color ||
            !districts[i] || d.color === districts[i].color);
        if (foundOk.length) passing.set(i, foundOk.slice(0, 2));
    }
    /* 終點重複：最後一站與目的地相同時不在站序重畫 */
    let destHiddenIndex = -1;
    if (stops.length > 2 && info.direction !== "circular" &&
        ncNameMatches(stops[stops.length - 1].entry.tc, info.dest.tc))
        destHiddenIndex = stops.length - 1;
    const rows = [];
    let lastDistrict = null;
    const labelAt = new Map();
    const manualTcs = new Set([...manualAt.values()].flat()
        .map(d => d.tc));
    stops.forEach((s, i) => {
        const d = custom.get(i) || districts[i];
        if (manualAt.has(i)) labelAt.set(i, manualAt.get(i).slice());
        else if (custom.has(i) && !manualTcs.has(custom.get(i).tc))
            labelAt.set(i, [custom.get(i)]);
        /* i === 0 是開出總站：不顯示其地區標籤，但仍記下
           lastDistrict，令同一地區的下一站亦不補出標籤；
           之後地區改變（駛入新區）才出現標籤。用家自訂
           標籤屬明確指示，照常顯示。 */
        else if (i > 0 && d && !manualTcs.has(d.tc) &&
            (!lastDistrict || d.tc !== lastDistrict.tc))
            labelAt.set(i, [d]);
        if (passing.has(i)) {
            const list = labelAt.get(i) || [];
            passing.get(i).forEach(p => {
                if (!manualTcs.has(p.tc) &&
                    !list.some(x => x.tc === p.tc)) list.unshift(p);
            });
            if (list.length) labelAt.set(i, list);
        }
        if (d) lastDistrict = d;
    });
    /* 每站標籤上限兩個：經過推斷加本站標籤唔可以疊成
       標籤叢；自訂／本站標籤優先，經過標籤只留一個。 */
    labelAt.forEach((labels, idx) => {
        if (labels.length <= 2) return;
        const own = labels.filter(d => d.custom ||
            (districts[idx] && d.tc === districts[idx].tc));
        const rest = labels.filter(d => !own.includes(d));
        labelAt.set(idx, own.concat(rest).slice(0, 2));
    });
    /* 連續重複標籤去重：經過地區推斷同下一站地區標籤
       可以同名連續出現兩次（110 西灣河×2 等），只留一個；
       自訂標籤屬明確指示，不刪。 */
    {
        let prevLabelTc = "";
        [...labelAt.entries()].sort((a, b) => a[0] - b[0])
            .forEach(([idx, labels]) => {
                const seenHere = new Set();
                const kept = labels.filter(d => {
                    if (!d.custom && (d.tc === prevLabelTc ||
                        seenHere.has(d.tc))) return false;
                    seenHere.add(d.tc);
                    return true;
                });
                if (kept.length) {
                    labelAt.set(idx, kept);
                    prevLabelTc = kept[kept.length - 1].tc;
                } else labelAt.delete(idx);
            });
    }
    /* 長路線逐步省略次要標籤（短段、同色），不一刀切全刪。
       刪除前先快照全部標籤：逐個刪走時再讀前一個標籤，
       前一個可能已被刪，labelAt.get() 回 undefined 再讀 [0]
       會拋錯，令成張圖空白（九巴 10 號 48 站曾中招）。 */
    if (stops.length > 45) {
        const snapshot = [...labelAt.entries()]
            .sort((a, b) => a[0] - b[0]);
        snapshot.forEach(([idx, labels], pos) => {
            const next = pos + 1 < snapshot.length
                ? snapshot[pos + 1][0] : stops.length;
            const prev = pos > 0 ? snapshot[pos - 1][1] : null;
            const keep = idx === 0 || labels.some(l => l.custom) ||
                next - idx >= 3 ||
                (labels[0] && prev && prev[0] &&
                 labels[0].color !== prev[0].color);
            if (!keep) labelAt.delete(idx);
        });
    }
    /* 長路線省略中間標籤後，原本被其他地區分隔嘅同名標籤
       可能變成連續重複（N290 將軍澳…調景嶺…將軍澳，省略
       調景嶺後兩次將軍澳相連），再去重一次。 */
    {
        let prevLabelTc = "";
        [...labelAt.entries()].sort((a, b) => a[0] - b[0])
            .forEach(([idx, labels]) => {
                const kept = labels.filter(d =>
                    d.custom || d.tc !== prevLabelTc);
                if (kept.length) {
                    labelAt.set(idx, kept);
                    prevLabelTc = kept[kept.length - 1].tc;
                } else labelAt.delete(idx);
            });
    }
    travelAll.forEach(item => {
        if (item.isStop && labelAt.has(item.stopIndex) &&
            (item.stopIndex !== destHiddenIndex ||
             labelAt.get(item.stopIndex).some(d => d.custom))) {
            labelAt.get(item.stopIndex).forEach(d => rows.push({
                kind: "label", district: d, stopIndex: item.stopIndex,
                /* 地區字比站名大，標籤行要夠高容納，唔再壓薄 */
                weight: 0.9
            }));
        }
        if (item.stopIndex === destHiddenIndex) return;
        rows.push({ kind: "stop", entry: item.entry,
            stopIndex: item.stopIndex, isStop: item.isStop,
            travelStopIndex: item.travelStopIndex,
            district: item.isStop ? districts[item.stopIndex] : null,
            weight: item.isStop ? 1 : 0.8 });
    });
    if (manualAt.has(stops.length))
        manualAt.get(stops.length).forEach(d => rows.push({
            kind: "label", district: d, stopIndex: stops.length,
            weight: 0.9
        }));
    rows.reverse();
    return { info, travelAll, stops, boundaries, rows, hereIndex,
        destHiddenIndex, districts };
}
function ncTimetableGroups(project) {
    const info = ncEntries(project);
    const sections = parseTimetable(project.timetableText);
    /* 去／回程必須分開：雙欄時間表左右只按行配對，行數不同時
       所選方向尾段空白，逐行後備會將另一方向尾段撈入（58X 去程
       20:10 後誤出回程 18:36）。只有所選方向成個時間表完全無
       資料（例如單向資料只填另一欄）才整體改用另一欄；只要有
       一行，空白行直接跳過，另一方向一行都不取。 */
    const otherSide = info.ttSide === "left" ? "right" : "left";
    const hasPrimary = sections.some(sec => sec.rows.some(r =>
        r.kind === "row" && r[info.ttSide] && r[info.ttSide].time));
    /* 全九巴審計：85 個 dual 選擇只有一個方向有 GTFS 時間表，
       舊寫法靜默改用另一欄，83 個回程面板顯示去程時間但
       標題寫回程總站開出。雙向／早晚特別唔准換欄，空方向
       要警告；單向／循環資料只填另一欄先可整體後備。 */
    const canFallback = !["dual", "special"].includes(project.layout);
    const ttSide = hasPrimary || !canFallback ? info.ttSide : otherSide;
    const ttWarning = !hasPrimary && !canFallback
        ? "夜水晶所選方向未有時間表資料（另一方向資料不會冒充本方向）；請檢查自動載入結果或手填本方向時間表。"
        : "";
    const ttHalf = r => r[ttSide];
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
    }).filter(s => s.items.length);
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
    /* 逐班時間模式：全九巴 39% 方向面板行數超過固定高度
       （58M 回程 444 行），官方夜水晶用班次時段寫法；行數
       過多時將固定時刻按間隔變化摘要成時段＋班次，唔截走
       星期六／日組別。 */
    const totalRows = mergedItems.reduce((n, s) =>
        n + s.items.filter(it => it.kind === "row").length, 0);
    if (totalRows > 60) {
        const toMin = t => {
            const m = String(t).match(/^(\d{1,2}):(\d{2})$/);
            return m ? Number(m[1]) * 60 + Number(m[2]) : null;
        };
        const fmt = min => String(Math.floor(min / 60) % 24)
            .padStart(2, "0") + ":" + String(min % 60).padStart(2, "0");
        mergedItems.forEach(sec => {
            let times = sec.items
                .filter(it => it.kind === "row" && !it.half.freq)
                .map(it => toMin(it.half.time))
                .filter(v => v !== null).sort((a, b) => a - b);
            /* 跨午夜班次（00:10、00:30）屬同一服務日尾段，
               唔可以排到最前令尾班睇落變 23:55（58M 回程）：
               有深夜班次時，凌晨 05:00 前時刻加一日再排序，
               顯示時 fmt 以 %24 轉回 00:xx。 */
            if (times.some(t => t >= 1080) &&
                times.some(t => t < 300))
                times = times.map(t => t < 300 ? t + 1440 : t)
                    .sort((a, b) => a - b);
            if (times.length < 20) return;
            const bands = [];
            for (let i = 0; i + 1 < times.length; i++) {
                const gap = times[i + 1] - times[i];
                if (gap <= 0 || gap > 120) continue;
                const last = bands[bands.length - 1];
                if (last && times[i] <= last.end &&
                    Math.max(last.max, gap) - Math.min(last.min, gap) <= 2) {
                    last.end = times[i + 1];
                    last.min = Math.min(last.min, gap);
                    last.max = Math.max(last.max, gap);
                } else bands.push({ start: times[i], end: times[i + 1],
                    min: gap, max: gap });
            }
            if (!bands.length) return;
            sec.items = bands.map(b => ({ kind: "row", half: {
                time: `${fmt(b.start)} - ${fmt(b.end)}`,
                freq: b.min === b.max ? `${b.min}` : `${b.min}-${b.max}`
            } }));
            sec.hasFreq = true;
        });
    }
    mergedItems.warning = ttWarning;
    return mergedItems;
}
function ncSpecialNoteText(project) {
    return String(ncSettings(project).noteText || "").trim();
}
function ncFareNoteText(project) {
    return String(project.fareNoteText || "").trim();
}
/* 特別備註仿原版灰底框：中文主行較大，| 或換行後的
   英文／補充行較細；先量度實際斷行，令時間表正確下移。 */
function ncSpecialNoteLayout(ctx, text, width) {
    const segments = String(text || "").split(/[|\n]/)
        .map(x => x.trim()).filter(Boolean);
    const rows = [];
    segments.forEach((segment, i) => {
        const size = i === 0
            ? (/[\u2e80-\uffff]/.test(segment) ? 25 : 17) : 15.5;
        const lineH = size + (i === 0 ? 6 : 5);
        setNcFont(ctx, size);
        wrapLines(ctx, segment, width - 24).forEach(line =>
            rows.push({ line, size, lineH }));
    });
    return { rows,
        height: rows.length
            ? Math.max(48, 20 + rows.reduce((n, r) => n + r.lineH, 0)) : 0 };
}
function ncFareNoteLayout(ctx, text, width) {
    if (!String(text || "").trim()) return { rows: [], height: 0 };
    setNcFont(ctx, 14);
    const rows = [];
    String(text).split("\n").forEach(raw => {
        wrapLines(ctx, raw.trim(), width - 24).forEach(line =>
            rows.push({ line, size: 14, lineH: 19 }));
    });
    return { rows,
        height: rows.length ? Math.max(34, 18 + rows.length * 19) : 0 };
}
function ncInterchangeModel(project) {
    const raw = String(project.interchangeText || "").trim();
    if (!raw) return { rows: [], terms: [], height: 0 };
    const rows = [], terms = [];
    raw.split("\n").map(x => x.trim()).filter(Boolean).forEach(line => {
        if (/^[*＊]/.test(line)) terms.push(line.replace(/^[*＊]\s*/, ""));
        else if (line.includes("|"))
            rows.push(line.split("|").map(x => x.trim()));
        else rows.push([line]);
    });
    let height = 58;
    rows.forEach(cols => {
        if (cols.length === 1)
            height += Math.max(20, ncEstLines(cols[0], 244, 14.5) * 19);
        else {
            const widths = cols.length >= 4 ? [52, 52, 82, 58]
                : cols.map(() => 244 / cols.length);
            const lines = Math.max(...cols.map((c, i) =>
                ncEstLines(c, widths[i] - 6, 13)));
            height += Math.max(24, lines * 17 + 6);
        }
    });
    terms.forEach(t => {
        height += Math.max(15, ncEstLines(t, 244, 11) * 14);
    });
    return { rows, terms, height: height + 12 };
}
/* 夜水晶固定尺寸 954×2726（按 Lo 指示，由 954×2640 調整
   至乳豬紙比例）：站點在全高垂直均分；左欄時間表以下有
   空間就保留空白，不拉長時間表去填滿。 */
const NC_H = 2726;
function ncTimetableHeight(groups, ttRowH) {
    if (!groups.length) return 58 + 44;
    return 58 + groups.reduce((n, s) =>
        n + 34 * Math.max(1, s.titles.length) +
        (s.hasFreq ? 42 : 6) +
        s.items.reduce((m, it) => m + (it.kind === "remark"
            ? Math.max(20, ncEstLines(it.text, 236, 12.5) * 17 + 4)
            : ttRowH), 0) + 10, 0) +
        Math.max(0, groups.length - 1) * 12 + 8;
}
function ncHeight(project) {
    if (!project || project.layout !== "circular") return NC_H;
    /* 循環版左右分欄，官方面板較單向乳豬紙短（14X 相）；
       高度按較多一欄站數＋全闊時間表估算，上限仍為 NC_H，
       避免少站循環線行距拉到二百像素。 */
    const info = ncEntries(project);
    const stopCount = info.entries.filter(e =>
        NC_STOP_TYPES.includes(e.type)).length;
    const loop = info.loopIndex || Math.floor(stopCount / 2);
    const maxSide = Math.max(loop, stopCount - loop - 1, 1);
    const stopH = Math.max(620, (maxSide + 3) * 54);
    const groups = ncTimetableGroups(project);
    const maxRows = groups.length ? Math.max(...groups.map(g =>
        g.items.length)) : 0;
    const ttH = groups.length ? 150 + maxRows * 30 : 170;
    /* 灰框左時間表右乘客資訊並排，高度取較高一邊 */
    const notesH = 240 + [ncSpecialNoteText(project),
        ncFareNoteText(project),
        String(project.interchangeText || "").trim()]
        .reduce((n, t) => n + (t ? 80 : 0), 0);
    return Math.max(1450, Math.min(NC_H,
        192 + stopH + 86 + Math.max(ttH, notesH) + 40));
}
/* 車資段：按所選方向篩選收費行，界線站與金額逐段驗證；
   不一致時警告，不靜默錯配或留空。 */
function ncFareModel(project, data) {
    const { info, stops } = data;
    const fares = parseFares(project.fareText).filter(f => f.amount);
    const destTc = info.dest.tc || "";
    const relevant = [];
    fares.forEach(f => {
        const tc = String(f.tc || "").trim();
        if (/全程|Full Fare/i.test(tc + " " + (f.en || ""))) {
            relevant.push({ ...f, boundary: 0, full: true });
            return;
        }
        let from = "", to = "";
        if (tc.includes("<->")) {
            [from, to] = tc.split("<->").map(x => x.trim());
        } else {
            const m = tc.match(/^(?:由)?(.+?)往(.+)$/);
            if (m) { from = m[1].trim(); to = m[2].trim(); }
            else {
                const sm = tc.match(/^(.+?)起$/);
                if (sm) from = sm[1].trim();
            }
        }
        if (to && destTc && !ncNameMatches(to, destTc) &&
            info.direction !== "circular") return;
        let boundary = -1, bestLen = -1;
        stops.forEach((s, i) => {
            if (from && ncNameMatches(from, s.entry.tc) &&
                String(s.entry.tc).length > bestLen) {
                boundary = i;
                bestLen = String(s.entry.tc).length;
            }
        });
        relevant.push({ ...f, boundary, from });
    });
    let boundaries = [...new Set(data.boundaries
        .filter(b => b > 0 && b < stops.length))].sort((a, b) => a - b);
    const derived = [...new Set(relevant
        .filter(f => !f.full && f.boundary > 0)
        .map(f => f.boundary))].sort((a, b) => a - b);
    if (!boundaries.length && derived.length) boundaries = derived;
    const segCount = boundaries.length + 1;
    const full = relevant.find(f => f.full);
    /* 有分段界線時金額按收費表原次序填（載入時已按方向
       ＋站序排序）；按站名配對到的界線位置重排會在界線
       站名重複出現時倒置金額（紅隧轉車站兩次、BBI 落客
       ／上客同名兩站）。無界線、要由站名推導界線時先排序。 */
    const sectionalAll = data.boundaries.length
        ? relevant.filter(f => !f.full)
        : relevant.filter(f => !f.full)
            .sort((a, b) => (a.boundary < 0 ? 999 : a.boundary) -
                (b.boundary < 0 ? 999 : b.boundary));
    /* 循環線收費表可能同時有去／回兩欄的分段行；同一界線
       同一金額只計一次，避免誤報車資段不一致。 */
    const sectional = info.direction === "circular"
        ? sectionalAll.filter((f, i) => !sectionalAll.slice(0, i)
            .some(x => x.boundary === f.boundary &&
                x.amount === f.amount))
        : sectionalAll;
    const amounts = [];
    amounts.push(full ? full.amount :
        (sectional.length && boundaries.length === 0
            ? sectional[0].amount : ""));
    /* 界線站名可能重複出現（796X 將軍澳隧道轉車站兩次、
       314 龜背灣兩次），用站名找界線會取第一次出現令
       金額倒置；收費行本身已按方向＋seq 排序，界線存在
       時按收費行次序填金額。 */
    if (boundaries.length && sectional.length >= boundaries.length) {
        boundaries.forEach((b, i) =>
            amounts.push(sectional[i] ? sectional[i].amount : ""));
    } else {
        boundaries.forEach(b => {
            const exact = sectional.find(f => f.boundary === b);
            amounts.push(exact ? exact.amount : "");
        });
    }
    if (amounts.some(a => !a) && sectional.length) {
        let si = 0;
        for (let i = 0; i < amounts.length; i++) {
            if (amounts[i]) continue;
            while (si < sectional.length &&
                amounts.includes(sectional[si].amount) &&
                sectional[si].boundary !== boundaries[i - 1]) si++;
            if (si < sectional.length) amounts[i] = sectional[si++].amount;
        }
    }
    let warning = "";
    const expected = segCount;
    const got = (full ? 1 : 0) + sectional.length;
    /* 段數啱唔代表界線位置啱：收費行界線站（站名只出現
       一次、配對無歧義）唔在站序分段界線集合入面，
       金額會填錯段，要警告。同名站重複出現時站名配對
       本身有歧義，唔用嚟誤報。 */
    const boundaryMismatch = boundaries.length && sectional.some(f => {
        if (!f.from || f.boundary < 0) return false;
        const matches = stops.filter(s =>
            ncNameMatches(f.from, s.entry.tc)).length;
        return matches === 1 && !boundaries.includes(f.boundary);
    });
    if (fares.length && (got !== expected || amounts.some(a => !a) ||
        boundaryMismatch ||
        sectional.some(f => f.boundary < 0 && boundaries.length)))
        warning = `夜水晶車資段不一致：站序有 ${boundaries.length} 個分段界線（應有 ${expected} 段車資），收費表有 ${got} 段適用於此方向；請核對收費表與分段界線。`;
    return { boundaries, amounts, warning };
}
function ncEffectiveDate(text) {
    const t = String(text || "").trim();
    let m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (m) return `${Number(m[3])} / ${Number(m[2])} / ${m[1]}`;
    m = t.match(/^(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})$/);
    if (m) return `${Number(m[1])} / ${Number(m[2])} / ${m[3]}`;
    return t;
}

/* 夜水晶循環線（Lo 2027-01-02 批准預想圖）：清客總站
   永遠在上、循環點在下；右欄由清客總站向下行至循環點，
   左欄由循環點向上行返清客總站，中間車資欄；站序下方
   循環點橫額，之下灰框左時間表、右乘客資訊。 */
function drawNightCrystalCircularBody(ctx, project, opts) {
    const { W, H, M, bodyY, mainColor, ink, data, warnings } = opts;
    const { info, stops, rows, hereIndex } = data;
    const origin = info.origin;
    const loopIndex = Math.max(1, Math.min(stops.length - 2,
        info.loopIndex || Math.floor(stops.length / 2)));
    const bodyBottom = H - 28;
    const stripVia = t => String(t || "")
        .replace(/[（(](?:經|不經|via)[^）)]*[）)]/gi, "")
        .replace(/[（(][^）)]*(?:星期|繁忙|特別|班次)[^）)]*[）)]/g, "")
        .trim();
    const shownOrigin0 = displayEntry(origin);
    const shownOrigin = { tc: stripVia(shownOrigin0.tc),
        en: stripVia(shownOrigin0.en) };
    const shownLoop0 = displayEntry(info.loopTerminus || origin);
    const shownLoop = { tc: stripVia(shownLoop0.tc),
        en: stripVia(shownLoop0.en) };

    /* 灰框先量高：左時間表、右乘客資訊（轉乘優惠／
       特別備註／收費備註／兒童及長者／班次調整／車資），
       站序區用餘下高度；固定總高不變。 */
    const mergedItems = ncTimetableGroups(project);
    if (mergedItems.warning) warnings.push(mergedItems.warning);
    const specialText = ncSpecialNoteText(project)
        .split(/[|\n]/).map(x => x.trim()).filter(Boolean).join(" ");
    const fareNoteText = ncFareNoteText(project)
        .split("\n").map(x => x.trim()).filter(Boolean).join(" ");
    const interchange = ncInterchangeModel(project);
    const ttGroups = mergedItems.length ? mergedItems : [];
    const greyW = W - M * 2;
    const ttW = Math.round(greyW * 0.60);
    const infoW = greyW - ttW;
    const infoTextW = infoW - 36;
    const passengerSections = [];
    if (interchange.rows.length || interchange.terms.length)
        passengerSections.push({ title: "轉乘優惠",
            lines: interchange.rows.map(cols => cols.join("   "))
                .concat(interchange.terms) });
    if (specialText) passengerSections.push(
        { title: "特別備註", lines: [specialText] });
    if (fareNoteText) passengerSections.push(
        { title: "收費備註", lines: [fareNoteText] });
    passengerSections.push(
        { title: "兒童及長者",
          lines: ["十二歲以下小童及六十五歲或以上長者可獲半價乘車優惠"] },
        { title: "班次調整",
          lines: ["編定班次將因交通情況或車務調動而作適當調整，恕不另行通知"] },
        { title: "車資", lines: ["請預先準備車資，不設找續"] });
    const passengerH = 52 + passengerSections.reduce((n, sec) =>
        n + 26 + sec.lines.reduce((m, line) =>
            m + Math.max(1, ncEstLines(line, infoTextW, 14)) * 19, 0) + 10,
        0) + 8;
    const groupRows = g => g.items.reduce((n, it) =>
        n + (it.kind === "remark"
            ? Math.max(1, ncEstLines(it.text, 200, 12.5)) : 1), 0);
    let ttRowH = 30;
    const ttHeightFor = rowH => {
        if (!ttGroups.length) return 170;
        const maxRows = Math.max(...ttGroups.map(groupRows));
        const head = Math.max(...ttGroups.map(g =>
            34 * Math.max(1, g.titles.length) + (g.hasFreq ? 38 : 8)));
        return 62 + head + maxRows * rowH + 30;
    };
    const loopBandH = 62;
    let ttH = ttHeightFor(ttRowH);
    let greyH = Math.max(ttH, passengerH, 220);
    while (bodyY + 620 + loopBandH + 24 + greyH > bodyBottom &&
           ttRowH > 19) {
        ttRowH -= 1;
        ttH = ttHeightFor(ttRowH);
        greyH = Math.max(ttH, passengerH, 220);
    }
    if (bodyY + 620 + loopBandH + 24 + greyH > bodyBottom)
        warnings.push("夜水晶循環線時間表／乘客資訊內容太多，未能在面板高度內完整顯示；請縮減內容。");
    const stopBottom = bodyBottom - loopBandH - 24 - greyH;
    const stopTop = bodyY;
    const stopH = Math.max(700, stopBottom - stopTop);

    /* 左右欄＋中間車資欄 */
    const fareW = 96;
    const fareX = Math.round(W / 2 - fareW / 2);
    const leftX = M, leftW = fareX - M - 8;
    const rightX = fareX + fareW + 8;
    const rightW = W - M - rightX;
    const leftLineX = leftX + leftW - 24;
    const rightLineX = rightX + 24;

    const rowTravelIndex = r => r.kind === "label"
        ? r.stopIndex
        : (r.isStop ? r.stopIndex : r.travelStopIndex);
    /* 右欄：清客總站（頂）→循環點（底），倒回行車次序
       （標籤在所屬站群上方）；總站／循環點本身不入列。
       左欄：循環點（底）→清客總站（頂），rows 本身倒序
       照用（標籤在所屬站群下方，即駛入該區一邊）。 */
    const rightRows = rows.filter(r => {
        const ti = rowTravelIndex(r);
        if (ti == null || ti > loopIndex) return false;
        if (r.kind === "stop" && r.isStop &&
            (r.stopIndex === 0 || r.stopIndex === loopIndex)) return false;
        return true;
    }).reverse().map(r => ({ ...r, side: "right" }));
    const leftRows = rows.filter(r => {
        const ti = rowTravelIndex(r);
        if (ti == null || ti <= loopIndex) return false;
        if (r.kind === "stop" && r.isStop &&
            r.stopIndex === stops.length - 1 &&
            ncNameMatches(r.entry.tc, origin.tc)) return false;
        return true;
    }).map(r => ({ ...r, side: "left" }));

    /* 字級按較密一欄定，兩欄同一字級 */
    const enAvailOf = side => side === "left"
        ? leftLineX - 24 - (leftX + 188)
        : (rightX + rightW - 10) - (rightX + 188);
    const layoutColumn = (colRows, side) => {
        colRows.forEach(r => { r.baseWeight = r.weight; });
        let unit = stopH / Math.max(1,
            colRows.reduce((n, r) => n + r.weight, 0));
        for (let iter = 0; iter < 4; iter++) {
            const font = Math.max(11, Math.min(22, unit * 0.52));
            let changed = false;
            colRows.forEach(r => {
                if (r.kind !== "stop") return;
                const en = titleCaseEn(displayEntry(r.entry).en || "");
                const lines = en ? ncWrapEnTwoLines(ctx, en,
                    enAvailOf(side), font * 0.8) : [];
                const w = r.baseWeight * (lines.length > 1 ? 1.6 : 1);
                if (Math.abs(w - r.weight) > 0.001) changed = true;
                r.weight = w;
                r.enLines = lines;
            });
            unit = stopH / Math.max(1,
                colRows.reduce((n, r) => n + r.weight, 0));
            if (!changed) break;
        }
        let y = stopTop;
        colRows.forEach(r => {
            r.y = y;
            r.h = unit * r.weight;
            r.cy = y + r.h / 2;
            y += r.h;
        });
        return unit;
    };
    const leftUnit = layoutColumn(leftRows, "left");
    const rightUnit = layoutColumn(rightRows, "right");
    const unitH = Math.min(leftUnit, rightUnit);
    const fontTc = Math.max(11, Math.min(24, unitH * 0.52));
    [leftRows, rightRows].forEach(colRows => colRows.forEach(r => {
        if (r.kind !== "stop") return;
        const en = titleCaseEn(displayEntry(r.entry).en || "");
        r.enLines = en ? ncWrapEnTwoLines(ctx, en,
            enAvailOf(r.side), fontTc * 0.8) : [];
    }));
    const stopCenter = {};
    [...leftRows, ...rightRows].forEach(r => {
        if (r.kind === "stop" && r.isStop) stopCenter[r.stopIndex] = r.cy;
    });
    stopCenter[0] = stopTop + 18;
    stopCenter[loopIndex] = stopBottom - 6;
    if (stopCenter[stops.length - 1] == null)
        stopCenter[stops.length - 1] = stopTop + 18;
    const hereSide = hereIndex <= loopIndex ? "right" : "left";
    const hereY = stopCenter[hereIndex] != null
        ? stopCenter[hereIndex] : stopBottom - 30;

    /* 底色：左右淺綠站序區＋中間淺藍車資欄 */
    ctx.fillStyle = "#dcebc8";
    roundRect(ctx, leftX, stopTop, leftW, stopH, 8); ctx.fill();
    roundRect(ctx, rightX, stopTop, rightW, stopH, 8); ctx.fill();
    ctx.fillStyle = "#f4f8fc";
    ctx.fillRect(fareX, stopTop, fareW, stopH);
    ctx.strokeStyle = "#7fb2d9";
    ctx.lineWidth = 2;
    ctx.strokeRect(fareX, stopTop, fareW, stopH);
    ctx.fillStyle = "#1a3a8a";
    ctx.textAlign = "center";
    setNcFont(ctx, 15, "bold");
    ctx.fillText("車資 Fare", fareX + fareW / 2, stopTop + 16);
    ctx.fillText("車資 Fare", fareX + fareW / 2, stopBottom - 16);

    /* 路線線：右欄由清客總站向下至循環點、左欄由循環點
       向上返清客總站；已過段紅色、未到灰色，底部 U 形
       連接兩欄（循環點一端）。 */
    const drawSeg = (x, y1, y2, color) => {
        if (Math.abs(y2 - y1) < 1) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(x, y1); ctx.lineTo(x, y2); ctx.stroke();
    };
    const grey = "#b9b9b9", red = COL.signRed;
    if (hereSide === "right") {
        drawSeg(rightLineX, stopTop + 14, hereY, red);
        drawSeg(rightLineX, hereY, stopBottom - 4, grey);
        drawSeg(leftLineX, stopBottom - 4, stopTop + 14, grey);
    } else {
        drawSeg(rightLineX, stopTop + 14, stopBottom - 4, red);
        drawSeg(leftLineX, stopBottom - 4, hereY, red);
        drawSeg(leftLineX, hereY, stopTop + 14, grey);
    }
    /* 左欄頂箭嘴指向清客總站標題；右欄底箭嘴指向循環點橫額 */
    ctx.fillStyle = hereIndex >= loopIndex ? red : grey;
    ctx.beginPath();
    ctx.moveTo(leftLineX, stopTop - 4);
    ctx.lineTo(leftLineX - 10, stopTop + 16);
    ctx.lineTo(leftLineX + 10, stopTop + 16);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = hereIndex >= loopIndex ? red : grey;
    ctx.beginPath();
    ctx.moveTo(rightLineX, stopBottom + 4);
    ctx.lineTo(rightLineX - 10, stopBottom - 16);
    ctx.lineTo(rightLineX + 10, stopBottom - 16);
    ctx.closePath(); ctx.fill();
    /* 底部 U 形（循環點連接兩欄） */
    ctx.strokeStyle = hereSide === "left" ? red : grey;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(leftLineX, stopBottom - 4);
    ctx.lineTo(leftLineX, stopBottom + 8);
    ctx.lineTo(rightLineX, stopBottom + 8);
    ctx.lineTo(rightLineX, stopBottom - 4);
    ctx.stroke();

    /* 地區標籤等長（兩欄共用同一長度） */
    const labelTcSize = Math.min(30, fontTc * 1.35);
    const labelEnSize = Math.min(22, fontTc * 0.95);
    let uniformLabelW = 0;
    [...leftRows, ...rightRows].forEach(r => {
        if (r.kind !== "label") return;
        const d = r.district;
        const labelH0 = Math.min(r.h, Math.max(22, labelTcSize * 1.28));
        setNcFont(ctx, labelTcSize, "bold");
        const tcW0 = ctx.measureText(d.tc).width;
        setNcFont(ctx, labelEnSize);
        const enW0 = d.en ? ctx.measureText(d.en).width : 0;
        uniformLabelW = Math.max(uniformLabelW, Math.min(
            leftW - 56, 28 + tcW0 + (d.en ? 10 + enW0 : 0) + labelH0 / 2));
    });

    const drawColumn = colRows => {
        colRows.forEach(r => {
            const isLeft = r.side === "left";
            const colX = isLeft ? leftX : rightX;
            const colW = isLeft ? leftW : rightW;
            const lineX = isLeft ? leftLineX : rightLineX;
            const cy = r.cy;
            if (r.kind === "label") {
                const d = r.district;
                const labelH = Math.min(r.h,
                    Math.max(22, labelTcSize * 1.28));
                const ly = cy - labelH / 2;
                setNcFont(ctx, labelTcSize, "bold");
                const tcW = ctx.measureText(d.tc).width;
                const labelW = uniformLabelW || Math.min(colW - 56,
                    28 + tcW + labelH / 2);
                ctx.fillStyle = d.color;
                ctx.beginPath();
                if (isLeft) {
                    ctx.moveTo(colX, ly);
                    ctx.lineTo(colX + labelW - labelH / 2, ly);
                    ctx.arc(colX + labelW - labelH / 2, cy, labelH / 2,
                        -Math.PI / 2, Math.PI / 2);
                    ctx.lineTo(colX, ly + labelH);
                } else {
                    /* 右欄標籤貼右邊，圓頭向左（原相） */
                    const lx = colX + colW - labelW;
                    ctx.moveTo(colX + colW, ly);
                    ctx.lineTo(lx + labelH / 2, ly);
                    ctx.arc(lx + labelH / 2, cy, labelH / 2,
                        -Math.PI / 2, -Math.PI * 1.5, true);
                    ctx.lineTo(colX + colW, ly + labelH);
                }
                ctx.closePath(); ctx.fill();
                ctx.fillStyle = "#ffffff";
                ctx.textAlign = "left";
                const textX = isLeft ? colX + 14
                    : colX + colW - labelW + labelH / 2 + 8;
                setNcFont(ctx, labelTcSize, "bold");
                ctx.fillText(d.tc, textX, cy + 1);
                if (d.en)
                    ncDrawTextFit(ctx, d.en, textX + 10 + tcW, cy + 1,
                        labelW - labelH / 2 - 26 - tcW, labelEnSize,
                        "", "left");
                return;
            }
            const e = displayEntry(r.entry);
            const passed = r.isStop && r.stopIndex < hereIndex;
            if (r.isStop) {
                const enLineCount = (r.enLines || []).length;
                const bandH = Math.min(r.h * 0.96, Math.max(
                    fontTc * 1.22,
                    enLineCount > 1 ? fontTc * 0.8 * 2.35 : 0));
                ctx.fillStyle = "#ffffff";
                if (isLeft)
                    ctx.fillRect(colX + 26, cy - bandH / 2,
                        lineX + 14 - (colX + 26), bandH);
                else
                    ctx.fillRect(lineX - 14, cy - bandH / 2,
                        colX + colW - 8 - (lineX - 14), bandH);
            }
            ctx.fillStyle = passed ? "#8a8a8a" : ink;
            const iconType = r.entry.type === "bbi" ? "bbi"
                : r.entry.type === "hospital" ? "hospital"
                : r.entry.type === "hotel" ? "hotel"
                : r.entry.type === "kcr" ? "kcr"
                : (r.entry.type === "mtr" ||
                   (typeof isMtrStationName === "function" &&
                    isMtrStationName(r.entry.tc))) ? "mtr" : null;
            if (iconType)
                drawIcon(ctx, iconType,
                    isLeft ? colX + 15 : colX + colW - 15, cy,
                    Math.min(20, Math.max(13, unitH * 0.55)));
            const tcX = colX + 36;
            const enX = colX + 188;
            ncDrawTextFit(ctx, e.tc || "", tcX, cy + 1,
                enX - tcX - 8, fontTc, "", "left");
            const enLines = r.enLines && r.enLines.length ? r.enLines
                : [titleCaseEn(e.en || "")].filter(Boolean);
            const enSize = fontTc * 0.8;
            enLines.forEach((line, li) => {
                const ly = enLines.length > 1
                    ? cy + 1 + (li === 0 ? -enSize * 0.56 : enSize * 0.56)
                    : cy + 1;
                ncDrawEnLine(ctx, line, enX, ly,
                    enAvailOf(r.side), enSize);
            });
            if (!r.isStop && ["tunnel", "highway"].includes(r.entry.type))
                drawIcon(ctx, r.entry.type,
                    isLeft ? lineX - 30 : lineX + 30, cy,
                    Math.min(26, Math.max(15, unitH * 0.7)));
            if (r.isStop) {
                /* 左欄三角向上、右欄三角向下（原相） */
                ctx.fillStyle = ink;
                ctx.beginPath();
                if (isLeft) {
                    ctx.moveTo(lineX, cy - 8);
                    ctx.lineTo(lineX - 9, cy + 7);
                    ctx.lineTo(lineX + 9, cy + 7);
                } else {
                    ctx.moveTo(lineX, cy + 8);
                    ctx.lineTo(lineX - 9, cy - 7);
                    ctx.lineTo(lineX + 9, cy - 7);
                }
                ctx.closePath(); ctx.fill();
            }
            if (r.isStop && r.stopIndex === hereIndex) {
                ctx.fillStyle = COL.signRed;
                ctx.beginPath();
                ctx.arc(lineX, cy, 13, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = "#ffd400";
                ctx.beginPath();
                ctx.arc(lineX, cy, 8, 0, Math.PI * 2); ctx.fill();
            }
        });
    };
    drawColumn(leftRows);
    drawColumn(rightRows);

    /* 您在此：車資欄內小牌指向所在站（仿原相手指牌位置） */
    if (hereIndex > 0 && hereIndex !== loopIndex) {
        const tagY = Math.max(stopTop + 44,
            Math.min(stopBottom - 44, hereY));
        ctx.fillStyle = COL.signRed;
        roundRect(ctx, fareX + 8, tagY - 17, fareW - 16, 34, 8);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        setNcFont(ctx, 15, "bold");
        ctx.fillText("您在此", fareX + fareW / 2, tagY - 4);
        setNcFont(ctx, 9.5);
        ctx.fillText("You are here", fareX + fareW / 2, tagY + 10);
    }

    /* 車資分段：金額放中間欄，位置按該段行車中點所在高度 */
    const fare = ncFareModel(project, data);
    if (fare.warning) warnings.push(fare.warning);
    const segEdges = [0, ...fare.boundaries, stops.length];
    let hereSeg = 0;
    fare.boundaries.forEach((b, i) => {
        if (hereIndex >= b) hereSeg = i + 1;
    });
    const yAtTravel = pos => {
        const lo = Math.max(0, Math.min(stops.length - 1, Math.floor(pos)));
        const hi = Math.min(stops.length - 1, lo + 1);
        const yLo = stopCenter[lo] != null ? stopCenter[lo] : stopBottom;
        const yHi = stopCenter[hi] != null ? stopCenter[hi] : yLo;
        /* 跨循環點一段：兩欄底部同高，直接用底部高度 */
        if (lo === loopIndex) return stopBottom - 60;
        return yLo + (yHi - yLo) * (pos - lo);
    };
    fare.boundaries.forEach(b => {
        const y = yAtTravel(b);
        ctx.strokeStyle = "#7fb2d9";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(fareX, y); ctx.lineTo(fareX + fareW, y); ctx.stroke();
    });
    for (let s = 0; s < segEdges.length - 1; s++) {
        const amount = fare.amounts[s] || "";
        if (!amount) continue;
        const midPos = (segEdges[s] + segEdges[s + 1] - 1) / 2;
        let midY = yAtTravel(midPos);
        midY = Math.max(stopTop + 52, Math.min(stopBottom - 52, midY));
        const size = 27;
        ctx.fillStyle = s === hereSeg ? "#000000" : "#9a9a9a";
        const m = String(amount).match(/^(\$?)(.+)$/);
        setNcFont(ctx, size);
        const numW = ctx.measureText(m[2]).width;
        setNcFont(ctx, size * 0.62);
        const dollarW = m[1] ? ctx.measureText(m[1]).width : 0;
        const startX = fareX + fareW / 2 - (dollarW + numW) / 2;
        ctx.textAlign = "left";
        if (m[1]) {
            setNcFont(ctx, size * 0.62);
            ctx.fillText(m[1], startX, midY - size * 0.18);
        }
        setNcFont(ctx, size);
        ctx.fillText(m[2], startX + dollarW, midY);
    }
    if (fare.warning) {
        ctx.fillStyle = "#b42318";
        ctx.fillRect(fareX + 3, stopBottom - 58, fareW - 6, 24);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        setNcFont(ctx, 12, "bold");
        ctx.fillText("車資段不一致", fareX + fareW / 2, stopBottom - 46);
    }

    /* 底部循環點橫額（主色底白字，預想圖） */
    const bandY = stopBottom + 12;
    ctx.fillStyle = mainColor;
    roundRect(ctx, M, bandY, W - M * 2, loopBandH, 14);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    const loopLine = [shownLoop.tc,
        titleCaseEn(shownLoop.en || "")].filter(Boolean).join("   ");
    ncDrawTextFit(ctx, loopLine, W / 2, bandY + loopBandH / 2 + 1,
        W - M * 2 - 60, 34, "bold", "center");

    /* 下方灰框：左時間表、右乘客資訊（預想圖） */
    const greyY = bandY + loopBandH + 12;
    const greyAvailH = Math.min(greyH, bodyBottom - greyY);
    ctx.fillStyle = "#ededed";
    roundRect(ctx, M, greyY, greyW, greyAvailH, 8);
    ctx.fill();
    ctx.strokeStyle = "#b9b9b9";
    ctx.lineWidth = 1.6;
    roundRect(ctx, M, greyY, greyW, greyAvailH, 8);
    ctx.stroke();
    ctx.strokeStyle = "#c4c4c4";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(M + ttW, greyY + 12);
    ctx.lineTo(M + ttW, greyY + greyAvailH - 12);
    ctx.stroke();

    /* 左：時間表 */
    ctx.fillStyle = ink;
    ctx.textAlign = "left";
    setNcFont(ctx, 22, "bold");
    ctx.fillText("時間表", M + 16, greyY + 28);
    setNcFont(ctx, 15);
    ctx.fillText("Timetable", M + 92, greyY + 28);
    const departText = `${shownOrigin.tc || ""}開出`;
    ctx.textAlign = "right";
    ncDrawTextFit(ctx, departText, M + ttW - 16, greyY + 28,
        ttW - 190, 17, "", "right");
    if (project.effectiveDate) {
        ctx.textAlign = "left";
        setNcFont(ctx, 12.5);
        ctx.fillStyle = "#555";
        ctx.fillText(`生效日期 ${ncEffectiveDate(project.effectiveDate)}`,
            M + 16, greyY + greyAvailH - 16);
        ctx.fillStyle = ink;
    }
    const splitTtTitle = title => {
        const t = String(title || "").trim();
        const i = t.search(/[A-Za-z]/);
        if (i < 0) return { tc: t, en: "" };
        return { tc: t.slice(0, i).trim(), en: t.slice(i).trim() };
    };
    if (!ttGroups.length) {
        ctx.fillStyle = "#666";
        ctx.textAlign = "center";
        setNcFont(ctx, 16);
        ctx.fillText("（時間表未填寫）", M + ttW / 2, greyY + 110);
    } else {
        const colGap = 10;
        const colW = (ttW - 24 - colGap * (ttGroups.length - 1)) /
            ttGroups.length;
        ttGroups.forEach((group, gi) => {
            const boxX = M + 12 + gi * (colW + colGap);
            let cy = greyY + 52;
            const boxBottom = greyY + greyAvailH - 34;
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(boxX, cy, colW, boxBottom - cy);
            ctx.strokeStyle = "#a8a8a8";
            ctx.lineWidth = 1.2;
            ctx.strokeRect(boxX, cy, colW, boxBottom - cy);
            group.titles.forEach(title => {
                const { tc, en } = splitTtTitle(title);
                ctx.fillStyle = timetableTitleColor(title);
                ctx.textAlign = "left";
                setNcFont(ctx, 17);
                ctx.fillText(tc, boxX + 8, cy + 16);
                if (en) {
                    setNcFont(ctx, 11);
                    ctx.fillText(en, boxX + 8, cy + 30);
                }
                cy += 38;
            });
            if (!group.titles.length) cy += 38;
            ctx.strokeStyle = "#c4c4c4";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(boxX, cy); ctx.lineTo(boxX + colW, cy); ctx.stroke();
            const freqX = boxX + colW * 0.52;
            if (group.hasFreq) {
                ctx.fillStyle = ink;
                ctx.textAlign = "center";
                setNcFont(ctx, 13);
                ctx.fillText("班次（分鐘）", freqX + colW * 0.24, cy + 13);
                setNcFont(ctx, 10);
                ctx.fillText("Freq. (minutes)", freqX + colW * 0.24, cy + 27);
                cy += 34;
            } else cy += 8;
            let period = 0;
            group.items.forEach(it => {
                const ih = it.kind === "remark"
                    ? Math.max(20, ncEstLines(it.text, colW - 16, 12) * 16 + 4)
                    : ttRowH;
                if (cy + ih > boxBottom) {
                    if (!warnings.some(w => w.includes("時間表內容太多")))
                        warnings.push("夜水晶循環線時間表內容太多，未能在固定高度內完整顯示；請縮減時間表。");
                    cy += ih;
                    return;
                }
                if (it.kind === "row" && it.half.freq && period % 2 === 1) {
                    ctx.fillStyle = "#e3e3e3";
                    ctx.fillRect(freqX, cy, colW * 0.48 - 4, ih);
                }
                if (it.kind === "row" && it.half.freq) period++;
                if (it.kind === "notice") {
                    ctx.fillStyle = "#d40000";
                    ctx.textAlign = "left";
                    ncDrawTextFit(ctx, it.text, boxX + 8, cy + ih / 2,
                        colW - 16, 14, "", "left");
                } else if (it.kind === "remark") {
                    ctx.fillStyle = "#444";
                    ctx.textAlign = "left";
                    setNcFont(ctx, 12);
                    let ry = cy + 9;
                    wrapLines(ctx, it.text, colW - 16).forEach(line => {
                        ctx.fillText(line, boxX + 8, ry);
                        ry += 16;
                    });
                } else {
                    const half = it.kind === "end"
                        ? { time: it.time, freq: "" } : it.half;
                    const timeText = half.time.replace(/\s*-\s*.*$/, "").trim();
                    ctx.fillStyle = ink;
                    ctx.textAlign = "left";
                    setNcFont(ctx, ttRowH < 26 ? 15 : 18);
                    ctx.fillText(timeText, boxX + 14, cy + ih / 2 + 1);
                    if (half.freq) {
                        ctx.textAlign = "center";
                        setNcFont(ctx, ttRowH < 26 ? 17 : 20);
                        ctx.fillText(half.freq.replace(/-/g, " - "),
                            freqX + colW * 0.24, cy + ih / 2 + 1);
                    }
                }
                cy += ih;
            });
        });
    }

    /* 右：乘客資訊 */
    const infoX = M + ttW + 18;
    ctx.fillStyle = ink;
    ctx.textAlign = "left";
    setNcFont(ctx, 22, "bold");
    ctx.fillText("乘客資訊", infoX, greyY + 28);
    setNcFont(ctx, 13);
    ctx.fillText("Passenger Information", infoX + 100, greyY + 28);
    let iy = greyY + 52;
    passengerSections.forEach(sec => {
        if (iy > greyY + greyAvailH - 30) {
            if (!warnings.some(w => w.includes("乘客資訊內容太多")))
                warnings.push("夜水晶循環線乘客資訊內容太多，未能完整顯示；請縮減轉乘優惠／備註文字。");
            return;
        }
        ctx.fillStyle = mainColor;
        ctx.textAlign = "left";
        setNcFont(ctx, 16, "bold");
        ctx.fillText(sec.title, infoX, iy + 9);
        iy += 26;
        ctx.fillStyle = "#333";
        setNcFont(ctx, 14);
        sec.lines.forEach(line => {
            wrapLines(ctx, line, infoTextW).forEach(wrapped => {
                if (iy < greyY + greyAvailH - 12)
                    ctx.fillText(wrapped, infoX, iy + 7);
                iy += 19;
            });
        });
        iy += 10;
    });
}

function drawNightCrystalRouteMap(ctx, project) {
    if (ctx.setGroup) ctx.setGroup("夜水晶路線圖");
    const W = 954, H = ncHeight(project), M = 28;
    /* 車費欄右邊內縮露底色；QR 右邊同車費欄右邊拍齊。 */
    const fareInset = 24, fareW = 116;
    const fareRight = W - M - fareInset;
    const qrSize = 90, qrX = fareRight - qrSize;
    const settings = ncSettings(project);
    const warnings = [];
    const data = ncRows(project, warnings);
    const { info, stops, rows, hereIndex, destHiddenIndex } = data;
    const { origin, dest } = info;
    if (info.warning) warnings.push(info.warning);
    if (!String(project.timetableText || "").split("\n")
            .some(l => /\d{1,2}:\d{2}/.test(l)))
        warnings.push("夜水晶時間表尚未載入：請按「自動載入時間表」，或在時間表欄填寫。");
    if (!String(project.fareText || "").trim())
        warnings.push("夜水晶車費尚未載入：請按「自動載入車費」，或在收費欄填寫。");
    const isKmb = ["kmb", "lwb"].includes(project.companyPreset);
    /* 循環線標題係清客總站，但主色按循環點地區（預想圖） */
    const colorDest = info.direction === "circular"
        ? (info.loopTerminus || dest) : dest;
    const destEntry = info.direction === "circular"
        ? (stops.find(s => ncNameMatches(s.entry.tc, colorDest.tc)) || {}).entry ||
          (stops.length ? stops.reduce((far, s) => {
              const o = stops[0].entry;
              const d = (s.entry.lat != null && o.lat != null)
                  ? Math.hypot((s.entry.lat - o.lat) * 111000,
                      (s.entry.long - o.long) * 102000) : 0;
              return d > far.d ? { entry: s.entry, d } : far;
          }, { entry: stops[0].entry, d: -1 }).entry : colorDest)
        : (stops.length ? stops[stops.length - 1].entry : dest);
    const destDistrict = ncDistrictOfName(colorDest.tc) ||
        ncDistrictOfEntry(destEntry) ||
        [...(data.districts || [])].reverse().find(Boolean) || null;
    const destCoord = typeof normalizeLatLong === "function"
        ? normalizeLatLong(destEntry && destEntry.lat,
            destEntry && destEntry.long)
        : { lat: destEntry && destEntry.lat,
            long: destEntry && destEntry.long };
    /* 一律標準款：主色只跟手選主色或目的地地區，
       不再按自動款式切換特快／通宵／系列色。 */
    let mainColor = settings.mainColor ||
        (destDistrict ? destDistrict.color
            : ncRegionColorOfCoord(destCoord.lat, destCoord.long) ||
                "#555555");
    if (!settings.mainColor && !destDistrict &&
        !ncRegionColorOfCoord(destCoord.lat, destCoord.long))
        warnings.push("夜水晶未能判定目的地地區，主色暫用灰色；請在預覽上方選擇主色。");
    const overnight = false;
    const pageBg = "#ffffff";
    const ink = "#000000";
    const panelBg = "#ededed";
    const titleBg = mainColor;

    ctx.fillStyle = pageBg;
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = "middle";

    /* 頂部熱線列：按公司資料，不冒充九巴 */
    const hotlineTc = project.hotlineTc || "";
    const hotlineEn = project.hotlineEn || "";
    const hotlineNumber = project.hotlineNumber || "";
    const website = project.websiteText || "";
    ctx.fillStyle = overnight ? "#ffffff" : "#1a3a8a";
    ctx.textAlign = "right";
    if (hotlineTc) {
        setNcFont(ctx, 17, "bold");
        ctx.fillText(hotlineTc, W - M - 330, 28);
    }
    if (hotlineEn) {
        setNcFont(ctx, 12);
        ctx.fillText(hotlineEn, W - M - 330, 48);
    }
    if (hotlineNumber) {
        setNcFont(ctx, 32, "bold");
        ctx.fillText(hotlineNumber, W - M - 150, 34);
    }
    if (website) {
        setNcFont(ctx, 13);
        ctx.fillText(website, W - M - 150, 58);
    }
    if (!project.logoBlank && logoImage && logoImage.complete &&
        logoImage.naturalWidth) {
        const scale = Math.min(140 / logoImage.naturalWidth,
            54 / logoImage.naturalHeight);
        const dw = logoImage.naturalWidth * scale;
        const dh = logoImage.naturalHeight * scale;
        ctx.drawImage(logoImage, W - M - dw, 36 - dh / 2, dw, dh);
    } else if (!project.logoBlank && project.companyPreset &&
        project.companyPreset !== "blank") {
        ctx.fillStyle = overnight ? "#ffffff" : COL.signRed;
        ctx.textAlign = "right";
        setNcFont(ctx, 34, "bold italic");
        ctx.fillText(project.companyPreset.toUpperCase(), W - M, 38);
    }
    ctx.strokeStyle = COL.signRed;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(M, 70); ctx.lineTo(W - M, 70); ctx.stroke();

    /* 標題列：路線號碼白框（地區色描邊）＋目的地置中＋真 QR */
    const titleY = 78, titleH = 100;
    ctx.fillStyle = titleBg;
    roundRect(ctx, M, titleY, W - M * 2, titleH, 10);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, M + 8, titleY + 8, 252, titleH - 16, 8);
    ctx.fill();
    ctx.strokeStyle = mainColor;
    ctx.lineWidth = 4;
    roundRect(ctx, M + 8, titleY + 8, 252, titleH - 16, 8);
    ctx.stroke();
    ctx.fillStyle = "#000";
    const routeNo = project.routeNo || "";
    /* 同雙向圖原理分段：數字前字母同數字一樣大，
       數字後字母為數字高度 3/4，並與數字底線對齊。 */
    const routeMatch = routeNo.match(/^([A-Za-z]*)(.*?)([A-Za-z]+)$/);
    const routeParts = routeMatch && /\d/.test(routeMatch[2])
        ? [{ t: routeMatch[1] + routeMatch[2], r: 1 },
           { t: routeMatch[3], r: 3 / 4 }]
        : [{ t: routeNo, r: 1 }];
    const routeWidth = size => routeParts.reduce((sum, part) => {
        setNcFont(ctx, size * part.r, "bold");
        return sum + ctx.measureText(part.t).width;
    }, 0);
    let routeSize = 76;
    while (routeSize > 30 && routeWidth(routeSize) > 236) routeSize -= 1;
    let routeX = M + 134 - routeWidth(routeSize) / 2;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    routeParts.forEach(part => {
        setNcFont(ctx, routeSize * part.r, "bold");
        ctx.fillText(part.t, routeX,
            titleY + titleH / 2 + routeSize * 0.36 + 2);
        routeX += ctx.measureText(part.t).width;
    });
    ctx.textBaseline = "middle";
    const stripVia = t => String(t || "")
        .replace(/[（(](?:經|不經|via)[^）)]*[）)]/gi, "")
        .replace(/[（(][^）)]*(?:星期|繁忙|特別|班次)[^）)]*[）)]/g, "")
        .trim();
    /* 循環線頂部固定清客總站，唔隨「您在此」切換。 */
    const shownDestRaw0 = displayEntry(dest);
    const shownDestRaw = { tc: stripVia(shownDestRaw0.tc),
        en: stripVia(shownDestRaw0.en) };
    /* 循環線頂部只寫清客總站名，不加「（循環線）」 */
    const shownDest = shownDestRaw;
    const destAreaX = M + 268, destAreaW = qrX - 12 - destAreaX;
    ctx.fillStyle = "#ffffff";
    ncDrawTextFit(ctx, shownDest.tc || "", destAreaX + destAreaW / 2,
        titleY + 36, destAreaW - 12, 58, "bold", "center");
    ncDrawTextFit(ctx, titleCaseEn(shownDest.en || ""),
        destAreaX + destAreaW / 2, titleY + 76, destAreaW - 12, 27, "",
        "center");
    /* QR 預設自動用運輸署 GTFS 官方 route_url 格式，
       公眾瀏覽器可直接開路線頁；手動連結優先。
       方向參數未有公開證據：bound 只見於內部接口，
       唔估入 QR，入頁後方向可能要再揀。 */
    const autoQrUrl = isKmb && String(project.routeNo || "").trim()
        ? "https://search.kmb.hk/KMBWebSite/?action=routesearch&route=" +
          encodeURIComponent(String(project.routeNo).trim()) + "&lang=zh-hk"
        : "";
    const effectiveQrUrl = settings.qrUrl || autoQrUrl;
    const qrOk = ncDrawQr(ctx, qrX, titleY + 5, qrSize, effectiveQrUrl);
    if (effectiveQrUrl && !qrOk)
        warnings.push("夜水晶 QR 連結太長，未能製成可掃 QR；請改用較短連結。");

    const bodyY = titleY + titleH + 14;
    if (info.direction === "circular") {
        drawNightCrystalCircularBody(ctx, project, {
            W, H, M, bodyY, mainColor, ink, data, warnings });
        [...new Set(warnings)].forEach(message =>
            reportDrawWarning(ctx, { type: "night-crystal", message }));
        return;
    }
    const bodyBottom = H - 64;
    const leftX = M, leftW = 272;
    const rightX = M + leftW + 16, rightW = W - M - rightX;
    const fareX0 = fareRight - fareW;
    const stopAreaW = fareX0 - rightX;
    const lineX = rightX + stopAreaW - 34;

    /* 行高按權重平均分佈填滿全高（標籤較薄）；少站亦由頂至底
       分佈，起點近底部，不上下置中留空。 */
    const availH = bodyBottom - bodyY;
    const enX = rightX + stopAreaW * 0.47;
    /* 英文長名分兩行，嗰行權重加大容納兩行白格；字級
       按最終行高定，分行後唔縮字。迭代至行數穩定。 */
    rows.forEach(r => { r.baseWeight = r.weight; r.enLines = null; });
    let unitH = 0, fontTc = 22;
    for (let iter = 0; iter < 4; iter++) {
        const totalWeight = Math.max(1,
            rows.reduce((n, r) => n + r.weight, 0));
        unitH = availH / totalWeight;
        fontTc = Math.max(11, Math.min(22, unitH * 0.5));
        let changed = false;
        rows.forEach(r => {
            if (r.kind !== "stop") return;
            const en = titleCaseEn(displayEntry(r.entry).en || "");
            const avail = lineX - (r.isStop ? 24 : 54) - enX;
            const lines = en
                ? ncWrapEnTwoLines(ctx, en, avail, fontTc * 0.8) : [];
            const w = r.baseWeight * (lines.length > 1 ? 1.6 : 1);
            if (Math.abs(w - r.weight) > 0.001) changed = true;
            r.weight = w;
            r.enLines = lines;
        });
        if (!changed) break;
    }
    {
        const totalWeight = Math.max(1,
            rows.reduce((n, r) => n + r.weight, 0));
        unitH = availH / totalWeight;
        fontTc = Math.max(11, Math.min(22, unitH * 0.5));
        rows.forEach(r => {
            if (r.kind !== "stop") return;
            const en = titleCaseEn(displayEntry(r.entry).en || "");
            const avail = lineX - (r.isStop ? 24 : 54) - enX;
            r.enLines = en
                ? ncWrapEnTwoLines(ctx, en, avail, fontTc * 0.8) : [];
        });
    }
    let cursorY = bodyY;
    rows.forEach(r => {
        r.y = cursorY;
        r.h = unitH * r.weight;
        r.cy = r.y + r.h / 2;
        cursorY += r.h;
    });
    const stopCenter = {};
    rows.forEach(r => {
        if (r.kind === "stop" && r.isStop) stopCenter[r.stopIndex] = r.cy;
    });
    if (destHiddenIndex >= 0) stopCenter[destHiddenIndex] = bodyY + 18;
    const hereY = stopCenter[hereIndex] != null
        ? stopCenter[hereIndex] : bodyBottom - unitH / 2;
    const originY = stopCenter[0] != null
        ? stopCenter[0] : bodyBottom - unitH / 2;

    /* 右欄底色＋車資欄 */
    ctx.fillStyle = overnight ? "#24301f" : "#dcebc8";
    roundRect(ctx, rightX, bodyY, rightW, bodyBottom - bodyY, 8);
    ctx.fill();
    const fareX = fareX0;
    ctx.fillStyle = overnight ? "#1b2733" : "#f4f8fc";
    ctx.fillRect(fareX, bodyY, fareW, bodyBottom - bodyY);
    ctx.strokeStyle = "#7fb2d9";
    ctx.lineWidth = 2;
    ctx.strokeRect(fareX, bodyY, fareW, bodyBottom - bodyY);
    ctx.fillStyle = overnight ? "#ffffff" : "#1a3a8a";
    ctx.textAlign = "center";
    setNcFont(ctx, 15, "bold");
    ctx.fillText("車資 Fare", fareX + fareW / 2, bodyY + 16);
    ctx.fillText("車資 Fare", fareX + fareW / 2, bodyBottom - 16);

    /* 路線直線：本站以上紅色、以下灰色至起點，不伸到欄底 */
    if (hereY < originY) {
        ctx.strokeStyle = "#b9b9b9";
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(lineX, hereY); ctx.lineTo(lineX, originY); ctx.stroke();
    }
    ctx.strokeStyle = COL.signRed;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(lineX, bodyY + 14); ctx.lineTo(lineX, hereY); ctx.stroke();
    ctx.fillStyle = COL.signRed;
    ctx.beginPath();
    ctx.moveTo(lineX, bodyY - 2);
    ctx.lineTo(lineX - 9, bodyY + 16);
    ctx.lineTo(lineX + 9, bodyY + 16);
    ctx.closePath(); ctx.fill();

    /* 車站列：英文固定中間欄左對齊，中文在左欄，互不重疊 */
    /* 地區標籤底色等長：以該線實際顯示標籤中最長者為準，
       全部統一長度，唔因地區名長短逐個變。 */
    const labelTcSize0 = Math.min(30, fontTc * 1.35);
    const labelEnSize0 = Math.min(22, fontTc * 0.95);
    let uniformLabelW = 0;
    rows.forEach(r => {
        if (r.kind !== "label") return;
        const d = r.district;
        const labelH0 = Math.min(r.h,
            Math.max(22, labelTcSize0 * 1.28));
        setNcFont(ctx, labelTcSize0, "bold");
        const tcW0 = ctx.measureText(d.tc).width;
        setNcFont(ctx, labelEnSize0);
        const enW0 = d.en ? ctx.measureText(d.en).width : 0;
        uniformLabelW = Math.max(uniformLabelW, Math.min(
            stopAreaW - 70,
            28 + tcW0 + (d.en ? 10 + enW0 : 0) + labelH0 / 2));
    });
    rows.forEach(r => {
        const y = r.y, cy = r.cy;
        if (r.kind === "label") {
            const d = r.district;
            /* 原圖地區標籤字體比站名大：中文約站名 1.35 倍，
               英文約站名中文大小（仍大過站名英文） */
            const labelTcSize = Math.min(30, fontTc * 1.35);
            const labelEnSize = Math.min(22, fontTc * 0.95);
            const labelH = Math.min(r.h, Math.max(22, labelTcSize * 1.28));
            const ly2 = cy - labelH / 2;
            setNcFont(ctx, labelTcSize, "bold");
            const tcW = ctx.measureText(d.tc).width;
            setNcFont(ctx, labelEnSize);
            const enW = d.en ? ctx.measureText(d.en).width : 0;
            const labelW = uniformLabelW || Math.min(stopAreaW - 70,
                28 + tcW + (d.en ? 10 + enW : 0) + labelH / 2);
            ctx.fillStyle = d.color;
            ctx.beginPath();
            ctx.moveTo(rightX, ly2);
            ctx.lineTo(rightX + labelW - labelH / 2, ly2);
            ctx.arc(rightX + labelW - labelH / 2, cy, labelH / 2,
                -Math.PI / 2, Math.PI / 2);
            ctx.lineTo(rightX, ly2 + labelH);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.textAlign = "left";
            setNcFont(ctx, labelTcSize, "bold");
            ctx.fillText(d.tc, rightX + 14, cy + 1);
            if (d.en) {
                ncDrawTextFit(ctx, d.en, rightX + 24 + tcW, cy + 1,
                    labelW - 36 - tcW, labelEnSize, "", "left");
            }
            return;
        }
        const e = displayEntry(r.entry);
        const passed = r.isStop && r.stopIndex < hereIndex;
        if (r.isStop) {
            /* 圖層（Lo 定）：底色 → 紅／灰箭嘴直線 → 白色
               站名長方格 → 站名 → 向上黑三角 → 紅黃圓。
               白格右端伸過直線，覆蓋箭嘴身，令紅／灰只喺
               站與站之間露出；原圖白底只比站名字略高
               （約字高 1.22 倍），行距拉開時白底不跟住變高。 */
            const enLineCount = (r.enLines || []).length;
            const bandH = Math.min(r.h * 0.96, Math.max(
                fontTc * 1.22,
                enLineCount > 1 ? fontTc * 0.8 * 2.35 : 0));
            ctx.fillStyle = overnight ? "#2b2b2b" : "#ffffff";
            ctx.fillRect(rightX + 26, cy - bandH / 2,
                lineX + 14 - (rightX + 26), bandH);
        }
        ctx.fillStyle = passed ? "#8a8a8a" : ink;
        const iconType = r.entry.type === "bbi" ? "bbi"
            : r.entry.type === "hospital" ? "hospital"
            : r.entry.type === "hotel" ? "hotel"
            : r.entry.type === "kcr" ? "kcr"
            : (r.entry.type === "mtr" ||
               (typeof isMtrStationName === "function" &&
                isMtrStationName(r.entry.tc))) ? "mtr" : null;
        if (iconType)
            drawIcon(ctx, iconType, rightX + 15, cy,
                Math.min(20, Math.max(13, unitH * 0.55)));
        ncDrawTextFit(ctx, e.tc || "", rightX + 36, cy + 1,
            enX - rightX - 44, fontTc, "", "left");
        const enLines = r.enLines && r.enLines.length ? r.enLines
            : [titleCaseEn(e.en || "")].filter(Boolean);
        const enAvail = lineX - (r.isStop ? 24 : 54) - enX;
        const enSize = fontTc * 0.8;
        enLines.forEach((line, li) => {
            const ly3 = enLines.length > 1
                ? cy + 1 + (li === 0 ? -enSize * 0.56 : enSize * 0.56)
                : cy + 1;
            ncDrawEnLine(ctx, line, enX, ly3, enAvail, enSize);
        });
        if (!r.isStop && ["tunnel", "highway"].includes(r.entry.type))
            drawIcon(ctx, r.entry.type, lineX - 30, cy,
                Math.min(26, Math.max(15, unitH * 0.7)));
        if (r.isStop) {
            /* 向上黑三角正正喺紅／灰箭嘴正上方（同一中心線）、
               站名右方，覆蓋喺白色站名底色之上。 */
            ctx.fillStyle = ink;
            ctx.beginPath();
            ctx.moveTo(lineX, cy - 8);
            ctx.lineTo(lineX - 9, cy + 7);
            ctx.lineTo(lineX + 9, cy + 7);
            ctx.closePath(); ctx.fill();
        }
        if (r.isStop && r.stopIndex === hereIndex) {
            /* 所在站紅大實心圓＋黃細圓覆蓋喺黑三角之上。 */
            ctx.fillStyle = COL.signRed;
            ctx.beginPath();
            ctx.arc(lineX, cy, 13, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#ffd400";
            ctx.beginPath();
            ctx.arc(lineX, cy, 8, 0, Math.PI * 2); ctx.fill();
        }
    });

    /* 車資分段：分隔線對正界線站，本站所屬段黑色、其餘灰色；
       $ 較細並靠上。 */
    const fare = ncFareModel(project, data);
    if (fare.warning) warnings.push(fare.warning);
    const segEdges = [0, ...fare.boundaries, stops.length];
    let hereSeg = 0;
    fare.boundaries.forEach((b, i) => { if (hereIndex >= b) hereSeg = i + 1; });
    for (let s = 0; s < segEdges.length - 1; s++) {
        const fromIdx = segEdges[s];
        const yBottom = s === 0 ? bodyBottom - 30
            : (stopCenter[fromIdx] != null ? stopCenter[fromIdx] : bodyBottom);
        const yTop = s === segEdges.length - 2 ? bodyY + 30
            : (stopCenter[segEdges[s + 1]] != null
                ? stopCenter[segEdges[s + 1]] : bodyY);
        if (s > 0) {
            ctx.strokeStyle = "#7fb2d9";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(fareX, yBottom); ctx.lineTo(fareX + fareW, yBottom);
            ctx.stroke();
        }
        const amount = fare.amounts[s] || "";
        if (amount) {
            const midY = (yTop + yBottom) / 2;
            const segH = Math.max(24, yBottom - yTop);
            const size = Math.max(15, Math.min(30, segH * 0.42));
            ctx.fillStyle = s === hereSeg
                ? (overnight ? "#ffffff" : "#000000") : "#9a9a9a";
            const m = String(amount).match(/^(\$?)(.+)$/);
            setNcFont(ctx, size);
            const numW = ctx.measureText(m[2]).width;
            setNcFont(ctx, size * 0.62);
            const dollarW = m[1] ? ctx.measureText(m[1]).width : 0;
            const startX = fareX + fareW / 2 - (dollarW + numW) / 2;
            ctx.textAlign = "left";
            if (m[1]) {
                setNcFont(ctx, size * 0.62);
                ctx.fillText(m[1], startX, midY - size * 0.18);
            }
            setNcFont(ctx, size);
            ctx.fillText(m[2], startX + dollarW, midY);
        }
    }
    if (fare.warning) {
        ctx.fillStyle = "#b42318";
        ctx.fillRect(fareX + 3, bodyBottom - 58, fareW - 6, 24);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        setNcFont(ctx, 12, "bold");
        ctx.fillText("車資段不一致", fareX + fareW / 2, bodyBottom - 46);
    }

    /* 左欄時間表 */
    let ly = bodyY;
    const shownOrigin0 = displayEntry(origin);
    const shownOrigin = { tc: stripVia(shownOrigin0.tc),
        en: stripVia(shownOrigin0.en) };
    const splitTtTitle = title => {
        const t = String(title || "").trim();
        const i = t.search(/[A-Za-z]/);
        if (i < 0) return { tc: t, en: "" };
        return { tc: t.slice(0, i).trim(), en: t.slice(i).trim() };
    };
    const mergedItems = ncTimetableGroups(project);
    if (mergedItems.warning) warnings.push(mergedItems.warning);
    const ttHeaderH = 34, ttSubH = 42, ttGap = 12;
    const ttBoxX = leftX + 8, ttBoxW = leftW - 16;
    let ttTitleTcSize = 18;
    mergedItems.forEach(({ titles }) => titles.forEach(title => {
        const { tc, en } = splitTtTitle(title);
        setNcFont(ctx, 18);
        const tcW18 = ctx.measureText(tc).width;
        setNcFont(ctx, 13.5);
        const enW = en ? ctx.measureText(en).width : 0;
        const total = tcW18 + (en ? 6 + enW : 0);
        if (total > ttBoxW - 20)
            ttTitleTcSize = Math.min(ttTitleTcSize,
                18 * (ttBoxW - 20) / total);
    }));
    ttTitleTcSize = Math.max(11, ttTitleTcSize);
    const ttTitleEnSize = ttTitleTcSize * 3 / 4;
    const ttClockCx = ttBoxX + 10 + ttTitleTcSize * 3;
    const specialNote = ncSpecialNoteLayout(ctx,
        ncSpecialNoteText(project), leftW);
    const fareNote = ncFareNoteLayout(ctx, ncFareNoteText(project), leftW);
    const interchange = ncInterchangeModel(project);
    /* 特別備註在時間表之上、收費備註及轉乘在時間表之下，
       三者連同底部「您在此」一併預留，時間表行距才收縮。 */
    const reservedBelow = 72 +
        (specialNote.height ? specialNote.height + 12 : 0) +
        (fareNote.height ? fareNote.height + 12 : 0) +
        (interchange.height ? interchange.height + 12 : 0);
    let ttRowH = 32;
    const ttAvail = Math.max(160, bodyBottom - bodyY - reservedBelow);
    while (ncTimetableHeight(mergedItems, ttRowH) > ttAvail && ttRowH > 20)
        ttRowH -= 1;
    const ttNeeded = ncTimetableHeight(mergedItems, ttRowH);
    const ttH = Math.min(ttAvail, ttNeeded);
    if (ttNeeded > ttAvail)
        warnings.push("夜水晶時間表內容太多，即使縮行距仍未能在固定高度內完整顯示；請縮減時間表或改用逐班時間以外的寫法。");
    /* 特別備註：灰底框置於時間表（開出標題）之上，
       跟原版「不停屯門公路轉車站」位置一致。 */
    if (specialNote.height) {
        ctx.fillStyle = "#e2e2e2";
        roundRect(ctx, leftX, ly, leftW, specialNote.height, 6);
        ctx.fill();
        ctx.strokeStyle = "#c8c8c8";
        ctx.lineWidth = 1.2;
        roundRect(ctx, leftX, ly, leftW, specialNote.height, 6);
        ctx.stroke();
        ctx.fillStyle = ink;
        ctx.textAlign = "left";
        let ny = ly + 10;
        specialNote.rows.forEach(row => {
            setNcFont(ctx, row.size);
            ctx.fillText(row.line, leftX + 12, ny + row.lineH / 2);
            ny += row.lineH;
        });
        ly += specialNote.height + 12;
    }
    ctx.fillStyle = panelBg;
    roundRect(ctx, leftX, ly, leftW, ttH, 8);
    ctx.fill();
    ctx.strokeStyle = "#b9b9b9";
    ctx.lineWidth = 1.6;
    roundRect(ctx, leftX, ly, leftW, ttH, 8);
    ctx.stroke();
    const originTc = `${shownOrigin.tc || ""}開出`;
    const originTcSize = fitNcFontSize(ctx, originTc, leftW - 70, 20, "", 11);
    ctx.strokeStyle = "#c8102e";
    ctx.lineWidth = Math.max(2.2, originTcSize * 0.15);
    ctx.lineCap = "round";
    roundRect(ctx, leftX + 10, ly + 10, 40, 40, 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(leftX + 30, ly + 30, 17, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(leftX + 30, ly + 30); ctx.lineTo(leftX + 30, ly + 17);
    ctx.moveTo(leftX + 30, ly + 30); ctx.lineTo(leftX + 21, ly + 30);
    ctx.stroke();
    ctx.lineCap = "butt";
    ctx.fillStyle = ink;
    ctx.textAlign = "left";
    setNcFont(ctx, originTcSize);
    ctx.fillText(originTc, leftX + 58, ly + 23);
    const originEn = `From ${titleCaseEn(shownOrigin.en || "")}`;
    setNcFont(ctx, fitNcFontSize(ctx, originEn, leftW - 70, 14, "", 9));
    ctx.fillText(originEn, leftX + 58, ly + 43);
    let ty = ly + 58;
    const ttBottom = ly + ttH - 8;
    if (!mergedItems.length) {
        ctx.fillStyle = overnight ? "#cccccc" : "#666";
        ctx.textAlign = "center";
        setNcFont(ctx, 14);
        ctx.fillText("（時間表未填寫）", leftX + leftW / 2, ty + 22);
    }
    mergedItems.forEach(({ titles, items, hasFreq }) => {
        const boxX = ttBoxX, boxW = ttBoxW;
        const itemH = it => it.kind === "remark"
            ? Math.max(20, ncEstLines(it.text, 236, 12.5) * 17 + 4)
            : ttRowH;
        const headH = ttHeaderH * Math.max(1, titles.length);
        const boxH = headH + (hasFreq ? ttSubH : 6) +
            items.reduce((m, it) => m + itemH(it), 0) + 10;
        const drawH = Math.min(boxH, Math.max(0, ttBottom - ty));
        if (drawH <= 0) return;
        ctx.fillStyle = overnight ? "#262626" : "#ffffff";
        ctx.fillRect(boxX, ty, boxW, drawH);
        ctx.strokeStyle = "#a8a8a8";
        ctx.lineWidth = 1.2;
        ctx.strokeRect(boxX, ty, boxW, drawH);
        let cy = ty;
        titles.forEach(title => {
            const { tc, en } = splitTtTitle(title);
            ctx.fillStyle = overnight ? "#ffffff" : timetableTitleColor(title);
            ctx.textAlign = "left";
            setNcFont(ctx, ttTitleTcSize);
            ctx.fillText(tc, boxX + 10, cy + ttHeaderH / 2 + 1);
            const tcW = ctx.measureText(tc).width;
            if (en) {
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
            ctx.strokeStyle = overnight ? "#dddddd" : "#555";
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
            ctx.fillStyle = ink;
            ctx.textAlign = "center";
            setNcFont(ctx, 17);
            ctx.fillText("班次（分鐘）", freqX + freqW / 2, cy + 13);
            setNcFont(ctx, 12.5);
            ctx.fillText("Freq. (minutes)", freqX + freqW / 2, cy + 31);
            cy += ttSubH;
        } else cy += 6;
        /* 班次底色覆蓋整個時段（至下一開始／尾班） */
        const positions = [];
        let py = cy;
        items.forEach(it => {
            positions.push({ it, y: py, h: itemH(it) });
            py += itemH(it);
        });
        let period = 0;
        positions.forEach((pos, idx) => {
            const it = pos.it;
            const isFreqRow = it.kind === "row" && it.half.freq;
            if (!isFreqRow) return;
            let endY = pos.y + pos.h;
            for (let j = idx + 1; j < positions.length; j++) {
                if (positions[j].it.kind === "row" &&
                    positions[j].it.half.freq) break;
                endY = positions[j].y + positions[j].h;
                if (positions[j].it.kind === "end") break;
            }
            if (period % 2 === 1) {
                ctx.fillStyle = overnight ? "#3a3a3a" : "#e3e3e3";
                ctx.fillRect(freqX, pos.y, freqW,
                    Math.min(endY, ttBottom) - pos.y);
            }
            period++;
        });
        positions.forEach(({ it, y: iy, h: ih }) => {
            if (iy > ttBottom) return;
            if (it.kind === "notice") {
                ctx.fillStyle = "#d40000";
                ctx.textAlign = "left";
                ncDrawTextFit(ctx, it.text, boxX + 10, iy + ih / 2,
                    boxW - 20, 16, "", "left");
                return;
            }
            if (it.kind === "remark") {
                ctx.fillStyle = overnight ? "#cccccc" : "#444";
                ctx.textAlign = "left";
                setNcFont(ctx, 12.5);
                let ry = iy + 10;
                wrapLines(ctx, it.text, boxW - 20).forEach(line => {
                    if (ry <= ttBottom) ctx.fillText(line, boxX + 10, ry);
                    ry += 17;
                });
                return;
            }
            const half = it.kind === "end"
                ? { time: it.time, freq: "" } : it.half;
            const timeText = half.time.replace(/\s*-\s*.*$/, "").trim();
            ctx.fillStyle = ink;
            ctx.textAlign = "left";
            setNcFont(ctx, ttRowH < 28 ? 17 : 19);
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
                roundRect(ctx, moonX, iy + ih / 2 - 8, 16, 16, 3);
                ctx.fill();
                ctx.fillStyle = "#ffd400";
                ctx.beginPath();
                ctx.arc(moonX + 8, iy + ih / 2, 5.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#1b2a6b";
                ctx.beginPath();
                ctx.arc(moonX + 11, iy + ih / 2 - 1.5, 4.6,
                    0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = ink;
            }
            ctx.fillText(timeText, timeX, iy + ih / 2 + 1);
            if (half.freq) {
                ctx.textAlign = "center";
                setNcFont(ctx, ttRowH < 28 ? 21 : 25);
                ctx.fillText(half.freq.replace(/-/g, " - "),
                    freqX + freqW / 2, iy + ih / 2 + 1);
            }
        });
        ty += boxH + ttGap;
    });
    ly += ttH + 12;

    /* 收費備註留在時間表之下；特別備註已移至時間表之上。 */
    if (fareNote.height) {
        const drawH = Math.min(fareNote.height, bodyBottom - 72 - ly);
        if (drawH < fareNote.height)
            warnings.push("夜水晶收費備註太長，未能完整顯示；請縮短備註。");
        if (drawH > 0) {
            ctx.fillStyle = "#f2f2f2";
            roundRect(ctx, leftX, ly, leftW, drawH, 8);
            ctx.fill();
            ctx.strokeStyle = "#c8c8c8";
            ctx.lineWidth = 1.2;
            roundRect(ctx, leftX, ly, leftW, drawH, 8);
            ctx.stroke();
            ctx.fillStyle = ink;
            ctx.textAlign = "left";
            let ny = ly + 9;
            fareNote.rows.forEach(row => {
                setNcFont(ctx, row.size);
                if (ny + row.lineH <= ly + drawH)
                    ctx.fillText(row.line, leftX + 12, ny + row.lineH / 2);
                ny += row.lineH;
            });
            ly += drawH + 12;
        }
    }

    /* 八達通轉乘優惠：結構化表格（| 分欄）或自由文字，完整顯示 */
    if (interchange.height) {
        const boxH = Math.min(interchange.height, bodyBottom - 72 - ly);
        if (boxH < interchange.height)
            warnings.push("夜水晶轉乘優惠內容太多，未能完整顯示；請縮減轉乘優惠文字。");
        if (boxH > 40) {
            ctx.strokeStyle = "#b9b9b9";
            ctx.lineWidth = 1.6;
            roundRect(ctx, leftX, ly, leftW, boxH, 8);
            ctx.stroke();
            ctx.fillStyle = ink;
            ctx.textAlign = "left";
            setNcFont(ctx, 20, "bold");
            ctx.fillText("八達通轉乘優惠", leftX + 12, ly + 24);
            setNcFont(ctx, 13);
            ctx.fillText("Octopus Interchange Discount", leftX + 12, ly + 46);
            let iy = ly + 66;
            interchange.rows.forEach(cols => {
                if (cols.length === 1) {
                    setNcFont(ctx, 14.5);
                    wrapLines(ctx, cols[0], leftW - 24).forEach(line => {
                        if (iy < ly + boxH - 10)
                            ctx.fillText(line, leftX + 12, iy);
                        iy += 19;
                    });
                    return;
                }
                const widths = cols.length >= 4 ? [52, 52, 82, 58]
                    : cols.map(() => (leftW - 24) / cols.length);
                const cellLines = cols.map((c, i) => {
                    setNcFont(ctx, 13);
                    return wrapLines(ctx, c, widths[i] - 6);
                });
                const rowH = Math.max(24,
                    Math.max(...cellLines.map(x => x.length)) * 17 + 6);
                ctx.strokeStyle = "#cccccc";
                ctx.lineWidth = 1;
                ctx.strokeRect(leftX + 8, iy - 12, leftW - 16, rowH);
                let cx = leftX + 12;
                cellLines.forEach((lines, i) => {
                    ctx.fillStyle = ink;
                    setNcFont(ctx, 13);
                    lines.forEach((line, li) => {
                        if (iy + li * 17 < ly + boxH - 6)
                            ctx.fillText(line, cx, iy + li * 17);
                    });
                    cx += widths[i];
                    if (i < cols.length - 1) {
                        ctx.strokeStyle = "#dddddd";
                        ctx.beginPath();
                        ctx.moveTo(cx - 4, iy - 12);
                        ctx.lineTo(cx - 4, iy - 12 + rowH);
                        ctx.stroke();
                    }
                });
                iy += rowH + 2;
            });
            interchange.terms.forEach(term => {
                setNcFont(ctx, 11);
                ctx.fillStyle = overnight ? "#cccccc" : "#555";
                wrapLines(ctx, term, leftW - 24).forEach(line => {
                    if (iy < ly + boxH - 8)
                        ctx.fillText(line, leftX + 12, iy);
                    iy += 14;
                });
            });
            ly += boxH + 12;
        }
    }

    /* 您在此＋生效日期（與起點行大致對齊） */
    const hereBaseY = Math.max(bodyY + 40,
        Math.min(bodyBottom - 30, originY));
    ctx.fillStyle = COL.signRed;
    ctx.beginPath();
    ctx.arc(leftX + 14, hereBaseY, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffd400";
    ctx.beginPath();
    ctx.arc(leftX + 14, hereBaseY, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = ink;
    ctx.textAlign = "left";
    setNcFont(ctx, 18, "bold");
    ctx.fillText("您在此", leftX + 34, hereBaseY - 8);
    setNcFont(ctx, 12);
    ctx.fillText("You are here", leftX + 34, hereBaseY + 12);
    if (project.effectiveDate) {
        setNcFont(ctx, 14);
        ctx.fillText(`生效日期 ${ncEffectiveDate(project.effectiveDate)}`,
            leftX + 128, hereBaseY - 8);
        setNcFont(ctx, 11);
        ctx.fillText("Effective Date", leftX + 128, hereBaseY + 12);
    }

    /* 底部小字三行 */
    ctx.fillStyle = overnight ? "#cccccc" : "#444";
    ctx.textAlign = "left";
    setNcFont(ctx, 12);
    /* 底部小字必須入框：第二行原文闊過版面，右端會被裁走 */
    ncDrawTextFit(ctx, "十二歲以下小童及六十五歲或以上長者可獲半價乘車優惠  Half fare for persons aged below 12 or aged 65 or above",
        M, H - 46, W - M * 2, 12, "", "left");
    ncDrawTextFit(ctx, "編定班次將因交通情況或車務調動而作適當調整，恕不另行通知  Scheduled departures may be adjusted subject to traffic conditions without prior notice",
        M, H - 28, W - M * 2, 12, "", "left");
    ncDrawTextFit(ctx, "請預先準備車資，不設找續  Please tender exact fare, no change will be given",
        M, H - 10, W - M * 2, 12, "", "left");

    [...new Set(warnings)].forEach(message =>
        reportDrawWarning(ctx, { type: "night-crystal", message }));
}


/* 路線圖款式註冊表：新增款式只需在此登記 id／名稱／尺寸／繪圖函數，
   預覽選擇器、草稿、資料庫、分享及下載會自動跟隨；1–10 部份不變。
   未知 id（例如舊版開啟新款資料）一律退回現行款，不出錯。 */
const ROUTE_MAP_STYLES = [
    { id: "classic", label: "現行款", width: PAGE.width,
      height: PAGE.height, draw: drawClassicRouteMap },
    { id: "night-crystal", label: "九巴夜水晶", width: 954,
      height: NC_H, dynamicHeight: ncHeight,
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
