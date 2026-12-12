/* ======================================================
   download.js — PNG（954×1320 同官方舊圖尺寸）及
   A4 PDF（四邊留安全邊距置中，可直接列印）
====================================================== */

function downloadBlob(blob, filename) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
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
    /* 四邊留 12mm 安全邊距，滿版列印都唔會俾影印機裁走內容 */
    const margin = 34; /* 12mm ≈ 34pt */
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
