/* ======================================================
   KMB Route Map Generator v2
   app.js — 主程式與事件綁定
====================================================== */

const APP = {
    layoutMode: "single",
    routeNo: "",
    variants: [],
    outboundVariant: null,
    inboundVariant: null,
    outboundStops: [],
    inboundStops: [],
    editTarget: "outbound",
    loopIndex: -1,
    canvas: null,
    ctx: null
};

window.addEventListener("DOMContentLoaded", () => {
    initCanvas();
    initUI();
    bindEvents();
    generatePreview();
});

function initCanvas() {
    APP.canvas = document.getElementById("routeCanvas");
    APP.canvas.width = PAGE.width;
    APP.canvas.height = PAGE.height;
    APP.ctx = APP.canvas.getContext("2d");
}

function initUI() {
    document.getElementById("returnCard").style.display = "none";
    document.getElementById("circularCard").style.display = "none";
}

let previewTimer = null;
function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(generatePreview, 250);
}

function bindEvents() {

    document.getElementById("searchBtn")
        .addEventListener("click", searchRoute);

    document.getElementById("routeInput")
        .addEventListener("keydown", event => {
            if (event.key === "Enter") searchRoute();
        });

    document.getElementById("outboundSelect")
        .addEventListener("change", () => loadDirection("outbound"));

    document.getElementById("returnSelect")
        .addEventListener("change", () => loadDirection("inbound"));

    document.getElementById("layoutMode")
        .addEventListener("change", layoutChanged);

    document.getElementById("loopPoint")
        .addEventListener("change", event => {
            APP.loopIndex = Number(event.target.value);
            generatePreview();
        });

    document.getElementById("templateSelect")
        .addEventListener("change", generatePreview);

    ["priceInput", "destinationTC", "destinationEN", "stationList"]
        .forEach(id => {
            document.getElementById(id)
                .addEventListener("input", schedulePreview);
        });

    document.getElementById("editTarget")
        .addEventListener("change", event => {
            saveStationList();
            APP.editTarget = event.target.value;
            syncStationList();
        });

    document.getElementById("generateBtn")
        .addEventListener("click", () => {
            saveStationList();
            generatePreview();
            updateStatus("預覽已更新。", "success");
        });

    document.getElementById("downloadBtn")
        .addEventListener("click", downloadPNG);
}

function layoutChanged() {

    APP.layoutMode = document.getElementById("layoutMode").value;

    const returnCard = document.getElementById("returnCard");
    const circularCard = document.getElementById("circularCard");

    returnCard.style.display =
        APP.layoutMode === "dual" ? "block" : "none";
    circularCard.style.display =
        APP.layoutMode === "circular" ? "block" : "none";

    generatePreview();
}

function generatePreview() {
    if (!APP.ctx) return;
    drawRouteMap(APP.ctx);
}

function updateStatus(message, type = "") {
    const el = document.getElementById("searchStatus");
    el.innerText = message;
    el.className = "status" + (type ? ` status-${type}` : "");
}

function getRouteNumber() {
    return document.getElementById("routeInput")
        .value.trim().toUpperCase();
}

function getFare() {
    return document.getElementById("priceInput").value.trim();
}

function getDestinationTC() {
    return document.getElementById("destinationTC").value;
}

function getDestinationEN() {
    return document.getElementById("destinationEN").value;
}
