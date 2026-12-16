/* ======================================================
   database.js — 多路線資料庫（export／import 檔案）
   GitHub Pages 不能儲存資料，資料庫以 JSON 檔案形式
   保存及傳遞；import 後可繼續新增路線再 export 累積。
====================================================== */

const RouteDatabase = (() => {

    const STORAGE_KEY = "kmb-route-map-db-v1";
    const FORMAT = "kmb-route-map-db";
    const VERSION = 1;

    let routes = loadLocal();

    function loadLocal() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return [];
            const data = JSON.parse(raw);
            return Array.isArray(data.routes) ? data.routes : [];
        } catch (err) {
            return [];
        }
    }

    function saveLocal() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                format: FORMAT, version: VERSION, routes
            }));
        } catch (err) { /* 私隱模式等情況忽略 */ }
    }

    function keyOf(project) {
        return `${(project.routeNo || "").toUpperCase()}|${project.layout}`;
    }

    function list() {
        return routes.slice();
    }

    /* 加入或更新一條路線（同路線號＋模式視為同一條） */
    function upsert(project) {
        const copy = cloneProject(project);
        const idx = routes.findIndex(r => keyOf(r) === keyOf(copy));
        if (idx >= 0) routes[idx] = copy;
        else routes.push(copy);
        routes.sort((a, b) =>
            String(a.routeNo).localeCompare(String(b.routeNo), "en", { numeric: true }));
        saveLocal();
        return idx >= 0 ? "updated" : "added";
    }

    function remove(index) {
        routes.splice(index, 1);
        saveLocal();
    }

    /* 匯出時間本地顯示（按讀取者裝置時區），方便分辨資料庫版本 */
    function formatLocalTime(date) {
        try {
            return new Intl.DateTimeFormat("zh-HK", {
                year: "numeric", month: "2-digit", day: "2-digit",
                hour: "2-digit", minute: "2-digit", second: "2-digit",
                hour12: false, timeZoneName: "short"
            }).format(date);
        } catch (err) {
            return date.toLocaleString("zh-HK", { hour12: false });
        }
    }

    function exportFile() {
        const now = new Date();
        const exportedAt = now.toISOString();
        const exportedAtLocal = formatLocalTime(now);
        const payload = {
            format: FORMAT,
            version: VERSION,
            exportedAt,
            exportedAtLocal,
            routeCount: routes.length,
            routes
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)],
            { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "kmb-route-maps.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        return { exportedAt, exportedAtLocal, routeCount: routes.length };
    }

    /* import：合併入現有資料庫（同路線覆寫，其餘保留） */
    function importData(data) {
        if (!data || typeof data !== "object" || Array.isArray(data) ||
            data.format !== FORMAT || !Array.isArray(data.routes) ||
            data.routes.some(route =>
                !route || typeof route !== "object" || Array.isArray(route))) {
            throw new Error("資料格式不正確，請使用由本頁匯出的資料庫 JSON。");
        }
        let added = 0, updated = 0;
        data.routes.forEach(route => {
            const project = Object.assign(defaultProject(), route);
            if (upsert(project) === "added") added++;
            else updated++;
        });
        /* 匯出時間：以 ISO 欄位為準，按本機時區顯示；
           舊 JSON 無此欄位（或時間無效）顯示未有記錄 */
        const exportedDate = data.exportedAt ? new Date(data.exportedAt) : null;
        const hasExportedAt = exportedDate && !isNaN(exportedDate.getTime());
        return {
            added, updated, total: routes.length,
            routeCount: data.routes.length,
            exportedAt: hasExportedAt ? exportedDate.toISOString() : null,
            exportedAtLocal: hasExportedAt ? formatLocalTime(exportedDate) : null,
            exportedAtText: hasExportedAt
                ? formatLocalTime(exportedDate)
                : "未有匯出時間記錄"
        };
    }

    function parseImportText(text) {
        try {
            return JSON.parse(text);
        } catch (err) {
            throw new Error("讀取的內容不是 JSON。請確認網址直接指向 JSON 檔案" +
                "（例如 GitHub raw 連結），而不是一般網頁或附件預覽頁。");
        }
    }

    async function importFile(file) {
        return importData(parseImportText(await file.text()));
    }

    /* 由網址手動讀取一次：不儲存網址、不定時更新 */
    async function importUrl(url) {
        let parsed;
        try {
            parsed = new URL(url);
        } catch (err) {
            throw new Error("網址格式不正確，請貼上完整的 JSON 直接檔案網址。");
        }
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
            throw new Error("只支援 http 或 https 網址，請貼上 JSON 直接檔案網址。");
        }
        let response;
        try {
            response = await fetch(parsed.href, {
                cache: "no-store",
                credentials: "omit",
                redirect: "follow"
            });
        } catch (err) {
            throw new Error("無法讀取該網址。可能是網址不正確，或對方未容許跨站讀取（CORS）。" +
                "請改用 GitHub raw 連結或其他容許跨站讀取的直接檔案連結。");
        }
        if (!response.ok) {
            throw new Error(`無法讀取該網址（HTTP ${response.status}）。` +
                "請確認連結直接指向 JSON 檔案，例如 GitHub raw 連結。");
        }
        let text;
        try {
            text = await response.text();
        } catch (err) {
            throw new Error("讀取檔案內容失敗，請確認連結直接指向 JSON 檔案，" +
                "並容許跨站讀取（CORS）。");
        }
        return importData(parseImportText(text));
    }

    return { list, upsert, remove, exportFile, importFile, importUrl };
})();
