/* ======================================================
   KMB Route Map Generator v2
   draw.js — 路線圖繪製（舊版／新版／E-Display 三種樣式）
====================================================== */

const TEMPLATES = {
    old: {
        background: "#ffffff",
        headerBg: "#d6001c",
        headerText: "#ffffff",
        headerSub: "rgba(255,255,255,.85)",
        routeColor: "#d6001c",
        text: "#222222",
        subText: "#666666",
        fareBg: "#ffffff",
        fareText: "#d6001c",
        divider: "#e5e5e5",
        footer: "#999999"
    },
    new: {
        background: "#ffffff",
        headerBg: "#ffffff",
        headerText: "#1a1a1a",
        headerSub: "#666666",
        routeColor: "#d6001c",
        text: "#1a1a1a",
        subText: "#777777",
        fareBg: "#d6001c",
        fareText: "#ffffff",
        divider: "#eeeeee",
        footer: "#aaaaaa"
    },
    edisplay: {
        background: "#111418",
        headerBg: "#111418",
        headerText: "#ffffff",
        headerSub: "#ffb3ba",
        routeColor: "#ff2b3a",
        text: "#f5f5f5",
        subText: "#b9c0c7",
        fareBg: "#ff2b3a",
        fareText: "#ffffff",
        divider: "#2a2f36",
        footer: "#7c858f"
    }
};

const FONT_TC = '"Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif';

/* 文字太長時以 … 截斷 */
function fitText(ctx, text, maxWidth) {
    if (!text) return "";
    if (ctx.measureText(text).width <= maxWidth) return text;
    let result = text;
    while (result.length > 1 &&
           ctx.measureText(result + "…").width > maxWidth) {
        result = result.slice(0, -1);
    }
    return result + "…";
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
}

/* ---------- 頁首 ---------- */

function drawHeader(ctx, palette) {

    const W = PAGE.width;
    const routeNo = APP.routeNo || getRouteNumber() || "—";
    const destTC = getDestinationTC().trim();
    const destEN = getDestinationEN().trim();
    const fare = getFare().trim();
    const template = document.getElementById("templateSelect").value;

    ctx.fillStyle = palette.headerBg;
    ctx.fillRect(0, 0, W, 132);

    if (template === "new" || template === "edisplay") {
        /* 路線號碼紅色牌 */
        ctx.fillStyle = palette.routeColor;
        roundRect(ctx, 36, 28, 170, 76, 12);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `bold ${routeNo.length > 4 ? 40 : 52}px Arial,${FONT_TC}`;
        ctx.fillText(routeNo, 36 + 85, 68);
        ctx.textAlign = "left";
    } else {
        ctx.fillStyle = palette.headerText;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.font = `bold ${routeNo.length > 4 ? 56 : 72}px Arial,${FONT_TC}`;
        ctx.fillText(routeNo, 36, 66);
    }

    const textX = template === "old" ? 36 + Math.max(150, routeNo.length * 46) : 230;

    ctx.fillStyle = palette.headerText;
    ctx.textBaseline = "alphabetic";
    ctx.font = `bold 34px ${FONT_TC}`;
    ctx.fillText(
        fitText(ctx, destTC ? `往 ${destTC}` : "請搜尋路線", W - textX - 170),
        textX, 62
    );

    ctx.fillStyle = palette.headerSub;
    ctx.font = "19px Arial,sans-serif";
    ctx.fillText(
        fitText(ctx, destEN ? `To ${destEN}` : "KMB Route Map Generator", W - textX - 170),
        textX, 96
    );

    /* 收費 */
    if (fare) {
        const label = fare.startsWith("$") ? fare : `$${fare}`;
        ctx.font = "bold 26px Arial,sans-serif";
        const w = Math.max(104, ctx.measureText(label).width + 36);
        ctx.fillStyle = palette.fareBg;
        roundRect(ctx, W - 36 - w, 34, w, 64, 10);
        ctx.fill();
        ctx.fillStyle = palette.fareText;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = "15px Arial," + FONT_TC;
        ctx.fillText("全程收費", W - 36 - w / 2, 52);
        ctx.font = "bold 26px Arial,sans-serif";
        ctx.fillText(label, W - 36 - w / 2, 80);
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
    }

    if (template !== "old") {
        ctx.fillStyle = palette.routeColor;
        ctx.fillRect(0, 132, W, 5);
    }
}

function drawFooter(ctx, palette) {
    ctx.fillStyle = palette.footer;
    ctx.font = `14px ${FONT_TC}`;
    ctx.textAlign = "center";
    ctx.fillText(
        "非官方工具 Unofficial Tool｜資料來源：data.etabus.gov.hk｜只供參考",
        PAGE.width / 2,
        PAGE.height - 22
    );
    ctx.textAlign = "left";
}

/* ---------- 站點欄（單向／雙向共用） ---------- */

function drawStopColumn(ctx, stops, area, palette, maxColumns = 2) {

    if (!stops.length) {
        ctx.fillStyle = palette.subText;
        ctx.font = `20px ${FONT_TC}`;
        ctx.textAlign = "center";
        ctx.fillText("未有站點資料", area.x + area.width / 2, area.y + 60);
        ctx.textAlign = "left";
        return;
    }

    const layout = columnLayout(stops.length, area, maxColumns);
    const { points, spacing } = layout;
    const bilingual = spacing >= 40;
    const tcSize = bilingual
        ? (spacing >= 48 ? 21 : 19)
        : Math.max(11, Math.min(17, Math.floor(spacing * 0.68)));
    const enSize = 13;

    /* 路線（逐欄畫線，欄與欄之間以弧線連接） */
    ctx.strokeStyle = palette.routeColor;
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    let columnStart = 0;
    for (let i = 1; i <= points.length; i++) {
        if (i === points.length || points[i].column !== points[columnStart].column) {
            const first = points[columnStart];
            const last = points[i - 1];
            ctx.beginPath();
            ctx.moveTo(first.x, first.y);
            ctx.lineTo(last.x, last.y);
            ctx.stroke();
            /* 連接下一欄 */
            if (i < points.length) {
                const next = points[i];
                ctx.beginPath();
                ctx.moveTo(last.x, last.y);
                ctx.bezierCurveTo(
                    last.x, last.y + 44,
                    next.x, next.y - 44,
                    next.x, next.y
                );
                ctx.stroke();
            }
            columnStart = i;
        }
    }

    /* 站點與站名 */
    stops.forEach((stop, i) => {
        const p = points[i];
        const isTerminal = i === 0 || i === stops.length - 1;
        const labelX = p.x + 24;
        const labelMax = p.columnWidth - 58;

        ctx.beginPath();
        ctx.arc(p.x, p.y, isTerminal ? 11 : 8, 0, Math.PI * 2);
        ctx.fillStyle = isTerminal ? palette.routeColor : palette.background;
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = palette.routeColor;
        ctx.stroke();

        ctx.textAlign = "left";
        if (bilingual && stop.en) {
            ctx.fillStyle = palette.text;
            ctx.font = `bold ${tcSize}px ${FONT_TC}`;
            ctx.fillText(fitText(ctx, stop.tc, labelMax), labelX, p.y - 1);
            ctx.fillStyle = palette.subText;
            ctx.font = `${enSize}px Arial,sans-serif`;
            ctx.fillText(fitText(ctx, stop.en, labelMax), labelX, p.y + enSize + 4);
        } else {
            ctx.fillStyle = palette.text;
            ctx.font = `bold ${tcSize}px ${FONT_TC}`;
            ctx.textBaseline = "middle";
            ctx.fillText(fitText(ctx, stop.tc, labelMax), labelX, p.y + 1);
            ctx.textBaseline = "alphabetic";
        }
    });
}

/* ---------- 三種模式 ---------- */

function drawSingle(ctx, palette) {
    const stops = getStopsForDraw("outbound");
    drawStopColumn(
        ctx, stops,
        { x: 48, y: 176, width: PAGE.width - 96, height: PAGE.height - 176 - 64 },
        palette, 2
    );
}

function drawDual(ctx, palette) {

    const outbound = getStopsForDraw("outbound");
    const inbound = getStopsForDraw("inbound");
    const half = (PAGE.width - 96) / 2;

    const headings = [
        {
            title: "去程",
            dest: APP.outboundVariant ? `往 ${APP.outboundVariant.dest_tc}` : "",
            x: 48
        },
        {
            title: "回程",
            dest: APP.inboundVariant ? `往 ${APP.inboundVariant.dest_tc}` : "（未選擇）",
            x: 48 + half + 12
        }
    ];

    headings.forEach(h => {
        ctx.fillStyle = palette.routeColor;
        ctx.font = `bold 24px ${FONT_TC}`;
        ctx.fillText(h.title, h.x, 182);
        ctx.fillStyle = palette.text;
        ctx.font = `bold 19px ${FONT_TC}`;
        ctx.fillText(fitText(ctx, h.dest, half - 90), h.x + 62, 182);
    });

    ctx.strokeStyle = palette.divider;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(PAGE.width / 2, 200);
    ctx.lineTo(PAGE.width / 2, PAGE.height - 60);
    ctx.stroke();

    const area = { y: 224, width: half - 12, height: PAGE.height - 224 - 64 };
    drawStopColumn(ctx, outbound, { ...area, x: 48 }, palette, 1);
    drawStopColumn(ctx, inbound, { ...area, x: 48 + half + 12 }, palette, 1);
}

function drawCircular(ctx, palette) {

    const stops = getStopsForDraw("outbound");
    const area = {
        x: 36, y: 168,
        width: PAGE.width - 72,
        height: PAGE.height - 168 - 60
    };

    if (!stops.length) {
        drawStopColumn(ctx, stops, area, palette, 1);
        return;
    }

    const loopIndex =
        APP.loopIndex >= 0 && APP.loopIndex < stops.length
            ? APP.loopIndex
            : 0;
    const layout = circularLayout(stops.length, area, loopIndex);
    const { points, cx, cy, rx, ry } = layout;

    /* 環線 */
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = palette.routeColor;
    ctx.lineWidth = 6;
    ctx.stroke();

    /* 行車方向箭頭（右側） */
    const arrowX = cx + rx;
    ctx.beginPath();
    ctx.moveTo(arrowX - 12, cy - 16);
    ctx.lineTo(arrowX + 12, cy - 16);
    ctx.lineTo(arrowX, cy + 10);
    ctx.closePath();
    ctx.fillStyle = palette.routeColor;
    ctx.fill();

    /* 中央資訊 */
    ctx.textAlign = "center";
    ctx.fillStyle = palette.text;
    ctx.font = `bold 30px ${FONT_TC}`;
    ctx.fillText("循環線", cx, cy - 8);
    ctx.fillStyle = palette.subText;
    ctx.font = `18px ${FONT_TC}`;
    ctx.fillText(
        fitText(ctx, `循環點：${stops[loopIndex].tc}`, rx * 1.5),
        cx, cy + 26
    );
    ctx.textAlign = "left";

    const tcSize = stops.length > 48 ? 12 : stops.length > 36 ? 14 : stops.length > 26 ? 16 : 18;

    stops.forEach((stop, i) => {
        const p = points[i];
        const isLoop = i === loopIndex;

        ctx.beginPath();
        ctx.arc(p.x, p.y, isLoop ? 12 : 8, 0, Math.PI * 2);
        ctx.fillStyle = isLoop ? palette.routeColor : palette.background;
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = palette.routeColor;
        ctx.stroke();

        /* 站名放在環外側，左右按位置對齊 */
        const cos = Math.cos(p.angle);
        const labelX = p.x + cos * 18;
        ctx.font = `${isLoop ? "bold " : ""}${tcSize}px ${FONT_TC}`;
        ctx.fillStyle = palette.text;
        if (cos > 0.25) {
            ctx.textAlign = "left";
            ctx.fillText(fitText(ctx, stop.tc, 132), labelX, p.y + 5);
        } else if (cos < -0.25) {
            ctx.textAlign = "right";
            ctx.fillText(fitText(ctx, stop.tc, 132), labelX, p.y + 5);
        } else {
            ctx.textAlign = "center";
            const y = p.y + (Math.sin(p.angle) < 0 ? -24 : 32);
            ctx.fillText(fitText(ctx, stop.tc, 220), p.x, y);
        }
        ctx.textAlign = "left";
    });
}

/* ---------- 主繪製 ---------- */

function drawRouteMap(ctx) {

    const template = document.getElementById("templateSelect").value;
    const palette = TEMPLATES[template] || TEMPLATES.old;

    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, PAGE.width, PAGE.height);

    drawHeader(ctx, palette);
    drawFooter(ctx, palette);

    const hasStops =
        getStopsForDraw("outbound").length > 0 ||
        getStopsForDraw("inbound").length > 0;

    if (!hasStops) {
        ctx.fillStyle = palette.subText;
        ctx.font = `22px ${FONT_TC}`;
        ctx.textAlign = "center";
        ctx.fillText(
            "輸入路線號碼並按「搜尋」，路線圖會在此預覽",
            PAGE.width / 2,
            PAGE.height / 2
        );
        ctx.textAlign = "left";
        return;
    }

    switch (APP.layoutMode) {
        case "dual":
            drawDual(ctx, palette);
            break;
        case "circular":
            drawCircular(ctx, palette);
            break;
        default:
            drawSingle(ctx, palette);
    }
}
