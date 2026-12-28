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

/* 路線圖款式註冊表：新增款式只需在此登記 id／名稱／尺寸／繪圖函數，
   預覽選擇器、草稿、資料庫、分享及下載會自動跟隨；1–10 部份不變。
   未知 id（例如舊版開啟新款資料）一律退回現行款，不出錯。 */
const ROUTE_MAP_STYLES = [
    { id: "classic", label: "現行款", width: PAGE.width,
      height: PAGE.height, draw: drawClassicRouteMap }
];
function routeMapStyle(project) {
    const id = project && project.mapStyle;
    return ROUTE_MAP_STYLES.find(s => s.id === id) || ROUTE_MAP_STYLES[0];
}
function routeMapPage(project) {
    const s = routeMapStyle(project);
    return { width: s.width, height: s.height };
}

function drawRouteMap(ctx, project) {
    lastDrawWarnings = [];
    hideSupplement = !!project.hideSupplement;
    supplementOpts = window.LedAnnouncer
        ? LedAnnouncer._supplementOpts(project) : null;
    terminusSplit = !!project.terminusSplit;
    const style = routeMapStyle(project);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, style.width, style.height);
    style.draw(ctx, project);
}
