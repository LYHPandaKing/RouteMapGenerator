/* Waypost 貼圖籃：Telegram / WhatsApp / iMessage 靜態貼圖。
   加入時保存配方快照；籃內修改、分享連結及已匯出 pack
   均為凍結版本，不會自動同步。 */
(function () {
    "use strict";
    var KEY = "waypost-sticker-basket-v1";
    var PREF_KEY = "waypost-sticker-prefs-v1";
    var items = [];
    var platform = "telegram";
    var drawer = null, chooser = null, importItems = null;
    var notice = "Waypost 非官方生成，與各巴士公司無關，未獲授權、認可或背書。不得冒認為官方文件或誤導公眾。";

    function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }
    function uid() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }
    function cleanText(s, max) {
        return String(s || "").replace(/\s+/g, " ").trim().slice(0, max || 80);
    }
    function load() {
        try {
            var data = JSON.parse(localStorage.getItem(KEY) || "[]");
            if (Array.isArray(data)) items = data.filter(validItem).slice(0, 240);
        } catch (e) { items = []; }
    }
    function validItem(it) {
        return !!(it && it.id && it.payload && it.payload.type);
    }
    function save() {
        try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {}
        updateCount();
    }
    function prefs() {
        try { return JSON.parse(localStorage.getItem(PREF_KEY) || "{}") || {}; }
        catch (e) { return {}; }
    }
    function savePrefs(p) {
        try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) {}
    }

    /* ---------- 繪圖 ---------- */
    function rr(ctx, x, y, w, h, r) {
        r = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }
    function fit(ctx, text, maxW, base, weight, family) {
        var size = base;
        while (size > 12) {
            ctx.font = weight + " " + size + "px " + family;
            if (ctx.measureText(text).width <= maxW) break;
            size -= 2;
        }
        ctx.font = weight + " " + size + "px " + family;
        return size;
    }
    function wrapText(ctx, text, maxW, base, weight, family, maxLines) {
        var words = String(text || "").split(/\s+/).filter(Boolean);
        if (!words.length) return [];
        var lines = [], line = "";
        words.forEach(function (word) {
            var trial = line ? line + " " + word : word;
            ctx.font = weight + " " + base + "px " + family;
            if (ctx.measureText(trial).width <= maxW || !line) line = trial;
            else { lines.push(line); line = word; }
        });
        if (line) lines.push(line);
        if (lines.length > maxLines) {
            lines = lines.slice(0, maxLines);
            lines[maxLines - 1] += "…";
        }
        return lines;
    }
    function routeColor(route) {
        route = String(route || "").toUpperCase();
        if (/^P(960|968)$/.test(route)) return { bg: "#b9975b", fg: "#fff" };
        if (/^N/.test(route)) return { bg: "#111", fg: "#ffd200" };
        if (/^E/.test(route)) return { bg: "#f26522", fg: "#fff" };
        if (/^S/.test(route)) return { bg: "#f26522", fg: "#003087" };
        if (/^A/.test(route)) return { bg: "#003087", fg: "#ffd200" };
        if (/^R/.test(route)) return { bg: "#0096d6", fg: "#fff" };
        if (/^X/.test(route)) return { bg: "#6d1f8c", fg: "#ffd200" };
        return { bg: "#fff", fg: "#111" };
    }
    function drawRouteCells(ctx, routes, x, y, w, h, crystal) {
        routes = (routes || []).slice(0, 12);
        if (!routes.length) routes = ["—"];
        var cols = routes.length === 1 ? 1 : routes.length <= 4 ? 2 :
            routes.length <= 9 ? 3 : 4;
        var rows = Math.ceil(routes.length / cols);
        var cw = w / cols, ch = h / rows;
        routes.forEach(function (route, i) {
            var cx = x + (i % cols) * cw, cy = y + Math.floor(i / cols) * ch;
            var style = routeColor(route);
            ctx.fillStyle = "#fff";
            ctx.fillRect(cx, cy, cw, ch);
            ctx.strokeStyle = "#bbb"; ctx.lineWidth = Math.max(1, w / 256);
            ctx.strokeRect(cx, cy, cw, ch);
            if (style.bg !== "#fff") {
                var bh = Math.min(ch * .72, cw / 1.55);
                ctx.fillStyle = style.bg;
                ctx.fillRect(cx + cw * .06, cy + (ch - bh) / 2, cw * .88, bh);
            }
            ctx.fillStyle = style.fg;
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            var base = Math.min(ch * (routes.length === 1 ? .62 : .52), cw * .62);
            fit(ctx, route, cw * .84, base, "700",
                crystal ? "Figtree,'Noto Sans TC',sans-serif" :
                    "Oswald,'Noto Sans TC',sans-serif");
            ctx.fillText(route, cx + cw / 2, cy + ch / 2 + 1);
        });
    }
    function drawNamePlate(ctx, p, x, y, w, h) {
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = w * .025;
        ctx.shadowOffsetY = h * .04;
        rr(ctx, x, y, w, h, h * .08);
        ctx.fillStyle = p.plateColor || "#c8102e"; ctx.fill();
        ctx.lineWidth = Math.max(3, w * .012); ctx.strokeStyle = "#fff"; ctx.stroke();
        ctx.restore();
        ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        var tc = p.tc || "巴士站", en = p.en || "";
        var tcSize = fit(ctx, tc, w * .88, h * (en ? .42 : .52), "700",
            "'TW-Kai','Noto Serif TC',serif");
        ctx.fillText(tc, x + w / 2, y + h * (en ? .36 : .52));
        if (en) {
            fit(ctx, en.toUpperCase(), w * .88, Math.min(h * .22, tcSize * .48),
                "700", "'Liberation Sans',Arial,sans-serif");
            ctx.fillText(en.toUpperCase(), x + w / 2, y + h * .74);
        }
    }
    function drawClassic(ctx, p, S) {
        if (p.variant === "name") {
            drawNamePlate(ctx, p, S * .045, S * .24, S * .91, S * .52);
            return;
        }
        var cx = S / 2, cy = S * .39, r = S * .355;
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,.30)"; ctx.shadowBlur = S * .025;
        ctx.shadowOffsetY = S * .012;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = p.circleColor || "#c8102e"; ctx.fill();
        ctx.lineWidth = S * .018; ctx.strokeStyle = "#fff"; ctx.stroke();
        ctx.restore();
        ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        fit(ctx, "KMB", S * .24, S * .075, "700", "Arial,sans-serif");
        ctx.fillText("KMB", cx, cy - r * .72);
        if (p.kind === "alighting") {
            ctx.fillStyle = "#fff";
            ctx.fillRect(cx - r * .72, cy - r * .48, r * 1.44, r * 1.05);
            ctx.fillStyle = "#111";
            fit(ctx, "落 客 站", r * 1.28, S * .13, "700", "'TW-Kai','Noto Serif TC',serif");
            ctx.fillText("落 客 站", cx, cy - r * .08);
            fit(ctx, "ALIGHTING ONLY", r * 1.28, S * .055, "700", "Arial,sans-serif");
            ctx.fillText("ALIGHTING ONLY", cx, cy + r * .34);
        } else {
            drawRouteCells(ctx, p.routes, cx - r * .72, cy - r * .48,
                r * 1.44, r * 1.05, false);
        }
        drawNamePlate(ctx, p, S * .09, S * .735, S * .82, S * .205);
    }
    function drawCrystal(ctx, p, S) {
        var x = S * .055, y = S * .035, w = S * .89, h = S * .93;
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = S * .025;
        ctx.shadowOffsetY = S * .012;
        rr(ctx, x, y, w, h, S * .025);
        ctx.fillStyle = "rgba(225,238,242,.92)"; ctx.fill();
        ctx.lineWidth = S * .016; ctx.strokeStyle = "#fff"; ctx.stroke();
        ctx.restore();
        var cx = S / 2, cy = y + h * .39, r = w * .43;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = "#c8102e"; ctx.fill();
        ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        fit(ctx, "KMB", S * .26, S * .075, "700", "Arial,sans-serif");
        ctx.fillText("KMB", cx, cy - r * .74);
        var gx = cx - r * .74, gy = cy - r * .50, gw = r * 1.48, gh = r * 1.08;
        ctx.fillStyle = "#fff"; ctx.fillRect(gx, gy, gw, gh);
        ctx.strokeStyle = "#ccc"; ctx.strokeRect(gx, gy, gw, gh);
        if (p.kind === "alighting") {
            ctx.fillStyle = "#111";
            fit(ctx, "落客站", gw * .86, S * .145, "500", "'Noto Sans TC',sans-serif");
            ctx.fillText("落客站", cx, gy + gh * .36);
            fit(ctx, "Alighting Only", gw * .86, S * .062, "400",
                "'Liberation Sans',Arial,sans-serif");
            ctx.fillText("Alighting Only", cx, gy + gh * .72);
        } else if (p.kind === "terminus" && (p.destTc || p.destEn)) {
            drawRouteCells(ctx, p.routes, gx, gy, gw, gh * .52, true);
            ctx.fillStyle = "#111";
            if (p.destTc) {
                fit(ctx, p.destTc, gw * .88, S * .105, "500", "'Noto Sans TC',sans-serif");
                ctx.fillText(p.destTc, cx, gy + gh * .70);
            }
            if (p.destEn) {
                fit(ctx, p.destEn, gw * .88, S * .052, "400",
                    "'Liberation Sans',Arial,sans-serif");
                ctx.fillText(p.destEn, cx, gy + gh * .89);
            }
        } else {
            drawRouteCells(ctx, p.routes, gx, gy, gw, gh, true);
        }
        var stripY = y + h * .82;
        ctx.fillStyle = "#d7dee2"; ctx.fillRect(x, stripY, w, h * .18);
        ctx.fillStyle = "#111"; ctx.textAlign = "center";
        var name = [p.en, p.tc].filter(Boolean).join("  ");
        fit(ctx, name || "巴士站", w * .9, S * .052, "500",
            "'Noto Sans TC','Liberation Sans',sans-serif");
        ctx.fillText(name || "巴士站", cx, stripY + h * .09);
    }
    function drawRouteDirection(ctx, p, S) {
        var x = S * .045, y = S * .18, w = S * .91, h = S * .64;
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,.30)"; ctx.shadowBlur = S * .025;
        ctx.shadowOffsetY = S * .012;
        rr(ctx, x, y, w, h, S * .045);
        ctx.fillStyle = "#fff"; ctx.fill();
        ctx.lineWidth = S * .016; ctx.strokeStyle = "#fff"; ctx.stroke();
        ctx.restore();
        var color = p.signColor || "#111";
        ctx.fillStyle = color; ctx.fillRect(x, y, w, h * .42);
        ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        fit(ctx, p.routeNo || "路線", w * .82, S * .22, "700",
            "Oswald,'Noto Sans TC',sans-serif");
        ctx.fillText(p.routeNo || "路線", S / 2, y + h * .22);
        ctx.fillStyle = "#111";
        var dest = p.destTc || p.tc || "";
        fit(ctx, dest, w * .88, S * .115, "700", "'Noto Sans TC',sans-serif");
        ctx.fillText(dest, S / 2, y + h * .60);
        if (p.destEn || p.en) {
            fit(ctx, p.destEn || p.en, w * .88, S * .055, "400",
                "'Liberation Sans',Arial,sans-serif");
            ctx.fillText(p.destEn || p.en, S / 2, y + h * .82);
        }
    }
    var imageCache = {};
    function payloadImage(p) {
        if (!p.src) return null;
        if (!imageCache[p.src]) {
            var img = new Image();
            img.onload = function () { if (drawer && !drawer.hidden) renderDrawer(); };
            img.src = p.src;
            imageCache[p.src] = img;
        }
        return imageCache[p.src];
    }
    function drawImagePayload(ctx, p, S) {
        var img = payloadImage(p);
        if (!img || !img.complete || !img.naturalWidth) {
            ctx.fillStyle = "#888"; ctx.textAlign = "center";
            ctx.font = "700 " + S * .07 + "px sans-serif";
            ctx.fillText("載入原圖…", S / 2, S / 2);
            return;
        }
        var scale = Math.min(S * .97 / img.naturalWidth, S * .97 / img.naturalHeight);
        var w = img.naturalWidth * scale, h = img.naturalHeight * scale;
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,.30)"; ctx.shadowBlur = S * .02;
        ctx.shadowOffsetY = S * .008;
        ctx.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
        ctx.restore();
    }
    /* 報站貼圖：用原版 BM-2000 點陣渲染（led.js），不另畫假字體。
       payload.page = {t, lang}；舊 lines 格式自動轉第一頁。 */
    function ledPage(p) {
        if (p.page && p.page.t) return p.page;
        var lines = (p.lines || [p.text || "下一站"]).filter(Boolean);
        return { t: lines[0] || "下一站", lang: p.lang || "tc" };
    }
    function drawLed(ctx, p, S) {
        var x = S * .025, y = S * .235, w = S * .95, h = S * .53;
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,.32)"; ctx.shadowBlur = S * .025;
        ctx.shadowOffsetY = S * .012;
        rr(ctx, x, y, w, h, S * .03);
        ctx.fillStyle = "#6a6f74"; ctx.fill();
        ctx.lineWidth = S * .014; ctx.strokeStyle = "#fff"; ctx.stroke();
        ctx.restore();
        var ix = x + S * .035, iy = y + S * .04, iw = w - S * .07, ih = h - S * .08;
        var page = ledPage(p);
        if (window.LedAnnouncer && LedAnnouncer.renderStill) {
            var off = document.createElement("canvas");
            off.width = 1020; off.height = 160;
            LedAnnouncer.renderStill(off, page.t, page.lang);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(off, ix, iy, iw, ih);
            ctx.imageSmoothingEnabled = true;
        } else {
            ctx.fillStyle = "#0a0500"; ctx.fillRect(ix, iy, iw, ih);
            ctx.fillStyle = "#ffb52e"; ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            fit(ctx, page.t.replace(/\n/g, " "), iw * .9, S * .13, "700",
                "'Noto Sans TC',monospace");
            ctx.fillText(page.t.replace(/\n/g, " "), S / 2, y + h / 2);
        }
    }
    /* 由實際預覽畫布擷取原圖：偵測非白底範圍裁切，保留原貌。 */
    function captureOriginal(canvasId, crop) {
        var src = document.getElementById(canvasId);
        if (!src || !src.width) return null;
        var ctx = src.getContext("2d");
        var W = src.width, H = src.height;
        var x0 = 0, y0 = 0, x1 = W, y1 = H;
        try {
            var data = ctx.getImageData(0, 0, W, H).data;
            var minX = W, minY = H, maxX = -1, maxY = -1, step = 4;
            for (var yy = 0; yy < H; yy += step) {
                for (var xx = 0; xx < W; xx += step) {
                    var i = (yy * W + xx) * 4;
                    var r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
                    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
                    if (a > 8 && (mx < 242 || mx - mn > 18)) {
                        if (xx < minX) minX = xx;
                        if (xx > maxX) maxX = xx;
                        if (yy < minY) minY = yy;
                        if (yy > maxY) maxY = yy;
                    }
                }
            }
            if (maxX > minX && maxY > minY) {
                var pad = Math.round(W * .012);
                x0 = Math.max(0, minX - pad); y0 = Math.max(0, minY - pad);
                x1 = Math.min(W, maxX + pad); y1 = Math.min(H, maxY + pad);
            }
        } catch (e) {}
        if (crop === "bottom") y0 = Math.round(y0 + (y1 - y0) * .70);
        if (crop === "top") y1 = Math.round(y0 + (y1 - y0) * .30);
        var cw = x1 - x0, ch = y1 - y0;
        var scale = Math.min(1, 760 / Math.max(cw, ch));
        var out = document.createElement("canvas");
        out.width = Math.max(2, Math.round(cw * scale));
        out.height = Math.max(2, Math.round(ch * scale));
        out.getContext("2d").drawImage(src, x0, y0, cw, ch, 0, 0, out.width, out.height);
        return out.toDataURL("image/png");
    }
    function render(payload, size) {
        var canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        var ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, size, size);
        if (payload.type === "image") drawImagePayload(ctx, payload, size);
        else if (payload.type === "classic") drawClassic(ctx, payload, size);
        else if (payload.type === "crystal") drawCrystal(ctx, payload, size);
        else if (payload.type === "route") drawRouteDirection(ctx, payload, size);
        else drawLed(ctx, payload, size);
        return canvas;
    }

    /* ---------- ZIP / 匯出 ---------- */
    var crcTable = null;
    function crc32(bytes) {
        if (!crcTable) {
            crcTable = [];
            for (var n = 0; n < 256; n++) {
                var c = n;
                for (var k = 0; k < 8; k++)
                    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
                crcTable[n] = c >>> 0;
            }
        }
        var crc = 0xffffffff;
        for (var i = 0; i < bytes.length; i++)
            crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
        return (crc ^ 0xffffffff) >>> 0;
    }
    function makeZip(files) {
        var enc = new TextEncoder(), parts = [], central = [], offset = 0;
        function u16(v) { return [v & 255, (v >> 8) & 255]; }
        function u32(v) {
            return [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
        }
        files.forEach(function (f) {
            var name = enc.encode(f.name), crc = crc32(f.bytes);
            var local = new Uint8Array([].concat(u32(0x04034b50), u16(20),
                u16(0x800), u16(0), u16(0), u16(0), u32(crc),
                u32(f.bytes.length), u32(f.bytes.length), u16(name.length), u16(0)));
            parts.push(local, name, f.bytes);
            central.push(new Uint8Array([].concat(u32(0x02014b50), u16(20),
                u16(20), u16(0x800), u16(0), u16(0), u16(0), u32(crc),
                u32(f.bytes.length), u32(f.bytes.length), u16(name.length),
                u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset))), name);
            offset += local.length + name.length + f.bytes.length;
        });
        var centralSize = central.reduce(function (a, c) { return a + c.length; }, 0);
        var end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0),
            u16(files.length), u16(files.length), u32(centralSize), u32(offset), u16(0)));
        return new Blob(parts.concat(central, [end]), { type: "application/zip" });
    }
    function downloadBlob(blob, filename) {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename; a.target = "_blank"; a.rel = "noopener";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
    }
    function canvasBlob(canvas, type, quality) {
        return new Promise(function (resolve) {
            canvas.toBlob(resolve, type, quality);
        });
    }
    async function ensureImage(payload) {
        if (payload.type !== "image" || !payload.src) return;
        var img = payloadImage(payload);
        if (img && !img.complete)
            await new Promise(function (res) { img.onload = res; img.onerror = res; });
    }
    async function pngBytes(payload, size) {
        await ensureImage(payload);
        var blob = await canvasBlob(render(payload, size), "image/png");
        return new Uint8Array(await blob.arrayBuffer());
    }
    var webpEncoder = null;
    async function webpBytes(payload) {
        await ensureImage(payload);
        var canvas = render(payload, 512);
        var qualities = [.92, .84, .76, .68, .58, .48, .38];
        for (var i = 0; i < qualities.length; i++) {
            var blob = await canvasBlob(canvas, "image/webp", qualities[i]);
            if (blob && blob.type === "image/webp" && blob.size <= 102400)
                return new Uint8Array(await blob.arrayBuffer());
            if (blob && blob.type === "image/webp" && i === qualities.length - 1)
                break;
        }
        if (!webpEncoder) {
            var mod = await import("./vendor/webp/encode.js?v=519");
            webpEncoder = mod.default;
        }
        var ctx = canvas.getContext("2d");
        var image = ctx.getImageData(0, 0, 512, 512);
        for (var q = 0; q < qualities.length; q++) {
            var out = await webpEncoder(image, { quality: Math.round(qualities[q] * 100) });
            var bytes = new Uint8Array(out);
            if (bytes.length <= 102400) return bytes;
        }
        throw new Error("有貼圖未能壓縮至 WhatsApp 100KB 上限");
    }
    function trayPayload(first) {
        return first ? first.payload : { type: "led", lines: ["Waypost"] };
    }
    async function exportPack() {
        var selected = items.filter(function (it) { return it.selected !== false; });
        var status = drawer.querySelector("[data-sticker-status]");
        var packName = cleanText(drawer.querySelector("[data-sticker-pack]").value, 48) ||
            "Waypost 非官方巴士貼圖";
        if (!selected.length) { status.textContent = "請先剔選至少一張貼圖。"; return; }
        if (platform === "whatsapp" && selected.length < 3) {
            status.textContent = "WhatsApp 每個 pack 最少 3 張，請再加入或剔選貼圖。";
            return;
        }
        status.textContent = "生成中…";
        try {
            var files = [], readme = "";
            if (platform === "telegram") {
                var tg = selected.slice(0, 120);
                for (var i = 0; i < tg.length; i++)
                    files.push({ name: "sticker_" + String(i + 1).padStart(3, "0") + ".png",
                        bytes: await pngBytes(tg[i].payload, 512) });
                readme = packName + "\n\nTelegram 靜態貼圖（512×512 PNG，透明背景）\n" +
                    "匯入：開啟官方 @Stickers，傳送 /newpack，輸入 pack 名；" +
                    "逐張以「檔案」方式上載 PNG（不要以相片傳送），每張配一個 emoji；最後 /publish。\n" +
                    "免費帳戶可建立及傳送。Pack 連結可分享；之後修改 Waypost 貼圖籃不會自動更新已發布 pack。\n\n" + notice + "\n";
                if (selected.length > 120) readme += "\n已揀超過 120 張，本 ZIP 只包括首 120 張。\n";
            } else if (platform === "imessage") {
                for (var j = 0; j < selected.length; j++)
                    files.push({ name: "sticker_" + String(j + 1).padStart(3, "0") + ".png",
                        bytes: await pngBytes(selected[j].payload, 618) });
                readme = packName + "\n\niMessage 個人貼圖（618×618 PNG，透明背景）\n" +
                    "匯入：解壓後儲存 PNG 到相簿；在「相片」長按主體，點「加入貼圖」，逐張加入。" +
                    "網站不能直接安裝成 iMessage pack。免費帳戶可使用。\n\n" + notice + "\n";
            } else {
                var packs = [];
                for (var s = 0; s < selected.length; s += 30)
                    packs.push(selected.slice(s, s + 30));
                if (packs.length > 1 && packs[packs.length - 1].length < 3) {
                    var moved = packs[packs.length - 2].splice(
                        packs[packs.length - 2].length - (3 - packs[packs.length - 1].length));
                    packs[packs.length - 1] = moved.concat(packs[packs.length - 1]);
                }
                for (var pi = 0; pi < packs.length; pi++) {
                    var prefix = packs.length > 1 ? "pack-" + (pi + 1) + "/" : "";
                    var contents = { identifier: "waypost-" + uid(), name: packName,
                        publisher: "Waypost（非官方）", tray_image_file: "tray.png",
                        image_data_version: "1", avoid_cache: false, publisher_email: "",
                        publisher_website: "", privacy_policy_website: "",
                        license_agreement_website: "", stickers: [] };
                    for (var wi = 0; wi < packs[pi].length; wi++) {
                        var file = String(wi + 1).padStart(2, "0") + ".webp";
                        files.push({ name: prefix + file,
                            bytes: await webpBytes(packs[pi][wi].payload) });
                        contents.stickers.push({ image_file: file, emojis: ["🚌"] });
                    }
                    files.push({ name: prefix + "tray.png",
                        bytes: await pngBytes(trayPayload(packs[pi][0]), 96) });
                    files.push({ name: prefix + "contents.json",
                        bytes: new TextEncoder().encode(JSON.stringify(contents, null, 2)) });
                }
                readme = packName + "\n\nWhatsApp 靜態貼圖（512×512 WebP，每張不超過 100KB；96×96 tray.png）\n" +
                    "WhatsApp 不能由網站直接匯入 ZIP。請用免費 sticker app 開啟解壓後的 pack，" +
                    "再按 Add to WhatsApp；或在 WhatsApp 貼圖 Create 逐張加入。" +
                    "免費帳戶可傳送。超過 30 張已自動分 pack。\n\n" + notice + "\n";
            }
            files.unshift({ name: "README-waypost-unofficial.txt",
                bytes: new TextEncoder().encode(readme) });
            var safe = packName.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "-");
            downloadBlob(makeZip(files),
                "waypost-unofficial-" + platform + "-stickers-" + safe + ".zip");
            status.textContent = "已輸出 " + selected.length + " 張。";
        } catch (err) {
            status.textContent = "輸出失敗：" + (err && err.message ? err.message : err);
        }
    }

    /* ---------- 介面 ---------- */
    function updateCount() {
        document.querySelectorAll("[data-sticker-count]").forEach(function (el) {
            el.textContent = items.length;
        });
    }
    function selectedCount() {
        return items.filter(function (it) { return it.selected !== false; }).length;
    }
    function platformHint() {
        if (platform === "telegram")
            return "512×512 PNG；經官方 @Stickers 免費建立 pack。";
        if (platform === "whatsapp")
            return "512×512 WebP；每 pack 3–30 張，經免費 sticker app 匯入。";
        return "618×618 PNG；儲存到相簿後逐張加入 iMessage 貼圖。";
    }
    function renderDrawer() {
        if (!drawer) return;
        var grid = drawer.querySelector("[data-sticker-grid]");
        grid.innerHTML = "";
        if (!items.length) {
            grid.innerHTML = '<p class="sticker-empty">貼圖籃未有內容。去站牌或路線圖按「加入貼圖籃」，或加入自訂報站短句。</p>';
        }
        items.forEach(function (it, index) {
            var card = document.createElement("div");
            card.className = "sticker-card";
            var canvas = render(it.payload, 192);
            canvas.className = "sticker-thumb";
            canvas.setAttribute("aria-label", it.label || "貼圖");
            card.appendChild(canvas);
            var label = document.createElement("div");
            label.className = "sticker-label";
            label.textContent = it.label || "貼圖";
            card.appendChild(label);
            var row = document.createElement("div");
            row.className = "sticker-card-actions";
            row.innerHTML =
                '<label><input type="checkbox" data-act="select" ' +
                (it.selected !== false ? "checked" : "") + '> 匯出</label>' +
                '<button type="button" data-act="up" aria-label="上移">↑</button>' +
                '<button type="button" data-act="down" aria-label="下移">↓</button>' +
                '<button type="button" data-act="delete">刪除</button>';
            row.addEventListener("click", function (ev) {
                var btn = ev.target.closest("[data-act]");
                if (!btn) return;
                var act = btn.getAttribute("data-act");
                if (act === "select") {
                    it.selected = btn.checked; save(); renderDrawer();
                } else if (act === "delete") {
                    items.splice(index, 1); save(); renderDrawer();
                } else if (act === "up" && index > 0) {
                    items.splice(index - 1, 0, items.splice(index, 1)[0]);
                    save(); renderDrawer();
                } else if (act === "down" && index < items.length - 1) {
                    items.splice(index + 1, 0, items.splice(index, 1)[0]);
                    save(); renderDrawer();
                }
            });
            card.appendChild(row);
            grid.appendChild(card);
        });
        drawer.querySelector("[data-sticker-summary]").textContent =
            "已揀 " + selectedCount() + "／" + items.length + " 張";
        drawer.querySelector("[data-sticker-hint]").textContent = platformHint();
        drawer.querySelectorAll("[data-platform]").forEach(function (btn) {
            btn.setAttribute("aria-pressed",
                btn.getAttribute("data-platform") === platform ? "true" : "false");
        });
        var banner = drawer.querySelector("[data-sticker-import]");
        banner.hidden = !importItems;
        if (importItems)
            banner.querySelector("span").textContent =
                "分享連結有 " + importItems.length + " 張貼圖，屬凍結版本。";
        updateCount();
    }
    function buildDrawer() {
        drawer = document.createElement("div");
        drawer.className = "sticker-drawer-wrap";
        drawer.hidden = true;
        drawer.innerHTML =
            '<div class="sticker-backdrop" data-close></div>' +
            '<section class="sticker-drawer" role="dialog" aria-modal="true" aria-label="貼圖籃">' +
            '<div class="sticker-drawer-head"><h2>貼圖籃 <span data-sticker-count>0</span> 張</h2>' +
            '<button type="button" data-close aria-label="關閉">✕</button></div>' +
            '<div class="sticker-import" data-sticker-import hidden><span></span>' +
            '<button type="button" data-import>複製到我的貼圖籃</button></div>' +
            '<div class="sticker-toolbar"><span data-sticker-summary></span>' +
            '<button type="button" data-select-all>全選</button>' +
            '<button type="button" data-select-none>取消全選</button>' +
            '<button type="button" data-custom>加入自訂報站短句</button></div>' +
            '<div class="sticker-grid" data-sticker-grid></div>' +
            '<label class="field-label">Pack 名<input type="text" data-sticker-pack value="Waypost 非官方巴士貼圖"></label>' +
            '<div class="sticker-platforms" role="group" aria-label="輸出平台">' +
            '<button type="button" data-platform="telegram">Telegram</button>' +
            '<button type="button" data-platform="whatsapp">WhatsApp</button>' +
            '<button type="button" data-platform="imessage">iMessage</button></div>' +
            '<p class="hint" data-sticker-hint></p>' +
            '<div class="row"><button type="button" data-share>複製分享連結</button>' +
            '<button type="button" class="primary" data-export>輸出貼圖 pack</button></div>' +
            '<p class="status" data-sticker-status role="status"></p>' +
            '<p class="hint">加入的是當刻快照；之後修改站牌或路線，不會自動改籃內舊貼圖或對方已安裝的 pack。</p>' +
            '</section>';
        document.body.appendChild(drawer);
        drawer.addEventListener("click", function (ev) {
            if (ev.target.closest("[data-close]")) closeDrawer();
            else if (ev.target.closest("[data-select-all]")) {
                items.forEach(function (it) { it.selected = true; }); save(); renderDrawer();
            } else if (ev.target.closest("[data-select-none]")) {
                items.forEach(function (it) { it.selected = false; }); save(); renderDrawer();
            } else if (ev.target.closest("[data-custom]")) {
                openCustomChooser();
            } else if (ev.target.closest("[data-export]")) {
                if (window.confirmWaypostDownload) confirmWaypostDownload(exportPack);
                else exportPack();
            } else if (ev.target.closest("[data-share]")) {
                shareBasket();
            } else if (ev.target.closest("[data-import]")) {
                if (importItems) {
                    importItems.forEach(function (it) {
                        items.push({ id: uid(), label: it.label,
                            payload: it.payload, selected: true });
                    });
                    importItems = null; save(); renderDrawer();
                }
            }
            var platformBtn = ev.target.closest("[data-platform]");
            if (platformBtn) {
                platform = platformBtn.getAttribute("data-platform");
                renderDrawer();
            }
        });
    }
    function openDrawer() {
        if (!drawer) buildDrawer();
        drawer.hidden = false;
        document.body.classList.add("sticker-open");
        renderDrawer();
    }
    function closeDrawer() {
        if (drawer) drawer.hidden = true;
        document.body.classList.remove("sticker-open");
    }
    function addItems(newItems) {
        newItems.forEach(function (it) {
            items.push({ id: uid(), label: it.label, payload: it.payload,
                selected: true, createdAt: new Date().toISOString() });
        });
        if (items.length > 240) items = items.slice(items.length - 240);
        save(); openDrawer();
    }
    function shareBasket() {
        var selected = items.filter(function (it) { return it.selected !== false; });
        var status = drawer.querySelector("[data-sticker-status]");
        if (!selected.length) { status.textContent = "請先剔選要分享的貼圖。"; return; }
        var json = JSON.stringify(selected.map(function (it) {
            return { label: it.label, payload: it.payload };
        }));
        var encoded = btoa(unescape(encodeURIComponent(json)))
            .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        var url = location.origin + location.pathname + "#stickers=" + encoded;
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(url).then(function () {
                status.textContent = "已複製凍結版本分享連結；之後修改要重新複製新連結。";
            }).catch(function () { prompt("複製貼圖籃連結", url); });
        } else prompt("複製貼圖籃連結", url);
    }
    function readImport() {
        var match = location.hash.match(/#stickers=([A-Za-z0-9_-]+)/);
        if (!match) return;
        try {
            var base64 = match[1].replace(/-/g, "+").replace(/_/g, "/");
            while (base64.length % 4) base64 += "=";
            var data = JSON.parse(decodeURIComponent(escape(atob(base64))));
            if (Array.isArray(data))
                importItems = data.filter(function (it) {
                    return it && it.payload && it.payload.type;
                }).slice(0, 240);
        } catch (e) { importItems = null; }
    }

    /* ---------- 加入前揀款 ---------- */
    function buildChooser() {
        chooser = document.createElement("dialog");
        chooser.className = "sticker-chooser";
        document.body.appendChild(chooser);
    }
    function openChooser(title, options, extraHtml, onAdd) {
        if (!chooser) buildChooser();
        var p = prefs();
        chooser.innerHTML = "<h3>" + esc(title) + "</h3>" +
            '<div class="sticker-choice-grid">' +
            options.map(function (opt, i) {
                var checked = p[opt.pref] != null ? p[opt.pref] : opt.checked;
                return '<label class="sticker-choice">' +
                    '<canvas width="192" height="192" data-choice-canvas="' + i + '"></canvas>' +
                    '<span><input type="checkbox" data-choice="' + i + '"' +
                    (checked ? " checked" : "") + "> " + esc(opt.label) + "</span></label>";
            }).join("") + "</div>" + (extraHtml || "") +
            '<p class="hint">預覽為正方形透明底；聊天細圖仍以路線號及主要文字為先。</p>' +
            '<div class="row"><button type="button" data-cancel>取消</button>' +
            '<button type="button" class="primary" data-add>加入貼圖籃</button></div>';
        options.forEach(function (opt, i) {
            var target = chooser.querySelector('[data-choice-canvas="' + i + '"]');
            target.getContext("2d").drawImage(render(opt.payload, 192), 0, 0);
        });
        chooser.querySelector("[data-cancel]").addEventListener("click", function () {
            chooser.close();
        });
        chooser.querySelector("[data-add]").addEventListener("click", function () {
            var chosen = [];
            options.forEach(function (opt, i) {
                var box = chooser.querySelector('[data-choice="' + i + '"]');
                p[opt.pref] = box.checked;
                if (box.checked) chosen.push(opt);
            });
            savePrefs(p);
            if (!chosen.length) return;
            chooser.close();
            onAdd(chosen);
        });
        if (chooser.showModal) chooser.showModal();
    }
    function val(id) {
        var el = document.getElementById(id);
        return el ? el.value : "";
    }
    function stopPayload() {
        var routes = val("signRoutes").split(/[\n,，]+/)
            .map(function (s) { return s.trim().toUpperCase(); }).filter(Boolean);
        return {
            style: val("signStyle") || "classic",
            kind: val("signType") || "stop",
            routes: routes.slice(0, 12),
            tc: cleanText(val("signTc"), 24), en: cleanText(val("signEn"), 48),
            destTc: cleanText(val("signDestTc"), 24),
            destEn: cleanText(val("signDestEn"), 48),
            circleColor: val("signCircleColor") || "#c8102e",
            plateColor: val("signPlateColor") || "#c8102e"
        };
    }
    function openStopChooser() {
        var base = stopPayload();
        if (!base.routes.length && base.kind !== "alighting" && !base.tc) {
            alert("請先填入路線或站名。"); return;
        }
        /* 原圖優先：直接擷取實際預覽畫布，保留 logo、字體同版面原貌；
           擷取失敗先退回重畫版。 */
        var full = captureOriginal("signCanvas", "full");
        var bottom = captureOriginal("signCanvas", "bottom");
        var isCrystal = base.style === "crystal";
        var options = [
            { label: isCrystal ? "原圖水晶牌" : "原圖 A 紅鐵＋站名牌",
                pref: isCrystal ? "crystalFull" : "classicA", checked: true,
                payload: full ? { type: "image", src: full }
                    : Object.assign({ type: isCrystal ? "crystal" : "classic",
                        variant: "full" }, base),
                itemLabel: (base.routes[0] || base.tc || "站牌") +
                    (isCrystal ? " 水晶牌" : " 紅鐵站牌") },
            { label: isCrystal ? "原圖淨站名條" : "原圖 B 淨站名鐵牌",
                pref: isCrystal ? "crystalName" : "classicB", checked: false,
                payload: bottom ? { type: "image", src: bottom }
                    : Object.assign({ type: "classic", variant: "name" }, base),
                itemLabel: (base.tc || "站名") + " 站名牌" }
        ];
        openChooser("加入貼圖籃（原圖）", options, "", function (chosen) {
            addItems(chosen.map(function (opt) {
                return { label: opt.itemLabel, payload: opt.payload };
            }));
        });
    }
    function draftProject() {
        try {
            var keys = ["rmg-draft-v1", "rmg-display-latest-v1"];
            for (var i = 0; i < keys.length; i++) {
                var data = JSON.parse(localStorage.getItem(keys[i]) || "null");
                if (data && data.project) return data.project;
            }
        } catch (e) {}
        return {};
    }
    function ledPagesFor(stop) {
        /* 用原版報站分頁：中文頁、英文頁各自成張，字唔會擠細。 */
        var pages = [];
        if (!window.LedAnnouncer) {
            if (stop.tc) pages.push({ t: stop.tc, lang: "tc", label: stop.tc + " 報站" });
            if (stop.en) pages.push({ t: stop.en, lang: "en", label: stop.en + " 報站" });
            return pages;
        }
        (LedAnnouncer._tcPages(stop.tc) || []).forEach(function (t) {
            pages.push({ t: t, lang: "tc", label: t + " 報站" });
        });
        (LedAnnouncer._enPages(stop.en, stop.tc) || []).forEach(function (t) {
            pages.push({ t: t, lang: "en",
                label: t.replace(/\n/g, " ") + " 報站" });
        });
        return pages;
    }
    function openRouteChooser() {
        var project = draftProject();
        var routeNo = cleanText(val("routeInput") || project.routeNo, 12).toUpperCase();
        var top = project.terminusTop || {}, bottom = project.terminusBottom || {};
        var destTc = cleanText(val("terminusTopTC") || top.tc, 24);
        var destEn = cleanText(val("terminusTopEN") || top.en, 48);
        if (!routeNo && !destTc) { alert("請先搜尋或填入路線。"); return; }
        var seen = {}, stops = [];
        [].concat(project.outbound || [], project.inbound || []).forEach(function (st) {
            var tc = cleanText(st.tc || st.nameTc || st.name, 24);
            var en = cleanText(st.en || st.nameEn, 48);
            if (tc && !seen[tc]) { seen[tc] = 1; stops.push({ tc: tc, en: en }); }
        });
        stops = stops.slice(0, 80);
        var original = captureOriginal("routeCanvas", "full");
        var options = [
            { label: "原圖路線圖", pref: "routeOriginal", checked: false,
                payload: original ? { type: "image", src: original }
                    : { type: "route", routeNo: routeNo, destTc: destTc,
                        destEn: destEn, signColor: val("signColor") || "#111" },
                itemLabel: routeNo + " 路線圖原圖" },
            { label: "路線方向牌", pref: "routeDirection", checked: true,
                payload: { type: "route", routeNo: routeNo, destTc: destTc,
                    destEn: destEn, signColor: val("signColor") || project.signColor || "#111" },
                itemLabel: routeNo + " 往" + destTc },
            { label: "報站歡迎（原版點陣）", pref: "ledWelcome", checked: false,
                payload: { type: "led", page: { t: routeNo || "歡迎乘搭", lang: "tc" } },
                itemLabel: routeNo + " 歡迎" },
            { label: "巴士總站（原版點陣）", pref: "ledArrived", checked: false,
                payload: { type: "led", page: { t: "巴士總站", lang: "tc" } },
                itemLabel: "巴士總站" },
            { label: "多謝乘搭（原版點陣）", pref: "ledThanks", checked: false,
                payload: { type: "led", page: { t: "多謝乘搭", lang: "tc" } },
                itemLabel: "多謝乘搭" }
        ];
        /* 報站站名多選：逐站剔選，可揀中文頁／英文頁／兩者，
           一次加入多張；預設唔剔，避免成條路線塞滿籃。 */
        var extra = stops.length ?
            '<div class="sticker-led-stops"><p class="hint">報站站名（原版點陣，可多選）</p>' +
            '<div class="row"><button type="button" data-led-all-tc>全選中文</button>' +
            '<button type="button" data-led-none>取消站名</button></div>' +
            stops.map(function (st, i) {
                return '<div class="sticker-led-stop"><span>' + esc(st.tc) + "</span>" +
                    '<label><input type="checkbox" data-led-tc="' + i + '"> 中文</label>' +
                    (st.en ? '<label><input type="checkbox" data-led-en="' + i +
                        '"> English</label>' : "") + "</div>";
            }).join("") + "</div>" : "";
        openChooser("加入貼圖籃", options, extra, function (chosen) {
            var out = chosen.map(function (opt) {
                return { label: opt.itemLabel, payload: opt.payload };
            });
            stops.forEach(function (st, i) {
                var tcBox = chooser.querySelector('[data-led-tc="' + i + '"]');
                var enBox = chooser.querySelector('[data-led-en="' + i + '"]');
                ledPagesFor(st).forEach(function (page) {
                    if ((page.lang === "tc" && tcBox && tcBox.checked) ||
                        (page.lang === "en" && enBox && enBox.checked))
                        out.push({ label: page.label,
                            payload: { type: "led", page: { t: page.t, lang: page.lang } } });
                });
            });
            addItems(out);
        });
        var allTc = chooser.querySelector("[data-led-all-tc]");
        var none = chooser.querySelector("[data-led-none]");
        if (allTc) allTc.addEventListener("click", function () {
            chooser.querySelectorAll("[data-led-tc]").forEach(function (b) { b.checked = true; });
        });
        if (none) none.addEventListener("click", function () {
            chooser.querySelectorAll("[data-led-tc],[data-led-en]")
                .forEach(function (b) { b.checked = false; });
        });
    }
    function openCustomChooser() {
        var payload = { type: "led", page: { t: "下一站到喇", lang: "tc" } };
        openChooser("自訂報站短句", [{
            label: "報站機短句（原版點陣）", pref: "ledCustom", checked: true,
            payload: payload, itemLabel: "下一站到喇"
        }], '<label class="field-label">短句（可用｜分頁，長句自動按原版分頁）' +
            '<input type="text" data-custom-text value="下一站到喇" maxlength="60"></label>',
            function () {
                var text = cleanText(chooser.querySelector("[data-custom-text]").value, 60) ||
                    "下一站到喇";
                var out = [];
                text.split(/[|｜]/).map(cleanText).filter(Boolean).forEach(function (seg) {
                    var pages = window.LedAnnouncer && /[\u4e00-\u9fff]/.test(seg)
                        ? LedAnnouncer._tcPages(seg) : [seg];
                    (pages && pages.length ? pages : [seg]).forEach(function (t) {
                        out.push({ label: t + " 報站", payload: {
                            type: "led",
                            page: { t: t, lang: /[\u4e00-\u9fff]/.test(t) ? "tc" : "en" }
                        } });
                    });
                });
                addItems(out.slice(0, 12));
            });
        var input = chooser.querySelector("[data-custom-text]");
        input.addEventListener("input", function () {
            var seg = input.value.split(/[|｜]/)[0] || "下一站";
            var target = chooser.querySelector("[data-choice-canvas]");
            var ctx = target.getContext("2d");
            ctx.clearRect(0, 0, 192, 192);
            ctx.drawImage(render({ type: "led",
                page: { t: seg, lang: /[\u4e00-\u9fff]/.test(seg) ? "tc" : "en" } }, 192), 0, 0);
        });
    }

    function inject() {
        load(); readImport();
        document.querySelectorAll(".page-topbar").forEach(function (bar) {
            if (bar.querySelector("[data-sticker-open]")) return;
            var btn = document.createElement("button");
            btn.type = "button"; btn.className = "sticker-open-btn";
            btn.setAttribute("data-sticker-open", "");
            btn.innerHTML = '貼圖 <span data-sticker-count>0</span>';
            var theme = bar.querySelector(".theme-toggle");
            if (theme) bar.insertBefore(btn, theme); else bar.appendChild(btn);
            btn.addEventListener("click", openDrawer);
        });
        var stopRow = document.querySelector("#cardDownload .download-row");
        if (stopRow && !stopRow.querySelector("[data-add-sticker]")) {
            var stopBtn = document.createElement("button");
            stopBtn.type = "button"; stopBtn.textContent = "加入貼圖籃";
            stopBtn.setAttribute("data-add-sticker", "");
            stopBtn.addEventListener("click", openStopChooser);
            stopRow.appendChild(stopBtn);
        }
        var previewRow = document.querySelector(".preview-download-row");
        if (previewRow && !previewRow.querySelector("[data-add-sticker]")) {
            var previewBtn = document.createElement("button");
            previewBtn.type = "button"; previewBtn.textContent = "加入貼圖籃";
            previewBtn.setAttribute("data-add-sticker", "");
            previewBtn.addEventListener("click", openStopChooser);
            previewRow.appendChild(previewBtn);
        }
        var routeBtn = document.getElementById("downloadPngBtn");
        if (routeBtn && routeBtn.parentElement &&
            !routeBtn.parentElement.querySelector("[data-add-sticker]")) {
            var routeAdd = document.createElement("button");
            routeAdd.type = "button"; routeAdd.textContent = "加入貼圖籃";
            routeAdd.setAttribute("data-add-sticker", "");
            routeAdd.addEventListener("click", openRouteChooser);
            routeBtn.parentElement.appendChild(routeAdd);
        }
        updateCount();
        if (importItems && importItems.length) openDrawer();
    }
    window.WaypostStickers = {
        open: openDrawer, render: render,
        add: function (label, payload) { addItems([{ label: label, payload: payload }]); }
    };
    if (document.readyState === "loading")
        document.addEventListener("DOMContentLoaded", inject);
    else inject();
})();
