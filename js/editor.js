/* ======================================================
   KMB Route Map Generator v2
   editor.js — 站點列表編輯、目的地、循環點
====================================================== */

/* 站點陣列 -> 文字（每行：中文站名 | English） */
function stopsToText(stops) {
    return (stops || [])
        .map(s => (s.en ? `${s.tc} | ${s.en}` : s.tc))
        .join("\n");
}

/* 文字 -> 站點陣列 */
function parseStationText(text) {
    return text
        .split("\n")
        .map(line => line.trim())
        .filter(line => line !== "")
        .map(line => {
            const parts = line.split("|").map(p => p.trim());
            return {
                tc: parts[0] || "",
                en: parts.slice(1).join(" | ") || ""
            };
        })
        .filter(s => s.tc !== "");
}

/* 將目前編輯方向的站點填入文字框 */
function syncStationList() {
    const stops =
        APP.editTarget === "inbound"
            ? APP.inboundStops
            : APP.outboundStops;
    document.getElementById("stationList").value = stopsToText(stops);
}

/* 將文字框內容存回目前編輯方向 */
function saveStationList() {
    const text = document.getElementById("stationList").value;
    if (!text.trim()) return;
    const stops = parseStationText(text);
    if (APP.editTarget === "inbound") {
        APP.inboundStops = stops;
    } else {
        APP.outboundStops = stops;
        populateLoopPoints();
    }
}

/* 繪圖時取得站點（編輯中的方向以文字框為準） */
function getStopsForDraw(which) {
    if (APP.editTarget === which) {
        const text = document.getElementById("stationList").value;
        if (text.trim()) return parseStationText(text);
    }
    return which === "inbound" ? APP.inboundStops : APP.outboundStops;
}

/* 以去程目的地自動填入目的地欄位 */
function updateDestinationFromVariant(variant) {
    document.getElementById("destinationTC").value = variant.dest_tc || "";
    document.getElementById("destinationEN").value = variant.dest_en || "";
}

/* 循環點選單 */
function populateLoopPoints() {
    const select = document.getElementById("loopPoint");
    const previous = select.value;
    select.innerHTML = "";

    const auto = document.createElement("option");
    auto.value = "-1";
    auto.textContent = "自動選擇（起點）";
    select.appendChild(auto);

    APP.outboundStops.forEach((stop, index) => {
        const option = document.createElement("option");
        option.value = String(index);
        option.textContent = `${index + 1}. ${stop.tc}`;
        select.appendChild(option);
    });

    if ([...select.options].some(o => o.value === previous)) {
        select.value = previous;
    }
    APP.loopIndex = Number(select.value);
}
