/* 手機主畫面：預覽常駐上半，底部工作表分頁編輯。桌面版不改。 */
(function () {
    "use strict";
    if ("serviceWorker" in navigator) {
        window.addEventListener("load", function () {
            navigator.serviceWorker.register("sw.js").catch(function () {});
        });
    }
    var mq = window.matchMedia("(max-width: 980px)");
    if (!mq.matches) {
        mq.addEventListener && mq.addEventListener("change", function (e) {
            if (e.matches) location.reload();
        });
        return;
    }
    mq.addEventListener && mq.addEventListener("change", function (e) {
        if (!e.matches) location.reload();
    });

    var cards = Array.prototype.slice.call(
        document.querySelectorAll(".control-panel > .card"));
    if (cards.length < 9) return;
    var preview = document.querySelector(".preview-panel");
    var header = document.querySelector(".control-panel > header");
    var footer = document.querySelector(".control-panel > footer");
    var layout = document.querySelector(".main-layout");
    if (!preview || !layout) return;

    /* 分頁對照：站點 / 版面 / 時間・收費 / 公司 / 更多（搜尋、下載、資料庫、匯入） */
    var tabs = [
        { id: "stops", label: "站點", cards: [cards[3]] },
        { id: "layout", label: "版面", cards: [cards[1]] },
        { id: "fare", label: "時間・收費", cards: [cards[4], cards[5]] },
        { id: "company", label: "公司", cards: [cards[2]] },
        { id: "more", label: "更多", cards: [cards[0], cards[6], cards[7], cards[8]] }
    ];

    document.body.classList.add("mobile-shell");

    /* 頂欄：標題縮小，副標題收起，儲存狀態保留 */
    if (header) layout.before(header);

    /* 預覽常駐 */
    layout.before(preview);
    var tools = document.createElement("div");
    tools.className = "mobile-preview-tools";
    var zoomBtn = document.createElement("button");
    zoomBtn.type = "button";
    zoomBtn.textContent = "放大預覽";
    zoomBtn.addEventListener("click", function () {
        var on = document.body.classList.toggle("preview-zoom");
        zoomBtn.textContent = on ? "縮小預覽" : "放大預覽";
    });
    var exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.textContent = "匯出";
    tools.appendChild(zoomBtn);
    tools.appendChild(exportBtn);
    preview.appendChild(tools);

    /* 底部工作表 */
    var sheet = document.createElement("section");
    sheet.className = "mobile-sheet";
    sheet.setAttribute("aria-label", "編輯工作表");
    var tabBar = document.createElement("div");
    tabBar.className = "mobile-tabbar";
    tabBar.setAttribute("role", "tablist");
    sheet.appendChild(tabBar);
    var panels = {};
    tabs.forEach(function (tab) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mobile-tab";
        btn.textContent = tab.label;
        btn.dataset.tab = tab.id;
        btn.setAttribute("role", "tab");
        btn.addEventListener("click", function () { select(tab.id); });
        tabBar.appendChild(btn);
        var panel = document.createElement("div");
        panel.className = "mobile-panel";
        panel.dataset.panel = tab.id;
        tab.cards.forEach(function (card) {
            card.classList.remove("collapsible", "open");
            var h2 = card.querySelector("h2");
            if (h2) h2.textContent = h2.textContent.replace(/^\d+\.\s*/, "");
            panel.appendChild(card);
        });
        panels[tab.id] = panel;
        sheet.appendChild(panel);
    });
    if (footer) sheet.appendChild(footer);
    layout.replaceWith(sheet);

    function select(id) {
        tabBar.querySelectorAll(".mobile-tab").forEach(function (b) {
            var on = b.dataset.tab === id;
            b.classList.toggle("active", on);
            b.setAttribute("aria-selected", on ? "true" : "false");
        });
        Object.keys(panels).forEach(function (k) {
            panels[k].hidden = k !== id;
        });
        sheet.scrollTop = 0;
    }
    exportBtn.addEventListener("click", function () {
        select("more");
        var dl = document.getElementById("downloadPngBtn");
        if (dl) dl.scrollIntoView({ block: "center" });
    });

    /* 未有路線先去搜尋（更多），有草稿／分享路線直接編輯站點 */
    var routeInput = document.getElementById("routeInput");
    select(routeInput && routeInput.value.trim() ? "stops" : "more");
})();
