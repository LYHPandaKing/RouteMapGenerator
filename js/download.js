/* ======================================================
   KMB Route Map Generator v2
   download.js — 以 2 倍解像度下載 PNG（A4 列印尺寸）
====================================================== */

function downloadPNG() {

    const hasStops =
        getStopsForDraw("outbound").length > 0 ||
        getStopsForDraw("inbound").length > 0;

    if (!hasStops) {
        updateStatus("請先搜尋路線，載入站點後才可下載。", "error");
        return;
    }

    const scale = 2;
    const offscreen = document.createElement("canvas");
    offscreen.width = PAGE.width * scale;
    offscreen.height = PAGE.height * scale;

    const ctx = offscreen.getContext("2d");
    ctx.scale(scale, scale);
    drawRouteMap(ctx);

    const routeNo = APP.routeNo || getRouteNumber() || "route";
    const modeName = {
        single: "單向",
        dual: "雙向",
        circular: "循環線"
    }[APP.layoutMode] || APP.layoutMode;
    const filename = `KMB_${routeNo}_${modeName}.png`;

    const triggerDownload = href => {
        const link = document.createElement("a");
        link.download = filename;
        link.href = href;
        document.body.appendChild(link);
        link.click();
        link.remove();
    };

    if (offscreen.toBlob) {
        offscreen.toBlob(blob => {
            if (!blob) {
                triggerDownload(offscreen.toDataURL("image/png"));
                return;
            }
            const url = URL.createObjectURL(blob);
            triggerDownload(url);
            setTimeout(() => URL.revokeObjectURL(url), 4000);
        }, "image/png");
    } else {
        triggerDownload(offscreen.toDataURL("image/png"));
    }

    updateStatus(`已下載 ${filename}（${offscreen.width} × ${offscreen.height}）。`, "success");
}
