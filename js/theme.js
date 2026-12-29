/* 全站共用深淺模式開關：主頁、路線圖、站牌、鳴謝右上角一模一樣。
   報站頁（display.html）不載入此檔。初始主題由各頁 head 內嵌
   腳本按 localStorage／裝置設定先定，避免閃爍。 */
(function () {
    "use strict";
    var sun = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
    var moon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
    function sync(btn) {
        var dark = document.documentElement.dataset.theme === "dark";
        btn.innerHTML =
            '<span class="theme-icon' + (dark ? "" : " active") + '">' + sun + "</span>" +
            '<span class="theme-track"><span class="theme-knob' + (dark ? " on" : "") + '"></span></span>' +
            '<span class="theme-icon' + (dark ? " active" : "") + '">' + moon + "</span>";
        btn.title = dark ? "淺色模式" : "深色模式";
        btn.setAttribute("aria-label", btn.title);
        btn.setAttribute("aria-pressed", dark ? "true" : "false");
    }
    function init() {
        var btns = document.querySelectorAll(".theme-toggle");
        btns.forEach(function (btn) {
            if (btn.dataset.bound) return;
            btn.dataset.bound = "1";
            sync(btn);
            btn.addEventListener("click", function () {
                var next = document.documentElement.dataset.theme === "dark"
                    ? "light" : "dark";
                document.documentElement.dataset.theme = next;
                try { localStorage.setItem("rmg-theme", next); } catch (e) {}
                btns.forEach(sync);
            });
        });
        window.addEventListener("storage", function (e) {
            if (e.key !== "rmg-theme") return;
            document.documentElement.dataset.theme =
                e.newValue === "dark" ? "dark" : "light";
            btns.forEach(sync);
        });
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
