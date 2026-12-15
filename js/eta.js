/* ======================================================
   eta.js — 實時到站數據（各公司開放數據）
   回傳 { outbound: [[分鐘,...],...], inbound: [...] }
   陣列按站序（只計車站類條目），每站最多 3 班
====================================================== */

const EtaApi = (() => {
    /* 無預定班次 eta 為 null，唔等於 0 分鐘（車就到／已離開）；
       new Date(null) 會變 epoch，必須先擋 */
    const mins = iso => {
        if (!iso) return null;
        const t = new Date(iso).getTime();
        return isNaN(t) ? null : (t - Date.now()) / 60000;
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

    /* 全線推算巴士位置：套用動態顯示屏搵前／後車嘅分段定位法。
       各站第一班 ETA 沿站序形成鋸齒分段，ETA 突然回落（>1 分鐘）
       即另一班車嘅分段開始，分段起點就係嗰班車嘅真實下一站；
       由分段起點向下游鏈式配對同一班車（取 >= 上站 -1 嘅最細 ETA），
       用鏈式配對嘅相鄰站時間差估算逐段行車時間（長段用返實際時間）。
       巴士位置喺分段起點同上一站之間，按到站分鐘佔該段行車時間
       比例推算，唔再由段首向後外推多站（分段起點本身已係下一站，
       外推會將車放得太後／同前車重疊）。
       分段起點 0 即未從總站開出，位置為負、eta 為開出倒數。
       eta null 係無預定班次，唔當 0、唔造假車；null 之後分段
       如同前一分段鏈式配對吻合，係同一班車延續，唔重複計。 */
    function busPositions(etas) {
        const lists = (etas || []).map(a =>
            (a || []).filter(m => m != null && isFinite(m))
                .slice().sort((x, y) => x - y));
        const first = lists.map(a => a.length ? a[0] : null);
        /* 鋸齒分段起點（與 display.html segStartsOf 相同） */
        const starts = [];
        let lastVal = null;
        first.forEach((cur, j) => {
            /* null 跳站唔重置：下一站唔自動當新分段（假車） */
            if (cur == null) return;
            if (lastVal == null || cur < lastVal - 1) starts.push(j);
            lastVal = cur;
        });
        /* 鏈式配對同一班車（與 display.html busEtasChain 相同） */
        const chainOf = from => {
            const out = new Array(lists.length).fill(null);
            let prevMin = null;
            for (let i = from; i < lists.length; i++) {
                let pick = null;
                if (i === from) pick = first[from];
                else if (prevMin == null)
                    pick = lists[i].length ? lists[i][0] : null;
                else pick = lists[i].find(m => m >= prevMin - 1) ?? null;
                out[i] = pick;
                if (pick != null) prevMin = pick;
            }
            return out;
        };
        const chains = starts.map(chainOf);
        /* 逐段行車時間：各班鏈式配對相鄰站差嘅中位數 */
        const gapDiffs = lists.map(() => []);
        chains.forEach(ch => {
            for (let i = 0; i + 1 < ch.length; i++) {
                if (ch[i] == null || ch[i + 1] == null) continue;
                const d = ch[i + 1] - ch[i];
                if (d > 0.1 && d < 30) gapDiffs[i].push(d);
            }
        });
        const median = arr => {
            if (!arr.length) return null;
            const a = arr.slice().sort((x, y) => x - y);
            return a[Math.floor(a.length / 2)];
        };
        const fallback = median(gapDiffs.flat()) || 1.5;
        const travel = gapDiffs.map(d => median(d) || fallback);
        const buses = [];
        starts.forEach((s, si) => {
            const eta = first[s];
            /* null 間隔後嘅分段：前一班鏈式配對到本站嘅時間
               同本站首班吻合（相差 <=1 分鐘）即同一班車，唔重複 */
            if (si > 0 && s > 0 && first[s - 1] == null) {
                const pred = chains[si - 1][s];
                if (pred != null && Math.abs(pred - eta) <= 1) return;
            }
            let pos;
            if (s === 0) {
                /* 未開出：負位置，eta 為開出倒數（空心圈顯示） */
                pos = eta <= 0 ? 0 : -eta / (travel[0] || 1.5);
            } else if (eta <= 0) {
                pos = s; /* 就到／已到下一站 */
            } else {
                /* 喺上一站同分段起點之間；上一站無數據（null）
                   先容許按行車時間逐站向後推，唔跨有數據嘅站 */
                let remain = eta, p = s;
                while (remain > 0 && p > 0) {
                    const t = travel[p - 1] || fallback;
                    if (remain <= t) { p -= remain / t; remain = 0; }
                    else if (first[p - 1] == null) { remain -= t; p -= 1; }
                    else { p -= 1; remain = 0; } /* 停喺上一站（停站／等候） */
                }
                pos = p;
            }
            buses.push({ pos, eta, nextStop: s });
        });
        /* 去除位置太接近嘅重複推算（數據噪聲分段） */
        return buses.filter((b, i, arr) =>
            i === 0 || b.pos - arr[i - 1].pos > 0.4);
    }

    return { fetchEtas, stopEntries, busPositions };
})();
