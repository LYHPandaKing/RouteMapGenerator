/* ======================================================
   eta.js — 實時到站數據（各公司開放數據）
   回傳 { outbound: [[分鐘,...],...], inbound: [...] }
   陣列按站序（只計車站類條目），每站最多 3 班
====================================================== */

const EtaApi = (() => {
    const mins = iso => {
        const t = new Date(iso).getTime();
        return isNaN(t) ? null : Math.max(0, (t - Date.now()) / 60000);
    };
    const stopEntries = entries => (entries || []).filter(e =>
        ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"].includes(e.type));
    const blank = entries => stopEntries(entries).map(() => []);

    async function kmb(project, outVariant, inVariant) {
        const result = { outbound: blank(project.outbound),
                         inbound: blank(project.inbound) };
        const service = (outVariant && outVariant.service_type) || "1";
        const data = (await (await fetch(
            `https://data.etabus.gov.hk/v1/transport/kmb/route-eta/` +
            `${encodeURIComponent(project.routeNo)}/${service}`)).json()).data || [];
        data.forEach(d => {
            const arr = d.dir === "O" ? result.outbound : result.inbound;
            const idx = Number(d.seq) - 1;
            const m = mins(d.eta);
            if (m == null || idx < 0) return;
            while (arr.length <= idx) arr.push([]); /* 循環線全程站序 */
            arr[idx].push(m);
        });
        return result;
    }

    async function perStop(project, urlFor, parse) {
        const result = { outbound: blank(project.outbound),
                         inbound: blank(project.inbound) };
        const jobs = [];
        [["outbound", project.outbound], ["inbound", project.inbound]]
            .forEach(([dir, entries]) => {
                stopEntries(entries).forEach((entry, i) => {
                    const url = urlFor(entry, dir, i);
                    if (!url) return;
                    jobs.push(fetch(url).then(r => r.json())
                        .then(json => { result[dir][i] = parse(json, dir); })
                        .catch(() => {}));
                });
            });
        await Promise.all(jobs);
        return result;
    }

    async function fetchEtas(project, outVariant, inVariant) {
        const company = project.company || "KMB";
        if (company === "CTB") {
            return perStop(project,
                entry => entry.stopId &&
                    `https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/` +
                    `${entry.stopId}/${encodeURIComponent(project.routeNo)}`,
                (json, dir) => (json.data || [])
                    .filter(d => d.dir === (dir === "outbound" ? "O" : "I"))
                    .map(d => mins(d.eta)).filter(m => m != null));
        }
        if (company === "NLB") {
            return perStop(project,
                (entry, dir) => {
                    const v = dir === "outbound" ? outVariant : inVariant;
                    return entry.stopId && v &&
                        `https://rt.data.gov.hk/v2/transport/nlb/stop.php` +
                        `?action=estimatedArrivals&routeId=${v.service_type}` +
                        `&stopId=${entry.stopId}&language=zh`;
                },
                json => (json.estimatedArrivals || [])
                    .map(d => mins(d.estimatedArrivalTime))
                    .filter(m => m != null));
        }
        if (company === "GMB") {
            return perStop(project,
                (entry, dir, i) => {
                    const v = dir === "outbound" ? outVariant : inVariant;
                    if (!v) return null;
                    const [routeId, seq] = String(v.service_type).split("-");
                    return `https://data.etagmb.gov.hk/eta/route-stop/` +
                        `${routeId}/${seq}/${i + 1}`;
                },
                json => ((json.data && json.data.eta) || [])
                    .map(d => d.diff).filter(m => m != null));
        }
        if (company === "MTR") {
            const result = { outbound: blank(project.outbound),
                             inbound: blank(project.inbound) };
            const resp = await fetch(
                "https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ language: "zh",
                        routeName: project.routeNo })
                });
            const data = await resp.json();
            const byStop = {};
            (data.busStop || []).forEach(s => {
                byStop[s.busStopId] = (s.bus || [])
                    .map(b => Number(b.arrivalTimeInSecond) / 60)
                    .filter(m => isFinite(m) && m < 600);
            });
            [["outbound", project.outbound], ["inbound", project.inbound]]
                .forEach(([dir, entries]) => {
                    stopEntries(entries).forEach((entry, i) => {
                        if (entry.stopId && byStop[entry.stopId])
                            result[dir][i] = byStop[entry.stopId];
                    });
                });
            return result;
        }
        return kmb(project, outVariant, inVariant);
    }

    /* 全線推算巴士位置：每站首班到站時間沿站序形成鋸齒段，
       每段對應一輛車（該車係其前方一段站嘅首班）；
       段首到站時間除以該段每站平均行車時間（中位數），
       向後外推得巴士所在嘅小數站序位置。
       位置 < 0 表示未開出（總站排班），eta 為開出倒數。 */
    function busPositions(etas) {
        const first = (etas || []).map(a =>
            a && a.length ? Math.min(...a) : null);
        const segs = [];
        let cur = null;
        first.forEach((e, i) => {
            if (e == null) { cur = null; return; }
            if (!cur || (first[i - 1] != null && e < first[i - 1] - 1)) {
                cur = { start: i, pts: [[i, e]] };
                segs.push(cur);
            } else cur.pts.push([i, e]);
        });
        const buses = segs
            .filter(sg => sg.pts.length >= 2 || sg.pts[0][1] < 1)
            .map(sg => {
                const diffs = [];
                for (let k = 1; k < sg.pts.length; k++) {
                    const d = (sg.pts[k][1] - sg.pts[k - 1][1]) /
                        (sg.pts[k][0] - sg.pts[k - 1][0]);
                    if (d > 0.1 && d < 6) diffs.push(d);
                }
                diffs.sort((a, b) => a - b);
                /* 用段首第一個站距時間做本地斜率：長距離段
                   （如大欖隧道轉車站至美孚）唔會被中位數拉低，
                   巴士位置先貼近實際；無第一段先用中位數 */
                const firstDiff = sg.pts.length > 1
                    ? (sg.pts[1][1] - sg.pts[0][1]) /
                        (sg.pts[1][0] - sg.pts[0][0]) : null;
                const slope = firstDiff != null && firstDiff > 0.1
                    ? Math.max(0.5, Math.min(15, firstDiff))
                    : diffs.length
                        ? Math.max(0.5, Math.min(4,
                            diffs[Math.floor(diffs.length / 2)])) : 1.5;
                return { pos: sg.start - sg.pts[0][1] / slope,
                         eta: sg.pts[0][1], nextStop: sg.start };
            })
            .filter((b, i, arr) => i === 0 || b.pos - arr[i - 1].pos > 0.4);
        return buses;
    }

    return { fetchEtas, stopEntries, busPositions };
})();
