/* ======================================================
   KMB Route Map Generator v2
   search.js — 路線搜尋與方向載入
====================================================== */

function variantLabel(variant) {
    const serviceName =
        String(variant.service_type) === "1"
            ? "主線"
            : `特別班次 ${variant.service_type}`;
    return `往 ${variant.dest_tc}（${variant.orig_tc} 開出｜${serviceName}）`;
}

function variantValue(variant) {
    return `${variant.bound}|${variant.service_type}`;
}

function findVariant(value) {
    if (!value) return null;
    const [bound, serviceType] = value.split("|");
    return APP.variants.find(
        v => v.bound === bound && String(v.service_type) === serviceType
    ) || null;
}

async function searchRoute() {

    const routeNo = getRouteNumber();

    if (!routeNo) {
        updateStatus("請先輸入路線號碼，例如 960。", "error");
        return;
    }

    const searchBtn = document.getElementById("searchBtn");
    searchBtn.disabled = true;
    updateStatus(`正在搜尋路線 ${routeNo} …`);

    try {

        const variants = await KmbApi.getRouteVariants(routeNo);

        if (variants.length === 0) {
            const similar = await KmbApi.getSimilarRoutes(routeNo);
            updateStatus(
                similar.length
                    ? `找不到路線 ${routeNo}。相近路線：${similar.join("、")}`
                    : `找不到路線 ${routeNo}，請檢查號碼是否正確。`,
                "error"
            );
            return;
        }

        APP.routeNo = routeNo;
        APP.variants = variants;

        const outbound = variants.filter(v => v.bound === "O");
        const inbound = variants.filter(v => v.bound === "I");

        /* 去程選單：優先列出去程，沒有去程時列出全部 */
        const outboundSelect = document.getElementById("outboundSelect");
        outboundSelect.innerHTML = "";
        (outbound.length ? outbound : variants).forEach(v => {
            const option = document.createElement("option");
            option.value = variantValue(v);
            option.textContent = variantLabel(v);
            outboundSelect.appendChild(option);
        });

        /* 回程選單 */
        const returnSelect = document.getElementById("returnSelect");
        returnSelect.innerHTML = "";
        const noneOption = document.createElement("option");
        noneOption.value = "";
        noneOption.textContent = "不使用";
        returnSelect.appendChild(noneOption);
        inbound.forEach(v => {
            const option = document.createElement("option");
            option.value = variantValue(v);
            option.textContent = variantLabel(v);
            returnSelect.appendChild(option);
        });
        /* 預設選同去程相同 service_type 的回程主線 */
        const defaultReturn =
            inbound.find(v => String(v.service_type) === "1") || inbound[0];
        if (defaultReturn) {
            returnSelect.value = variantValue(defaultReturn);
        }

        updateStatus(
            `找到 ${variants.length} 個方向，正在載入站點 …`
        );

        await loadDirection("outbound");
        if (returnSelect.value) {
            await loadDirection("inbound", { silent: true });
        }

        updateStatus(
            `路線 ${routeNo} 已載入：去程 ${APP.outboundStops.length} 站` +
            (APP.inboundStops.length
                ? `、回程 ${APP.inboundStops.length} 站`
                : "") +
            "。可修改站名、收費及目的地後下載 PNG。",
            "success"
        );

    } catch (err) {
        console.error(err);
        updateStatus("查詢失敗，請檢查網絡後再試。", "error");
    } finally {
        searchBtn.disabled = false;
    }

}

/* 載入某一方向的站點 */
async function loadDirection(which, options = {}) {

    const select = document.getElementById(
        which === "outbound" ? "outboundSelect" : "returnSelect"
    );
    const variant = findVariant(select.value);

    if (!variant) {
        if (which === "inbound") {
            APP.inboundVariant = null;
            APP.inboundStops = [];
            if (APP.editTarget === "inbound") syncStationList();
            generatePreview();
        }
        return;
    }

    if (!options.silent) {
        updateStatus(
            `正在載入${which === "outbound" ? "去程" : "回程"}站點 …`
        );
    }

    try {

        const stops = await KmbApi.getRouteStops(
            APP.routeNo,
            variant.bound,
            variant.service_type
        );

        if (which === "outbound") {
            APP.outboundVariant = variant;
            APP.outboundStops = stops;
            updateDestinationFromVariant(variant);
            populateLoopPoints();
        } else {
            APP.inboundVariant = variant;
            APP.inboundStops = stops;
        }

        if (APP.editTarget === which) {
            syncStationList();
        }

        generatePreview();

        if (!options.silent) {
            updateStatus(
                `${which === "outbound" ? "去程" : "回程"}已載入 ${stops.length} 站。`,
                "success"
            );
        }

    } catch (err) {
        console.error(err);
        updateStatus("載入站點失敗，請稍後再試。", "error");
    }

}
