/* 站牌：圓形紅色舊款站牌生成（滿版 A4）。
   款式按用家參考相片：紅圓牌、白格路線號、兩側直寫、
   下方 BUS STOP／TERMINUS、站名牌上白下紅、右上角站柱編號。
   舊款只顯示站柱編號，不顯示月台編號。 */
(function () {
    "use strict";
    var canvas = document.getElementById("signCanvas");
    if (!canvas) return;
    var ctx = canvas.getContext("2d");
    var W = canvas.width, H = canvas.height, MM = W / 210;
    var logo = null;
    var routeColors = { green: {}, red: {} };
    var routeColorsReady = false;

    function val(id) { return document.getElementById(id).value; }
    function routes() {
        return val("signRoutes").split(/\n+/).map(function (s) {
            return s.trim().toUpperCase();
        }).filter(Boolean);
    }
    /* 路線排序（Lo 2026-12-29）：先按數字大小，數字相同按尾字母順序
       （無尾字母在先，如 26 先於 26X；87D 先於 87E）；
       通宵 N 車放常規路線之後，N 車之間同樣按數字及尾字母排。
       前置字母（A／E／P 等）不另分組，按其數字排，數字及尾字母
       相同時無前置字母在先、其後按前置字母順序。 */
    function routeSortKey(route) {
        var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(route);
        if (!m) return [2, 0, route, ""];
        var overnight = /^N[A-Z]?\d/.test(route) ? 1 : 0;
        return [overnight, parseInt(m[2], 10), m[3], m[1]];
    }
    function sortRoutes(list) {
        return list.map(function (route, i) {
            return { route: route, i: i, key: routeSortKey(route) };
        }).sort(function (a, b) {
            for (var k = 0; k < a.key.length; k++) {
                if (a.key[k] < b.key[k]) return -1;
                if (a.key[k] > b.key[k]) return 1;
            }
            return a.i - b.i;
        }).map(function (x) { return x.route; });
    }
    function loadLogo() {
        return fetch("assets/kmb-logo.svg").then(function (r) { return r.text(); })
            .then(function (svg) {
                var white = svg.replace(/fill:#[0-9a-fA-F]{6}/g, "fill:#ffffff");
                return new Promise(function (res) {
                    var img = new Image();
                    img.onload = function () { logo = img; res(); };
                    img.onerror = function () { res(); };
                    img.src = "data:image/svg+xml;charset=utf-8," +
                        encodeURIComponent(white);
                });
            }).catch(function () {});
    }
    function fitFont(text, maxW, base, weight, family) {
        var size = base;
        ctx.font = weight + " " + size + "px " + family;
        while (size > 10 && ctx.measureText(text).width > maxW) {
            size -= 2;
            ctx.font = weight + " " + size + "px " + family;
        }
        return size;
    }
    /* 長名自動分行：按字（中文）／詞（英文）斷行，最多兩行，
       仍太闊就縮字。回傳 {lines, size}。 */
    function wrapFit(text, maxW, base, weight, family) {
        var size = base;
        function width(t, sz) { ctx.font = weight + " " + sz + "px " + family; return ctx.measureText(t).width; }
        if (width(text, size) <= maxW) return { lines: [text], size: size };
        var units = /\s/.test(text.trim()) ? text.trim().split(/\s+/) : text.split("");
        var sep = /\s/.test(text.trim()) ? " " : "";
        var best = null;
        for (var i = 1; i < units.length; i++) {
            var a = units.slice(0, i).join(sep), b = units.slice(i).join(sep);
            var w = Math.max(width(a, size), width(b, size));
            if (!best || w < best.w) best = { lines: [a, b], w: w };
        }
        if (!best) best = { lines: [text], w: width(text, size) };
        while (size > 10 && best.w > maxW) { size -= 1; best.w = Math.max.apply(null, best.lines.map(function(l){return width(l,size);})); }
        return { lines: best.lines, size: size };
    }

    /* 前往總站分行（Lo 2026-12-30）：先按長短，太長才分行；
       分行按性質，（循環線）／(CIRCULAR) 等括號補充整段落下一行，
       不拆散括號內容；英文按詞斷行。自動分行結果如實寫回編輯格
       （每行一行），用家可再自行改行，繪製按編輯格行數。 */
    var DEST_TC_FAM = "'TW-Kai','DFKai-SB','Noto Serif TC',serif";
    var DEST_EN_FAM = "'Liberation Sans',Arial,sans-serif";
    function textWidth(text, size, weight, family) {
        ctx.font = weight + " " + size + "px " + family;
        return ctx.measureText(text).width;
    }
    function fitLines(lines, maxW, base, weight, family, minSize) {
        var size = base;
        while (size > minSize && lines.some(function (l) {
            return textWidth(l, size, weight, family) > maxW;
        })) size -= 0.5;
        return size;
    }
    function wrapDestTc(raw) {
        var text = String(raw || "").replace(/\s+/g, "").trim();
        if (!text) return [];
        if (text.indexOf("往") !== 0) text = "往" + text;
        var maxW = 140 * MM;
        if (textWidth(text, 15 * MM, "400", DEST_TC_FAM) <= maxW) return [text];
        /* 括號補充（如（循環線））整段分行，優先於平均斷字 */
        var paren = text.indexOf("（");
        if (paren >= 3) return [text.slice(0, paren), text.slice(paren)];
        var best = null;
        for (var i = 2; i < text.length; i++) {
            var a = text.slice(0, i), b = text.slice(i);
            var w = Math.max(textWidth(a, 15 * MM, "400", DEST_TC_FAM),
                             textWidth(b, 15 * MM, "400", DEST_TC_FAM));
            var score = w + (b.length === 1 ? 20 * MM : 0);
            if (!best || score < best.score) best = { lines: [a, b], score: score };
        }
        return best ? best.lines : [text];
    }
    function wrapDestEn(raw) {
        var text = String(raw || "").replace(/\s+/g, " ").trim().toUpperCase();
        if (!text) return [];
        if (!/^TO\s/.test(text)) text = "TO " + text;
        var maxW = 140 * MM;
        if (textWidth(text, 12 * MM, "700", DEST_EN_FAM) <= maxW) return [text];
        var paren = text.indexOf(" (");
        if (paren > 3) return [text.slice(0, paren), text.slice(paren + 1)];
        var words = text.split(" "), best = null;
        for (var i = 2; i < words.length; i++) {
            var a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
            var w = Math.max(textWidth(a, 12 * MM, "700", DEST_EN_FAM),
                             textWidth(b, 12 * MM, "700", DEST_EN_FAM));
            if (!best || w < best.w) best = { lines: [a, b], w: w };
        }
        return best ? best.lines : [text];
    }
    /* 將自動分行如實列回編輯格；用家已自行分行則保留其行數 */
    function normalizeDestFields() {
        [["signDestTc", wrapDestTc], ["signDestEn", wrapDestEn]].forEach(function (pair) {
            var el = document.getElementById(pair[0]);
            if (!el) return;
            var raw = el.value;
            if (/\n/.test(raw.trim())) {
                el.value = raw.split(/\n+/).map(function (l) { return l.trim(); })
                    .filter(Boolean).join("\n");
            } else {
                el.value = pair[1](raw).join("\n");
            }
        });
    }
    function roundRectPath(x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }
    /* 路線號用 Oswald Medium 500（數字 1 無底橫，Lo 2026-12-29 選用）；
       其他英文維持 Archivo Narrow。數字後字母約六成高、貼底線；整體貼下格線。
       數字大小只按前置字母＋數字本身決定，不因尾字母縮細：
       如 101R 的 101 與 101 同大，整體左移留位給細 R。
       連同尾字母超出格仔實闊時只橫向壓窄入格，數字高度不變。 */
    function drawRoute(route, cx, bottom, cellW, maxH, color, fillRatio, uniformSize) {
        var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(route);
        var fam = "'Oswald','Archivo Narrow','Arial Narrow',sans-serif";
        var size = maxH;
        var maxW = cellW * fillRatio;
        function mainWidth(s) {
            ctx.font = "500 " + s + "px " + fam;
            return ctx.measureText(m ? m[1] + m[2] : route).width;
        }
        function suffixWidth(s) {
            if (!m || !m[3]) return 0;
            ctx.font = "500 " + Math.round(s * 0.6) + "px " + fam;
            return ctx.measureText(m[3]).width;
        }
        if (uniformSize) size = uniformSize;
        else while (size > 12 && mainWidth(size) > maxW) size -= 2;
        var pad = Math.max(2, cellW * 0.015);
        ctx.fillStyle = color;
        ctx.textBaseline = "alphabetic";
        if (!m) {
            ctx.font = "500 " + size + "px " + fam;
            ctx.textAlign = "center";
            ctx.fillText(route, cx, bottom);
            return;
        }
        var mainW = mainWidth(size);
        var total = mainW + suffixWidth(size);
        var scaleX = Math.min(1, (cellW - pad * 2) / total);
        var placed = total * scaleX;
        var x = cx - placed / 2;
        x = Math.max(cx - cellW / 2 + pad,
            Math.min(x, cx + cellW / 2 - pad - placed));
        ctx.save();
        ctx.translate(x, bottom);
        ctx.scale(scaleX, 1);
        ctx.textAlign = "left";
        ctx.font = "500 " + size + "px " + fam;
        ctx.fillText(m[1] + m[2], 0, 0);
        ctx.font = "500 " + Math.round(size * 0.6) + "px " + fam;
        ctx.fillText(m[3], mainW, 0);
        ctx.restore();
    }
    /* 路線格底色判定（Lo 2026-12-29）：
       星級尊線 P960／P968 專屬玫瑰金，優先於西隧綠；
       通宵線黑底，優先於隧道色（如 N121 經紅隧仍黑格）；
       經西隧綠底；經紅隧／東隧紅底；普通線純白底黑字。
       隧道路線由每日匯出器按實際停靠「西隧轉車站／紅隧轉車站／
       東隧轉車站」生成 assets/route-sign-colors.json，不按路線號估。 */
    function cellStyle(route) {
        if (/^(P960|P968)$/.test(route)) return { bg: "#9a6248", fg: "#ffffff" };
        if (/^N[A-Z]?\d/.test(route)) return { bg: "#111111", fg: "#ffffff" };
        if (routeColors.green[route]) return { bg: "#009a44", fg: "#ffffff" };
        if (routeColors.red[route]) return { bg: "#e60012", fg: "#ffffff" };
        return { bg: "#ffffff", fg: "#111111" };
    }
    function loadRouteColors() {
        return fetch("assets/route-sign-colors.json", { cache: "no-cache" })
            .then(function (r) {
                if (!r.ok) throw new Error("HTTP " + r.status);
                return r.json();
            }).then(function (data) {
                ["green", "red"].forEach(function (key) {
                    routeColors[key] = {};
                    (data[key] || []).forEach(function (route) {
                        routeColors[key][String(route).toUpperCase()] = true;
                    });
                });
                routeColorsReady = true;
                draw();
            }).catch(function () {
                routeColorsReady = false;
                draw();
            });
    }
    function draw() {
        var list = routes();
        var terminus = val("signType") === "terminus";
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, W, H);
        /* 裁切記號 */
        ctx.strokeStyle = "#bbbbbb"; ctx.lineWidth = 1;
        [[8, 8], [W - 8, 8], [8, H - 8], [W - 8, H - 8]].forEach(function (p) {
            ctx.beginPath();
            ctx.moveTo(p[0] - 18, p[1]); ctx.lineTo(p[0] + 18, p[1]);
            ctx.moveTo(p[0], p[1] - 18); ctx.lineTo(p[0], p[1] + 18);
            ctx.stroke();
        });
        var cx = W / 2, cy = 108 * MM, R = 100 * MM;
        ctx.fillStyle = val("signCircleColor");
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
        /* logo 全白，較貼白格、與圓頂留距離 */
        if (logo) {
            var lw = 62.7 * MM, lh = lw * 71 / 177;
            ctx.drawImage(logo, cx - lw / 2, cy - 86 * MM, lw, lh);
        }
        /* 白格區欄數按路線數目判定（Lo 2026-12-29 提供可見例子）：
           總站 1 條一大格；中途站 1 條及 2–4 條 2×2；
           5–7 條 3×3；8 條見過 3×3 及橫 4×直 3，自動用 3×3，
           手動可揀橫 4×直 3；9、10、12、13 條 4×4；
           11 條兩種都見過，自動用 4×4，手動可揀橫 4×直 3；
           16、18、20 條橫 4×直 5；
           昔日栢麗購物大道 30 條曾用橫 6×直 5，其後分拆為
           18 條橫 4×直 5 及 12 條 4×4 兩塊站牌。
           未有例子的 14、15、17、19 條跟 16、18、20 條用橫 4×直 5，
           21–29 條跟 30 條例子用橫 6×直 5；
           超過 30 條不靜默截走，顯示警告要分拆。 */
        function autoGrid(count) {
            if (count <= 1) return terminus ? [1, 1] : [2, 2];
            if (count <= 4) return [2, 2];
            if (count <= 8) return [3, 3];
            if (count <= 13) return [4, 4];
            if (count <= 20) return [4, 5];
            return [6, 5];
        }
        var manual = /^(\d+)x(\d+)$/.exec(val("signCols"));
        var grid = manual ? [parseInt(manual[1], 10), parseInt(manual[2], 10)]
            : autoGrid(list.length);
        var cols = grid[0], rows = grid[1];
        var status = document.getElementById("signGridStatus");
        if (status) {
            var capacity = cols * rows;
            if (list.length > capacity) {
                status.textContent = "警告：橫" + cols + "×直" + rows + " 只可顯示 " +
                    capacity + " 條路線，現有 " + list.length +
                    " 條，未顯示 " + (list.length - capacity) +
                    " 條。請分拆成多張站牌，或改用較大格數組合。";
            } else if (!routeColorsReady) {
                status.textContent = "隧道底色資料載入中或載入失敗；" +
                    "未載入前經隧道路線暫以純白格顯示。";
            } else {
                status.textContent = "";
            }
        }
        var gx = cx - 77 * MM, gw = 154 * MM;
        var gy = cy - 52 * MM, gh = 96 * MM;
        var titleH = 9 * MM;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(gx, gy, gw, gh);
        /* 標題行跟原版（Lo 2026-12-29）：英文正常闊度常規字體加大加字距，
           ROUTE 由左起、NOS./NO. 置中對正中間格線；
           中文一點明體「線」糸部作「小」，字距拉開右置。 */
        ctx.fillStyle = "#111111";
        ctx.textBaseline = "middle";
        var single = (terminus || val("signType") === "alighting-route") && list.length <= 1;
        ctx.font = "400 " + 7 * MM + "px 'Liberation Sans',Arial,sans-serif";
        try { ctx.letterSpacing = (1.2 * MM) + "px"; } catch (e) {}
        ctx.textAlign = "left";
        ctx.fillText("ROUTE", gx + 14 * MM, gy + titleH / 2 + 1);
        ctx.textAlign = "center";
        ctx.fillText(single ? "NO." : "NOS.", cx, gy + titleH / 2 + 1);
        try { ctx.letterSpacing = "0px"; } catch (e) {}
        ctx.font = "400 " + 7.5 * MM + "px 'I.Ming','Noto Serif TC',serif";
        ctx.textAlign = "right";
        ctx.fillText("路 線 號", gx + gw - 12 * MM, gy + titleH / 2 + 1);
        var cellW = gw / cols, cellH = (gh - titleH) / rows;
        var fillRatio = cols <= 2 ? 0.82 : cols === 3 ? 0.90 : 0.96;
        var hRatio = rows === 1 ? 0.95 : rows === 2 ? 0.95 :
            rows === 3 ? 0.90 : rows === 4 ? 0.85 : 0.80;
        /* 同一張站牌路線號大小統一（Lo 2026-12-29）：
           以全牌最闊的主體（前置字母＋數字）定一個字級，
           尾字母不影響數字大小，超出格闊只橫向壓窄。 */
        var uniformSize = cellH * hRatio;
        (function () {
            var fam = "'Oswald','Archivo Narrow','Arial Narrow',sans-serif";
            function widest(size) {
                ctx.font = "500 " + size + "px " + fam;
                var w = 0;
                list.slice(0, cols * rows).forEach(function (route) {
                    var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(route);
                    w = Math.max(w, ctx.measureText(m ? m[1] + m[2] : route).width);
                });
                return w;
            }
            while (uniformSize > 12 && widest(uniformSize) > cellW * fillRatio) {
                uniformSize -= 2;
            }
        })();
        var signKind = val("signType");
        if (signKind === "alighting") {
            ctx.fillStyle = "#111111"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.font = "700 " + 30 * MM + "px 'Noto Sans TC',sans-serif";
            ctx.fillText("落 客 站", cx, gy + titleH + (gh - titleH) * 0.38);
            ctx.font = "700 " + 13 * MM + "px 'Liberation Sans',Arial,sans-serif";
            ctx.fillText("ALIGHTING ONLY", cx, gy + titleH + (gh - titleH) * 0.72);
        } else if (single && list.length === 1) {
            /* 總站／個別落客站單路線一大格（Lo 2026-12-30 虛擬上下格）：
               白格虛擬分上下兩格，路線號垂直置中於上格，
               「往XX TO XX」前往總站中英文盡量留在下格；
               下格文字太長／分行時，路線號可上移及縮小，
               但頂部不可超過標題行格線。 */
            var st1 = cellStyle(list[0]);
            if (st1.bg !== "#ffffff") {
                /* 格底色不填滿，與格線之間留少許白色空間（Lo 2026-12-29） */
                ctx.fillStyle = st1.bg;
                ctx.fillRect(gx + 1.5 * MM, gy + titleH + 1.5 * MM, gw - 3 * MM, gh - titleH - 3 * MM);
            }
            var contentTop = gy + titleH, contentH = gh - titleH;
            var upperH = contentH / 2, lowerTop = contentTop + upperH;
            var tcLines = ((document.getElementById("signDestTc") || {}).value || "")
                .split(/\n+/).map(function (l) { return l.replace(/\s+/g, "").trim(); }).filter(Boolean);
            if (tcLines.length && tcLines[0].indexOf("往") !== 0) tcLines[0] = "往" + tcLines[0];
            var enLines = ((document.getElementById("signDestEn") || {}).value || "")
                .split(/\n+/).map(function (l) { return l.replace(/\s+/g, " ").trim().toUpperCase(); }).filter(Boolean);
            if (enLines.length && !/^TO\s/.test(enLines[0])) enLines[0] = "TO " + enLines[0];
            var tcSize = fitLines(tcLines, gw - 14 * MM, 15 * MM, "400", DEST_TC_FAM, 9 * MM);
            var enSize = fitLines(enLines, gw - 14 * MM, 12 * MM, "700", DEST_EN_FAM, 8 * MM);
            function destBlockH() {
                return tcLines.length * tcSize * 1.18 +
                    (tcLines.length && enLines.length ? 3 * MM : 0) +
                    enLines.length * enSize * 1.18;
            }
            /* 下格放不下先縮目的地字，仍放不下才向上擴展、迫路線號上移縮小 */
            if (destBlockH() > upperH - 4 * MM) {
                var scale = Math.max(0.62, (upperH - 4 * MM) / destBlockH());
                tcSize = Math.max(9 * MM, tcSize * scale);
                enSize = Math.max(8 * MM, enSize * scale);
            }
            var blockH = destBlockH();
            var destTop = blockH <= upperH - 4 * MM
                ? lowerTop + (upperH - blockH) / 2
                : contentTop + contentH - 2 * MM - blockH;
            /* 路線號置中於上格（或被目的地迫細後剩下的上部空間） */
            var routeAreaTop = contentTop + 1 * MM;
            var routeAreaBottom = Math.min(lowerTop, destTop - 2 * MM);
            var routeAreaH = Math.max(18 * MM, routeAreaBottom - routeAreaTop);
            ctx.font = "500 100px 'Oswald',sans-serif";
            var capRatio = (ctx.measureText("8").actualBoundingBoxAscent || 72) / 100;
            var routeSize = Math.min(43 * MM, (routeAreaH - 2 * MM) / capRatio);
            var routeBaseline = routeAreaTop + routeAreaH / 2 + routeSize * capRatio / 2;
            var note = (document.getElementById("signRouteNote") || {}).value || "";
            note = note.trim();
            drawRoute(list[0], note ? cx - 18 * MM : cx, routeBaseline, gw, routeSize, st1.fg, 0.9, routeSize);
            if (note) {
                ctx.fillStyle = st1.bg === "#ffffff" ? "#111111" : st1.fg;
                ctx.textAlign = "left"; ctx.textBaseline = "middle";
                var nWrap = wrapFit(note, 34 * MM, 11 * MM, "700", "'Noto Sans TC',sans-serif");
                ctx.font = "700 " + nWrap.size + "px 'Noto Sans TC',sans-serif";
                nWrap.lines.forEach(function (line, li) {
                    ctx.fillText(line, cx + 22 * MM,
                        routeAreaTop + routeAreaH / 2 + (li - (nWrap.lines.length - 1) / 2) * nWrap.size * 1.25);
                });
            }
            ctx.fillStyle = st1.bg === "#ffffff" ? "#111111" : st1.fg;
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            var destY = destTop;
            ctx.font = "400 " + tcSize + "px " + DEST_TC_FAM;
            tcLines.forEach(function (line) {
                ctx.fillText(line, cx, destY + tcSize * 1.18 / 2);
                destY += tcSize * 1.18;
            });
            if (tcLines.length && enLines.length) destY += 3 * MM;
            ctx.font = "700 " + enSize + "px " + DEST_EN_FAM;
            enLines.forEach(function (line) {
                ctx.fillText(line, cx, destY + enSize * 1.18 / 2);
                destY += enSize * 1.18;
            });
        }
        for (var i = 0; (signKind !== "alighting" && !single) && i < cols * rows; i++) {
            var x = gx + (i % cols) * cellW, y = gy + titleH + Math.floor(i / cols) * cellH;
            var route = list[i];
            if (route) {
                var st = cellStyle(route);
                if (st.bg !== "#ffffff") {
                    /* 格底色不填滿整個格子，與格線之間留少許白色空間 */
                    var inset = Math.min(1.4 * MM, cellW * 0.045, cellH * 0.045);
                    ctx.fillStyle = st.bg;
                    ctx.fillRect(x + inset, y + inset, cellW - inset * 2, cellH - inset * 2);
                }
                drawRoute(route, x + cellW / 2, y + cellH - cellH * 0.06,
                    cellW, cellH * hRatio, st.fg, fillRatio, uniformSize);
            }
            ctx.strokeStyle = "#333333"; ctx.lineWidth = 2;
            ctx.strokeRect(x, y, cellW, cellH);
        }
        ctx.strokeRect(gx, gy, gw, gh);
        ctx.beginPath(); ctx.moveTo(gx, gy + titleH);
        ctx.lineTo(gx + gw, gy + titleH); ctx.stroke();
        /* 兩側直寫，超貼白格與圓邊 */
        /* 兩側直寫（Lo 2026-12-29 藍線）：13.5mm，士中心對正格區中線，
           巴頂站底掂藍線；總站「總」糸部作「小」用一點明體加描邊加粗。 */
        var side = terminus ? "總站" : "巴士站";
        /* 左右字統一傳承字體（Lo 2026-12-30）：「巴士站／總站」全用
           一點明體同一粗幼，「總／線」糸部作「小」，不再總細站粗。 */
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.font = "400 " + 13.5 * MM + "px 'I.Ming','Noto Serif TC',serif";
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.4;
        [gx - 11 * MM, gx + gw + 11 * MM].forEach(function (x) {
            var chars = side.split("");
            var midY = gy + titleH + (gh - titleH) / 2;
            var startY = midY - (chars.length - 1) * 8.45 * MM;
            chars.forEach(function (ch, i) {
                ctx.strokeText(ch, x, startY + i * 16.9 * MM);
                ctx.fillText(ch, x, startY + i * 16.9 * MM);
            });
        });
        /* 下方英文 */
        var foot = terminus ? "TERMINUS" : "BUS STOP";
        var footSize = fitFont(foot, 128 * MM, 24 * MM, "700", "'Liberation Sans',Arial,sans-serif");
        ctx.font = "700 " + footSize + "px 'Liberation Sans',Arial,sans-serif";
        ctx.fillText(foot, cx, gy + gh + 17 * MM);
        /* 站名牌：上白下紅，右上角站柱編號 */
        var px = cx - 78 * MM, pw = 156 * MM, py = cy + R + 8 * MM, ph = 48 * MM;
        /* 站名鐵牌圓角，跟隨原版（Lo 2026-12-29） */
        ctx.save();
        roundRectPath(px, py, pw, ph, 4.5 * MM);
        ctx.clip();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(px, py, pw, 11 * MM);
        ctx.fillStyle = val("signPlateColor");
        ctx.fillRect(px, py + 11 * MM, pw, ph - 11 * MM);
        ctx.restore();
        ctx.strokeStyle = "#999999"; ctx.lineWidth = 1.5;
        roundRectPath(px, py, pw, ph, 4.5 * MM);
        ctx.stroke();
        ctx.fillStyle = "#333333";
        ctx.font = "500 " + 5.5 * MM + "px 'Oswald',sans-serif";
        ctx.textAlign = "right";
        ctx.fillText(val("signPole").trim(), px + pw - 3 * MM, py + 5.5 * MM);
        /* 站名鐵牌大小不變（156×48mm），內容盡量放大、
           站名四周空間盡量減少（Lo 2026-12-30）：中英文字放大，
           短名拉開字距填滿闊度，上下貼近紅底範圍。 */
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        var tc = val("signTc").trim();
        var tcFam = "'TW-Kai','DFKai-SB','KaiTi','Noto Serif TC',serif";
        var en = val("signEn").trim().toUpperCase();
        var targetW = pw - 12 * MM;
        var tcSize2 = fitFont(tc, targetW, 21 * MM, "400", tcFam);
        var enSize2 = fitFont(en, targetW, 12.5 * MM, "700",
            "'Liberation Sans',Arial,sans-serif");
        var redTop = py + 11 * MM, redH = ph - 11 * MM;
        var plateBlockH = tcSize2 + 2 * MM + enSize2 * 0.75;
        var tcY = redTop + (redH - plateBlockH) / 2 + tcSize2 / 2;
        var enY = tcY + tcSize2 / 2 + 2 * MM + enSize2 * 0.375;
        function drawSpaced(text, y, size, weight, family, maxSpacing) {
            if (!text) return;
            var w = textWidth(text, size, weight, family);
            var spacing = text.length > 1
                ? Math.max(0, Math.min(maxSpacing, (targetW - w) / (text.length - 1)))
                : 0;
            ctx.font = weight + " " + size + "px " + family;
            try { ctx.letterSpacing = spacing + "px"; } catch (e) {}
            ctx.fillText(text, cx + spacing / 2, y);
            try { ctx.letterSpacing = "0px"; } catch (e) {}
        }
        drawSpaced(tc, tcY, tcSize2, "400", tcFam, 18 * MM);
        drawSpaced(en, enY, enSize2, "700", "'Liberation Sans',Arial,sans-serif", 6 * MM);
    }
    /* 普通中途站／多路線落客站自動收起前往總站兩欄及附加字欄 */
    function syncDestFields() {
        var kind = val("signType");
        var box = document.getElementById("signDestFields");
        if (box) box.hidden = !(kind === "terminus" || kind === "alighting-route");
    }
    ["signType", "signTc", "signEn", "signPole", "signRoutes", "signCols", "signDestTc", "signDestEn",
     "signRouteNote", "signCircleColor", "signPlateColor"
    ].forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("input", function () { syncDestFields(); draw(); });
        el.addEventListener("change", function () { syncDestFields(); draw(); });
    });
    syncDestFields();
    /* 離開編輯格時將自動分行如實列回格內，方便直觀及事後調整 */
    ["signDestTc", "signDestEn"].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener("blur", function () { normalizeDestFields(); draw(); });
    });
    var sortBtn = document.getElementById("signSortRoutes");
    if (sortBtn) sortBtn.addEventListener("click", function () {
        document.getElementById("signRoutes").value =
            sortRoutes(routes()).join("\n");
        draw();
    });
    document.addEventListener("pole-selected", function (ev) {
        var d = ev.detail;
        document.getElementById("signTc").value = d.tc || "";
        document.getElementById("signEn").value = (d.en || "").toUpperCase();
        document.getElementById("signPole").value = d.code || "";
        document.getElementById("signRoutes").value = d.routes.join("\n");
        if (d.isOriginTerminus) {
            /* 只有一條路線而站序是 1：開出總站，自動預選總站並預填目的地 */
            document.getElementById("signType").value = "terminus";
            if (d.destTc) document.getElementById("signDestTc").value = d.destTc;
            if (d.destEn) document.getElementById("signDestEn").value = d.destEn.toUpperCase();
            /* 預填即自動分行並如實列入編輯格 */
            normalizeDestFields();
        } else if (document.getElementById("signType").value === "terminus" && d.routes.length !== 1) {
            document.getElementById("signType").value = "stop";
        }
        syncDestFields();
        draw();
        canvas.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    document.getElementById("signDownload").addEventListener("click", function () {
        draw();
        var a = document.createElement("a");
        a.download = "stop-sign-" + (val("signPole").trim() || "manual") + ".png";
        a.href = canvas.toDataURL("image/png");
        a.click();
    });
    document.getElementById("signPrint").addEventListener("click", function () {
        draw();
        var win = window.open("", "_blank");
        if (!win) return;
        win.document.write("<title>站牌列印</title><style>@page{size:A4 portrait;margin:0}" +
            "body{margin:0}img{width:210mm;height:297mm;display:block}</style>" +
            '<img src="' + canvas.toDataURL("image/png") + '">');
        win.document.close();
        win.focus();
        setTimeout(function () { win.print(); }, 400);
    });
    loadRouteColors();
    if (document.fonts && document.fonts.load) {
        Promise.all([
            document.fonts.load("400 40px 'TW-Kai'"), document.fonts.load("400 40px 'I.Ming'"),
            document.fonts.load("700 40px 'Liberation Sans'"), document.fonts.load("400 40px 'Liberation Sans'"),
            document.fonts.load("500 40px 'Oswald'")
        ]).then(function () { loadLogo().then(draw); }).catch(function () { loadLogo().then(draw); });
    } else {
        loadLogo().then(draw);
    }
    draw();
})();
