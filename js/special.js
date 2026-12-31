"use strict";
(function () {
    const COMPANY = { KMB: "九巴／龍運", CTB: "城巴", NLB: "嶼巴", GMB: "專線小巴" };
    const root = document.getElementById("specialEvents");
    const status = document.getElementById("specialStatus");
    const search = document.getElementById("specialSearch");
    const company = document.getElementById("specialCompany");
    const type = document.getElementById("specialType");
    let events = [];

    function el(tag, cls, text) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    }
    function routeLabel(route) {
        const dirs = route.directions || [];
        const first = dirs[0] || {};
        const names = dirs.map(d => `${d.orig_tc || ""} → ${d.dest_tc || ""}`);
        return { first, names: [...new Set(names)].join("；") };
    }
    function matches(item) {
        const q = search.value.trim().toUpperCase();
        return (!q || item.route.toUpperCase().includes(q) ||
                item.names.toUpperCase().includes(q)) &&
            (!company.value || item.company === company.value) &&
            (!type.value || item.type === type.value);
    }
    function render() {
        root.replaceChildren();
        let shown = 0;
        for (const event of events) {
            const visible = event.items.filter(matches);
            if (!visible.length) continue;
            shown += visible.length;
            const section = el("section", "card special-event");
            const head = el("div", "special-event-head");
            const titleBox = el("div");
            titleBox.append(el("p", "special-date", event.date),
                el("h2", "", event.title),
                el("p", "special-desc", event.description));
            const archive = el("a", "special-archive", "通告原文存檔");
            archive.href = event.archive;
            head.append(titleBox, archive);
            section.append(head);
            for (const collection of event.collections) {
                const items = visible.filter(x => x.collectionId === collection.id);
                if (!items.length) continue;
                section.append(el("h3", "special-collection-title",
                    `${collection.type}（${items.length} 條）`));
                const grid = el("div", "special-route-grid");
                for (const item of items) {
                    const a = el("a", "special-route");
                    const params = new URLSearchParams({
                        company: item.company, route: item.route,
                        special: item.collectionId
                    });
                    a.href = `routemap.html?${params}`;
                    a.append(el("span", "special-route-no", item.route),
                        el("span", "special-route-meta",
                            `${COMPANY[item.company] || item.company}・${item.type}`),
                        el("span", "special-route-name", item.names));
                    if (item.notice)
                        a.append(el("span", "special-route-notice",
                            item.notice));
                    grid.append(a);
                }
                section.append(grid);
            }
            root.append(section);
        }
        status.textContent = shown
            ? `顯示 ${shown} 條保存路線；點按路線會進入路線圖並自動載入保存版本。`
            : "沒有符合條件的保存路線。";
    }
    async function load() {
        try {
            const index = await fetch("assets/special-days.json?v=485")
                .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
            events = await Promise.all((index.events || []).map(async event => {
                const collections = await Promise.all(event.collections.map(async c => {
                    const data = await fetch(`${c.file}?v=485`)
                        .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
                    return { ...c, data };
                }));
                const items = collections.flatMap(c =>
                    (c.data.routes || []).map(route => ({
                        company: route.company, route: String(route.route),
                        type: c.type, collectionId: c.id,
                        names: routeLabel(route).names,
                        notice: [...new Set((route.directions || [])
                            .map(d => d.notice).filter(Boolean)
                            .map(n => `${n.service}` +
                                (n.fare != null
                                    ? `・全程 $${Number(n.fare).toFixed(1)}`
                                    : "")))].join("；")
                    })));
                return { ...event, collections, items };
            }));
            render();
        } catch (e) {
            status.textContent = "未能載入特別日子紀錄，請稍後重新整理。";
            status.classList.add("status-error");
        }
    }
    [search, company, type].forEach(node =>
        node.addEventListener("input", render));
    load();
})();
