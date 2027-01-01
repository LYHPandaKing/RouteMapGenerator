/* ======================================================
   download.js — PNG（954×1320 同官方舊圖尺寸）及
   A4 PDF（盡量滿版，只留少許邊距避開列印邊界）
====================================================== */

function downloadBlob(blob, filename) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    /* 手機開新分頁，唔好覆蓋編輯頁面令資料遺失 */
    a.target = "_blank";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* 下載檔案來源標示：檔名、metadata，及圖外底邊右下角標示。 */
const WAYPOST_UNOFFICIAL_NOTICE =
    "Waypost 非官方生成，與各巴士公司無關，未獲相關公司授權、認可或背書；資料只供參考，以官方公布為準。未經授權不要當作公司正式告示張貼。";
const WAYPOST_PRINT_NOTICE =
    "Waypost 非官方生成｜不得冒認為官方文件或誤導公眾";
const WAYPOST_PRINT_STRIP_H = 28;
function appendPrintNotice(source, unitScale) {
    const scale = unitScale || 1;
    const stripH = Math.round(WAYPOST_PRINT_STRIP_H * scale);
    const out = document.createElement("canvas");
    out.width = source.width;
    out.height = source.height + stripH;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(source, 0, 0);
    ctx.fillStyle = "#555";
    ctx.font = `${12 * scale}px "Noto Sans TC", "PingFang TC", sans-serif`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(WAYPOST_PRINT_NOTICE, out.width - 12 * scale,
        source.height + stripH / 2);
    return out;
}
const WAYPOST_README =
    "Waypost 非官方生成\n\n" + WAYPOST_UNOFFICIAL_NOTICE + "\n";
function waypostUnofficialFileName(name) {
    return name.startsWith("waypost-unofficial-")
        ? name : "waypost-unofficial-" + name;
}
async function addPngMetadata(blob, title) {
    try {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const signature = [137, 80, 78, 71, 13, 10, 26, 10];
        if (bytes.length < 33 ||
            signature.some((value, i) => bytes[i] !== value) ||
            String.fromCharCode(...bytes.slice(12, 16)) !== "IHDR")
            return blob;
        const encoder = new TextEncoder();
        const chunk = (keyword, text) => {
            const data = [...encoder.encode(keyword), 0, 0, 0, 0, 0,
                ...encoder.encode(text)];
            const type = encoder.encode("iTXt");
            const length = data.length;
            const out = new Uint8Array(12 + length);
            out.set([(length >>> 24) & 255, (length >>> 16) & 255,
                (length >>> 8) & 255, length & 255], 0);
            out.set(type, 4);
            out.set(data, 8);
            const crc = crc32(new Uint8Array([...type, ...data]));
            out.set([(crc >>> 24) & 255, (crc >>> 16) & 255,
                (crc >>> 8) & 255, crc & 255], 8 + length);
            return out;
        };
        const metadata = [
            chunk("Title", title),
            chunk("Author", "Waypost"),
            chunk("Description", WAYPOST_UNOFFICIAL_NOTICE)
        ];
        return new Blob([bytes.slice(0, 33), ...metadata, bytes.slice(33)],
            { type: "image/png" });
    } catch (err) {
        return blob;
    }
}
function pdfInfoObject(title) {
    const hex = text => {
        let out = "FEFF";
        for (let i = 0; i < text.length; i++)
            out += text.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
        return "<" + out + ">";
    };
    return "<< /Title " + hex(title) + " /Author " + hex("Waypost") +
        " /Creator " + hex("Waypost") + " /Subject " +
        hex(WAYPOST_UNOFFICIAL_NOTICE) + " /Keywords " +
        hex("Waypost, unofficial, 非官方") + " >>";
}
function svgMetadata(title) {
    const esc = text => String(text).replace(/&/g, "&amp;")
        .replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return "<title>" + esc(title) + "</title>\n<desc>" +
        esc(WAYPOST_UNOFFICIAL_NOTICE) + "</desc>\n<metadata>" +
        esc(WAYPOST_UNOFFICIAL_NOTICE) + "</metadata>\n";
}

function downloadPNG(project, routeNo) {
    /* 尺寸維持 954×1320：4 倍超取樣重繪再高質縮小，
       文字同標誌邊緣最清晰 */
    const page = routeMapPage(project);
    const big = renderScaled(project, 4);
    const base = document.createElement("canvas");
    base.width = page.width; base.height = page.height;
    const ctx = base.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(big, 0, 0, page.width, page.height);
    const canvas = appendPrintNotice(base, 1);
    canvas.toBlob(async blob => {
        if (blob) downloadBlob(await addPngMetadata(blob,
            `Waypost 非官方路線圖 ${routeNo || ""}`.trim()),
            waypostUnofficialFileName(
                `route-${routeNo || "route"}-${page.width}x${page.height + WAYPOST_PRINT_STRIP_H}.png`));
    }, "image/png");
}

/* 手寫最小 PDF：A4 直向，嵌入 JPEG 圖像 */
function downloadPDF(sourceCanvas, routeNo) {
    const canvas = appendPrintNotice(sourceCanvas, 1);
    const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.94);
    const base64 = jpegDataUrl.split(",")[1];
    const binary = atob(base64);
    const jpegBytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) jpegBytes[i] = binary.charCodeAt(i);

    const pageW = 595.28, pageH = 841.89; /* A4 pt */
    /* 盡量滿版：只留約 5mm，僅僅避開一般列印機不可列印邊界 */
    const margin = 14; /* 5mm ≈ 14pt */
    const availW = pageW - margin * 2;
    const availH = pageH - margin * 2;
    const scale = Math.min(availW / canvas.width, availH / canvas.height);
    const imgW = canvas.width * scale;
    const imgH = canvas.height * scale;
    const imgX = (pageW - imgW) / 2;
    const imgY = (pageH - imgH) / 2;
    const content = `q ${imgW.toFixed(2)} 0 0 ${imgH.toFixed(2)} ${imgX.toFixed(2)} ${imgY.toFixed(2)} cm /Im0 Do Q`;

    const encoder = new TextEncoder();
    const parts = [];
    const offsets = [];
    let length = 0;
    const push = data => {
        const bytes = typeof data === "string" ? encoder.encode(data) : data;
        parts.push(bytes);
        length += bytes.length;
    };
    const object = (num, body) => {
        offsets[num] = length;
        push(`${num} 0 obj\n`);
        if (typeof body === "string") push(body);
        else body();
        push("\nendobj\n");
    };

    push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    object(1, "<< /Type /Catalog /Pages 2 0 R >>");
    object(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
        `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
    object(4, () => {
        push(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} ` +
            `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ` +
            `/Length ${jpegBytes.length} >>\nstream\n`);
        push(jpegBytes);
        push("\nendstream");
    });
    object(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    object(6, pdfInfoObject(`Waypost 非官方路線圖 ${routeNo || ""}`.trim()));

    const xrefPos = length;
    let xref = "xref\n0 7\n0000000000 65535 f \n";
    for (let i = 1; i <= 6; i++) {
        xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    }
    push(xref);
    push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

    const blob = new Blob(parts, { type: "application/pdf" });
    downloadBlob(blob, waypostUnofficialFileName(`route-${routeNo || "route"}-A4.pdf`));
}

/* 高解像：以倍率重繪後匯出 */
function renderScaled(project, scale) {
    const page = routeMapPage(project);
    const c = document.createElement("canvas");
    c.width = page.width * scale;
    c.height = page.height * scale;
    const ctx = c.getContext("2d");
    ctx.scale(scale, scale);
    drawRouteMap(ctx, project);
    return c;
}

/* 向量 SVG：錄製繪圖指令，按元素分類群組，每段文字獨立圖層 */
function downloadVectorSVG(project, routeNo) {
    const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
        .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const measureCtx = document.createElement("canvas").getContext("2d");
    const groups = new Map();
    let group = "背景";
    const imgCache = new Map();
    const imageHref = img => {
        if (!imgCache.has(img)) {
            const c = document.createElement("canvas");
            c.width = img.naturalWidth || img.width;
            c.height = img.naturalHeight || img.height;
            c.getContext("2d").drawImage(img, 0, 0);
            imgCache.set(img, c.toDataURL("image/png"));
        }
        return imgCache.get(img);
    };
    const ctx = {
        fillStyle: "#000", strokeStyle: "#000", lineWidth: 1,
        font: "10px sans-serif", textAlign: "left", textBaseline: "alphabetic",
        globalAlpha: 1, _m: [1, 0, 0, 1, 0, 0], _stack: [], _path: [],
        setGroup(name) { group = name; },
        _add(el) {
            if (!groups.has(group)) groups.set(group, []);
            groups.get(group).push(el);
        },
        _pt(x, y) {
            const m = this._m;
            return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
        },
        _transformAttr() {
            const m = this._m;
            return (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 &&
                m[4] === 0 && m[5] === 0) ? ""
                : ` transform="matrix(${m.map(v => +v.toFixed(3)).join(" ")})"`;
        },
        save() {
            this._stack.push({ m: [...this._m], fillStyle: this.fillStyle,
                strokeStyle: this.strokeStyle, lineWidth: this.lineWidth,
                font: this.font, textAlign: this.textAlign,
                textBaseline: this.textBaseline, globalAlpha: this.globalAlpha });
        },
        restore() {
            const s = this._stack.pop();
            if (s) { this._m = s.m; Object.assign(this, s); delete this.m; }
        },
        translate(x, y) {
            const m = this._m;
            this._m = [m[0], m[1], m[2], m[3],
                m[4] + m[0] * x + m[2] * y, m[5] + m[1] * x + m[3] * y];
        },
        scale(x, y) {
            const m = this._m;
            this._m = [m[0] * x, m[1] * x, m[2] * y, m[3] * y, m[4], m[5]];
        },
        measureText(t) { measureCtx.font = this.font; return measureCtx.measureText(t); },
        beginPath() { this._path = []; },
        moveTo(x, y) { const p = this._pt(x, y); this._path.push(`M${p[0].toFixed(1)} ${p[1].toFixed(1)}`); },
        lineTo(x, y) { const p = this._pt(x, y); this._path.push(`L${p[0].toFixed(1)} ${p[1].toFixed(1)}`); },
        arcTo(x1, y1, x2, y2) { this.lineTo(x1, y1); },
        arc(x, y, r, a0, a1) {
            const steps = 24;
            for (let i = 0; i <= steps; i++) {
                const a = a0 + (a1 - a0) * i / steps;
                const px = x + r * Math.cos(a), py = y + r * Math.sin(a);
                if (i === 0 && !this._path.length) this.moveTo(px, py);
                else this.lineTo(px, py);
            }
        },
        closePath() { this._path.push("Z"); },
        clip() { /* 圓角裁剪忽略，圖形本身已按邊界繪製 */ },
        fill() {
            if (this._path.length) this._add(
                `<path d="${this._path.join(" ")}" fill="${esc(this.fillStyle)}"/>`);
        },
        stroke() {
            if (this._path.length) this._add(
                `<path d="${this._path.join(" ")}" fill="none" stroke="${esc(this.strokeStyle)}" stroke-width="${this.lineWidth}"/>`);
        },
        fillRect(x, y, w, h) {
            const p = this._pt(x, y), sx = this._m[0], sy = this._m[3];
            this._add(`<rect x="${p[0].toFixed(1)}" y="${p[1].toFixed(1)}" width="${(w * sx).toFixed(1)}" height="${(h * sy).toFixed(1)}" fill="${esc(this.fillStyle)}"/>`);
        },
        strokeRect(x, y, w, h) {
            const p = this._pt(x, y), sx = this._m[0], sy = this._m[3];
            this._add(`<rect x="${p[0].toFixed(1)}" y="${p[1].toFixed(1)}" width="${(w * sx).toFixed(1)}" height="${(h * sy).toFixed(1)}" fill="none" stroke="${esc(this.strokeStyle)}" stroke-width="${this.lineWidth}"/>`);
        },
        fillText(text, x, y) {
            if (!String(text).trim()) return;
            const m = this.font.match(/(bold\s+)?([\d.]+)px\s+(.+)/);
            const size = m ? m[2] : 12, weight = m && m[1] ? "bold" : "normal";
            const family = m ? m[3] : "sans-serif";
            const anchor = this.textAlign === "center" ? "middle"
                : this.textAlign === "right" ? "end" : "start";
            const baseline = this.textBaseline === "middle"
                ? ` dominant-baseline="middle"`
                : this.textBaseline === "top"
                    ? ` dominant-baseline="hanging"` : "";
            const p = this._pt(x, y);
            const scaled = this._m[0] !== 1 || this._m[3] !== 1;
            const xy = scaled ? [x, y] : p;
            this._add(`<text x="${xy[0].toFixed(1)}" y="${xy[1].toFixed(1)}" font-family="${esc(family)}" font-size="${size}" font-weight="${weight}" fill="${esc(this.fillStyle)}" text-anchor="${anchor}"${baseline}${scaled ? this._transformAttr() : ""}>${esc(text)}</text>`);
        },
        drawImage(img, x, y, w, h) {
            const p = this._pt(x, y);
            this._add(`<image x="${p[0].toFixed(1)}" y="${p[1].toFixed(1)}" width="${(w * this._m[0]).toFixed(1)}" height="${(h * this._m[3]).toFixed(1)}" href="${imageHref(img)}"/>`);
        }
    };
    drawRouteMap(ctx, project);
    const body = [...groups.entries()].map(([name, els]) =>
        `<g id="${esc(name)}">\n${els.join("\n")}\n</g>`).join("\n");
    const page = routeMapPage(project);
    const notice = `<g id="Waypost非官方標示"><rect x="0" y="${page.height}" width="${page.width}" height="${WAYPOST_PRINT_STRIP_H}" fill="#fff"/><text x="${page.width - 12}" y="${page.height + WAYPOST_PRINT_STRIP_H / 2}" font-family="'Noto Sans TC','PingFang TC',sans-serif" font-size="12" fill="#555" text-anchor="end" dominant-baseline="middle">${esc(WAYPOST_PRINT_NOTICE)}</text></g>`;
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${page.width}" height="${page.height + WAYPOST_PRINT_STRIP_H}" viewBox="0 0 ${page.width} ${page.height + WAYPOST_PRINT_STRIP_H}">\n${svgMetadata(`Waypost 非官方路線圖 ${routeNo || ""}`.trim())}${body}\n${notice}\n</svg>`;
    downloadBlob(new Blob([svg], { type: "image/svg+xml" }),
        waypostUnofficialFileName(`route-${routeNo || "route"}.svg`));
}

/* 600 dpi A4 PDF：手機可解的最高實用解像，分條嵌入避免空白 */
function makePDFBlob(project) {
    const scale = 5; /* 4770px 闊，置入 A4 約 600 dpi */
    const canvas = appendPrintNotice(renderScaled(project, scale), scale);
    const tiles = 6;
    const tileH = Math.ceil(canvas.height / tiles);
    const tileBytes = [];
    for (let t = 0; t < tiles; t++) {
        const c = document.createElement("canvas");
        c.width = canvas.width;
        c.height = Math.min(tileH, canvas.height - t * tileH);
        c.getContext("2d").drawImage(canvas, 0, t * tileH,
            canvas.width, c.height, 0, 0, canvas.width, c.height);
        const b64 = c.toDataURL("image/jpeg", 0.92).split(",")[1];
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        tileBytes.push({ bytes, h: c.height });
    }
    const pageW = 595.28, pageH = 841.89, margin = 14;
    const page = routeMapPage(project);
    const totalH = page.height + WAYPOST_PRINT_STRIP_H;
    const s = Math.min((pageW - margin * 2) / page.width,
        (pageH - margin * 2) / totalH);
    const imgW = page.width * s, imgH = totalH * s;
    const imgX = (pageW - imgW) / 2, imgTop = (pageH + imgH) / 2;
    let content = "";
    tileBytes.forEach((tile, t) => {
        const hPt = imgH * tile.h / canvas.height;
        const y = imgTop - imgH * (t * tileH + tile.h) / canvas.height;
        content += `q ${imgW.toFixed(2)} 0 0 ${hPt.toFixed(2)} ` +
            `${imgX.toFixed(2)} ${y.toFixed(2)} cm /Im${t} Do Q\n`;
    });
    const encoder = new TextEncoder();
    const parts = [], offsets = [];
    let length = 0;
    const push = d => { const b = typeof d === "string" ? encoder.encode(d) : d;
        parts.push(b); length += b.length; };
    const object = (num, body) => { offsets[num] = length;
        push(`${num} 0 obj\n`); if (typeof body === "string") push(body); else body();
        push("\nendobj\n"); };
    const xobjects = tileBytes.map((_, t) => `/Im${t} ${4 + t} 0 R`).join(" ");
    const contentObj = 4 + tiles;
    push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    object(1, "<< /Type /Catalog /Pages 2 0 R >>");
    object(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
        `/Resources << /XObject << ${xobjects} >> >> /Contents ${contentObj} 0 R >>`);
    tileBytes.forEach((tile, t) => object(4 + t, () => {
        push(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} ` +
            `/Height ${tile.h} /ColorSpace /DeviceRGB ` +
            `/BitsPerComponent 8 /Filter /DCTDecode /Length ${tile.bytes.length} >>\nstream\n`);
        push(tile.bytes); push("\nendstream");
    }));
    object(contentObj, `<< /Length ${content.length} >>\nstream\n${content}endstream`);
    const infoObj = contentObj + 1;
    object(infoObj, pdfInfoObject(
        `Waypost 非官方路線圖 ${project.routeNo || ""}`.trim()));
    const total = infoObj + 1;
    const xrefPos = length;
    let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let i = 1; i < total; i++)
        xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    push(xref);
    push(`trailer\n<< /Size ${total} /Root 1 0 R /Info ${infoObj} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);
    return new Blob(parts, { type: "application/pdf" });
}
function downloadPDF1200(project, routeNo) {
    downloadBlob(makePDFBlob(project),
        waypostUnofficialFileName(`route-${routeNo || "route"}-A4-600dpi.pdf`));
}

/* 批次匯出：資料庫全部路線 PNG 打包 ZIP（store 無壓縮） */
function crc32(bytes) {
    let table = crc32.table;
    if (!table) {
        table = crc32.table = [];
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            table[n] = c >>> 0;
        }
    }
    let crc = 0xffffffff;
    for (const b of bytes) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}
/* 批次檔名：公司＋路線＋模式＋序號。同號路線的雙向／
   循環／單向版本靠模式區分，完全相同者靠序號區分，
   ZIP 內不重名（不分大小寫，避免解壓時互相覆蓋）。 */
function batchFileName(project, index, suffix, used) {
    const clean = (value, fallback) => {
        const text = String(value || "")
            .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
            .replace(/\s+/g, "-").replace(/^-+|-+$/g, "");
        return text || fallback;
    };
    const preset = clean(project.companyPreset, "").toLowerCase();
    const company = preset && preset !== "blank" ? preset
        : clean(project.company, "blank").toLowerCase();
    const routeNo = clean(project.routeNo, "route");
    const layout = clean(project.layout, "dual").toLowerCase();
    const ncDir = project.mapStyle === "night-crystal"
        ? "-" + (project.layout === "circular" ? "circular" :
            clean(project.nightCrystal &&
                project.nightCrystal.direction, "outbound").toLowerCase())
        : "";
    const seq = String(index + 1).padStart(3, "0");
    let name = `waypost-unofficial-${company}-${routeNo}-${layout}${ncDir}-${seq}${suffix}`;
    let extra = 2;
    while (used.has(name.toLowerCase())) {
        name = `waypost-unofficial-${company}-${routeNo}-${layout}${ncDir}-${seq}-${extra}${suffix}`;
        extra++;
    }
    used.add(name.toLowerCase());
    return name;
}

/* 按每條路線的 companyPreset 載入該公司 Logo（同一公司
   只載入一次）；空白預設或載入失敗回傳 null。 */
const batchLogoCache = new Map();
function loadBatchLogo(project) {
    if (!project || project.logoBlank) return Promise.resolve(null);
    const presets = typeof COMPANY_PRESETS !== "undefined"
        ? COMPANY_PRESETS : null;
    const preset = presets && presets[project.companyPreset];
    if (!preset || !preset.logo) return Promise.resolve(null);
    if (!batchLogoCache.has(project.companyPreset)) {
        batchLogoCache.set(project.companyPreset, new Promise(resolve => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => {
                /* 載入失敗不快取，下次批次匯出可重新載入 */
                batchLogoCache.delete(project.companyPreset);
                resolve(null);
            };
            img.src = preset.logo;
        }));
    }
    return batchLogoCache.get(project.companyPreset);
}

/* 批次匯出共用流程：先預載全部 Logo（期間不改全域狀態），
   之後停用實時到站紅圈，逐條換上該路線公司的 Logo 繪圖；
   完結或中途失敗都在 finally 還原全域 hideSupplement／
   terminusSplit／logoImage／etaOverlay，預覽不受影響。 */
async function renderBatchFiles(projects, suffix, makeBytes) {
    if (projects.some(pr => pr.mapStyle === "night-crystal") &&
        typeof ensureNcTpu === "function")
        await ensureNcTpu();
    const logos = await Promise.all(projects.map(loadBatchLogo));
    const saved = snapshotDrawState();
    const files = [];
    const used = new Set();
    try {
        setEtaOverlay(null); /* 匯出不包括實時到站紅圈 */
        for (let i = 0; i < projects.length; i++) {
            const project = projects[i];
            setLogoImage(logos[i]);
            /* 無 Logo 可用時（空白預設／載入失敗）不要沿用
               其他公司的 Logo，也不要畫九巴後備字樣冒充；
               九巴本身載入失敗才保留九巴後備字樣。 */
            const renderProject = logos[i] || project.logoBlank ||
                project.companyPreset === "kmb"
                ? project : { ...project, logoBlank: true };
            files.push({
                name: batchFileName(project, i,
                    typeof suffix === "function" ? suffix(project) : suffix, used),
                bytes: await makeBytes(renderProject)
            });
        }
    } finally {
        restoreDrawState(saved);
    }
    return files;
}

async function downloadBatchPNG(projects) {
    const files = await renderBatchFiles(projects,
        project => { const p = routeMapPage(project);
            return `-${p.width}x${p.height + WAYPOST_PRINT_STRIP_H}.png`; },
        async project => {
            const page = routeMapPage(project);
            const big = renderScaled(project, 4);
            const base = document.createElement("canvas");
            base.width = page.width; base.height = page.height;
            const ctx = base.getContext("2d");
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(big, 0, 0, page.width, page.height);
            const canvas = appendPrintNotice(base, 1);
            const blob = await new Promise(r =>
                canvas.toBlob(r, "image/png"));
            const marked = await addPngMetadata(blob,
                `Waypost 非官方路線圖 ${project.routeNo || ""}`.trim());
            return new Uint8Array(await marked.arrayBuffer());
        });
    downloadBlob(makeZip(files), "waypost-unofficial-route-maps-png.zip");
}
function makeZip(files) {
    if (!files.some(f => f.name === "README-waypost-unofficial.txt"))
        files = [{ name: "README-waypost-unofficial.txt",
            bytes: new TextEncoder().encode(WAYPOST_README) }, ...files];
    const enc = new TextEncoder();
    const parts = [], central = [];
    let offset = 0;
    const u16 = v => [v & 255, (v >> 8) & 255];
    const u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255];
    /* 最後防線：即使呼叫方傳入重名，ZIP 內亦自動加序號區分 */
    const usedNames = new Set();
    files.forEach(f => {
        let fileName = f.name, extra = 2;
        while (usedNames.has(fileName.toLowerCase())) {
            const dot = f.name.lastIndexOf(".");
            fileName = dot > 0
                ? `${f.name.slice(0, dot)}-${extra}${f.name.slice(dot)}`
                : `${f.name}-${extra}`;
            extra++;
        }
        usedNames.add(fileName.toLowerCase());
        const name = enc.encode(fileName);
        const crc = crc32(f.bytes);
        const local = new Uint8Array([].concat(
            u32(0x04034b50), u16(20), u16(0x800), u16(0), u16(0), u16(0),
            u32(crc), u32(f.bytes.length), u32(f.bytes.length),
            u16(name.length), u16(0)));
        parts.push(local, name, f.bytes);
        central.push(new Uint8Array([].concat(
            u32(0x02014b50), u16(20), u16(20), u16(0x800), u16(0), u16(0),
            u16(0), u32(crc), u32(f.bytes.length), u32(f.bytes.length),
            u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0),
            u32(offset))), name);
        offset += local.length + name.length + f.bytes.length;
    });
    const centralSize = central.reduce((a, c) => a + c.length, 0);
    const end = new Uint8Array([].concat(
        u32(0x06054b50), u16(0), u16(0), u16(files.length),
        u16(files.length), u32(centralSize), u32(offset), u16(0)));
    return new Blob([...parts, ...central, end],
        { type: "application/zip" });
}
async function downloadBatchPDF(projects) {
    const files = await renderBatchFiles(projects, "-A4-600dpi.pdf",
        async project => new Uint8Array(
            await makePDFBlob(project).arrayBuffer()));
    downloadBlob(makeZip(files), "waypost-unofficial-route-maps-pdf.zip");
}
