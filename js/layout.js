/* ======================================================
   KMB Route Map Generator v2
   layout.js — 站點排版計算（A4 直向 794 × 1123）
====================================================== */

const PAGE = { width: 794, height: 1123 };

/*
 * 直線欄排版：在 area 內由上而下排列 count 個站點。
 * 站數太多時自動分欄（最多 maxColumns 欄），
 * 回傳每個站點的 {x, y, column} 及欄距、站距。
 */
function columnLayout(count, area, maxColumns = 2) {

    if (count <= 0) {
        return { points: [], columns: 1, spacing: 0, columnWidth: area.width };
    }

    /* 雙語站名需要約 34px 站距，低於此值便分欄 */
    const minSpacing = 34;
    const maxRows = Math.max(2, Math.floor(area.height / minSpacing) + 1);
    const columns = Math.min(
        maxColumns,
        Math.max(1, Math.ceil(count / maxRows))
    );
    const rows = Math.ceil(count / columns);
    const columnWidth = area.width / columns;
    const spacing =
        rows > 1
            ? Math.min(58, area.height / (rows - 1))
            : 0;
    const totalHeight = spacing * (rows - 1);
    const startY = area.y + (area.height - totalHeight) / 2;

    const points = [];
    for (let i = 0; i < count; i++) {
        const column = Math.floor(i / rows);
        const row = i % rows;
        points.push({
            x: area.x + column * columnWidth + 26,
            y: startY + row * spacing,
            column,
            columnWidth
        });
    }

    return { points, columns, spacing, columnWidth, rows };
}

/*
 * 循環線排版：站點沿橢圓排列，loopIndex 的站點置於頂部。
 */
function circularLayout(count, area, loopIndex = 0) {

    const cx = area.x + area.width / 2;
    const cy = area.y + area.height / 2;
    const rx = area.width / 2 - 130;
    const ry = area.height / 2 - 40;

    const points = [];
    for (let i = 0; i < count; i++) {
        const order = (i - loopIndex + count) % count;
        /* 由頂部開始順時針 */
        const angle = -Math.PI / 2 + (order / count) * Math.PI * 2;
        points.push({
            x: cx + Math.cos(angle) * rx,
            y: cy + Math.sin(angle) * ry,
            angle,
            cx,
            cy
        });
    }

    return { points, cx, cy, rx, ry };
}
