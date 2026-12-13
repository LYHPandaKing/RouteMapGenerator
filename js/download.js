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

function downloadPNG(canvas, routeNo) {
    canvas.toBlob(blob => {
        if (blob) downloadBlob(blob, `kmb-${routeNo || "route"}-954x1320.png`);
    }, "image/png");
}

/* 手寫最小 PDF：A4 直向，嵌入 JPEG 圖像 */
function downloadPDF(canvas, routeNo) {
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
    const scale = Math.min(availW / PAGE.width, availH / PAGE.height);
    const imgW = PAGE.width * scale;
    const imgH = PAGE.height * scale;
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
        push(`<< /Type /XObject /Subtype /Image /Width ${PAGE.width} /Height ${PAGE.height} ` +
            `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ` +
            `/Length ${jpegBytes.length} >>\nstream\n`);
        push(jpegBytes);
        push("\nendstream");
    });
    object(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);

    const xrefPos = length;
    let xref = "xref\n0 6\n0000000000 65535 f \n";
    for (let i = 1; i <= 5; i++) {
        xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    }
    push(xref);
    push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

    const blob = new Blob(parts, { type: "application/pdf" });
    downloadBlob(blob, `kmb-${routeNo || "route"}-A4.pdf`);
}

/* 高解像：以倍率重繪後匯出 */
function renderScaled(project, scale) {
    const c = document.createElement("canvas");
    c.width = PAGE.width * scale;
    c.height = PAGE.height * scale;
    const ctx = c.getContext("2d");
    ctx.scale(scale, scale);
    drawRouteMap(ctx, project);
    return c;
}

/* 分圖層 SVG：左圖／右欄各自一個圖層（4 倍解像嵌入） */
function downloadLayeredSVG(project, routeNo) {
    const scale = 4;
    const full = renderScaled(project, scale);
    const layer = (x, w) => {
        const c = document.createElement("canvas");
        c.width = w * scale; c.height = PAGE.height * scale;
        c.getContext("2d").drawImage(full, x * scale, 0, w * scale,
            PAGE.height * scale, 0, 0, w * scale, PAGE.height * scale);
        return c.toDataURL("image/png");
    };
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${PAGE.width}" height="${PAGE.height}" viewBox="0 0 ${PAGE.width} ${PAGE.height}">
<g id="background"><rect width="${PAGE.width}" height="${PAGE.height}" fill="#ffffff"/></g>
<g id="route-diagram"><image x="0" y="0" width="548" height="${PAGE.height}" xlink:href="${layer(0, 548)}"/></g>
<g id="right-column"><image x="548" y="0" width="${PAGE.width - 548}" height="${PAGE.height}" xlink:href="${layer(548, PAGE.width - 548)}"/></g>
</svg>`;
    downloadBlob(new Blob([svg], { type: "image/svg+xml" }),
        `kmb-${routeNo || "route"}-layered.svg`);
}

/* 600 dpi A4 PDF：手機可解的最高實用解像，分條嵌入避免空白 */
function downloadPDF1200(project, routeNo) {
    const scale = 5; /* 4770px 闊，置入 A4 約 600 dpi */
    const canvas = renderScaled(project, scale);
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
    const s = Math.min((pageW - margin * 2) / PAGE.width,
        (pageH - margin * 2) / PAGE.height);
    const imgW = PAGE.width * s, imgH = PAGE.height * s;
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
    const total = contentObj + 1;
    const xrefPos = length;
    let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let i = 1; i < total; i++)
        xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    push(xref);
    push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);
    downloadBlob(new Blob(parts, { type: "application/pdf" }),
        `kmb-${routeNo || "route"}-A4-600dpi.pdf`);
}
