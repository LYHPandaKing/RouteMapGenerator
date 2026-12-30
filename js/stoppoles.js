/* 列印站牌（原型）：以站名、月台編號或站柱編號搜尋，
   整合同一站柱／月台停靠的九巴、龍運路線。
   資料：assets/stop-poles.json，每日由 GitHub Action 從九巴官方
   路線搜尋及開放數據整理；港島段部分站柱官方未有月台編號。 */
(function () {
    "use strict";
    var input = document.getElementById("poleSearch");
    var button = document.getElementById("poleSearchBtn");
    var result = document.getElementById("poleResult");
    if (!input || !button || !result) return;

    var cache = null;
    var loading = null;

    function loadData() {
        if (cache) return Promise.resolve(cache);
        if (!loading) {
            loading = fetch("assets/stop-poles.json", { cache: "no-cache" })
                .then(function (r) {
                    if (!r.ok) throw new Error("HTTP " + r.status);
                    return r.json();
                })
                .then(function (data) { cache = data; return data; })
                .catch(function (e) { loading = null; throw e; });
        }
        return loading;
    }

    function esc(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function routeSortKey(route) {
        var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(route);
        if (!m) return [9, route, 0, ""];
        return [m[1] ? 1 : 0, m[1], parseInt(m[2], 10), m[3]];
    }

    function compareRoutes(a, b) {
        var ka = routeSortKey(a), kb = routeSortKey(b);
        for (var i = 0; i < ka.length; i++) {
            if (ka[i] < kb[i]) return -1;
            if (ka[i] > kb[i]) return 1;
        }
        return 0;
    }

    function search(data, query) {
        var q = query.trim().toUpperCase();
        if (!q) return [];
        var exact = [], partial = [];
        Object.keys(data.poles).forEach(function (code) {
            var e = data.poles[code];
            var names = (e.tc || []).join(" ");
            var hit = null;
            if (code.toUpperCase() === q || (e.p && e.p.toUpperCase() === q)) hit = exact;
            else if (code.toUpperCase().indexOf(q) >= 0 ||
                     (e.p && e.p.toUpperCase().indexOf(q) >= 0) ||
                     names.indexOf(query.trim()) >= 0 ||
                     (e.en && e.en.toUpperCase().indexOf(q) >= 0)) hit = partial;
            if (hit) hit.push([code, e]);
        });
        var byName = function (a, b) {
            return (a[1].tc[0] || "").localeCompare(b[1].tc[0] || "", "zh-Hant") ||
                   a[0].localeCompare(b[0]);
        };
        exact.sort(byName);
        partial.sort(byName);
        return exact.concat(partial).slice(0, 30);
    }

    function renderPole(code, e) {
        var byRoute = {};
        e.r.forEach(function (r) {
            var key = r[0] + "|" + r[5];
            if (!byRoute[key]) byRoute[key] = { route: r[0], dest: r[5], fare: r[6], variants: [] };
            byRoute[key].variants.push(r);
            if (!byRoute[key].fare && r[6]) byRoute[key].fare = r[6];
        });
        var rows = Object.keys(byRoute).map(function (k) { return byRoute[k]; })
            .sort(function (a, b) { return compareRoutes(a.route, b.route); });
        var html = '<div class="pole-detail">';
        html += "<h3>" + esc(e.tc[0] || code) +
            (e.p ? " (" + esc(e.p) + ")" : "") + "</h3>";
        html += '<p class="hint">站柱編號 ' + esc(code) +
            (e.loc ? "｜" + esc(e.loc) : "") +
            (e.en ? "｜" + esc(e.en) : "") + "</p>";
        if (e.tc.length > 1) {
            html += '<p class="hint">其他站名寫法：' + esc(e.tc.slice(1).join("、")) + "</p>";
        }
        html += '<p><button type="button" class="pole-use">用此站柱生成站牌</button></p>';
        html += "<p>停靠路線 " + rows.length + " 條（方向／班次紀錄 " + e.r.length + " 筆）</p>";
        html += '<table class="pole-routes"><thead><tr>' +
            "<th>路線</th><th>往</th><th>車費</th><th>站序</th></tr></thead><tbody>";
        rows.forEach(function (row) {
            var seqs = row.variants.map(function (r) {
                return "第 " + r[3] + "/" + r[4] + " 站" +
                    (r[2] !== "1" ? "（特別班次 " + r[2] + "）" : "");
            }).join("；");
            html += "<tr><td><strong>" + esc(row.route) + "</strong></td><td>" +
                esc(row.dest) + "</td><td>" + (row.fare && row.fare !== "0.0" ? "$" + esc(row.fare) : "—") +
                "</td><td>" + esc(seqs) + "</td></tr>";
        });
        html += "</tbody></table></div>";
        return html;
    }

    function poleData(code, e) {
        var seen = {}, list = [];
        e.r.forEach(function (r) {
            if (!seen[r[0]]) { seen[r[0]] = 1; list.push(r[0]); }
        });
        list.sort(compareRoutes);
        /* 只有一條路線而站序是 1，即開出總站（Lo 2026-12-29）：
           預選總站類型，預填前往總站中英文名。 */
        var origin = null, origins = [];
        if (list.length === 1) {
            e.r.forEach(function (r) {
                if (r[3] === 1) origins.push(r);
            });
            /* 常規班次排先，特別班次其後（Lo 2026-12-30 B11：
               同一站柱兩個開出總站，常規往天富、特別班次往
               元朗大棠路，要保留全部站序 1 供選擇）。 */
            origins.sort(function (a, b) {
                return (a[2] === "1" ? 0 : 1) - (b[2] === "1" ? 0 : 1);
            });
            origin = origins[0] || null;
        }
        /* 每條路線目的地（分拆兩張時按大方向自動分組用）：
           取該路線第一筆紀錄的目的地中英文。 */
        var routeDests = {};
        e.r.forEach(function (r) {
            if (!routeDests[r[0]]) routeDests[r[0]] = { tc: r[5] || "", en: r[7] || "" };
        });
        return { code: code, tc: e.tc[0] || "", en: e.en || "",
                 platform: e.p || "", routes: list, routeDests: routeDests,
                 isOriginTerminus: !!origin,
                 origins: origins.map(function (r) {
                     return { destTc: r[5] || "", destEn: r[7] || "",
                              serviceType: r[2],
                              special: r[2] !== "1" };
                 }),
                 destTc: origin ? (origin[5] || "") : "",
                 destEn: origin ? (origin[7] || "") : "" };
    }
    function run() {
        var query = input.value;
        if (!query.trim()) {
            result.textContent = "請輸入站名、月台編號（例如 KA522）或站柱編號（例如 MU03-S-1050-0）。";
            return;
        }
        result.textContent = "載入站柱資料中…";
        loadData().then(function (data) {
            var hits = search(data, query);
            if (!hits.length) {
                result.textContent = "找不到符合「" + query.trim() + "」的站柱。" +
                    "港島段部分站柱官方未有月台編號，可改用站名搜尋。";
                return;
            }
            var when = data.retrievedAt ? data.retrievedAt.slice(0, 10) : "";
            var html = '<p class="hint">資料更新日期 ' + esc(when) +
                "，共 " + Object.keys(data.poles).length + " 支站柱；找到 " +
                hits.length + " 支（最多顯示 30 支）。</p>";
            if (hits.length > 1) {
                html += '<div class="pole-list">';
                hits.forEach(function (hit, i) {
                    var code = hit[0], e = hit[1];
                    html += '<button type="button" class="pole-item" data-pole="' + i + '">' +
                        esc(e.tc[0] || code) + (e.p ? " (" + esc(e.p) + ")" : "") +
                        "｜" + esc(code) + "｜" + e.r.length + " 筆路線紀錄</button>";
                });
                html += "</div><div id=\"poleDetail\"></div>";
                result.innerHTML = html;
                var detail = document.getElementById("poleDetail");
                var show = function (i) { detail.innerHTML = renderPole(hits[i][0], hits[i][1]);
                    result._poleData = poleData(hits[i][0], hits[i][1]); };
                result.querySelectorAll(".pole-item").forEach(function (btn) {
                    btn.addEventListener("click", function () {
                        show(parseInt(btn.getAttribute("data-pole"), 10));
                    });
                });
                show(0);
            } else {
                result.innerHTML = html + renderPole(hits[0][0], hits[0][1]);
                result._poleData = poleData(hits[0][0], hits[0][1]);
            }
        }).catch(function (e) {
            result.textContent = "載入站柱資料失敗：" + e.message + "。請稍後再試。";
        });
    }

    result.addEventListener("click", function (ev) {
        if (!ev.target.classList || !ev.target.classList.contains("pole-use")) return;
        var detail = result.querySelector(".pole-detail");
        if (!detail || !result._poleData) return;
        document.dispatchEvent(new CustomEvent("pole-selected",
            { detail: result._poleData }));
    });
    button.addEventListener("click", run);
    input.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") run();
    });
})();
