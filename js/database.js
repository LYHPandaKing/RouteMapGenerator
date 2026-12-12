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

    function exportFile() {
        const payload = {
            format: FORMAT,
            version: VERSION,
            exportedAt: new Date().toISOString(),
            routes
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)],
            { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "kmb-route-maps.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }

    /* import：合併入現有資料庫（同路線覆寫，其餘保留） */
    async function importFile(file) {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data || data.format !== FORMAT || !Array.isArray(data.routes)) {
            throw new Error("檔案格式不正確，請選擇由本頁 export 的資料庫檔案。");
        }
        let added = 0, updated = 0;
        data.routes.forEach(route => {
            const project = Object.assign(defaultProject(), route);
            if (upsert(project) === "added") added++;
            else updated++;
        });
        return { added, updated, total: routes.length };
    }

    return { list, upsert, remove, exportFile, importFile };
})();
