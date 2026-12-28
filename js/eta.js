/* ======================================================
   eta.js — 實時到站數據（各公司開放數據）
   回傳 { outbound: [[分鐘,...],...], inbound: [...],
          unknown: { outbound: [bool,...], inbound: [...] },
          partialUnknown: {...}, warnings: [...] }
   陣列按站序（只計車站類條目），每站最多 6 班。
   unknown＝該站資料未知（載入失敗／缺識別資料），
   唔等於無班次（空陣列＋unknown false 先係已知無班次）。
   partialUnknown＝聯營其中一間公司資料缺失，
   已有 ETA 仍可用，但空站唔可以當無班次證據。

   班次識別（variant）約定欄位（搜尋端寫入 project）：
     project.variantId / project.serviceType（兩方向共用）
     project.outboundVariantId / inboundVariantId
     project.outboundServiceType / inboundServiceType
     project.variants = { outbound: {variantId|serviceType},
                          inbound:  {variantId|serviceType} }
   亦兼容舊寫法 service_type。嶼巴 variantId＝routeId，
   小巴 variantId＝"routeId-routeSeq"，九巴 variantId＝
   service_type（1＝正常班次，>1＝特別班次）。
   fetchEtas(project, outVariant, inVariant, opts)：
   opts.dirs / opts.dir 指定只抓邊個方向（動態屏只抓
   當前方向減請求）；唔指定就抓兩方向（全線位置用）。
====================================================== */

const EtaApi = (() => {
    /* 無預定班次 eta 為 null，唔等於 0 分鐘（車就到／已離開）；
       new Date(null) 會變 epoch，必須先擋 */
    const mins = iso => {
        if (!iso) return null;
        /* 嶼巴時間字串無時區（"2026-12-28 14:55:00"），
           係香港時間；裝置時區唔係香港時直接 new Date 會
           偏差成班次被清走，明確補 +08:00。 */
        const norm = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(iso)
            ? iso.replace(" ", "T") + "+08:00" : iso;
        const t = new Date(norm).getTime();
        return isNaN(t) ? null : (t - Date.now()) / 60000;
    };
    const stopEntries = entries => (entries || []).filter(e =>
        ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"].includes(e.type));
    const blank = entries => stopEntries(entries).map(() => []);
    const blankUnknown = (entries, fill) =>
        stopEntries(entries).map(() => !!fill);
    /* 清理 ETA：只留合理範圍（已離開 5 分鐘內至 4 小時後），
       排序、去完全重複；異常值（NaN／極端過去未來）唔當班次 */
    const cleanEtas = list => {
        const out = [];
        /* null／undefined／空字串／布林係缺值，唔可以 Number()
           轉成 0 冒充即將到站（無班次變假車） */
        (list || []).filter(v => v != null && v !== "" &&
            typeof v !== "boolean").map(Number)
            .filter(m => isFinite(m) && m >= -5 && m <= 240)
            .sort((x, y) => x - y)
            .forEach(m => {
                if (!out.length || m - out[out.length - 1] > 0.01)
                    out.push(m);
            });
        return out.slice(0, 6);
    };
    function blankResult(project, dirs, unknownFill) {
        const result = { outbound: blank(project.outbound),
                         inbound: blank(project.inbound),
                         unknown: {
                             outbound: blankUnknown(project.outbound, true),
                             inbound: blankUnknown(project.inbound, true) },
                         partialUnknown: {
                             outbound: blankUnknown(project.outbound),
                             inbound: blankUnknown(project.inbound) },
                         warnings: [] };
        /* 未抓嘅方向標 unknown（未讀取唔等於無班次）；
           有抓嘅方向由各公司函數填，預設 unknownFill */
        dirs.forEach(dir => {
            result.unknown[dir] =
                blankUnknown(project[dir], unknownFill);
        });
        return result;
    }
    const normDirs = opts => {
        let dirs = (opts && (opts.dirs || opts.dir)) || null;
        if (typeof dirs === "string") dirs = [dirs];
        dirs = (dirs || ["outbound", "inbound"])
            .filter(d => d === "outbound" || d === "inbound");
        return dirs.length ? [...new Set(dirs)] : ["outbound", "inbound"];
    };
    /* 班次識別：傳入 variant 優先，其次 project 約定欄位 */
    function variantOf(project, dir, passed, company) {
        const pick = v => {
            if (v == null || v === "") return null;
            if (typeof v === "object")
                return pick(v.variantId ?? v.serviceType ??
                            v.service_type ?? v.id);
            return String(v);
        };
        const p = project || {};
        const cap = dir === "outbound" ? "Outbound" : "Inbound";
        const perDir = pick(passed) ??
            pick(p[dir + "VariantId"]) ??
            pick(p[dir + "ServiceType"]) ??
            pick(p[dir + "Variant"]) ??
            pick(p["variant" + cap + "Id"]) ??
            pick(p.variants && p.variants[dir]);
        if (perDir != null) return perDir;
        /* 共用 variantId 只適用九巴 service_type／港鐵 reference
           同單向去程；嶼巴 routeId、小巴 routeSeq 去回程唔同，
           回程無專屬欄位就當缺失，唔套用去程識別抓錯方向 */
        const co = String(company || p.company || "").toUpperCase();
        if ((co === "NLB" || co === "GMB") && dir === "inbound" &&
            p.layout !== "circular")
            return null;
        return pick(p.variantId) ?? pick(p.serviceType) ??
            pick(p.service_type) ?? pick(p.variant);
    }
    const variantValid = (company, v) => {
        if (v == null) return false;
        if (company === "KMB" || company === "NLB")
            return /^\d+$/.test(v);
        if (company === "GMB") return /^\d+-\d+$/.test(v);
        return v.length > 0;
    };
    /* fetch JSON：HTTP 錯誤／解析失敗／逾時一律 throw，
       由呼叫端標 unknown，唔可以當無班次 */
    async function fetchJson(url, init, timeoutMs) {
        let timer = null, signal = init && init.signal;
        if (!signal && typeof AbortController !== "undefined") {
            const ctl = new AbortController();
            signal = ctl.signal;
            timer = setTimeout(() => ctl.abort(), timeoutMs || 12000);
        }
        try {
            const r = await fetch(url, { ...(init || {}), signal });
            if (!r.ok) throw new Error("HTTP " + r.status);
            return await r.json();
        } finally { if (timer) clearTimeout(timer); }
    }
    const countWarning = (dir, expected, got) =>
        ({ type: "countMismatch", dir, expected, got });

    /* 九巴／龍運：route-eta 一次過回全線。
       特別班次去回程 service_type 可以唔同，按方向各抓各嘅，
       只取該方向數據；同一 service 只抓一次。 */
    async function kmb(project, dirs, variants) {
        const result = blankResult(project, dirs, false);
        const jobs = [];
        const byService = new Map();
        dirs.forEach(dir => {
            const v = variants[dir];
            if (v != null && !variantValid("KMB", v)) {
                result.unknown[dir] = blankUnknown(project[dir], true);
                result.missingVariant = true;
                return;
            }
            const service = v || "1"; /* 舊 project 無 variant 當正常班次 */
            if (!byService.has(service)) {
                byService.set(service, fetchJson(
                    `https://data.etabus.gov.hk/v1/transport/kmb/route-eta/` +
                    `${encodeURIComponent(project.routeNo)}/${service}`));
            }
            jobs.push(byService.get(service).then(json => {
                const data = json && json.data;
                if (!Array.isArray(data))
                    throw new Error("route-eta 格式異常");
                const letter = (dir === "outbound") !==
                    !!project.directionsSwapped ? "O" : "I";
                let maxSeq = 0;
                data.forEach(d => {
                    if (d.dir !== letter) return;
                    const idx = Number(d.seq) - 1;
                    if (idx < 0 || !isFinite(idx)) return;
                    maxSeq = Math.max(maxSeq, idx + 1);
                    const m = mins(d.eta);
                    if (m == null) return;
                    while (result[dir].length <= idx) {
                        result[dir].push([]); /* 循環線全程站序 */
                        result.unknown[dir].push(false);
                        result.partialUnknown[dir].push(false);
                    }
                    result[dir][idx].push(m);
                });
                const expected = stopEntries(project[dir]).length;
                if (project.layout !== "circular" && maxSeq > 0 &&
                    maxSeq !== expected)
                    result.warnings.push(countWarning(dir, expected, maxSeq));
            }).catch(() => {
                /* 整個 feed 失敗：全方向 unknown，唔當無班次 */
                result[dir] = blank(project[dir]);
                result.unknown[dir] = blankUnknown(project[dir], true);
                result.feedError = true;
            }));
        });
        await Promise.all(jobs);
        dirs.forEach(dir => {
            result[dir] = result[dir].map(cleanEtas);
        });
        return result;
    }

    async function perStop(project, dirs, urlFor, parse) {
        const result = blankResult(project, dirs, false);
        const jobs = [];
        dirs.forEach(dir => {
            stopEntries(project[dir]).forEach((entry, i) => {
                const url = urlFor(entry, dir, i);
                if (!url) { result.unknown[dir][i] = true; return; }
                jobs.push(fetchJson(url, null, 10000)
                    .then(json => {
                        const list = parse(json, dir, entry);
                        if (!Array.isArray(list))
                            throw new Error("ETA 格式異常");
                        result[dir][i] = cleanEtas(list);
                    })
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
       總站比對收窄：正規化後完全相同，或短名至少 3 字
       且被長名包含；「中環」對「中環碼頭」唔再自動吻合，
       寧願只顯示主公司，唔誤合另一條線。
       注意兩邊方向定義可以相反（101 城巴 outbound 堅尼地城開，
       等於九巴 inbound），按總站對應方向，唔假設 O 對 O。 */
    const normName = t => String(t || "").toUpperCase()
        .replace(/（循環線）|\(CIRCULAR\)/g, "")
        .replace(/[\s\(\)（）,，、・·\-－—\/]/g, "")
        .replace(/(巴士總站|總站|BUS TERMINUS|TERMINUS)$/, "");
    const nameMatch = (a, b) => {
        const x = normName(a), y = normName(b);
        if (!x || !y) return false;
        return x === y || (Math.min(x.length, y.length) >= 3 &&
            (x.includes(y) || y.includes(x)));
    };
    /* 偵測快取有期限：聯營結果快取 30 分鐘、非聯營 5 分鐘；
       載入失敗唔快取，下次 poll 再試，唔會一次失敗
       就成個 session 都當唔係聯營 */
    const jointCache = new Map(); /* routeNo -> {at, ttl, promise} */
    async function jointInfo(routeNo) {
        const hit = jointCache.get(routeNo);
        if (hit && Date.now() - hit.at < hit.ttl) return hit.promise;
        const job = (async () => {
            const get = async url => {
                const json = await fetchJson(url, null, 8000);
                return (json && json.data) || null;
            };
            const [kmbRoute, ctbRoute] = await Promise.all([
                get(`https://data.etabus.gov.hk/v1/transport/kmb/route/` +
                    `${encodeURIComponent(routeNo)}/outbound/1`),
                get(`https://rt.data.gov.hk/v2/transport/citybus/route/CTB/` +
                    `${encodeURIComponent(routeNo)}`)
            ]);
            if (!kmbRoute || !ctbRoute ||
                !kmbRoute.orig_tc || !kmbRoute.dest_tc ||
                !ctbRoute.orig_tc || !ctbRoute.dest_tc) return null;
            const sameEnds =
                (nameMatch(kmbRoute.orig_tc, ctbRoute.orig_tc) &&
                 nameMatch(kmbRoute.dest_tc, ctbRoute.dest_tc)) ||
                (nameMatch(kmbRoute.orig_tc, ctbRoute.dest_tc) &&
                 nameMatch(kmbRoute.dest_tc, ctbRoute.orig_tc));
            return sameEnds ? { kmbRoute, ctbRoute } : null;
        })();
        const entry = { at: Date.now(), ttl: 5 * 60000, promise: job };
        jointCache.set(routeNo, entry);
        try {
            const info = await job;
            if (info) entry.ttl = 30 * 60000;
            return info;
        } catch (e) {
            if (jointCache.get(routeNo) === entry)
                jointCache.delete(routeNo);
            throw e;
        }
    }
    /* 項目總站要同主公司路線總站吻合先合併：
       同號但項目其實係另一條線（手改／歷史資料）唔套用聯營 */
    function projectEndsMatch(project, route) {
        if (project.layout === "circular") return true;
        const top = (project.terminusTop || {}).tc || "";
        const bottom = (project.terminusBottom || {}).tc || "";
        if (!top || !bottom || !route) return true; /* 無資料唔擋 */
        return (nameMatch(top, route.orig_tc) &&
                nameMatch(bottom, route.dest_tc)) ||
               (nameMatch(top, route.dest_tc) &&
                nameMatch(bottom, route.orig_tc));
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
    /* 另一間公司站序快取 30 分鐘（站序會改，唔永久快取），
       失敗即刪、下次再試；上限防無限增長 */
    const otherStopCache = new Map(); /* url -> {at, promise} */
    function cachedJson(url) {
        const hit = otherStopCache.get(url);
        if (hit && Date.now() - hit.at < 30 * 60000) return hit.promise;
        if (otherStopCache.size > 600) otherStopCache.clear();
        const entry = { at: Date.now(),
            promise: fetchJson(url, null, 8000).catch(e => {
                if (otherStopCache.get(url) === entry)
                    otherStopCache.delete(url);
                throw e;
            }) };
        otherStopCache.set(url, entry);
        return entry.promise;
    }
    const validCoord = (lat, long) =>
        isFinite(lat) && isFinite(long) &&
        lat >= -90 && lat <= 90 && long >= -180 && long <= 180 &&
        !(lat === 0 && long === 0);
    /* 另一間公司站序（連站名座標），快取唔使每 poll 重攞 */
    async function otherStops(company, routeNo, dir) {
        const base = company === "CTB"
            ? `https://rt.data.gov.hk/v2/transport/citybus`
            : `https://data.etabus.gov.hk/v1/transport/kmb`;
        const listUrl = company === "CTB"
            ? `${base}/route-stop/CTB/${encodeURIComponent(routeNo)}/${dir}`
            : `${base}/route-stop/${encodeURIComponent(routeNo)}/${dir}/1`;
        const list = (await cachedJson(listUrl)).data;
        if (!Array.isArray(list)) throw new Error("route-stop 格式異常");
        return Promise.all(list.slice()
            .sort((a, b) => Number(a.seq) - Number(b.seq))
            .map(async x => {
                const d = (await cachedJson(
                    `${base}/stop/${x.stop}`)).data || {};
                const lat = Number(d.lat), long = Number(d.long);
                return { seq: Number(x.seq), stopId: x.stop,
                         tc: d.name_tc || "", en: d.name_en || "",
                         lat: validCoord(lat, long) ? lat : NaN,
                         long: validCoord(lat, long) ? long : NaN };
            }));
    }
    const distM = (a, b) => {
        if (!validCoord(a.lat, a.long) || !validCoord(b.lat, b.long))
            return Infinity;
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
        const tcExact = !!(ot && et && ot === et);
        const tcPartial = !tcExact && ot && et &&
            Math.min(ot.length, et.length) >= 3 &&
            (ot.includes(et) || et.includes(ot));
        if (tcExact) score += 100;
        else if (tcPartial) score += 70;
        const oe = normName(String(other.en || "").split(",")[0]);
        const ee = normName(String(entry.en || "").split(",")[0]);
        const enExact = !!(oe && ee && oe === ee);
        if (enExact) score += 50;
        else if (oe && ee && Math.min(oe.length, ee.length) >= 4 &&
                 (oe.includes(ee) || ee.includes(oe))) score += 30;
        const eLat = Number(entry.lat), eLong = Number(entry.long);
        const hasCoord = validCoord(other.lat, other.long) &&
            validCoord(eLat, eLong);
        const d = hasCoord ? distM(other, { lat: eLat, long: eLong })
                           : Infinity;
        if (d < 60) score += 60;
        else if (d < 160) score += 40;
        else if (d < 320) score += 15;
        /* 對站距離門檻：同名但相距太遠係另一處同名站，唔對應；
           300 米外要中英文名都完全相同先考慮；
           無座標又無中文全名（或中英雙重佐證）唔對應；
           無中文名佐證又相距 160 米外唔靠英文名亂配 */
        if (hasCoord && d > 600) return -1;
        if (hasCoord && d > 300 && !(tcExact && enExact))
            score = Math.min(score, 69);
        if (!hasCoord && !tcExact && !(tcPartial && enExact))
            score = Math.min(score, 69);
        if (!tcExact && !tcPartial && (!hasCoord || d >= 160))
            score = Math.min(score, 69);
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
    /* 合併兩邊 ETA：排序，去重收窄至 0.25 分鐘（15 秒）內
       先當同一班兩邊都有；密班次相隔約 30 秒嘅兩班唔誤刪 */
    function mergeEtas(a, b) {
        const out = [];
        cleanEtas((a || []).concat(b || [])).forEach(m => {
            if (!out.length || m - out[out.length - 1] > 0.25)
                out.push(m);
        });
        return out.slice(0, 6);
    }
    /* 攞另一間公司 ETA，對應返項目站序；只抓指定方向 */
    async function otherEtas(project, otherCompany, info, dirs) {
        const result = blankResult(project, dirs, false);
        const route = otherCompany === "CTB" ? info.ctbRoute : info.kmbRoute;
        const outDir = otherDirForOutbound(project, route.orig_tc, route.dest_tc);
        const dirOf = { outbound: outDir,
                        inbound: outDir === "outbound" ? "inbound" : "outbound" };
        const mappings = {};
        for (const dir of dirs) {
            const others = await otherStops(otherCompany, project.routeNo, dirOf[dir]);
            const map = mapStops(others, project[dir]);
            mappings[dir] = { others, map };
            /* 對應唔到嘅站標 partial（unknown，合併後有主公司
               ETA 就係 partialUnknown）：項目站無另一邊對應，
               空站唔當無班次；另一邊多出嘅站對應唔到項目，
               其班次會喺下一個已對應站之前出現，標該站 partial，
               唔用唔完整資料做跳站／結束證據 */
            const mappedIdx = new Set(map.filter(x => x >= 0));
            stopEntries(project[dir]).forEach((entry, i) => {
                if (!mappedIdx.has(i)) result.unknown[dir][i] = true;
            });
            map.forEach((idx, oi) => {
                if (idx >= 0) return;
                let next = -1;
                for (let oj = oi + 1; oj < map.length; oj++)
                    if (map[oj] >= 0) { next = map[oj]; break; }
                if (next < 0 && map.length)
                    next = stopEntries(project[dir]).length - 1;
                if (next >= 0) result.unknown[dir][next] = true;
                result.unmappedStops = true;
            });
            if (!mappedIdx.size && others.length)
                result.unmappedStops = true;
            const mapped = map.filter(x => x >= 0).length;
            if (others.length && mapped < others.length * 0.5)
                result.warnings.push({ type: "jointMapLow", dir,
                    expected: others.length, got: mapped });
        }
        if (otherCompany === "KMB") {
            let data;
            try {
                const json = await fetchJson(
                    `https://data.etabus.gov.hk/v1/transport/kmb/route-eta/` +
                    `${encodeURIComponent(project.routeNo)}/1`);
                if (!Array.isArray(json && json.data))
                    throw new Error("route-eta 格式異常");
                data = json.data;
            } catch (e) {
                dirs.forEach(dir => {
                    result.unknown[dir] =
                        blankUnknown(project[dir], true);
                });
                result.feedError = true;
                return result;
            }
            data.forEach(d => {
                const dir = (d.dir === "O" ? "outbound" : "inbound") === outDir
                    ? "outbound" : "inbound";
                if (!mappings[dir]) return;
                const { others, map } = mappings[dir];
                const oi = others.findIndex(o => o.seq === Number(d.seq));
                const idx = oi >= 0 ? map[oi] : -1;
                const m = mins(d.eta);
                if (m == null || idx < 0) return;
                result[dir][idx].push(m);
            });
            dirs.forEach(dir => {
                result[dir] = result[dir].map(cleanEtas);
            });
            return result;
        }
        /* 城巴逐站攞；同一 stopId 去回程共用 fetch */
        const etaCache = new Map();
        const jobs = [];
        for (const dir of dirs) {
            const { others, map } = mappings[dir];
            const letter = dirOf[dir] === "outbound" ? "O" : "I";
            others.forEach((o, oi) => {
                const idx = map[oi];
                if (idx < 0) return;
                if (!etaCache.has(o.stopId))
                    etaCache.set(o.stopId, fetchJson(
                        `https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/` +
                        `${o.stopId}/${encodeURIComponent(project.routeNo)}`,
                        null, 10000));
                jobs.push(etaCache.get(o.stopId).then(json => {
                    if (!Array.isArray(json && json.data))
                        throw new Error("ETA 格式異常");
                    json.data.filter(d => d.dir === letter)
                        .forEach(d => {
                            const m = mins(d.eta);
                            if (m != null) result[dir][idx].push(m);
                        });
                }).catch(() => { result.unknown[dir][idx] = true; }));
            });
        }
        await Promise.all(jobs);
        dirs.forEach(dir => {
            result[dir] = result[dir].map(cleanEtas);
        });
        return result;
    }
    /* 聯營另一邊進行中請求共用：逾時先顯示主公司時，
       下次 poll 唔重複發同一批逐站請求 */
    const otherInFlight = new Map();
    /* 遲到結果快取：另一邊慢過 5 秒逾時先顯示主公司，
       結果完成後保留，下個 poll 直接用（分鐘按年齡扣減）
       並背景刷新，唔會每 poll 都逾時、永遠 partial */
    const otherLateCache = new Map(); /* key -> {at, result} */
    function ageAdjusted(entry) {
        const ageMin = (Date.now() - entry.at) / 60000;
        const src = entry.result;
        const out = { ...src,
            warnings: (src.warnings || []).slice(),
            unknown: { outbound: (src.unknown.outbound || []).slice(),
                       inbound: (src.unknown.inbound || []).slice() },
            partialUnknown: {
                outbound: (src.partialUnknown.outbound || []).slice(),
                inbound: (src.partialUnknown.inbound || []).slice() } };
        ["outbound", "inbound"].forEach(dir => {
            out[dir] = (src[dir] || []).map(list =>
                cleanEtas((list || []).map(m => m - ageMin)));
        });
        return out;
    }
    function startOtherJob(key, project, otherCompany, info, dirs) {
        const startedAt = Date.now();
        const job = otherEtas(project, otherCompany, info, dirs)
            .then(result => {
                /* 只快取遲到（>5 秒）結果：快回應照常每 poll
                   攞新資料，唔俾快取拖舊 */
                if (Date.now() - startedAt > 5000)
                    otherLateCache.set(key,
                        { at: Date.now(), result });
                return result;
            })
            .finally(() => {
                if (otherInFlight.get(key) === job)
                    otherInFlight.delete(key);
            });
        otherInFlight.set(key, job);
        return job;
    }
    function otherEtasShared(project, otherCompany, info, dirs) {
        const sig = dirs.map(dir => {
            const st = stopEntries(project[dir]);
            return st.length + ":" +
                ((st[0] || {}).tc || "") + ">" +
                ((st[st.length - 1] || {}).tc || "");
        }).join(";");
        const key = otherCompany + "|" +
            String(project.routeNo || "").toUpperCase() + "|" +
            dirs.slice().sort().join(",") + "|" + sig;
        const cached = otherLateCache.get(key);
        if (cached && Date.now() - cached.at < 45000) {
            /* 有遲到快取先用，年齡逾 15 秒背景刷新更新快取，
               今次 poll 唔等、唔 partial */
            if (Date.now() - cached.at > 15000 &&
                !otherInFlight.has(key))
                startOtherJob(key, project, otherCompany, info, dirs)
                    .catch(() => {});
            return Promise.resolve(ageAdjusted(cached));
        }
        if (cached) otherLateCache.delete(key);
        if (!otherInFlight.has(key))
            startOtherJob(key, project, otherCompany, info, dirs);
        return otherInFlight.get(key);
    }
    async function withJoint(project, primaryCompany, primaryJob, dirs) {
        let info = null, detectionFailed = false;
        try {
            /* 偵測逾時唔拖住主公司顯示；偵測結果仍入快取，
               下次 poll 再合併。逾時同偵測失敗都要標 partial：
               未知係咪聯營之前，主公司班次可能唔完整，
               display 唔可以攞嚟做回升／分段／結束證據 */
            const raced = await Promise.race([
                jointInfo(String(project.routeNo || "").toUpperCase())
                    .then(v => ({ info: v })),
                new Promise(res => setTimeout(
                    () => res({ timeout: true }), 3000))
            ]);
            if (raced.timeout) detectionFailed = true;
            else info = raced.info;
        } catch (e) {
            info = null; detectionFailed = true;
            /* 偵測失敗只用主公司，唔當無班次 */
        }
        const primaryRoute = info && (primaryCompany === "CTB"
            ? info.ctbRoute : info.kmbRoute);
        if (!info || !projectEndsMatch(project, primaryRoute)) {
            const primary = await primaryJob;
            if (detectionFailed && primary) {
                primary.partialFeedError = true;
                primary.jointPending = true;
                dirs.forEach(dir => {
                    primary.partialUnknown[dir] =
                        (primary.partialUnknown[dir] || [])
                            .map(() => true);
                });
            }
            return primary;
        }
        const otherCompany = primaryCompany === "CTB" ? "KMB" : "CTB";
        const otherJob = otherEtasShared(project, otherCompany, info, dirs);
        /* 主公司先顯示：另一邊 5 秒未回就先用主公司數據，
           標 partialUnknown／jointPending，下次 poll 再合併；
           主公司失敗就等另一邊，唔好兩邊都冇先報錯 */
        const timed = Promise.race([
            otherJob.then(v => ({ ok: true, v }),
                          e => ({ ok: false, e })),
            new Promise(res => setTimeout(
                () => res({ timeout: true }), 5000))
        ]);
        const [primary, other] = await Promise.allSettled(
            [primaryJob, timed]);
        if (primary.status === "rejected" &&
            (other.status === "rejected" || !other.value.ok)) {
            if (other.status === "fulfilled" && other.value.timeout) {
                const late = await otherJob.catch(() => null);
                if (late) return mergeJoint(project, dirs, null, late, false);
            }
            throw primary.reason;
        }
        const a = primary.status === "fulfilled" ? primary.value : null;
        const pending = other.status === "fulfilled" &&
            !!other.value.timeout;
        const b = other.status === "fulfilled" && other.value.ok
            ? other.value.v : null;
        return mergeJoint(project, dirs, a, b, pending);
    }
    function mergeJoint(project, dirs, a, b, pending) {
        const result = blankResult(project, dirs, false);
        result.joint = true;
        result.jointPending = !!pending;
        result.warnings = ((a && a.warnings) || [])
            .concat((b && b.warnings) || []);
        if (!a || !b || (a && a.feedError) || (b && b.feedError) ||
            pending)
            result.partialFeedError = true;
        if ((a && a.unmappedStops) || (b && b.unmappedStops))
            result.unmappedStops = true;
        for (const dir of ["outbound", "inbound"]) {
            const len = Math.max((a && a[dir].length) || 0,
                                 (b && b[dir].length) || 0,
                                 stopEntries(project[dir]).length);
            result[dir] = [];
            result.unknown[dir] = [];
            result.partialUnknown[dir] = [];
            for (let i = 0; i < len; i++) {
                const merged = mergeEtas(a && a[dir][i], b && b[dir][i]);
                result[dir].push(merged);
                const aUnk = !a || !!(a.unknown && a.unknown[dir][i]);
                const bUnk = !b || !!(b.unknown && b.unknown[dir][i]);
                /* unknown 分開：任一邊缺失但另一邊已有 ETA，
                   該 ETA 可用，只標 partialUnknown；
                   合併後仍空站先係 unknown，唔當無班次證據 */
                result.partialUnknown[dir].push(aUnk || bUnk);
                result.unknown[dir].push(
                    merged.length === 0 && (aUnk || bUnk));
            }
        }
        return result;
    }

    async function fetchEtas(project, outVariant, inVariant, opts) {
        const dirs = normDirs(opts);
        const company = String((project && project.company) || "KMB")
            .toUpperCase();
        const variants = {
            outbound: variantOf(project, "outbound", outVariant, company),
            inbound: variantOf(project, "inbound", inVariant, company)
        };
        if (company === "DB" ||
            !["KMB", "CTB", "NLB", "GMB", "MTR"].includes(company)) {
            /* 愉景灣／未知公司無開放實時到站：明示不支援，
               唔可以用同號路線套用其他公司數據 */
            const result = blankResult(project, dirs, true);
            result.unsupported = true;
            result.unsupportedCompany = company;
            return result;
        }
        if (company === "CTB") {
            return withJoint(project, "CTB", perStop(project, dirs,
                entry => entry.stopId &&
                    `https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/` +
                    `${entry.stopId}/${encodeURIComponent(project.routeNo)}`,
                (json, dir, entry) => {
                    if (!Array.isArray(json && json.data))
                        throw new Error("ETA 格式異常");
                    /* 城巴循環線合併站序：按每站原本方向查，
                       共同段 OI 兩邊合併（cleanEtas 去重），
                       唔按左右欄方向，唔造假車亦唔漏車 */
                    const letters = entry && entry.etaDir
                        ? entry.etaDir.split("")
                        : [(dir === "outbound") !==
                            !!project.directionsSwapped ? "O" : "I"];
                    return json.data
                        .filter(d => letters.includes(d.dir))
                        .map(d => mins(d.eta));
                }), dirs);
        }
        if (company === "NLB" || company === "GMB") {
            const missing = dirs.some(dir =>
                !variantValid(company, variants[dir]));
            const result = await perStop(project, dirs,
                (entry, dir, i) => {
                    const v = variants[dir];
                    if (!variantValid(company, v)) return null;
                    if (company === "NLB")
                        return entry.stopId &&
                            `https://rt.data.gov.hk/v2/transport/nlb/stop.php` +
                            `?action=estimatedArrivals&routeId=${v}` +
                            `&stopId=${entry.stopId}&language=zh`;
                    const [routeId, seq] = v.split("-");
                    return `https://data.etagmb.gov.hk/eta/route-stop/` +
                        `${routeId}/${seq}/${i + 1}`;
                },
                json => {
                    if (company === "NLB") {
                        if (!Array.isArray(json &&
                                json.estimatedArrivals))
                            throw new Error("ETA 格式異常");
                        return json.estimatedArrivals
                            .map(d => mins(d.estimatedArrivalTime));
                    }
                    if (!json || !json.data ||
                        !Array.isArray(json.data.eta))
                        throw new Error("ETA 格式異常");
                    return json.data.eta.map(d =>
                        d.diff == null || d.diff === "" ? null
                        : Number(d.diff));
                });
            if (missing) result.missingVariant = true;
            return result;
        }
        if (company === "MTR") {
            const result = blankResult(project, dirs, false);
            try {
                const data = await fetchJson(
                    "https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ language: "zh",
                            routeName: project.routeNo })
                    });
                if (!Array.isArray(data && data.busStop))
                    throw new Error("ETA 格式異常");
                const byStop = {};
                data.busStop.forEach(s => {
                    byStop[s.busStopId] = cleanEtas((s.bus || [])
                        .map(b => b.arrivalTimeInSecond == null ||
                            b.arrivalTimeInSecond === "" ? null
                            : Number(b.arrivalTimeInSecond) / 60));
                });
                dirs.forEach(dir => {
                    stopEntries(project[dir]).forEach((entry, i) => {
                        if (entry.stopId &&
                            Object.prototype.hasOwnProperty.call(
                                byStop, entry.stopId))
                            result[dir][i] = byStop[entry.stopId];
                        else result.unknown[dir][i] = true;
                    });
                });
            } catch (e) {
                dirs.forEach(dir => {
                    result.unknown[dir] =
                        blankUnknown(project[dir], true);
                });
                result.feedError = true;
            }
            return result;
        }
        /* 九巴／龍運：正常班次聯營線合併城巴班次；
           特別班次（service_type > 1）只用九巴該班次數據，
           唔合併城巴正常班次污染分段 */
        const special = dirs.some(dir =>
            variants[dir] != null && variants[dir] !== "1");
        const primary = kmb(project, dirs, variants);
        return special ? primary
                       : withJoint(project, "KMB", primary, dirs);
    }

    /* 鋸齒分段起點：第一班 ETA 沿站序上升、突然回落即
       另一班車分段開始。密班次回落可以細過 1 分鐘，
       用第二、三班 ETA 佐證：多個名次同時回落先當分段，
       單一名次細回落當噪聲。unknown 站唔做分段證據。 */
    function segStartsOfLists(lists, unknownStops) {
        const starts = [];
        let lastList = null;
        (lists || []).forEach((list, j) => {
            const cur = cleanEtas(list);
            if (!cur.length || (unknownStops && unknownStops[j]))
                return;
            if (!lastList) { starts.push(j); lastList = cur; return; }
            const drop = lastList[0] - cur[0];
            let corroborated = false;
            for (let r = 1; r < 3; r++) {
                if (lastList[r] != null && cur[r] != null &&
                    lastList[r] - cur[r] > 0.25)
                    corroborated = true;
            }
            if (drop > 1 || (drop > 0.3 && corroborated))
                starts.push(j);
            lastList = cur;
        });
        return starts;
    }
    /* 鏈式配對同一班車：以下一站預期到站（上站＋逐段行車）
       為中心揀最接近嘅 ETA，密班次唔會揀咗前車嗰班
       （前車 ETA 細一個班次間距，離預期較遠） */
    function chainOf(lists, from, travel) {
        const out = new Array(lists.length).fill(null);
        let prevMin = null;
        for (let i = from; i < lists.length; i++) {
            let pick = null;
            if (i === from) pick = lists[i].length ? lists[i][0] : null;
            else if (prevMin == null)
                pick = lists[i].length ? lists[i][0] : null;
            else {
                const expect = prevMin + ((travel && travel[i - 1]) || 1.5);
                let bestDiff = Infinity;
                lists[i].forEach(m => {
                    if (m < prevMin - 1.5) return;
                    const diff = Math.abs(m - expect);
                    if (diff < bestDiff) { bestDiff = diff; pick = m; }
                });
                if (pick != null &&
                    pick < expect - Math.max(3, expect * 0.5))
                    pick = null; /* 只剩前車 ETA，唔冒充跟隨班次 */
            }
            out[i] = pick;
            if (pick != null) prevMin = pick;
        }
        return out;
    }

    /* 全線推算巴士位置：套用動態顯示屏搵前／後車嘅分段定位法。
       各站第一班 ETA 沿站序形成鋸齒分段，分段起點就係嗰班車
       嘅真實下一站；由分段起點向下游鏈式配對同一班車，
       用鏈式配對嘅相鄰站時間差估算逐段行車時間（長段用返實際時間）。
       巴士位置喺分段起點同上一站之間，按到站分鐘佔該段行車時間
       比例推算。分段起點 0 即未從總站開出，位置為負、eta 為開出倒數。
       eta null 係無預定班次，唔當 0、唔造假車；null 之後分段
       如同前一分段鏈式配對吻合，係同一班車延續，唔重複計。 */
    function busPositions(etas, unknownStops) {
        const lists = (etas || []).map(cleanEtas);
        const first = lists.map(a => a.length ? a[0] : null);
        const starts = segStartsOfLists(lists, unknownStops);
        let chains = starts.map(s => chainOf(lists, s, null));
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
        /* 用逐段行車時間再配對一次，密班次分得開前後車 */
        chains = starts.map(s => chainOf(lists, s, travel));
        const buses = [];
        starts.forEach((s, si) => {
            const eta = first[s];
            if (si > 0 && s > 0 && first[s - 1] == null) {
                const pred = chains[si - 1][s];
                if (pred != null && Math.abs(pred - eta) <= 1) return;
            }
            let pos;
            if (s === 0) {
                pos = eta <= 0 ? 0 : -eta / (travel[0] || 1.5);
            } else if (eta <= 0) {
                pos = s;
            } else {
                let remain = eta, p = s;
                while (remain > 0 && p > 0) {
                    const t = travel[p - 1] || fallback;
                    if (remain <= t) { p -= remain / t; remain = 0; }
                    else if (first[p - 1] == null) { remain -= t; p -= 1; }
                    else { p -= 1; remain = 0; }
                }
                pos = p;
            }
            buses.push({ pos, eta, nextStop: s });
        });
        return buses.filter((b, i, arr) =>
            i === 0 || b.pos - arr[i - 1].pos > 0.4);
    }

    return { fetchEtas, stopEntries, busPositions, mergeEtas, mapStops,
             nameMatch, variantOf, segStartsOfLists, chainOf };
})();
