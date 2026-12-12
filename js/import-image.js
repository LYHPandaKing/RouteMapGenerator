/* ======================================================
   import-image.js — 匯入路線圖截圖，OCR 分析重構 JSON
   用 Tesseract.js（瀏覽器內執行，圖片唔上傳任何伺服器）
   按官方舊圖版面分區：左圖站名（紅字＝街道）、右上號碼、
   上下總站、右欄時間表／收費表。結果係草稿，要人手核對。
====================================================== */

const ImageImport = (() => {

    let tesseractLoading = null;
    function loadTesseract() {
        if (window.Tesseract) return Promise.resolve();
        if (!tesseractLoading) {
            tesseractLoading = new Promise((resolve, reject) => {
                const s = document.createElement("script");
                s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
                s.onload = resolve;
                s.onerror = () => reject(new Error("OCR 元件載入失敗，請檢查網絡。"));
                document.head.appendChild(s);
            });
        }
        return tesseractLoading;
    }

    const isTc = t => /[\u4e00-\u9fff]/.test(t);
    function splitTcEn(text) {
        const tc = (text.match(/[\u4e00-\u9fff（）()·・\-—]+/g) || []).join("");
        const en = text.replace(/[\u4e00-\u9fff]/g, " ")
            .replace(/\s+/g, " ").trim();
        return { tc, en };
    }

    async function analyze(file, onProgress) {
        await loadTesseract();
        const bitmap = await createImageBitmap(file);
        const W = bitmap.width, H = bitmap.height;
        /* 顏色取樣用畫布（判斷紅字街道） */
        const canvas = document.createElement("canvas");
        canvas.width = W; canvas.height = H;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(bitmap, 0, 0);
        const pixels = ctx.getImageData(0, 0, W, H).data;
        const redRatio = bbox => {
            let red = 0, dark = 0;
            const step = Math.max(1, Math.floor((bbox.x1 - bbox.x0) / 60));
            for (let y = bbox.y0; y < bbox.y1; y += 2) {
                for (let x = bbox.x0; x < bbox.x1; x += step) {
                    const i = (y * W + x) * 4;
                    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
                    if (r > 140 && g < 100 && b < 100) red++;
                    else if (r < 110 && g < 110 && b < 110) dark++;
                }
            }
            return red + dark ? red / (red + dark) : 0;
        };

        const worker = await Tesseract.createWorker(["chi_tra", "eng"], 1, {
            logger: m => {
                if (onProgress && m.status === "recognizing text")
                    onProgress(Math.round(m.progress * 100));
            }
        });
        /* 分區裁切放大逐區 OCR：全圖一次過細字認唔到 */
        const sx = 954 / W, sy = 1320 / H;
        const regions = [
            { x0: 0, y0: 0, x1: 285, y1: 1320 },
            { x0: 278, y0: 0, x1: 580, y1: 1320 },
            { x0: 730, y0: 0, x1: 954, y1: 140, sign: true },
            { x0: 555, y0: 140, x1: 954, y1: 1320 }
        ];
        const lines = [];
        try {
            await worker.setParameters({ tessedit_pageseg_mode: "6" });
            for (const [ri, rg] of regions.entries()) {
                const cx0 = rg.x0 / sx, cy0 = rg.y0 / sy;
                const cw = (rg.x1 - rg.x0) / sx, ch = (rg.y1 - rg.y0) / sy;
                const scale = Math.min(3, 2200 / cw);
                const rc = document.createElement("canvas");
                rc.width = cw * scale; rc.height = ch * scale;
                const rctx = rc.getContext("2d");
                rctx.fillStyle = "#fff";
                rctx.fillRect(0, 0, rc.width, rc.height);
                rctx.drawImage(bitmap, cx0, cy0, cw, ch, 0, 0, rc.width, rc.height);
                /* 二值化：彩色底色變白，黑字同紅字變黑 */
                const img = rctx.getImageData(0, 0, rc.width, rc.height);
                const px = img.data;
                for (let i = 0; i < px.length; i += 4) {
                    const r = px[i], g = px[i + 1], b = px[i + 2];
                    /* 號碼牌白字黑底：反相先認到 */
                    const ink = rg.sign
                        ? (r * 0.3 + g * 0.59 + b * 0.11) > 150
                        : (r > 130 && g < 115 && b < 115) ||
                          (r * 0.3 + g * 0.59 + b * 0.11) < 135;
                    px[i] = px[i + 1] = px[i + 2] = ink ? 0 : 255;
                }
                rctx.putImageData(img, 0, 0);
                await worker.setParameters(rg.sign
                    ? { tessedit_pageseg_mode: "8",
                        tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789" }
                    : { tessedit_pageseg_mode: "6", tessedit_char_whitelist: "" });
                const { data } = await worker.recognize(rc);
                /* 用 words 按 y 分行，避免整欄黏埋一齊 */
                const words = (data.words || []).filter(w =>
                    w.text && w.text.trim() && w.confidence > 30);
                const grouped = [];
                words.sort((a, b) => a.bbox.y0 - b.bbox.y0).forEach(w => {
                    const g = grouped.find(g =>
                        Math.abs((g.bbox.y0 + g.bbox.y1) / 2 -
                            (w.bbox.y0 + w.bbox.y1) / 2) <
                        Math.max(8, (w.bbox.y1 - w.bbox.y0) * 0.6));
                    if (g) {
                        g.words.push(w);
                        g.bbox.x0 = Math.min(g.bbox.x0, w.bbox.x0);
                        g.bbox.x1 = Math.max(g.bbox.x1, w.bbox.x1);
                        g.bbox.y0 = Math.min(g.bbox.y0, w.bbox.y0);
                        g.bbox.y1 = Math.max(g.bbox.y1, w.bbox.y1);
                    } else grouped.push({ words: [w], bbox: { ...w.bbox } });
                });
                grouped.map(g => ({
                    text: g.words.sort((a, b) => a.bbox.x0 - b.bbox.x0)
                        .map(w => w.text).join(" "),
                    bbox: g.bbox,
                    confidence: Math.min(...g.words.map(w => w.confidence))
                })).forEach(l => {
                    const text = (l.text || "").trim();
                    if (!text || l.confidence <= 30) return;
                    const raw = {
                        x0: cx0 + l.bbox.x0 / scale, x1: cx0 + l.bbox.x1 / scale,
                        y0: cy0 + l.bbox.y0 / scale, y1: cy0 + l.bbox.y1 / scale
                    };
                    lines.push({
                        text,
                        x0: raw.x0 * sx, x1: raw.x1 * sx,
                        y0: raw.y0 * sy, y1: raw.y1 * sy,
                        raw, conf: l.confidence
                    });
                });
                if (onProgress) onProgress(Math.round((ri + 1) / regions.length * 100));
            }
        } finally {
            await worker.terminate();
        }

        const result = { outbound: [], inbound: [] };

        /* 右上角路線號碼：最大字體嘅英數字 */
        const signLines = lines.filter(l => l.x0 > 700 && l.y0 < 150)
            .sort((a, b) => (b.y1 - b.y0) - (a.y1 - a.y0));
        for (const l of signLines) {
            const m = l.text.replace(/\s/g, "").match(/[A-Za-z]?\d{1,3}[A-Za-z]?/);
            if (m) { result.routeNo = m[0].toUpperCase(); break; }
        }

        /* 上下總站 */
        const topBand = lines.filter(l => l.x1 < 580 && l.y0 < 62);
        const botBand = lines.filter(l => l.x1 < 580 && l.y0 > 1245);
        const bandTerminus = band => {
            const tc = band.filter(l => isTc(l.text))
                .map(l => splitTcEn(l.text).tc).join("");
            const en = band.filter(l => !isTc(l.text) || /[A-Za-z]{3}/.test(l.text))
                .map(l => splitTcEn(l.text).en).join(" ").trim();
            return { tc, en };
        };
        if (topBand.length) result.terminusTop = bandTerminus(topBand);
        if (botBand.length) result.terminusBottom = bandTerminus(botBand);

        /* 左圖條目：中線分左右欄，紅字＝街道 */
        const entryLines = lines.filter(l =>
            l.x1 < 575 && l.y0 >= 62 && l.y0 <= 1245 &&
            !/紅字表示|黑字表示|Roads observed|bus stops/i.test(l.text));
        const toEntries = colLines => {
            /* 按 y 分組：中英兩行屬同一條目 */
            const groups = [];
            colLines.sort((a, b) => a.y0 - b.y0).forEach(l => {
                const g = groups[groups.length - 1];
                if (g && l.y0 - g.y1 < 14) {
                    g.lines.push(l);
                    g.y1 = Math.max(g.y1, l.y1);
                } else groups.push({ lines: [l], y0: l.y0, y1: l.y1 });
            });
            return groups.map(g => {
                const text = g.lines.map(l => l.text).join(" ");
                const { tc, en } = splitTcEn(text);
                const red = g.lines.some(l => redRatio(l.raw) > 0.45);
                let type = "stop";
                if (red) type = /隧道|Tunnel/i.test(text) ? "tunnel"
                    : /公路|幹線|走廊|Highway|Expressway|Corridor/i.test(text)
                        ? "highway" : "road";
                else if (/轉車站|轉乘站|BBI/i.test(text)) type = "bbi";
                else if (/醫院|Hospital/i.test(text)) type = "hospital";
                else if (/酒店|Hotel/i.test(text)) type = "hotel";
                return { type, tc: tc || text, en };
            }).filter(e => e.tc || e.en);
        };
        result.outbound = toEntries(entryLines.filter(l => (l.x0 + l.x1) / 2 >= 278));
        result.inbound = toEntries(entryLines.filter(l => (l.x0 + l.x1) / 2 < 278))
            .reverse(); /* 左欄由下至上係行車次序 */

        /* 右欄時間表／收費表原文 */
        const right = lines.filter(l => l.x0 >= 555)
            .sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
        const tt = right.filter(l => l.y0 >= 140 && l.y0 < 820 &&
            /\d{1,2}[:.]\d{2}|星期|Mondays|Saturdays|Sundays/i.test(l.text));
        if (tt.length) {
            result.timetableText = tt.map(l => {
                if (/星期|Mondays|Saturdays|Sundays/i.test(l.text) &&
                    !/\d{1,2}[:.]\d{2}/.test(l.text))
                    return `[${l.text}]`;
                return l.text.replace(/\s{2,}/g, " | ");
            }).join("\n");
        }
        const fares = right.filter(l => l.y0 >= 820 && /\$\s*\d/.test(l.text));
        if (fares.length) {
            result.fareText = fares.map(l => {
                const m = l.text.match(/\$\s*([\d.]+)/);
                const desc = l.text.replace(/\$\s*[\d.]+/, "").trim();
                const { tc, en } = splitTcEn(desc);
                return `${tc} | ${en} | $${m[1]}`;
            }).join("\n");
        }
        return result;
    }

    return { analyze };
})();
