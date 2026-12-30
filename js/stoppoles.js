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
        /* 每條路線全部目的地（分拆分組用）：同路線多目的地
           全部保留，不只取第一筆（2026-12-30 全面測試）。 */
        var routeDests = {};
        e.r.forEach(function (r) {
            if (!routeDests[r[0]]) {
                routeDests[r[0]] = { tc: r[5] || "", en: r[7] || "", all: [] };
            }
            if (r[5] && routeDests[r[0]].all.indexOf(r[5]) < 0) {
                routeDests[r[0]].all.push(r[5]);
            }
        });
        /* 站種建議（2026-12-30）：站名寫明落客站，或全部紀錄
           都是尾站，即落客站；全部站序 1 即開出總站。
           落客站名鐵牌不帶「（落客站）」字眼。 */
        var rawTc = e.tc[0] || "", rawEn = e.en || "";
        var allTail = e.r.length > 0 && e.r.every(function (r) {
            return r[3] === r[4] && r[4] > 1;
        });
        var allOrigin = e.r.length > 0 && e.r.every(function (r) {
            return r[3] === 1;
        });
        var isAlighting = rawTc.indexOf("落客站") >= 0 || allTail;
        var cleanTc = rawTc.replace(/[（(]\s*落客站\s*[）)]/g, "").trim();
        var cleanEn = rawEn.replace(/\(ALIGHTING( STOP| ONLY)?\)/gi, "")
            .replace(/\s+/g, " ").trim();
        /* 英文名被來源截斷（50 字元、括號未閉合）：去掉未完整
           括號尾段，頁面另提示核對補全，不照印殘缺英文。 */
        var enTruncated = cleanEn.length >= 50 &&
            cleanEn.lastIndexOf("(") > cleanEn.lastIndexOf(")");
        if (enTruncated) {
            cleanEn = cleanEn.slice(0, cleanEn.lastIndexOf("(")).trim();
        }
        /* 開出總站特別班次判定（2026-12-30 Lo 順天 23 修正）：
           此站柱同路線同目的地有常規班次開出，合併後不標特別；
           只有特別班次在此開出（常規或只係中途經過，如順天 23
           常規往順利循環、特別班次往觀塘碼頭），必須預填特別班次。
           舊判定要求同路線兩個開出目的地，漏咗呢類單一特別開出。 */
        var regularOriginDest = {};
        e.r.forEach(function (r) {
            if (r[3] === 1 && r[2] === "1") {
                regularOriginDest[r[0] + "|" + (r[5] || "")] = 1;
            }
        });
        var seenDest = {}, uniqOrigins = [];
        origins.forEach(function (r) {
            var key = (r[5] || "") + "|" + (r[7] || "");
            if (!seenDest[key]) { seenDest[key] = 1; uniqOrigins.push(r); }
        });
        /* 套裝站牌紀錄（Lo 2026-12-30）：以路線＋目的地＋角色為單位。
           站序 1 開出、尾站到達、其餘中途；同單位不同 serviceType 合併。 */
        var recSeen = {}, records = [];
        e.r.forEach(function (r) {
            var role = r[3] === 1 ? "origin"
                : (r[3] === r[4] && r[4] > 1) ? "tail" : "mid";
            var key = r[0] + "|" + (r[5] || "") + "|" + role;
            if (recSeen[key]) return;
            recSeen[key] = 1;
            var written = /特別班次/.test(r[5] || "");
            records.push({
                route: r[0], role: role,
                destTc: (r[5] || "").replace(/[（(]特別班次[）)]/g, "").trim(),
                destEn: r[7] || "", serviceType: r[2],
                special: role === "origin" && (written ||
                    (r[2] !== "1" &&
                     !regularOriginDest[r[0] + "|" + (r[5] || "")]))
            });
        });
        records.sort(function (a, b) {
            return compareRoutes(a.route, b.route) ||
                (a.serviceType === "1" ? 0 : 1) - (b.serviceType === "1" ? 0 : 1);
        });
        return { code: code, tc: cleanTc, en: cleanEn, records: records,
                 enTruncated: enTruncated,
                 platform: e.p || "", routes: list, routeDests: routeDests,
                 isOriginTerminus: !!origin,
                 isAlighting: isAlighting,
                 allOrigin: allOrigin,
                 origins: uniqOrigins.map(function (r) {
                     var written = /特別班次/.test(r[5] || "");
                     return { destTc: (r[5] || "").replace(/[（(]特別班次[）)]/g, "").trim(),
                              destEn: r[7] || "",
                              serviceType: r[2],
                              special: written || (r[2] !== "1" &&
                                  !regularOriginDest[r[0] + "|" + (r[5] || "")]) };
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
