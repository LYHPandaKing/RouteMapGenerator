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
                         inbound: blank(project.inbound),
                         unknown: { outbound: blank(project.outbound).map(() => false),
                                    inbound: blank(project.inbound).map(() => false) } };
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
                         inbound: blank(project.inbound),
                         unknown: { outbound: blank(project.outbound).map(() => false),
                                    inbound: blank(project.inbound).map(() => false) } };
        const jobs = [];
        [["outbound", project.outbound], ["inbound", project.inbound]]
            .forEach(([dir, entries]) => {
                stopEntries(entries).forEach((entry, i) => {
                    const url = urlFor(entry, dir, i);
                    if (!url) { result.unknown[dir][i] = true; return; }
                    jobs.push(fetch(url).then(r => {
                            if (!r.ok) throw new Error(r.status);
                            return r.json();
                        })
                        .then(json => { result[dir][i] = parse(json, dir); })
                        .catch(() => { result.unknown[dir][i] = true; }));
                });
            });
        await Promise.all(jobs);
        return result;
    }

    /* ===== 聯營路線（九巴／龍運＋城巴）=====
       兩間公司 API 各自只回自己班次（實測 101：九巴 co 全 KMB、
       城巴 co 全 CTB），要同時攞兩邊按站合併。
       偵測：同一號碼兩邊都有路線，而且兩端總站互相吻合，
       避免同號不同線誤合併（九巴 1 竹園邨／尖沙咀碼頭 vs
       城巴 1 中環／跑馬地，總站唔吻合即唔係聯營）。
       注意兩邊方向定義可以相反（101 城巴 outbound 堅尼地城開，
       等於九巴 inbound），按總站對應方向，唔假設 O 對 O。 */
    const normName = t => String(t || "").toUpperCase()
        .replace(/[\s\(\)（）,，、・·\-－—\/]/g, "")
        .replace(/(巴士總站|總站|BUS TERMINUS|TERMINUS)$/, "");
    const nameMatch = (a, b) => {
        const x = normName(a), y = normName(b);
        if (!x || !y) return false;
        return x === y || (Math.min(x.length, y.length) >= 2 &&
            (x.includes(y) || y.includes(x)));
    };
    const jointCache = new Map(); /* routeNo -> Promise<info|null> */
    async function jointInfo(routeNo) {
        if (jointCache.has(routeNo)) return jointCache.get(routeNo);
        const job = (async () => {
            const get = async url => {
                const r = await fetch(url);
                if (!r.ok) return null;
                return (await r.json()).data || null;
            };
            const [kmbRoute, ctbRoute] = await Promise.all([
                get(`https://data.etabus.gov.hk/v1/transport/kmb/route/` +
                    `${encodeURIComponent(routeNo)}/outbound/1`),
                get(`https://rt.data.gov.hk/v2/transport/citybus/route/CTB/` +
                    `${encodeURIComponent(routeNo)}`)
            ]);
            if (!kmbRoute || !ctbRoute) return null;
            const sameEnds =
                (nameMatch(kmbRoute.orig_tc, ctbRoute.orig_tc) &&
                 nameMatch(kmbRoute.dest_tc, ctbRoute.dest_tc)) ||
                (nameMatch(kmbRoute.orig_tc, ctbRoute.dest_tc) &&
                 nameMatch(kmbRoute.dest_tc, ctbRoute.orig_tc));
            if (!sameEnds) return null;
            return { kmbRoute, ctbRoute };
        })();
        jointCache.set(routeNo, job);
        try { return await job; }
        catch (e) { jointCache.delete(routeNo); return null; }
    }
    /* 另一間公司邊個方向對應項目 outbound：按總站名對 */
    function otherDirForOutbound(project, otherOrigTc, otherDestTc) {
        const top = (project.terminusTop || {}).tc ||
            (stopEntries(project.outbound)[0] || {}).tc || "";
        const bottom = (project.terminusBottom || {}).tc ||
            (stopEntries(project.outbound).slice(-1)[0] || {}).tc || "";
        if (nameMatch(otherOrigTc, top) || nameMatch(otherDestTc, bottom))
            return "outbound";
        if (nameMatch(otherOrigTc, bottom) || nameMatch(otherDestTc, top))
            return "inbound";
        return "outbound";
    }
    const otherStopCache = new Map(); /* url -> Promise<stop> */
    function cachedJson(url) {
        if (!otherStopCache.has(url))
            otherStopCache.set(url, fetch(url).then(r => {
                if (!r.ok) throw new Error(r.status);
                return r.json();
            }).catch(e => { otherStopCache.delete(url); throw e; }));
        return otherStopCache.get(url);
    }
    /* 另一間公司站序（連站名座標），快取唔使每 poll 重攞 */
    async function otherStops(company, routeNo, dir) {
        if (company === "CTB") {
            const list = (await cachedJson(
                `https://rt.data.gov.hk/v2/transport/citybus/route-stop/CTB/` +
                `${encodeURIComponent(routeNo)}/${dir}`)).data || [];
            return Promise.all(list.slice()
                .sort((a, b) => Number(a.seq) - Number(b.seq))
                .map(async x => {
                    const d = (await cachedJson(
                        `https://rt.data.gov.hk/v2/transport/citybus/stop/${x.stop}`)).data || {};
                    return { seq: Number(x.seq), stopId: x.stop,
                             tc: d.name_tc || "", en: d.name_en || "",
                             lat: Number(d.lat), long: Number(d.long) };
                }));
        }
        const list = (await cachedJson(
            `https://data.etabus.gov.hk/v1/transport/kmb/route-stop/` +
            `${encodeURIComponent(routeNo)}/${dir}/1`)).data || [];
        return Promise.all(list.slice()
            .sort((a, b) => Number(a.seq) - Number(b.seq))
            .map(async x => {
                const d = (await cachedJson(
                    `https://data.etabus.gov.hk/v1/transport/kmb/stop/${x.stop}`)).data || {};
                return { seq: Number(x.seq), stopId: x.stop,
                         tc: d.name_tc || "", en: d.name_en || "",
                         lat: Number(d.lat), long: Number(d.long) };
            }));
    }
    const distM = (a, b) => {
        if (!isFinite(a.lat) || !isFinite(a.long) ||
            !isFinite(b.lat) || !isFinite(b.long)) return Infinity;
        const rad = Math.PI / 180, R = 6371000;
        const dLat = (b.lat - a.lat) * rad, dLong = (b.long - a.long) * rad;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) *
            Math.cos(b.lat * rad) * Math.sin(dLong / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(h));
    };
    const baseTc = t => String(t || "").split(/[,，]/)[0];
    function stopScore(other, entry) {
        let score = 0;
        const ot = normName(baseTc(other.tc)), et = normName(baseTc(entry.tc));
        if (ot && et && ot === et) score += 100;
        else if (ot && et && Math.min(ot.length, et.length) >= 2 &&
                 (ot.includes(et) || et.includes(ot))) score += 70;
        const oe = normName(String(other.en || "").split(",")[0]);
        const ee = normName(String(entry.en || "").split(",")[0]);
        if (oe && ee && oe === ee) score += 50;
        else if (oe && ee && Math.min(oe.length, ee.length) >= 4 &&
                 (oe.includes(ee) || ee.includes(oe))) score += 30;
        const d = distM(other, { lat: Number(entry.lat), long: Number(entry.long) });
        if (d < 60) score += 60;
        else if (d < 160) score += 40;
        else if (d < 320) score += 15;
        return score;
    }
    /* 站序對應：DP 對齊（保持次序、每站用一次），
       分數唔夠唔對應，唔亂配 */
    function mapStops(other, entries) {
        const stops = stopEntries(entries);
        const n = other.length, m = stops.length;
        const score = other.map(o => stops.map(e => stopScore(o, e)));
        const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
        for (let i = 1; i <= n; i++)
            for (let j = 1; j <= m; j++) {
                dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
                if (score[i - 1][j - 1] >= 70)
                    dp[i][j] = Math.max(dp[i][j],
                        dp[i - 1][j - 1] + score[i - 1][j - 1]);
            }
        const map = new Array(n).fill(-1);
        let i = n, j = m;
        while (i > 0 && j > 0) {
            if (score[i - 1][j - 1] >= 70 &&
                dp[i][j] === dp[i - 1][j - 1] + score[i - 1][j - 1]) {
                map[i - 1] = j - 1; i--; j--;
            } else if (dp[i - 1][j] >= dp[i][j - 1]) i--;
            else j--;
        }
        return map; /* other index -> 項目站 index，-1 無對應 */
    }
    /* 合併兩邊 ETA：排序，去重（同一班兩邊都有時時間接近；
       0.5 分鐘內當同一班，密班次相隔 1 分鐘唔誤刪） */
    function mergeEtas(a, b) {
        const out = [];
        (a || []).concat(b || []).filter(m => m != null && isFinite(m))
            .sort((x, y) => x - y).forEach(m => {
                if (!out.length || m - out[out.length - 1] > 0.5) out.push(m);
            });
        return out.slice(0, 6);
    }
    /* 攞另一間公司 ETA，對應返項目站序 */
    async function otherEtas(project, otherCompany, info) {
        const result = { outbound: blank(project.outbound),
                         inbound: blank(project.inbound),
                         unknown: { outbound: blank(project.outbound).map(() => false),
                                    inbound: blank(project.inbound).map(() => false) } };
        const route = otherCompany === "CTB" ? info.ctbRoute : info.kmbRoute;
        const outDir = otherDirForOutbound(project, route.orig_tc, route.dest_tc);
        const dirOf = { outbound: outDir,
                        inbound: outDir === "outbound" ? "inbound" : "outbound" };
        const mappings = {};
        for (const dir of ["outbound", "inbound"]) {
            const others = await otherStops(otherCompany, project.routeNo, dirOf[dir]);
            mappings[dir] = { others, map: mapStops(others, project[dir]) };
        }
        if (otherCompany === "KMB") {
            const data = (await (await fetch(
                `https://data.etabus.gov.hk/v1/transport/kmb/route-eta/` +
                `${encodeURIComponent(project.routeNo)}/1`)).json()).data || [];
            data.forEach(d => {
                const dir = (d.dir === "O" ? "outbound" : "inbound") === outDir
                    ? "outbound" : "inbound";
                const { others, map } = mappings[dir];
                const oi = others.findIndex(o => o.seq === Number(d.seq));
                const idx = oi >= 0 ? map[oi] : -1;
                const m = mins(d.eta);
                if (m == null || idx < 0) return;
                result[dir][idx].push(m);
            });
            return result;
        }
        /* 城巴逐站攞；同一 stopId 去回程共用 fetch */
        const etaCache = new Map();
        const jobs = [];
        for (const dir of ["outbound", "inbound"]) {
            const { others, map } = mappings[dir];
            const letter = dirOf[dir] === "outbound" ? "O" : "I";
            others.forEach((o, oi) => {
                const idx = map[oi];
                if (idx < 0) return;
                if (!etaCache.has(o.stopId))
                    etaCache.set(o.stopId, fetch(
                        `https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/` +
                        `${o.stopId}/${encodeURIComponent(project.routeNo)}`)
                        .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }));
                jobs.push(etaCache.get(o.stopId).then(json => {
                    (json.data || []).filter(d => d.dir === letter)
                        .forEach(d => {
                            const m = mins(d.eta);
                            if (m != null) result[dir][idx].push(m);
                        });
                }).catch(() => { result.unknown[dir][idx] = true; }));
            });
        }
        await Promise.all(jobs);
        return result;
    }
    async function withJoint(project, primaryCompany, primaryJob) {
        const info = await jointInfo(String(project.routeNo || "").toUpperCase())
            .catch(() => null);
        if (!info) return primaryJob;
        const otherCompany = primaryCompany === "CTB" ? "KMB" : "CTB";
        const [primary, other] = await Promise.allSettled(
            [primaryJob, otherEtas(project, otherCompany, info)]);
        if (primary.status === "rejected" && other.status === "rejected")
            throw primary.reason;
        const a = primary.status === "fulfilled" ? primary.value : null;
        const b = other.status === "fulfilled" ? other.value : null;
        const result = { outbound: [], inbound: [],
                         unknown: { outbound: [], inbound: [] }, joint: true };
        for (const dir of ["outbound", "inbound"]) {
            const len = Math.max((a && a[dir].length) || 0,
                                 (b && b[dir].length) || 0,
                                 stopEntries(project[dir]).length);
            for (let i = 0; i < len; i++) {
                result[dir].push(mergeEtas(a && a[dir][i], b && b[dir][i]));
                /* 任一邊載入失敗，該站資料唔完整＝未知，唔當 null 證據 */
                result.unknown[dir].push(Boolean(
                    !a || !b ||
                    (a.unknown && a.unknown[dir][i]) ||
                    (b.unknown && b.unknown[dir][i])));
            }
        }
        return result;
    }

    async function fetchEtas(project, outVariant, inVariant) {
        const company = project.company || "KMB";
        if (company === "CTB") {
            return withJoint(project, "CTB", perStop(project,
                entry => entry.stopId &&
                    `https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/` +
                    `${entry.stopId}/${encodeURIComponent(project.routeNo)}`,
                (json, dir) => (json.data || [])
                    .filter(d => d.dir === (dir === "outbound" ? "O" : "I"))
                    .map(d => mins(d.eta)).filter(m => m != null)));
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
        /* 九巴／龍運：聯營線合併城巴班次 */
        return withJoint(project, "KMB", kmb(project, outVariant, inVariant));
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

    return { fetchEtas, stopEntries, busPositions, mergeEtas, mapStops, nameMatch };
})();
