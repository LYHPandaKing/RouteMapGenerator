/* 站牌：圓形紅色舊款站牌生成（滿版 A4）。
   款式按用家參考相片：紅圓牌、白格路線號、兩側直寫、
   下方 BUS STOP／TERMINUS、站名牌上白下紅、右上角站柱編號。
   舊款只顯示站柱編號，不顯示月台編號。 */
(function () {
    "use strict";
    var canvas = document.getElementById("signCanvas");
    if (!canvas) return;
    var ctx = canvas.getContext("2d"); /* SVG 匯出時暫換錄製 ctx */
    var W = canvas.width, H = canvas.height, MM = W / 210;
    var logo = null, logoMain = null;
    var routeColors = { green: {}, red: {} };
    var routeColorsReady = false;

    function val(id) { return document.getElementById(id).value; }
    /* 分圖層 SVG：繪製時標記圖層，普通 canvas 無 setGroup 即略過 */
    function setGroup(name) { if (ctx.setGroup) ctx.setGroup(name); }
    /* 路線號可用換行或逗號分隔（Lo 2026-12-30）：個別落客牌與
       其他路線分享時可寫 3D, N3D；總站同一行逗號分隔亦即
       共享同一張總站牌（例如 3D, N3D 往同一目的地），
       同行並列、逗號分隔、各自底色字色，下方照顯示往／TO。
       總站每行一條則維持多格、不顯示目的地。 */
    function routes() {
        /* 重複路線只計一次（2026-12-30 全面測試）：普通站不佔多格，
           分拆總數與兩張合計一致，不靜默消失。 */
        var seen = {}, out = [];
        val("signRoutes").split(/[\n,，]+/).forEach(function (s) {
            var r = s.trim().toUpperCase();
            if (r && !seen[r]) { seen[r] = 1; out.push(r); }
        });
        return out;
    }
    /* 總站共享判定：路線號只有一行且含逗號（3D, N3D） */
    function isSharedTerminus() {
        if (val("signType") !== "terminus") return false;
        var lines = val("signRoutes").split(/\n+/).map(function (l) {
            return l.trim();
        }).filter(Boolean);
        return lines.length === 1 && /[,，]/.test(lines[0]) &&
            routes().length > 1;
    }
    /* 每條路線獨立格底色（Lo 2026-12-30）：以路線號記住自訂色，
       排序／重排後仍跟該路線；未自訂就用自動判定。 */
    var routeColorOverrides = {};
    /* 分拆兩張（Lo 2026-12-30 批准預想圖）：官方栢麗購物大道
       30 條分拆為往新界東 18 條、往九龍／將軍澳／新界西 12 條，
       按目的地大方向分，通宵線跟目的地，不平均分。
       自動分組按目的地走廊群集（同走廊不拆散），手動可移組；
       手機預覽分頁切換第一／第二張，下載六掣（每張 PNG／SVG／A4 PDF）。 */
    var splitMode = false, splitGroups = [[], []];
    var splitLabels = ["第一張", "第二張"], splitUnknown = [];
    var splitDismissed = false, activeSheet = 0, selectedSplitRoute = "";
    var routeDests = {};
    /* 目的地大方向對照表（Lo 2026-12-30 批准 TPU 離線預算）：
       tools/build_dest_corridors.py 用尾站座標入 TPU 多邊形預算，
       前端查表優先，關鍵字做後備，兩者都冇先地區待確認。 */
    var destCorridors = {}, splitManualMoved = false;
    /* 同一站柱多個開出總站（Lo 2026-12-30 B11）：常規＋特別班次
       目的地選擇，選特別班次預填右方附加字「特別班次」。 */
    var originChoices = [], selectedOrigin = 0, autoNotePrefill = false;
    /* 套裝站牌（Lo 2026-12-30 部署試用）：一支站柱生成一套。
       開出逐條獨立總站牌往目的地；中途合併巴士站牌（可再分拆）；
       尾站無開出抽落客牌；同路線回頭到站預設不另出落客牌。
       每張保存類型／路線／目的地／附加字／格數／剔選，編輯目前一張，
       站名鐵牌共用。合併一張保留作選項。 */
    var setMode = false, signs = [], activeSign = 0, poleRecords = [];
    /* 站牌款式與類型分開（Lo 2026-12-31）：款式經典紅鐵牌／
       水晶站柱，類型巴士站／總站／落客（多）／落客（個別）。
       巴士站揀格數 1×1 即中間白色內容區置中一個大路線號
       （Lo 2026-12-31：有 1×1 後移除獨立「大數字」類型）。
       揀定水晶後，搜尋站柱、套裝切換、改類型、重新拆牌都不跳回
       經典，要手動下拉先轉款；並記住上次款式。 */
    var currentStyle = "classic";
    try {
        if (localStorage.getItem("waypost-sign-style") === "crystal")
            currentStyle = "crystal";
    } catch (e) {}
    function isCrystal() { return currentStyle === "crystal"; }
    var KIND_NAMES = { stop: "巴士站", terminus: "總站",
        alighting: "落客站", "alighting-route": "落客站" };
    function isOneByOne() {
        return val("signType") === "stop" && val("signCols") === "1x1";
    }
    function makeSign(kind, routeList, destTc, destEn, note) {
        return { kind: kind, routes: routeList.slice(),
            destTc: destTc || "", destEn: destEn || "", note: note || "",
            cols: "0", checked: true, split: false, shared: false,
            splitGroups: [[], []], splitDismissed: false };
    }
    function buildSignsFromRecords(includeReturn) {
        var origins = poleRecords.filter(function (r) { return r.role === "origin"; });
        var originRoutes = {};
        origins.forEach(function (r) { originRoutes[r.route] = 1; });
        /* 起始總站與到達總站相同的多條路線合併一張共享總站牌
           （Lo 2026-12-30，3D／N3D 往慈雲山（中）實物）：
           同目的地同附加字先合併，目的地不同仍逐條獨立；
           目的地空白不合併，避免未知目的地亂併。 */
        var out = [], originGroups = {};
        origins.forEach(function (r) {
            var note = r.special ? "特別班次" : "";
            var key = (r.destTc || r.destEn)
                ? (r.destTc || "") + "|" + (r.destEn || "") + "|" + note
                : "route|" + r.route;
            if (!originGroups[key]) {
                originGroups[key] = makeSign("terminus", [],
                    r.destTc, r.destEn, note);
                out.push(originGroups[key]);
            }
            if (originGroups[key].routes.indexOf(r.route) < 0) {
                originGroups[key].routes.push(r.route);
            }
        });
        out.forEach(function (sg) {
            sg.routes = sortRoutes(sg.routes);
            sg.shared = sg.routes.length > 1;
        });
        var mid = [];
        poleRecords.forEach(function (r) {
            if (r.role === "mid" && mid.indexOf(r.route) < 0) mid.push(r.route);
        });
        if (mid.length) out.push(makeSign("stop", sortRoutes(mid)));
        var tails = [];
        poleRecords.forEach(function (r) {
            if (r.role !== "tail") return;
            if (!includeReturn && originRoutes[r.route]) return;
            if (tails.indexOf(r.route) < 0) tails.push(r.route);
        });
        if (tails.length) {
            /* 多線落客自動格仔（Lo 2026-12-30）：不讓用家再選獨立拆。
               1–3 條同行共享；4–18 條上格格仔一張；19 條以上系統
               自動平均分多張同款格仔牌（每張 ≤18 條，如 19 條分
               10＋9），全部入套裝一併下載，不擠細字。 */
            var sortedTails = sortRoutes(tails);
            var chunks = Math.ceil(sortedTails.length / 18);
            var per = Math.ceil(sortedTails.length / chunks);
            for (var ti = 0; ti < sortedTails.length; ti += per) {
                out.push(makeSign("alighting-route",
                    sortedTails.slice(ti, ti + per)));
            }
        }
        return out;
    }
    /* 套裝清單省略號（Lo 2026-12-30）：主標＋副標兩層，
       副標路線最多列首 3 條＋「…另 N 條」，CSS 省略號保底，
       路線再多都不撐出卡片爆畫面。完整標籤只作 aria／title。 */
    function routeSummary(list) {
        if (!list.length) return "未有路線";
        if (list.length <= 3) return list.length + " 條：" + list.join("、");
        return list.length + " 條：" + list.slice(0, 3).join("、") +
            "…另 " + (list.length - 3) + " 條";
    }
    function signLabelParts(s, i) {
        var main = "第" + (i + 1) + "張・" + (KIND_NAMES[s.kind] || s.kind);
        var sub = routeSummary(s.routes);
        if (s.kind === "terminus") {
            sub = (s.routes.length === 1 ? s.routes[0] : routeSummary(s.routes)) +
                (s.destTc ? " 往" + s.destTc.replace(/\n/g, "") : "") +
                (s.note ? "（" + s.note + "）" : "");
        } else if (s.kind === "alighting") {
            main += "（多路線）";
            sub = s.routes.length ? routeSummary(s.routes) : "不顯示路線號";
        }
        return { main: main, sub: sub };
    }
    function signLabel(s, i) {
        var base = "第" + (i + 1) + "張・" + (KIND_NAMES[s.kind] || s.kind);
        if (s.kind === "terminus") {
            return base + " " + s.routes.join(", ") +
                (s.destTc ? " 往" + s.destTc.replace(/\n/g, "") : "") +
                (s.note ? "（" + s.note + "）" : "");
        }
        if (s.kind === "alighting") return base + "（多路線）";
        return base + " " + s.routes.length + " 條" +
            (s.routes.length ? "：" + s.routes.join("、") : "");
    }
    function captureSign() {
        if (!setMode || !signs[activeSign]) return;
        var s = signs[activeSign];
        s.kind = val("signType");
        s.routes = routes();
        s.destTc = val("signDestTc"); s.destEn = val("signDestEn");
        s.note = val("signRouteNote"); s.cols = val("signCols");
        s.shared = isSharedTerminus();
        s.split = splitMode;
        s.splitGroups = splitGroups.map(function (g) { return g.slice(); });
        s.splitDismissed = splitDismissed;
    }
    function loadSign(i) {
        if (!signs[i]) return;
        activeSign = i;
        var s = signs[i];
        document.getElementById("signType").value =
            (s.kind === "crystal" || s.kind === "big") ? "stop" : s.kind;
        document.getElementById("signRoutes").value = s.routes.join(
            ((s.kind === "alighting-route" && s.routes.length <= 3) ||
             (s.kind === "terminus" && s.shared)) ? ", " : "\n");
        document.getElementById("signDestTc").value = s.destTc;
        document.getElementById("signDestEn").value = s.destEn;
        document.getElementById("signRouteNote").value = s.note;
        document.getElementById("signCols").value =
            s.kind === "big" ? "1x1" : (s.cols || "0");
        originChoices = []; selectedOrigin = 0;
        autoNotePrefill = s.note === "特別班次";
        splitMode = !!s.split && s.kind === "stop";
        splitGroups = (s.splitGroups || [[], []]).map(function (g) {
            return g.slice();
        });
        splitDismissed = !!s.splitDismissed;
        activeSheet = 0; selectedSplitRoute = ""; splitManualMoved = false;
        if (splitMode) refreshSplitLabels();
        if (!splitMode && s.kind === "stop" && s.routes.length > 30 &&
            !splitDismissed) {
            startSplit(); captureSign();
        }
        syncDestFields(); draw();
    }
    function renderSetList() {
        var panel = document.getElementById("signSetPanel");
        if (!panel) return;
        panel.hidden = !setMode;
        if (!setMode) return;
        var hint = document.getElementById("signSetHint");
        if (hint) hint.textContent = "此站柱自動拆成 " + signs.length +
            " 張站牌：開出同目的地合併共享總站牌、不同目的地逐條總站牌、中途合併巴士站牌、尾站落客牌。" +
            "尾站多線落客自動格仔顯示。撳一行切換預覽編輯，剔選決定全部下載包含邊幾張。";
        var list = document.getElementById("signSetList");
        list.textContent = "";
        signs.forEach(function (s, i) {
            var row = document.createElement("div");
            row.className = "sign-set-row";
            var cb = document.createElement("input");
            cb.type = "checkbox"; cb.checked = s.checked;
            cb.setAttribute("aria-label", "包含" + signLabel(s, i));
            cb.addEventListener("change", function () {
                s.checked = cb.checked; syncDestFields();
            });
            var btn = document.createElement("button");
            btn.type = "button";
            var parts = signLabelParts(s, i);
            var mainEl = document.createElement("span");
            mainEl.className = "sign-set-main";
            mainEl.textContent = parts.main;
            var subEl = document.createElement("span");
            subEl.className = "sign-set-sub";
            subEl.textContent = parts.sub;
            btn.appendChild(mainEl); btn.appendChild(subEl);
            btn.title = signLabel(s, i);
            btn.setAttribute("aria-label", signLabel(s, i));
            btn.setAttribute("aria-pressed", i === activeSign ? "true" : "false");
            btn.addEventListener("click", function () {
                captureSign(); loadSign(i);
            });
            row.appendChild(cb); row.appendChild(btn);
            list.appendChild(row);
        });
        /* 清單逾 6 行固定高度內捲，目前一張自動捲到可見，
           頁面不被逐條拆牌拉長。 */
        list.classList.toggle("sign-set-list-scroll", signs.length > 6);
        if (signs.length > 6 && list.children[activeSign]) {
            var rowEl = list.children[activeSign];
            list.scrollTop = Math.max(0, rowEl.offsetTop -
                (list.clientHeight - rowEl.offsetHeight) / 2);
        }
    }
    function rebuildSet() {
        var ret = document.getElementById("signSetReturn");
        signs = buildSignsFromRecords(ret && ret.checked);
        setMode = signs.length > 0;
        if (setMode) loadSign(0);
    }
    var CORRIDORS = [
        ["新界東", ["大美督","梧桐寨","嘉道理農場","古洞北","北潭涌","鳳凰嶺","沙田","馬鞍山","大埔","粉嶺","上水","北區","西貢","火炭","大圍","小瀝源","石門","第一城","禾輋","瀝源","秦石","顯徑","隆亨","美林","美田","大水坑","恆安","耀安","錦英","頌安","利安","烏溪沙","泥涌","西沙","黃泥頭","廣源","穗禾","愉翠","乙明","博康","水泉澳","沙角","新田圍","圓洲角","濱景","欣安","富亨","太和","富善","廣福","大元","汀角","大尾篤","沙頭角","打鼓嶺","聯和墟","祥華","華明","欣盛","清河","天平","彩園","皇后山","山麗","大埔墟","太和","運頭塘","新峰","富蝶","頌雅","水圍","粉嶺站","上水站","羅湖","落馬洲站","科學園","教育大學","中文大學","白石角","大埔工業邨"]],
        ["新界西", ["港珠澳大橋香港口岸","國泰城","航天城","青富苑","青發街","馬灣","屯門","元朗","天水圍","荃灣","葵涌","葵芳","葵興","青衣","深井","汀九","大嶼山","東涌","機場","愉景灣","梅窩","大澳","昂坪","迪士尼","朗屏","屏山","洪水橋","廈村","流浮山","錦田","八鄉","石崗","上村","大棠","新田","落馬洲","皇崗","深圳灣","寶田","良景","田景","建生","兆康","欣田","和田","菁田","富泰","掃管笏","黃金海岸","三聖","置樂","友愛","安定","湖景","蝴蝶","龍門","新墟","大興","山景","景峰","翠寧","澤豐","長青","長亨","長康","青華","翠怡","偉景","藍澄","宏福","荔景","葵盛","石籬","石蔭","梨木樹","象山","大窩口","福來","愉景新城","荃景","麗城","灣景","海濱花園","石圍角","老圍","川龍","大帽山","城門","油柑頭","麗都","浪翠","青龍頭","豪景","大欖","小欖","屯門碼頭","碼頭區","兆麟","三聖邨","海翠","悅湖","新圍苑","大興邨","田景邨","良景邨","建生邨","寶田邨","欣田邨","和田邨","菁田邨","富泰邨","元朗站","朗屏站","天水圍站","兆康站","屯門站","荃灣站","葵芳站","青衣站","東涌站","機場站","天富","天頌","天恩","天慈","天耀","天瑞","天華","天澤","天恒","天逸","天晴","天悅","祖堯","嶺南大學","青山公路"]],
        ["九龍／將軍澳", ["寶林","彩福","樂華","啟業","愛民","康盛花園","富山邨","將軍澳","寶琳","坑口","調景嶺","康城","尚德","廣明","唐明","富康","翠林","景林","欣明","厚德","明德","煜明","顯明","健明","善明","雍明","彩明","維景","峻瀅","清水灣","日出康城","九龍","觀塘","藍田","油塘","秀茂坪","順天","順利","順安","安泰","安達","寶達","彩雲","彩虹","牛頭角","九龍灣","啟德","新蒲崗","鑽石山","黃大仙","慈雲山","樂富","橫頭磡","竹園","天馬","慈正","慈民","慈愛","蒲崗","斧山","坪石","彩霞","佐敦谷","麗港城","匯景","高超","高翔","油麗","油翠","鯉魚門","茶果嶺","廣播道","九龍塘","又一村","石硤尾","深水埗","長沙灣","荔枝角","美孚","旺角","太子","油麻地","佐敦","尖沙咀","紅磡","土瓜灣","何文田","黃埔","九龍城","樂民","馬頭圍","馬頭角","啟晴","德朗","晴朗","宋皇臺","大坑東","南山","白田","澤安","李鄭屋","蘇屋","元州","保安道","海達","海盈","凱樂","凱德","維港灣","奧運","大角咀","櫻桃街","海富","柏景","帝柏","君匯","浪澄","南昌","深旺","通州街","欽州街","西九龍","柯士甸","高鐵","中港城","海港城","天星碼頭","尖沙咀東","紅磡站","九龍站","奧運站","南昌站","美孚站","荔枝角站","長沙灣站","深水埗站","太子站","旺角站","油麻地站","佐敦站","尖沙咀站","黃大仙站","鑽石山站","彩虹站","九龍灣站","牛頭角站","觀塘站","藍田站","油塘站","調景嶺站","將軍澳站","坑口站","寶琳站","康城站","啟德站","宋皇臺站","土瓜灣站","何文田站","黃埔站","平田","德田","康華","康逸","啟田","藍田站","科技大學","浸會大學","理工大學","城市大學","都會大學"]],
        ["港島", ["中環","上環","西環","堅尼地城","金鐘","灣仔","銅鑼灣","天后","炮台山","北角","鰂魚涌","太古","西灣河","筲箕灣","柴灣","小西灣","杏花邨","跑馬地","大坑","渣甸山","寶馬山","雲景","柏架山","康怡","康山","太古城","愛秩序灣","阿公岩","明華","耀東","興東","東熹","峰華","環翠","茵翠","翠灣","藍灣","富欣","香港仔","鴨脷洲","利東","海怡","田灣","華富","華貴","薄扶林","瑪麗醫院","沙灣","數碼港","貝沙灣","赤柱","石澳","大浪灣","淺水灣","深水灣","壽臣山","黃泥涌","大潭","紅山","陽明","畢拉山","山頂","太平山","寶雲道","司徒拔","摩理臣山","禮頓山","掃桿埔","大球場","維園","興發街","清風街","英皇道","電氣道","渣華道","春秧街","糖水道","北角碼頭","健康村","模範邨","丹拿山","寶峰園","天后廟道","炮台山道","中環站","金鐘站","灣仔站","銅鑼灣站","天后站","炮台山站","北角站","鰂魚涌站","太古站","西灣河站","筲箕灣站","柴灣站","杏花邨站","堅尼地城站","香港大學站","西營盤站","上環站","海洋公園","黃竹坑","利東站","海怡半島","會展","會展站","灣仔北","中環碼頭","西區海底隧道"]]
    ];
    function corridorOfDest(dest) {
        if (destCorridors[dest]) return destCorridors[dest];
        /* 最長關鍵字優先（2026-12-30）：「天水圍」勝「水圍」、
           「黃大仙」勝「廣源」，不再因子字串先命中判錯大方向。 */
        var best = "", bestLen = 0;
        for (var i = 0; i < CORRIDORS.length; i++) {
            var kws = CORRIDORS[i][1];
            for (var j = 0; j < kws.length; j++) {
                if (kws[j].length > bestLen && dest.indexOf(kws[j]) >= 0) {
                    best = CORRIDORS[i][0]; bestLen = kws[j].length;
                }
            }
        }
        return best;
    }
    function corridorOf(route) {
        var info = routeDests[route] || {};
        var dests = info.all && info.all.length ? info.all : (info.tc ? [info.tc] : []);
        var found = {};
        dests.forEach(function (d) {
            var c = corridorOfDest(d || "");
            if (c) found[c] = 1;
        });
        var keys = Object.keys(found);
        /* 同路線多目的地屬不同大方向：不按第一筆亂分，
           標地區待確認由用家手動移組（2026-12-30）。 */
        return keys.length === 1 ? keys[0] : "";
    }
    function splitLabelFor(group, idx) {
        var counts = {};
        group.forEach(function (r) {
            var c = corridorOf(r);
            if (c) counts[c] = (counts[c] || 0) + 1;
        });
        var labels = Object.keys(counts).sort(function (a, b) {
            return counts[b] - counts[a];
        });
        if (!labels.length) return idx === 0 ? "第一張" : "第二張";
        /* 標籤按本張實際包含方向寫，溢出／手動移組後即時更新，
           不再標少數方向誤導（2026-12-30）。 */
        return "往" + labels.slice(0, 3).join("／") +
            (labels.length > 3 ? "等方向" : "");
    }
    function refreshSplitLabels() {
        splitLabels = splitGroups.map(function (g, i) {
            return splitLabelFor(g, i);
        });
        splitUnknown = routes().filter(function (r) { return !corridorOf(r); });
    }
    function gridForCount(count) {
        if (count <= 4) return [2, 2];
        if (count === 6) return [3, 2];
        if (count <= 9) return [3, 3];
        if (count === 11) return [3, 4];
        if (count <= 13) return [4, 4];
        if (count <= 20) return [4, 5];
        if (count === 24) return [4, 6];
        return [6, 5];
    }
    function autoSplitGroups(list) {
        var by = {}, unknown = [];
        list.forEach(function (r) {
            var c = corridorOf(r);
            if (c) (by[c] = by[c] || []).push(r); else unknown.push(r);
        });
        var labels = Object.keys(by);
        if (!labels.length) {
            var sorted = sortRoutes(list);
            var half = Math.ceil(sorted.length / 2);
            return { groups: [sorted.slice(0, half), sorted.slice(half)],
                     labels: ["第一張", "第二張"], unknown: list.slice() };
        }
        /* 走廊群集整組分配兩張：先求每張不超過 20 條，
           其次較大一張盡量細；不為平均而拆散同一大方向。 */
        var best = null;
        for (var mask = 0; mask < (1 << labels.length); mask++) {
            var bins = [[], []], binLabels = [[], []];
            labels.forEach(function (label, i) {
                var b = (mask >> i) & 1;
                bins[b] = bins[b].concat(by[label]);
                binLabels[b].push(label);
            });
            var overflow = Math.max(0, bins[0].length - 20) +
                           Math.max(0, bins[1].length - 20);
            var maxSize = Math.max(bins[0].length, bins[1].length);
            var diff = Math.abs(bins[0].length - bins[1].length);
            var score = [overflow, maxSize, diff];
            if (!best || score[0] < best.score[0] ||
                (score[0] === best.score[0] && (score[1] < best.score[1] ||
                 (score[1] === best.score[1] && score[2] < best.score[2])))) {
                best = { groups: bins, binLabels: binLabels, score: score };
            }
        }
        var groups = best.groups;
        unknown.forEach(function (r) {
            groups[groups[0].length <= groups[1].length ? 0 : 1].push(r);
        });
        /* 單一大方向已超過 20 條：由較多一張移尾段去另一張，
           直至每張不超過 20 條（用家可再手動移組）。 */
        groups = groups.map(function (g) { return sortRoutes(g); });
        var guard = 0;
        while (guard++ < 100) {
            var big = groups[0].length >= groups[1].length ? 0 : 1;
            var small = 1 - big;
            if (groups[big].length <= 20 || groups[small].length >= 20) break;
            groups[small].push(groups[big].pop());
            groups[small] = sortRoutes(groups[small]);
        }
        var outLabels = groups.map(function (g, i) {
            return splitLabelFor(g, i);
        });
        return { groups: groups, labels: outLabels,
                 unknown: list.filter(function (r) { return !corridorOf(r); }) };
    }
    function startSplit() {
        var list = routes();
        if (list.length < 2) return;
        var res = autoSplitGroups(list);
        splitGroups = res.groups;
        splitLabels = res.labels;
        splitUnknown = res.unknown;
        splitMode = true;
        splitManualMoved = false;
        splitDismissed = false;
        activeSheet = 0;
        selectedSplitRoute = "";
    }
    function reconcileSplit() {
        if (!splitMode) return;
        var list = routes();
        if (list.length < 2) { splitMode = false; return; }
        var seen = {};
        splitGroups = splitGroups.map(function (g) {
            return g.filter(function (r) {
                if (list.indexOf(r) < 0 || seen[r]) return false;
                seen[r] = 1; return true;
            });
        });
        list.forEach(function (r) {
            if (seen[r]) return;
            splitGroups[splitGroups[0].length <= splitGroups[1].length ? 0 : 1].push(r);
            seen[r] = 1;
            if (!corridorOf(r) && splitUnknown.indexOf(r) < 0) splitUnknown.push(r);
        });
        splitGroups = splitGroups.map(function (g) { return sortRoutes(g); });
        refreshSplitLabels();
    }
    function sheetRoutes(sheet) {
        if (!splitMode) return routes();
        var idx = sheet == null ? activeSheet : sheet;
        return (splitGroups[idx] || []).slice();
    }
    /* 路線排序（Lo 2026-12-29）：先按數字大小，數字相同按尾字母順序
       （無尾字母在先，如 26 先於 26X；87D 先於 87E）；
       通宵 N 車放常規路線之後，N 車之間同樣按數字及尾字母排。
       前置字母（A／E／P 等）不另分組，按其數字排，數字及尾字母
       相同時無前置字母在先、其後按前置字母順序。 */
    function routeSortKey(route) {
        var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(route);
        if (!m) return [2, 0, route, ""];
        var overnight = /^N[A-Z]?\d/.test(route) ? 1 : 0;
        return [overnight, parseInt(m[2], 10), m[3], m[1]];
    }
    function sortRoutes(list) {
        return list.map(function (route, i) {
            return { route: route, i: i, key: routeSortKey(route) };
        }).sort(function (a, b) {
            for (var k = 0; k < a.key.length; k++) {
                if (a.key[k] < b.key[k]) return -1;
                if (a.key[k] > b.key[k]) return 1;
            }
            return a.i - b.i;
        }).map(function (x) { return x.route; });
    }
    function loadLogo() {
        return fetch("assets/kmb-logo.svg").then(function (r) { return r.text(); })
            .then(function (svg) {
                var white = svg.replace(/fill:#[0-9a-fA-F]{6}/g, "fill:#ffffff");
                return new Promise(function (res) {
                    var img = new Image();
                    img.onload = function () {
                        logo = img;
                        /* 水晶款主標誌預裁加透明邊：陰影唔會俾
                           裁切框底邊／右邊切成直線硬邊 */
                        var c = document.createElement("canvas");
                        c.width = (177 + 20) * 4; c.height = (49 + 20) * 4;
                        c.getContext("2d").drawImage(img, 0, 0, 177, 49,
                            40, 40, 177 * 4, 49 * 4);
                        logoMain = c;
                        res();
                    };
                    img.onerror = function () { res(); };
                    img.src = "data:image/svg+xml;charset=utf-8," +
                        encodeURIComponent(white);
                });
            }).catch(function () {});
    }
    function fitFont(text, maxW, base, weight, family) {
        var size = base;
        ctx.font = weight + " " + size + "px " + family;
        while (size > 10 && ctx.measureText(text).width > maxW) {
            size -= 2;
            ctx.font = weight + " " + size + "px " + family;
        }
        return size;
    }
    /* 長名自動分行：按字（中文）／詞（英文）斷行，最多兩行，
       仍太闊就縮字。回傳 {lines, size}。 */
    function wrapFit(text, maxW, base, weight, family) {
        var size = base;
        function width(t, sz) { ctx.font = weight + " " + sz + "px " + family; return ctx.measureText(t).width; }
        if (width(text, size) <= maxW) return { lines: [text], size: size };
        var units = /\s/.test(text.trim()) ? text.trim().split(/\s+/) : text.split("");
        var sep = /\s/.test(text.trim()) ? " " : "";
        var best = null;
        for (var i = 1; i < units.length; i++) {
            var a = units.slice(0, i).join(sep), b = units.slice(i).join(sep);
            var w = Math.max(width(a, size), width(b, size));
            if (!best || w < best.w) best = { lines: [a, b], w: w };
        }
        if (!best) best = { lines: [text], w: width(text, size) };
        while (size > 10 && best.w > maxW) { size -= 1; best.w = Math.max.apply(null, best.lines.map(function(l){return width(l,size);})); }
        return { lines: best.lines, size: size };
    }

    /* 前往總站分行／壓字（Lo 2026-12-31）：中文、英文分拆獨立
       處理，英文分行不掛鈎迫中文分行，中文一行放得落就一行。
       太長先自動橫向壓字入白色內容格，不爆出格外；壓至下限
       仍太長才按該語言本身分行（括號補充整段落下一行、英文
       按詞斷行）。用家手動分行後逐行判斷：該行放得落即回復
       不壓字，仍太長只壓該行。自動分行結果如實寫回編輯格。 */
    var DEST_TC_FAM = "'TW-Kai','DFKai-SB','Noto Serif TC',serif";
    var DEST_EN_FAM = "'Liberation Sans',Arial,sans-serif";
    /* 往總站中文放大（Lo 2026-12-30 先試部署，不合可回復）：
       中文基準 15→20mm 封頂，英文 12→10mm 先縮讓位，
       不再中英文整塊同比例縮細拖累中文。回復舊字級只需
       將此兩常數改回 15／12 並還原 destBlockH 行距邏輯。 */
    var DEST_TC_BASE = 20, DEST_EN_BASE = 10;
    /* 白格闊 154mm，目的地左右各留 7mm；壓字下限約 0.65，
       超出先適度縮字級再壓，極端長行最後仍壓至剛好入格，
       永不爆出白色內容格。 */
    var DEST_MAX_W_MM = 140, DEST_CONDENSE_MIN = 0.65;
    function textWidth(text, size, weight, family) {
        ctx.font = weight + " " + size + "px " + family;
        return ctx.measureText(text).width;
    }
    function fitLines(lines, maxW, base, weight, family, minSize) {
        var size = base;
        while (size > minSize && lines.some(function (l) {
            return textWidth(l, size, weight, family) > maxW;
        })) size -= 0.5;
        return size;
    }
    /* 目的地字級：容許橫向壓至 0.65 才縮字級，保留字高；
       中英各自呼叫、各自縮壓，互不掛鈎。 */
    function fitDestSize(lines, maxW, base, weight, family, minSize) {
        return fitLines(lines, maxW / DEST_CONDENSE_MIN,
            base, weight, family, minSize);
    }
    function destCondense(line, size, weight, family, maxW) {
        var w = textWidth(line, size, weight, family);
        return w > maxW ? maxW / w : 1;
    }
    function drawDestLine(line, cx, y, size, weight, family, maxW) {
        var scaleX = destCondense(line, size, weight, family, maxW);
        ctx.save();
        ctx.translate(cx, y);
        ctx.scale(scaleX, 1);
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.font = weight + " " + size + "px " + family;
        ctx.fillText(line, 0, 0);
        ctx.restore();
        return scaleX;
    }
    function wrapDestTc(raw) {
        var text = String(raw || "").replace(/\s+/g, "").trim();
        if (!text) return [];
        if (text.indexOf("往") !== 0) text = "往" + text;
        var maxW = DEST_MAX_W_MM * MM;
        /* 中文獨立判斷：壓至約 0.62 仍可一行就不分行，
           不因英文長／分行而強行跟住分行。 */
        if (textWidth(text, DEST_TC_BASE * MM, "400", DEST_TC_FAM) <=
            maxW / 0.62) return [text];
        /* 括號補充（如（循環線））整段分行，優先於平均斷字 */
        var paren = text.indexOf("（");
        if (paren >= 3) return [text.slice(0, paren), text.slice(paren)];
        var best = null;
        for (var i = 2; i < text.length; i++) {
            var a = text.slice(0, i), b = text.slice(i);
            var w = Math.max(textWidth(a, DEST_TC_BASE * MM, "400", DEST_TC_FAM),
                             textWidth(b, DEST_TC_BASE * MM, "400", DEST_TC_FAM));
            var score = w + (b.length === 1 ? 20 * MM : 0);
            if (!best || score < best.score) best = { lines: [a, b], score: score };
        }
        return best ? best.lines : [text];
    }
    function wrapDestEn(raw) {
        var text = String(raw || "").replace(/\s+/g, " ").trim().toUpperCase();
        if (!text) return [];
        if (!/^TO\s/.test(text)) text = "TO " + text;
        var maxW = DEST_MAX_W_MM * MM;
        /* 英文獨立判斷：縮至下限 7.8mm 再壓至約 0.65 放得落
           就保持一行壓字（如 268 長英文名），再長才英文分行。 */
        if (textWidth(text, 7.8 * MM, "700", DEST_EN_FAM) <=
            maxW / DEST_CONDENSE_MIN) return [text];
        var paren = text.indexOf(" (");
        if (paren > 3) return [text.slice(0, paren), text.slice(paren + 1)];
        var words = text.split(" "), best = null;
        for (var i = 2; i < words.length; i++) {
            var a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
            var w = Math.max(textWidth(a, DEST_EN_BASE * MM, "700", DEST_EN_FAM),
                             textWidth(b, DEST_EN_BASE * MM, "700", DEST_EN_FAM));
            if (!best || w < best.w) best = { lines: [a, b], w: w };
        }
        return best ? best.lines : [text];
    }
    /* 將自動分行如實列回編輯格；用家已自行分行則保留其行數 */
    function normalizeDestFields() {
        [["signDestTc", wrapDestTc], ["signDestEn", wrapDestEn]].forEach(function (pair) {
            var el = document.getElementById(pair[0]);
            if (!el) return;
            var raw = el.value;
            if (/\n/.test(raw.trim())) {
                el.value = raw.split(/\n+/).map(function (l) { return l.trim(); })
                    .filter(Boolean).join("\n");
            } else {
                el.value = pair[1](raw).join("\n");
            }
        });
    }
    function roundRectPath(x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }
    /* 路線號用 Oswald Medium 500（數字 1 無底橫，Lo 2026-12-29 選用）；
       其他英文維持 Archivo Narrow。數字後字母約六成高、貼底線；整體貼下格線。
       數字大小只按前置字母＋數字本身決定，不因尾字母縮細：
       如 101R 的 101 與 101 同大，整體左移留位給細 R。
       連同尾字母超出格仔實闊時只橫向壓窄入格，數字高度不變。
       水晶款可另指定字體組合：路線號 Figtree Bold 橫壓 83%
       （Lo 2027-01-01 兩度更正：原版數字 1 無底橫線、斜旗帶弧度，
       2 字左下斜順直無曲彎。Liberation／Arial 系 1 有底橫、
       Roboto 斜旗直線、Public Sans 2 字斜畫有曲彎，均不合用；
       Figtree 兩點都做到）、尾字母放大，P／B／C 等
       大寫、x 小寫。 */
    function drawRoute(route, cx, bottom, cellW, maxH, color, fillRatio, uniformSize, opts) {
        opts = opts || {};
        var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(route);
        var fam = opts.family || "'Oswald','Archivo Narrow','Arial Narrow',sans-serif";
        var weight = opts.weight || "500";
        var suffix = m && m[3] ? (opts.crystalSuffix
            ? m[3].replace(/X/g, "x")
            : opts.lowerSuffix ? m[3].toLowerCase() : m[3]) : "";
        /* 水晶尾字母（Lo 2027-01-01）：x 最高點要到 8 字上圓
           圓心高度。小寫 x 字高只約字體大小一半，故字級比例
           要過 1 先達到數字高約八成；大寫尾字母增至 82%。 */
        var suffixRatio = opts.crystalSuffix
            ? (/^[a-z]+$/.test(suffix) ? 1.12 : 0.82)
            : (opts.suffixRatio || 0.6);
        var size = maxH;
        var maxW = cellW * fillRatio;
        function mainWidth(s) {
            ctx.font = weight + " " + s + "px " + fam;
            return ctx.measureText(m ? m[1] + m[2] : route).width;
        }
        function suffixWidth(s) {
            if (!m || !m[3]) return 0;
            ctx.font = weight + " " + Math.round(s * suffixRatio) + "px " + fam;
            return ctx.measureText(suffix).width;
        }
        if (uniformSize) size = uniformSize;
        else while (size > 12 && mainWidth(size) > maxW) size -= 2;
        var pad = Math.max(2, cellW * (opts.padRatio || 0.015));
        ctx.fillStyle = color;
        ctx.textBaseline = "alphabetic";
        if (!m) {
            ctx.save();
            ctx.translate(cx, bottom);
            ctx.scale(Math.min(opts.condense || 1,
                (cellW - pad * 2) / Math.max(1, mainWidth(size))), 1);
            ctx.font = weight + " " + size + "px " + fam;
            ctx.textAlign = "center";
            ctx.fillText(route, 0, 0);
            ctx.restore();
            return;
        }
        var mainW = mainWidth(size);
        var total = mainW + suffixWidth(size);
        var scaleX = Math.min(opts.condense || 1,
            (cellW - pad * 2) / total);
        var placed = total * scaleX;
        var x = cx - placed / 2;
        x = Math.max(cx - cellW / 2 + pad,
            Math.min(x, cx + cellW / 2 - pad - placed));
        ctx.save();
        ctx.translate(x, bottom);
        ctx.scale(scaleX, 1);
        ctx.textAlign = "left";
        ctx.font = weight + " " + size + "px " + fam;
        ctx.fillText(m[1] + m[2], 0, 0);
        ctx.font = weight + " " + Math.round(size * suffixRatio) + "px " + fam;
        ctx.fillText(suffix, mainW, 0);
        ctx.restore();
    }
    /* 路線格底色判定（Lo 2026-12-29，龍運色 2026-12-30）：
       P960／P968 專屬香檳金，優先於西隧綠；
       龍運 NA 線黑底黃字，優先於一般通宵黑底白字；
       通宵線黑底，優先於隧道色（如 N121 經紅隧仍黑格）；
       龍運 E 線橙底白字、S 線橙底深藍字、A 線深藍底黃字、
       R 線淺藍底白字、博覽館 X 線紫底黃字
       （按實物站牌相：E43／S64P／S1／A43／R33／NA33／X47）；
       經西隧綠底；經紅隧／東隧紅底；普通線純白底黑字。
       隧道路線由每日匯出器按實際停靠「西隧轉車站／紅隧轉車站／
       東隧轉車站」生成 assets/route-sign-colors.json，不按路線號估。
       站柱資料屬九巴／龍運，A／E／S 開頭即龍運機場／對外／
       機場穿梭線；SP 等特別線不屬 S 線，不套橙底。
       博覽館 X 線只限 X1／X33／X34／X36／X40／X41／X43／X47／X48，
       九巴特快 X6C／X42C／X42P／X89D 不套紫底；
       R8 為城巴迪士尼線，淺藍底深藍字，與龍運 R33／R42 白字分開。 */
    function contrastFg(hex) {
        var m = /^#([0-9a-f]{6})$/i.exec(hex || "");
        if (!m) return "#111111";
        var n = parseInt(m[1], 16);
        var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
        var lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        return lum > 0.62 ? "#111111" : "#ffffff";
    }
    var LWB_ORANGE = "#f26522", LWB_BLUE = "#003087", LWB_YELLOW = "#ffe600",
        LWB_LIGHT_BLUE = "#0096d6", LWB_PURPLE = "#6d1f8c";
    function autoCellStyle(route) {
        if (/^(P960|P968)$/.test(route)) return { bg: "#b9975b", fg: "#ffffff" };
        if (/^NA\d/.test(route)) return { bg: "#111111", fg: LWB_YELLOW };
        if (/^R8$/.test(route)) return { bg: LWB_LIGHT_BLUE, fg: LWB_BLUE };
        if (/^R\d/.test(route)) return { bg: LWB_LIGHT_BLUE, fg: "#ffffff" };
        if (/^X(1|33|34|36|40|41|43|47|48)$/.test(route))
            return { bg: LWB_PURPLE, fg: LWB_YELLOW };
        if (/^N[A-Z]?\d/.test(route)) return { bg: "#111111", fg: "#ffffff" };
        if (/^E\d/.test(route)) return { bg: LWB_ORANGE, fg: "#ffffff" };
        if (/^S\d/.test(route)) return { bg: LWB_ORANGE, fg: LWB_BLUE };
        if (/^A\d/.test(route)) return { bg: LWB_BLUE, fg: LWB_YELLOW };
        if (routeColors.green[route]) return { bg: "#009a44", fg: "#ffffff" };
        if (routeColors.red[route]) return { bg: "#e60012", fg: "#ffffff" };
        return { bg: "#ffffff", fg: "#111111" };
    }
    function cellStyle(route) {
        var custom = routeColorOverrides[route];
        if (custom) {
            /* 手動揀返自動判定底色時保留自動字色，
               令 S 線橙底仍深藍字、A 線深藍底仍黃字 */
            var auto = autoCellStyle(route);
            if (custom.toLowerCase() === auto.bg) return auto;
            return { bg: custom, fg: contrastFg(custom) };
        }
        return autoCellStyle(route);
    }
    function loadRouteColors() {
        return fetch("assets/route-sign-colors.json", { cache: "no-cache" })
            .then(function (r) {
                if (!r.ok) throw new Error("HTTP " + r.status);
                return r.json();
            }).then(function (data) {
                ["green", "red"].forEach(function (key) {
                    routeColors[key] = {};
                    (data[key] || []).forEach(function (route) {
                        routeColors[key][String(route).toUpperCase()] = true;
                    });
                });
                routeColorsReady = true;
                renderRouteColorEditors(true);
                draw();
            }).catch(function () {
                routeColorsReady = false;
                renderRouteColorEditors(true);
                draw();
            });
    }

    function drawCrystal(list, kind) {
        /* 水晶站柱（Lo 2026-12-31）：同一長方形架構，上方透明牌
           紅圓、中間白色幼條右方站柱編號、下方銀色站名條英左中右
           成組置中。款式與類型分開：中間白色內容格仿照經典紅鐵牌
           各類型重現——一般路線格、落客站（多路線）一大格落客字、
           落客站（個別）上格路線（1–3 條同行、4–18 條上格格仔）
           下格落客字；總站直接用 1×1 一個大路線號（共享總站
           同行並列置中），不寫總站字眼、不加往／TO 目的地
           （Lo 2027-01-01，301 海底隧道原版相）；
           巴士站揀 1×1 同樣置中一個大路線號。
           格數組合與紅鐵牌一致（水晶單路線直接 1×1）：2–4 條 2×2、6 條 3×2、
           5、7–9 條 3×3、11 條 3×4、10、12、13 條 4×4、
           14–20 條4×5、24 條4×6、
           21–23 及 25–30 條6×5，
           手動格數及分拆兩張同樣適用，不再限九宮格最多 12 條。
           紙上立體感以漸變、斜反光、厚度邊、投影及四角螺絲模擬。 */
        var fx = 10 * MM, fy = 20 * MM, fw = 190 * MM;
        var topH = 190 * MM, stripH = 8 * MM, nameH = 22 * MM;
        var totalH = topH + stripH + nameH;
        var shared = kind === "terminus" && isSharedTerminus();
        /* 總站開出直接 1×1（Lo 2027-01-01）：單條總站唔使
           揀格數，成格一個大路線號，無往／TO 下格。 */
        /* 水晶單路線直接 1×1（Lo 2027-01-01）：巴士站得
           一條路線時自動一大格大路線號，不用 2×2 四分一格；
           手動揀咗其他格數就跟手動。 */
        var oneByOne = !splitMode &&
            ((kind === "stop" && (val("signCols") === "1x1" ||
                (list.length <= 1 && val("signCols") === "0"))) ||
             (kind === "terminus" && list.length <= 1));
        var single = kind === "alighting" || kind === "alighting-route" ||
            oneByOne || (kind === "terminus" &&
            (list.length <= 1 || shared));
        var manual = (!single && !splitMode)
            ? /^(\d+)x(\d+)$/.exec(val("signCols")) : null;
        var cols = 1, rows = 1;
        if (!single) {
            var g = manual ? [parseInt(manual[1], 10), parseInt(manual[2], 10)]
                : gridForCount(Math.max(1, list.length));
            cols = g[0]; rows = g[1];
        }
        var aGrid = null;
        if (kind === "alighting-route" && list.length > 3) {
            aGrid = list.length <= 4 ? [2, 2] : list.length <= 6 ? [3, 2] :
                list.length <= 8 ? [4, 2] : list.length <= 10 ? [5, 2] :
                list.length <= 12 ? [6, 2] : list.length <= 15 ? [5, 3] : [6, 3];
        }
        var gridAutoText = document.getElementById("signGridAutoText");
        if (gridAutoText) gridAutoText.textContent =
            kind === "terminus" && shared
                ? "共享總站：一大格同行顯示，下格目的地中英。"
                : kind === "terminus" && oneByOne
                ? "總站：1×1・上格大路線號，下格目的地中英。"
                : oneByOne ? "1×1・白色內容格只顯示一個大路線號。" :
            kind === "alighting" ? "一大格固定（落客站多路線）。" :
            kind === "alighting-route" && aGrid
                ? "上格自動格仔（最多 6×3），下格落客字不退讓。" :
            single ? "一大格固定。" :
            splitMode ? "分拆兩張：本張 " +
                cols + "×" + rows + "・" + list.length + " 條路線。" :
            manual ? "手動：" + cols + "×" + rows :
            "自動：" + cols + "×" + rows + "・" + list.length + " 條路線";
        var status = document.getElementById("signGridStatus");
        if (status) {
            if (oneByOne && list.length > 1) {
                status.textContent = "警告：1×1 只可顯示 1 條路線，現有 " +
                    list.length + " 條；請只輸入一條路線，或改用較大格數組合。";
            } else if (!single && list.length > cols * rows) {
                status.textContent = "警告：" + (splitMode ? "本張" : "") +
                    cols + "×" + rows + " 只可顯示 " + (cols * rows) +
                    " 條路線，現有 " + list.length + " 條，未顯示 " +
                    (list.length - cols * rows) + " 條。請" +
                    (splitMode ? "移去另一張" : "分拆成多張站牌") +
                    "，或改用較大格數組合。";
            } else if (kind === "alighting-route" && list.length > 18) {
                status.textContent = "警告：個別落客站現有 " + list.length +
                    " 條路線，上格格仔最多顯示 18 條，未顯示 " +
                    (list.length - 18) + " 條；請分多張製作，避免下載截斷版。" +
                    "（搜尋載入站柱時系統會自動平均分張。）";
            } else if (kind === "alighting-route" && list.length > 3) {
                status.textContent = "多線落客自動改用上格格仔顯示（" +
                    list.length + " 條）；下格「落客站 ALIGHTING ONLY」" +
                    "大小、位置、行距不變。";
            } else if (shared && list.length > 3) {
                status.textContent = "提示：共享總站牌現有 " + list.length +
                    " 條路線同行顯示，字級會縮細；如目的地不同，請改為每行一條或分開製作。";
            } else if (kind === "stop" && !list.length) {
                status.textContent = "水晶站柱請先輸入路線號。";
            } else if (kind !== "alighting" && !oneByOne && list.length && !routeColorsReady) {
                status.textContent = "隧道底色資料載入中或載入失敗；" +
                    "未載入前經隧道路線暫以純白格顯示。";
            } else status.textContent = "";
        }
        setGroup("水晶站柱陰影");
        ctx.fillStyle = "rgba(0,0,0,0.16)";
        ctx.fillRect(fx + 3 * MM, fy + 4 * MM, fw, totalH);
        ctx.fillStyle = "rgba(0,0,0,0.10)";
        ctx.fillRect(fx + 6 * MM, fy + 7 * MM, fw, totalH);
        setGroup("水晶站柱厚度");
        ctx.fillStyle = "#8fa3ad";
        ctx.beginPath();
        ctx.moveTo(fx + fw, fy); ctx.lineTo(fx + fw + 2.2 * MM, fy + 2.2 * MM);
        ctx.lineTo(fx + fw + 2.2 * MM, fy + totalH + 2.2 * MM);
        ctx.lineTo(fx + fw, fy + totalH); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#71858f";
        ctx.beginPath();
        ctx.moveTo(fx, fy + totalH); ctx.lineTo(fx + fw, fy + totalH);
        ctx.lineTo(fx + fw + 2.2 * MM, fy + totalH + 2.2 * MM);
        ctx.lineTo(fx + 2.2 * MM, fy + totalH + 2.2 * MM);
        ctx.closePath(); ctx.fill();
        setGroup("水晶透明牌");
        var grad = ctx.createLinearGradient(fx, fy, fx + fw, fy + topH);
        grad.addColorStop(0, "#eef6f8");
        grad.addColorStop(0.45, "#d7e5ea");
        grad.addColorStop(1, "#b9cbd3");
        ctx.fillStyle = grad;
        ctx.fillRect(fx, fy, fw, topH);
        var cx = fx + fw / 2, cy = fy + topH / 2, R = 86 * MM;
        /* 紅圓本身無陰影（Lo 2027-01-01）：只有九巴標誌同
           白色內容格有陰影托住。 */
        setGroup("水晶紅圓");
        ctx.fillStyle = val("signCircleColor");
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
        setGroup("水晶反光");
        ctx.save();
        ctx.beginPath(); ctx.rect(fx, fy, fw, topH); ctx.clip();
        ctx.fillStyle = "rgba(255,255,255,0.20)";
        ctx.beginPath();
        ctx.moveTo(fx + 18 * MM, fy + topH);
        ctx.lineTo(fx + 82 * MM, fy);
        ctx.lineTo(fx + 118 * MM, fy);
        ctx.lineTo(fx + 54 * MM, fy + topH);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.12)";
        ctx.beginPath();
        ctx.moveTo(fx + 126 * MM, fy + topH);
        ctx.lineTo(fx + 174 * MM, fy);
        ctx.lineTo(fx + 190 * MM, fy);
        ctx.lineTo(fx + 142 * MM, fy + topH);
        ctx.closePath(); ctx.fill();
        ctx.restore();
        /* 中間白色內容格：固定位置大小，內容按類型仿經典款。
           白格四角必須留喺紅圓內（Lo 2026-12-31）：圓心
           (cx, fy+95mm)、半徑 86mm；白格 128×96mm、上邊
           fy+48mm，四角距圓心約 79–81mm，連右下投影
           （+1.5/+2mm）約 83mm，仍在圓內，四邊留紅邊。 */
        var gw = 128 * MM, gx = cx - gw / 2;
        var gy = fy + 48 * MM, gh = 96 * MM;
        /* 標誌按 Lo 指示由 88mm 縮細 10% 至 79.2mm，
           2027-01-01 再縮細 5% 至 75.24mm，維持原來
           中間點：原中心位於白格上邊以上 2mm 加原高度
           一半。與白格一樣以右下投影營造浮空感。 */
        setGroup("水晶路線格陰影");
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        ctx.fillRect(gx + 1.5 * MM, gy + 2 * MM, gw, gh);
        setGroup("水晶白色內容格");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(gx, gy, gw, gh);
        var routeFam = "'Figtree','Liberation Sans',Arial,sans-serif";
        /* B 字體組合（Lo 2026-12-31 批准，2027-01-01 路線號改
           Figtree Bold）：橫壓 83%，尾字母放大、P／B／C
           等大寫、x 小寫（x 最高點約到 8 字上圓圓心）。
           字級按橫壓後實際佔位決定；路線號整體向內縮細
           （Lo 2027-01-01 對比文化中心原版：3×3 數字高約佔
           格高一半，唔係貼滿格仔），四位路線兩邊各留格闊
           約 9% 空白。routeWidth 即實際佔位闊度。 */
        var crystalRouteOpts = { family: routeFam, weight: "700",
            condense: 0.83, crystalSuffix: true };
        function routeRawWidth(route, size) {
            var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(route);
            ctx.font = "700 " + size + "px " + routeFam;
            var w = ctx.measureText(m ? m[1] + m[2] : route).width;
            if (m && m[3]) {
                var sfx = m[3].replace(/X/g, "x");
                var sfxRatio = /^[a-z]+$/.test(sfx) ? 1.12 : 0.82;
                ctx.font = "700 " + Math.round(size * sfxRatio) + "px " + routeFam;
                w += ctx.measureText(sfx).width;
            }
            return w;
        }
        function routeWidth(route, size) {
            return routeRawWidth(route, size) * 0.83;
        }
        function capOf(size) {
            var prev = ctx.textBaseline;
            ctx.textBaseline = "alphabetic";
            ctx.font = "700 " + size + "px " + routeFam;
            var asc = ctx.measureText("B8").actualBoundingBoxAscent;
            ctx.textBaseline = prev;
            return (asc >= size * 0.55 && asc <= size * 0.90)
                ? asc : size * 0.72;
        }
        /* 路線格仔：底色不貼格線、四邊露白（Lo 2026-12-31
           澄清「唔要貼格線，要露白底」）。色格橫向內縮與
           經典款一致：min(1.4mm, 格闊 4.5%, 格高 4.5%)；
           色格高度按格仔比例定，唔係跟路線號字高
           （Lo 2027-01-01 更正）：色格闊高比約 1.55:1，
           置中上下露白。咁 104／117 大格係中間橫帶，
           4×4 密集格就近滿格只留幼白邊，兩張原版相
           同一條規則。普通白底路線不畫色格。 */
        function drawCells(cellList, x0, y0, w0, h0, c, r) {
            var cellW = w0 / c, cellH = h0 / r;
            var size = Math.min(cellH * 0.68, 32 * MM);
            while (size > 12 && cellList.slice(0, c * r).some(function (route) {
                return routeWidth(route, size) > cellW * 0.82;
            })) size -= 2;
            var i, x, y, route, st;
            var inset = Math.min(1.4 * MM, cellW * 0.045, cellH * 0.045);
            for (i = 0; i < c * r; i++) {
                x = x0 + (i % c) * cellW;
                y = y0 + Math.floor(i / c) * cellH;
                route = cellList[i];
                setGroup("水晶路線格");
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(x, y, cellW, cellH);
                if (route && cellStyle(route).bg !== "#ffffff") {
                    var cap = capOf(size);
                    var bandH = Math.min(cellH - inset * 2, Math.max(
                        (cellW - inset * 2) / 1.55,
                        cap + Math.max(5 * MM, cap * 0.45)));
                    ctx.fillStyle = cellStyle(route).bg;
                    ctx.fillRect(x + inset, y + (cellH - bandH) / 2,
                        cellW - inset * 2, bandH);
                }
            }
            for (i = 0; i < c * r; i++) {
                route = cellList[i];
                if (!route) continue;
                x = x0 + (i % c) * cellW;
                y = y0 + Math.floor(i / c) * cellH;
                st = cellStyle(route);
                setGroup("路線號");
                drawRoute(route, x + cellW / 2,
                    y + cellH / 2 + capOf(size) / 2,
                    cellW, size, st.fg, 0.82, size,
                    Object.assign({}, crystalRouteOpts, { padRatio: 0.09 }));
            }
            setGroup("水晶格線");
            ctx.strokeStyle = "#333333"; ctx.lineWidth = 2;
            for (i = 0; i < c * r; i++) {
                x = x0 + (i % c) * cellW;
                y = y0 + Math.floor(i / c) * cellH;
                ctx.strokeRect(x, y, cellW, cellH);
            }
        }
        /* 同行共享路線（總站共享／個別落客 1–3 條）：仿經典款，
           每條只畫包住路線號的色格，色格不貼格線、四邊露白
           （Lo 2026-12-31 澄清），細逗號在色格外白位不踏底色，
           右方附加字在白底黑字。 */
        function drawShared(areaTop, areaH) {
            if (!list.length) return;
            var note = ((document.getElementById("signRouteNote") || {}).value || "").trim();
            var targetCap = Math.min(25.5 * MM, areaH * 25.5 / 43.5);
            var size = targetCap / 0.72;
            var nWrap = note ? wrapFit(note, 34 * MM, 11 * MM, "700",
                "'Noto Sans TC',sans-serif") : null;
            var noteW = 0;
            if (nWrap) {
                ctx.font = "700 " + nWrap.size + "px 'Noto Sans TC',sans-serif";
                noteW = Math.max.apply(null, nWrap.lines.map(function (l) {
                    return ctx.measureText(l).width;
                }));
            }
            function commaW(sz) {
                ctx.font = "700 " + Math.round(sz * 0.34) + "px " + routeFam;
                return ctx.measureText(",").width;
            }
            function gapAfter(idx, sz) {
                if (idx >= list.length - 1) return 0;
                var pp = cellStyle(list[idx]).bg === "#ffffff" ? 0 : 4 * MM;
                var np = cellStyle(list[idx + 1]).bg === "#ffffff" ? 0 : 4 * MM;
                return pp + 0.8 * MM + commaW(sz) + 1.0 * MM + np;
            }
            function totalW(sz) {
                return list.reduce(function (sum, route, idx) {
                    return sum + routeWidth(route, sz) + gapAfter(idx, sz);
                }, 0);
            }
            while (size > 12 && totalW(size) +
                   (note ? 6 * MM + noteW : 0) > gw - 6 * MM) size -= 1;
            var routesW = totalW(size);
            var startX = cx - (routesW + (note ? 6 * MM + noteW : 0)) / 2;
            var cap = capOf(size);
            var baseline = areaTop + areaH / 2 + cap / 2;
            var boxX = startX;
            list.forEach(function (route, idx) {
                var bw = routeWidth(route, size);
                var st = cellStyle(route);
                if (st.bg !== "#ffffff") {
                    setGroup("水晶路線格");
                    ctx.fillStyle = st.bg;
                    ctx.fillRect(boxX - 4 * MM, baseline - cap - 2.5 * MM,
                        bw + 8 * MM, cap + 5 * MM);
                }
                boxX += bw + gapAfter(idx, size);
            });
            var drawX = startX;
            list.forEach(function (route, idx) {
                var w = routeWidth(route, size);
                setGroup("路線號");
                drawRoute(route, drawX + w / 2, baseline, w + 4 * MM,
                    size, cellStyle(route).fg, 1, size, crystalRouteOpts);
                if (idx < list.length - 1) {
                    ctx.fillStyle = "#111111";
                    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
                    ctx.font = "700 " + Math.round(size * 0.34) + "px " + routeFam;
                    var pp = cellStyle(route).bg === "#ffffff" ? 0 : 4 * MM;
                    ctx.fillText(",", drawX + w + pp + 0.8 * MM, baseline);
                }
                drawX += w + gapAfter(idx, size);
            });
            if (note) {
                setGroup("附加字");
                ctx.fillStyle = "#111111";
                ctx.textAlign = "left"; ctx.textBaseline = "middle";
                ctx.font = "700 " + nWrap.size + "px 'Noto Sans TC',sans-serif";
                nWrap.lines.forEach(function (line, li) {
                    ctx.fillText(line, startX + routesW + 6 * MM,
                        areaTop + areaH / 2 +
                        (li - (nWrap.lines.length - 1) / 2) * nWrap.size * 1.25);
                });
            }
        }
        /* 下格文字（往目的地／落客字）：仿經典款中英獨立、
           逐行壓字入格，手動分行放得落回復不壓。 */
        function drawLower(tcLines, enLines, areaTop, areaH, tcBase, enBase,
                           tcFam, tcWeight, enFam, enWeight) {
            tcFam = tcFam || DEST_TC_FAM; tcWeight = tcWeight || "400";
            enFam = enFam || DEST_EN_FAM; enWeight = enWeight || "700";
            var tcSize = fitDestSize(tcLines, gw - 14 * MM, tcBase,
                tcWeight, tcFam, 11 * MM);
            var enSize = fitDestSize(enLines, gw - 14 * MM, enBase,
                enWeight, enFam, 7.8 * MM);
            function blockH() {
                return tcLines.length * tcSize * 1.08 +
                    (tcLines.length && enLines.length ? 2 * MM : 0) +
                    enLines.length * enSize * 1.08;
            }
            while (blockH() > areaH - 4 * MM && enSize > 7.8 * MM)
                enSize = Math.max(7.8 * MM, enSize - 0.5 * MM);
            while (blockH() > areaH - 4 * MM && tcSize > 11 * MM)
                tcSize = Math.max(11 * MM, tcSize - 0.5 * MM);
            var y = areaTop + Math.max(2 * MM, (areaH - blockH()) / 2);
            setGroup("目的地");
            ctx.fillStyle = "#111111";
            tcLines.forEach(function (line) {
                drawDestLine(line, cx, y + tcSize * 1.08 / 2,
                    tcSize, tcWeight, tcFam, gw - 14 * MM);
                y += tcSize * 1.08;
            });
            if (tcLines.length && enLines.length) y += 2 * MM;
            enLines.forEach(function (line) {
                drawDestLine(line, cx, y + enSize * 1.08 / 2,
                    enSize, enWeight, enFam, gw - 14 * MM);
                y += enSize * 1.08;
            });
        }
        /* 水晶總站目的地中英（Lo 2027-01-01）：上格路線、
           下格直接目的地中英（不加往／TO），字體跟水晶站名
           （Noto Sans TC Medium／Liberation Sans Regular）；目的地空白就路線
           成格置中（舊做法）。 */
        var destTcLines = [], destEnLines = [];
        if (kind === "terminus") {
            destTcLines = ((document.getElementById("signDestTc") || {}).value || "")
                .split(/\n+/).map(function (l) { return l.replace(/\s+/g, "").trim(); }).filter(Boolean);
            destEnLines = ((document.getElementById("signDestEn") || {}).value || "")
                .split(/\n+/).map(function (l) { return l.replace(/\s+/g, " ").trim(); }).filter(Boolean);
        }
        var hasDest = destTcLines.length || destEnLines.length;
        function drawDestLower() {
            drawLower(destTcLines, destEnLines, gy + gh / 2, gh / 2,
                20 * MM, 12 * MM, "'Noto Sans TC',sans-serif", "500",
                DEST_EN_FAM, "400");
        }
        if (kind === "alighting") {
            /* 落客站（多路線）：一大格落客字，不顯示路線號；
               水晶款字體按原版研究：中文中黑體不加字距，
               英文 Alighting Only Regular，不用經典款 TW-Kai */
            setGroup("落客字");
            ctx.fillStyle = "#111111";
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.font = "500 " + 30 * MM + "px 'Noto Sans TC',sans-serif";
            ctx.fillText("落客站", cx, gy + gh * 0.38);
            ctx.font = "400 " + 13 * MM + "px " + DEST_EN_FAM;
            ctx.fillText("Alighting Only", cx, gy + gh * 0.72);
        } else if (kind === "alighting-route") {
            /* 落客站（個別）：上格路線、下格落客字。
               單條路線時路線號放大至與總站牌一致（Lo
               2027-01-02：字體大小統一），唔再用共享同行
               細字；2–3 條共享、4 條以上格仔維持原有排法。
               下格落客字本已與總站目的地同級（中文 20mm、
               英文 12mm）。 */
            if (aGrid) drawCells(list, gx, gy, gw, gh / 2, aGrid[0], aGrid[1]);
            else if (list.length === 1) {
                var aBigSize = 40 * MM;
                while (aBigSize > 12 &&
                       routeWidth(list[0], aBigSize) > gw * 0.82)
                    aBigSize -= 2;
                if (cellStyle(list[0]).bg !== "#ffffff") {
                    var aInset = Math.min(1.4 * MM, gw * 0.045, gh * 0.045);
                    var aCap = capOf(aBigSize);
                    var aBandH = Math.min(gh / 2 - aInset * 2, Math.max(
                        (gw - aInset * 2) / 1.55,
                        aCap + Math.max(5 * MM, aCap * 0.45)));
                    setGroup("水晶路線格");
                    ctx.fillStyle = cellStyle(list[0]).bg;
                    ctx.fillRect(gx + aInset,
                        gy + (gh / 2 - aBandH) / 2,
                        gw - aInset * 2, aBandH);
                }
                setGroup("路線號");
                drawRoute(list[0], cx,
                    gy + gh / 4 + capOf(aBigSize) / 2,
                    gw, aBigSize, cellStyle(list[0]).fg, 0.82, aBigSize,
                    Object.assign({}, crystalRouteOpts, { padRatio: 0.09 }));
            }
            else drawShared(gy, gh / 2);
            drawLower(["落客站"], ["Alighting Only"],
                gy + gh / 2, gh / 2, 20 * MM, 12 * MM,
                "'Noto Sans TC',sans-serif", "500",
                DEST_EN_FAM, "400");
        } else if (oneByOne) {
            if (list.length) {
                var areaH = hasDest ? gh / 2 : gh;
                var bigSize = hasDest ? 40 * MM : 58 * MM;
                while (bigSize > 12 &&
                       routeWidth(list[0], bigSize) > gw * 0.82) bigSize -= 2;
                /* 1×1 底色同樣按格仔比例定高、置中上下
                   露白，不貼格線（跟一般格仔同一規則） */
                if (cellStyle(list[0]).bg !== "#ffffff") {
                    var bigInset = Math.min(1.4 * MM, gw * 0.045, gh * 0.045);
                    var bigCap = capOf(bigSize);
                    var bigBandH = Math.min(areaH - bigInset * 2, Math.max(
                        (gw - bigInset * 2) / 1.55,
                        bigCap + Math.max(5 * MM, bigCap * 0.45)));
                    setGroup("水晶路線格");
                    ctx.fillStyle = cellStyle(list[0]).bg;
                    ctx.fillRect(gx + bigInset, gy + (areaH - bigBandH) / 2,
                        gw - bigInset * 2, bigBandH);
                }
                setGroup("路線號");
                drawRoute(list[0], cx, gy + areaH / 2 + capOf(bigSize) / 2,
                    gw, bigSize, cellStyle(list[0]).fg, 0.82, bigSize,
                    Object.assign({}, crystalRouteOpts, { padRatio: 0.09 }));
            }
            if (hasDest) drawDestLower();
        } else if (single) {
            /* 共享總站：同行路線置中；有目的地就上格路線、
               下格往／TO（Lo 2027-01-01）；右方附加字保留。 */
            drawShared(gy, hasDest ? gh / 2 : gh);
            if (hasDest) drawDestLower();
        } else {
            drawCells(list, gx, gy, gw, gh, cols, rows);
        }
        setGroup("水晶格線");
        ctx.strokeStyle = "#333333"; ctx.lineWidth = 2;
        ctx.strokeRect(gx, gy, gw, gh);
        /* 總站牌／個別落客站白色內容中間不加分隔線
           （Lo 2027-01-02）：路線號與下格文字之間無線分隔。 */
        /* 標誌最後畫：浮空陰影落在紅圓同白格上邊，
           唔俾白格遮住切成直線（Lo 2026-12-31 綠圈）。
           用預裁加透明邊版本，陰影四邊自然淡出。 */
        setGroup("標誌");
        if (logoMain || logo) {
            var lw = 75.24 * MM, lh = lw * 49 / 177;
            var logoCy = gy - 2 * MM - (88 * MM * 49 / 177) / 2;
            ctx.save();
            ctx.shadowColor = "rgba(0,0,0,0.28)";
            ctx.shadowBlur = 1.6 * MM;
            ctx.shadowOffsetX = 1.2 * MM;
            ctx.shadowOffsetY = 1.6 * MM;
            if (logoMain) {
                var pad = lw * 10 / 177;
                ctx.drawImage(logoMain, cx - lw / 2 - pad,
                    logoCy - lh / 2 - pad, lw + pad * 2, lh + pad * 2);
            } else {
                ctx.drawImage(logo, 0, 0, 177, 49,
                    cx - lw / 2, logoCy - lh / 2, lw, lh);
            }
            ctx.restore();
        }
        /* 四角螺絲 */
        setGroup("水晶螺絲");
        [[fx + 7 * MM, fy + 7 * MM], [fx + fw - 7 * MM, fy + 7 * MM],
         [fx + 7 * MM, fy + topH - 7 * MM],
         [fx + fw - 7 * MM, fy + topH - 7 * MM]].forEach(function (p) {
            ctx.fillStyle = "#9fb2ba";
            ctx.beginPath(); ctx.arc(p[0], p[1], 1.7 * MM, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = "#5f747e"; ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.arc(p[0], p[1], 1.7 * MM, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(p[0] - 1.1 * MM, p[1] + 0.7 * MM);
            ctx.lineTo(p[0] + 1.1 * MM, p[1] - 0.7 * MM);
            ctx.stroke();
        });
        /* 中間白色幼條：同框同闊；站柱編號右端對齊
           紅圓右邊（cx+R），唔貼框邊（Lo 2027-01-01） */
        setGroup("水晶白色幼條");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(fx, fy + topH, fw, stripH);
        ctx.fillStyle = "#333333";
        ctx.font = "400 " + 4.6 * MM + "px 'Liberation Sans',Arial,sans-serif";
        ctx.textAlign = "right"; ctx.textBaseline = "middle";
        ctx.fillText(val("signPole").trim(), cx + R,
            fy + topH + stripH / 2);
        /* 下方銀色站名條：英左中右，成組整體置中 */
        setGroup("水晶銀色站名條");
        var silver = ctx.createLinearGradient(fx, fy + topH + stripH,
            fx, fy + totalH);
        silver.addColorStop(0, "#f4f6f7");
        silver.addColorStop(0.5, "#cfd8dc");
        silver.addColorStop(1, "#aebbc1");
        ctx.fillStyle = silver;
        ctx.fillRect(fx, fy + topH + stripH, fw, nameH);
        var enRaw = val("signEn").trim();
        var en = enRaw === enRaw.toUpperCase()
            ? enRaw.toLowerCase().replace(/\b[a-z]/g, function (c) {
                return c.toUpperCase();
            }) : enRaw;
        var tc = val("signTc").trim();
        var enFam = "'Liberation Sans',Arial,sans-serif";
        var tcFam = "'Noto Sans TC',sans-serif";
        /* 站名中英實際字形高度：原為一致 9.2mm，Lo
           2027-01-01 比對原版指太大了，縮至約 7mm；
           同日再更正中文略高於英文，英文仍偏大再縮——
           中文整字高 7.7mm、英文大寫字高 6.1mm，
           成組整體置中不變，站柱編號白條不變。
           長站名先橫向壓窄保留高度，壓至 72% 仍放不下
           才同步縮細，中英高度比例始終不變。 */
        var gap = en && tc ? 5 * MM : 0;
        function glyphBox(sample, size, weight, fam, fallbackAsc, fallbackDesc) {
            var prev = ctx.textBaseline;
            ctx.textBaseline = "alphabetic";
            ctx.font = weight + " " + size + "px " + fam;
            var m = ctx.measureText(sample);
            ctx.textBaseline = prev;
            var asc = m.actualBoundingBoxAscent;
            var desc = m.actualBoundingBoxDescent;
            if (!(asc >= size * 0.45 && asc <= size * 1.05))
                asc = size * fallbackAsc;
            if (!(desc >= 0 && desc <= size * 0.35))
                desc = size * fallbackDesc;
            return { asc: asc, desc: desc, height: asc + desc };
        }
        function sizeForGlyphH(sample, weight, fam, fallbackAsc, fallbackDesc,
                               targetGlyphH) {
            var probe = 100;
            var box = glyphBox(sample, probe, weight, fam,
                fallbackAsc, fallbackDesc);
            return targetGlyphH * probe / box.height;
        }
        var enSize = sizeForGlyphH("M", "400", enFam, 0.729, 0, 6.1 * MM);
        var tcSize = sizeForGlyphH("站", "500", tcFam, 0.88, 0.12, 7.7 * MM);
        function nameWidth() {
            var w = gap;
            if (en) {
                ctx.font = "400 " + enSize + "px " + enFam;
                w += ctx.measureText(en).width;
            }
            if (tc) {
                ctx.font = "500 " + tcSize + "px " + tcFam;
                w += ctx.measureText(tc).width;
            }
            return w;
        }
        var naturalW = nameWidth(), availW = fw - 10 * MM;
        var nameCondense = Math.min(1, availW / Math.max(1, naturalW));
        if (nameCondense < 0.72) {
            var shrink = availW / (0.72 * naturalW);
            enSize *= shrink; tcSize *= shrink; gap *= shrink;
            naturalW = nameWidth();
            nameCondense = 0.72;
        }
        var startX = cx - naturalW * nameCondense / 2;
        var nameY = fy + topH + stripH + nameH / 2;
        ctx.fillStyle = "#111111";
        ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
        ctx.save();
        ctx.translate(startX, nameY);
        ctx.scale(nameCondense, 1);
        var nameX = 0;
        if (en) {
            var enBox = glyphBox("M", enSize, "400", enFam, 0.729, 0);
            ctx.font = "400 " + enSize + "px " + enFam;
            ctx.fillText(en, nameX, (enBox.asc - enBox.desc) / 2);
            nameX += ctx.measureText(en).width + gap;
        }
        if (tc) {
            var tcBox = glyphBox("站", tcSize, "500", tcFam, 0.88, 0.12);
            ctx.font = "500 " + tcSize + "px " + tcFam;
            ctx.fillText(tc, nameX, (tcBox.asc - tcBox.desc) / 2);
        }
        ctx.restore();
        setGroup("水晶外框");
        ctx.strokeStyle = "#7d939e"; ctx.lineWidth = 2;
        ctx.strokeRect(fx, fy, fw, totalH);
        ctx.beginPath();
        ctx.moveTo(fx, fy + topH); ctx.lineTo(fx + fw, fy + topH);
        ctx.moveTo(fx, fy + topH + stripH);
        ctx.lineTo(fx + fw, fy + topH + stripH);
        ctx.stroke();
    }
    function draw(sheet) {
        setGroup("背景");
        var list = sheetRoutes(sheet);
        var signKind = val("signType");
        var terminus = signKind === "terminus";
        var oneByOne = signKind === "stop" && val("signCols") === "1x1" && !splitMode;
        var sharedTerminus = isSharedTerminus();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, W, H);
        /* 裁切記號 */
        ctx.strokeStyle = "#bbbbbb"; ctx.lineWidth = 1;
        [[8, 8], [W - 8, 8], [8, H - 8], [W - 8, H - 8]].forEach(function (p) {
            ctx.beginPath();
            ctx.moveTo(p[0] - 18, p[1]); ctx.lineTo(p[0] + 18, p[1]);
            ctx.moveTo(p[0], p[1] - 18); ctx.lineTo(p[0], p[1] + 18);
            ctx.stroke();
        });
        if (isCrystal()) { drawCrystal(list, signKind); return; }
        setGroup("圓牌");
        var cx = W / 2, cy = 108 * MM, R = 100 * MM;
        ctx.fillStyle = val("signCircleColor");
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.fill();
        setGroup("標誌");
        /* logo 全白，較貼白格、與圓頂留距離 */
        if (logo) {
            var lw = 62.7 * MM, lh = lw * 71 / 177;
            ctx.drawImage(logo, cx - lw / 2, cy - 86 * MM, lw, lh);
        }
        /* 白格區欄數按路線數目判定（Lo 2026-12-29 提供可見例子）：
           總站 1 條一大格；中途站 1 條及 2–4 條 2×2；
           5、7 條 3×3；6 條 3×2；8 條見過 3×3 及4×3，
           自動用 3×3，手動可揀4×3；9 條 3×3；
           11 條 3×4；10、12、13 條 4×4；
           16、18、20 條4×5；
           昔日栢麗購物大道 30 條曾用6×5，其後分拆為
           18 條4×5 及 12 條 4×4 兩塊站牌。
           未有例子的 14、15、17、19 條跟 16、18、20 條用4×5，
           24 條用4×6；21–23、25–29 條跟 30 條例子用6×5；
           超過 30 條不靜默截走，顯示警告要分拆。 */
        function autoGrid(count) {
            if (oneByOne || signKind === "alighting" || signKind === "alighting-route") return [1, 1];
            if (sharedTerminus) return [1, 1];
            if (count <= 1) return terminus ? [1, 1] : [2, 2];
            return gridForCount(count);
        }
        var manual = splitMode ? null : /^(\d+)x(\d+)$/.exec(val("signCols"));
        var grid = (manual && !sharedTerminus && signKind !== "alighting" && signKind !== "alighting-route")
            ? [parseInt(manual[1], 10), parseInt(manual[2], 10)]
            : autoGrid(list.length);
        var cols = grid[0], rows = grid[1];
        var gridAutoText = document.getElementById("signGridAutoText");
        if (gridAutoText) {
            gridAutoText.textContent = oneByOne
                ? "手動：1×1・白色內容區只顯示一個大路線號。"
                : signKind === "alighting-route" && list.length > 3
                ? "上格自動格仔（最多 6×3），下格落客字不退讓。"
                : (signKind === "alighting" || signKind === "alighting-route" || sharedTerminus)
                ? "一大格固定。"
                : splitMode
                    ? "分拆兩張：本張 " + cols +
                      "×" + rows + "・" + list.length + " 條路線。"
                    : (manual ? "手動：" + cols + "×" + rows
                              : "自動：" + cols + "×" + rows + "・" + list.length + " 條路線");
        }
        var status = document.getElementById("signGridStatus");
        if (status) {
            var capacity = cols * rows;
            if (!sharedTerminus && signKind !== "alighting" && signKind !== "alighting-route" && list.length > capacity) {
                status.textContent = "警告：" + (splitMode ? "本張" : "") +
                    cols + "×" + rows + " 只可顯示 " +
                    capacity + " 條路線，現有 " + list.length +
                    " 條，未顯示 " + (list.length - capacity) +
                    " 條。請" + (splitMode ? "移去另一張" : "分拆成多張站牌") +
                    "，或改用較大格數組合。";
            } else if (signKind === "alighting-route" && list.length > 18) {
                status.textContent = "警告：個別落客站現有 " + list.length +
                    " 條路線，上格格仔最多顯示 18 條，未顯示 " +
                    (list.length - 18) + " 條；請分多張製作，避免下載截斷版。" +
                    "（搜尋載入站柱時系統會自動平均分張。）";
            } else if (signKind === "alighting-route" && list.length > 3) {
                status.textContent = "多線落客自動改用上格格仔顯示（" +
                    list.length + " 條）；下格「落客站 ALIGHTING ONLY」" +
                    "大小、位置、行距不變。";
            } else if (sharedTerminus && list.length > 3) {
                status.textContent = "提示：共享總站牌現有 " + list.length +
                    " 條路線同行顯示，字級會縮細；如目的地不同，請改為每行一條或分開製作。";
            } else if (signKind !== "alighting" && !oneByOne && list.length && !routeColorsReady) {
                status.textContent = "隧道底色資料載入中或載入失敗；" +
                    "未載入前經隧道路線暫以純白格顯示。";
            } else {
                status.textContent = "";
            }
        }
        var gx = cx - 77 * MM, gw = 154 * MM;
        var gy = cy - 52 * MM, gh = 96 * MM;
        var titleH = 9 * MM;
        setGroup("路線格");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(gx, gy, gw, gh);
        /* 標題行跟原版（Lo 2026-12-29）：英文正常闊度常規字體加大加字距，
           ROUTE 由左起、NOS. 置中對正中間格線；
           中文一點明體「線」糸部作「小」，字距拉開右置。 */
        setGroup("標題行");
        ctx.fillStyle = "#111111";
        ctx.textBaseline = "middle";
        /* 標題行全數用「ROUTE NOS. 路線號」（Lo 2026-12-31：
           一條路線亦不漏 S，不用 NO.）。 */
        var singleCell = signKind === "alighting-route" ||
            (terminus && (list.length <= 1 || sharedTerminus));
        ctx.font = "400 " + 7 * MM + "px 'Liberation Sans',Arial,sans-serif";
        try { ctx.letterSpacing = (1.2 * MM) + "px"; } catch (e) {}
        ctx.textAlign = "left";
        ctx.fillText("ROUTE", gx + 14 * MM, gy + titleH / 2 + 1);
        ctx.textAlign = "center";
        ctx.fillText("NOS.", cx, gy + titleH / 2 + 1);
        try { ctx.letterSpacing = "0px"; } catch (e) {}
        ctx.font = "400 " + 7.5 * MM + "px 'I.Ming','Noto Serif TC',serif";
        ctx.textAlign = "right";
        ctx.fillText("路 線 號", gx + gw - 12 * MM, gy + titleH / 2 + 1);
        var cellW = gw / cols, cellH = (gh - titleH) / rows;
        var fillRatio = cols <= 2 ? 0.82 : cols === 3 ? 0.90 : 0.96;
        var hRatio = rows === 1 ? 0.95 : rows === 2 ? 0.95 :
            rows === 3 ? 0.90 : rows === 4 ? 0.85 : 0.80;
        /* 同一張站牌路線號大小統一（Lo 2026-12-29）：
           以全牌最闊的主體（前置字母＋數字）定一個字級，
           尾字母不影響數字大小，超出格闊只橫向壓窄。 */
        var uniformSize = cellH * hRatio;
        (function () {
            var fam = "'Oswald','Archivo Narrow','Arial Narrow',sans-serif";
            function widest(size) {
                ctx.font = "500 " + size + "px " + fam;
                var w = 0;
                list.slice(0, cols * rows).forEach(function (route) {
                    var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(route);
                    w = Math.max(w, ctx.measureText(m ? m[1] + m[2] : route).width);
                });
                return w;
            }
            while (uniformSize > 12 && widest(uniformSize) > cellW * fillRatio) {
                uniformSize -= 2;
            }
        })();
        setGroup("路線號");
        if (oneByOne) {
            /* 巴士站揀格數 1×1（Lo 2026-12-31 移除獨立大數字類型）：
               同一圓牌架構、標誌、標題行、兩側字、BUS STOP 同
               站名鐵牌，中間白色內容區置中放置一個大路線號，
               不畫格線、不填格底色。 */
            if (list.length) {
                var bigRoute = list[0];
                var bigSize = 72 * MM;
                var bigFam = "'Oswald','Archivo Narrow','Arial Narrow',sans-serif";
                function bigWidth(size) {
                    var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(bigRoute);
                    ctx.font = "500 " + size + "px " + bigFam;
                    var w = ctx.measureText(m ? m[1] + m[2] : bigRoute).width;
                    if (m && m[3]) {
                        ctx.font = "500 " + Math.round(size * 0.6) + "px " + bigFam;
                        w += ctx.measureText(m[3]).width;
                    }
                    return w;
                }
                while (bigSize > 12 && bigWidth(bigSize) > gw * 0.92) bigSize -= 2;
                ctx.textBaseline = "alphabetic";
                ctx.font = "500 " + bigSize + "px " + bigFam;
                var bigAsc = ctx.measureText("B8").actualBoundingBoxAscent;
                if (!(bigAsc >= bigSize * 0.55 && bigAsc <= bigSize * 0.90))
                    bigAsc = bigSize * 0.72;
                drawRoute(bigRoute, cx, gy + titleH + (gh - titleH) / 2 + bigAsc / 2,
                    gw, bigSize, "#111111", 0.96, bigSize);
            }
        } else if (signKind === "alighting") {
            ctx.fillStyle = "#111111"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
            /* 落客中英字體跟大隊統一（Lo 2026-12-30）：中文 TW-Kai
               同往總站／站名鐵牌，英文 Liberation Sans 同 TO 目的地；
               大小、位置、行距維持不退讓，只換字體。 */
            ctx.font = "400 " + 30 * MM + "px " + DEST_TC_FAM;
            ctx.fillText("落 客 站", cx, gy + titleH + (gh - titleH) * 0.38);
            ctx.font = "700 " + 13 * MM + "px " + DEST_EN_FAM;
            ctx.fillText("ALIGHTING ONLY", cx, gy + titleH + (gh - titleH) * 0.72);
        } else if (singleCell) {
            /* 總站／個別落客站一大格（Lo 2026-12-30 虛擬上下格）：
               白格虛擬分上下兩格，路線號垂直置中於上格；
               總站下格「往XX TO XX」，個別落客站下格「落客站
               ALIGHTING ONLY」，不需前往總站欄位。
               個別落客牌及共享總站牌可與其他路線分享，
               逗號分隔的路線號同格同行並列（例如 3D, N3D），
               每條底色字色獨立（3D 無底黑字、N3D 黑底白字），
               總站下格照顯示往目的地／TO 目的地。
               下格文字太長／分行時，路線號可上移及縮小，
               但頂部不可超過標題行格線。 */
            var isAlightingRoute = signKind === "alighting-route";
            /* 多線落客格仔：4 條以上上格改格仔，下格全不退讓 */
            var alightingGrid = isAlightingRoute && list.length > 3;
            var contentTop = gy + titleH, contentH = gh - titleH;
            var upperH = contentH / 2, lowerTop = contentTop + upperH;
            /* 帶底色路線號（Lo 2026-12-30，960B 實物）：只在路線號
               周圍畫一個格並填該格底色，中間白格其餘位置保持白色；
               右方附加字及下格目的地在白底用黑字，不跟路線格轉色。 */
            var tcLines, enLines, tcSize, enSize;
            if (isAlightingRoute) {
                tcLines = ["落 客 站"];
                enLines = ["ALIGHTING ONLY"];
                tcSize = 20 * MM;
                enSize = fitLines(enLines, gw - 14 * MM, 12 * MM, "700", DEST_EN_FAM, 8 * MM);
            } else {
                tcLines = ((document.getElementById("signDestTc") || {}).value || "")
                    .split(/\n+/).map(function (l) { return l.replace(/\s+/g, "").trim(); }).filter(Boolean);
                if (tcLines.length && tcLines[0].indexOf("往") !== 0) tcLines[0] = "往" + tcLines[0];
                enLines = ((document.getElementById("signDestEn") || {}).value || "")
                    .split(/\n+/).map(function (l) { return l.replace(/\s+/g, " ").trim().toUpperCase(); }).filter(Boolean);
                if (enLines.length && !/^TO\s/.test(enLines[0])) enLines[0] = "TO " + enLines[0];
                tcSize = fitDestSize(tcLines, gw - 14 * MM, DEST_TC_BASE * MM, "400", DEST_TC_FAM, 11 * MM);
                enSize = fitDestSize(enLines, gw - 14 * MM, DEST_EN_BASE * MM, "700", DEST_EN_FAM, 7.8 * MM);
            }
            /* 下格中英行距統一（Lo 2026-12-31）：個別落客站
               「ALIGHTING ONLY」直向位置須與總站「TO …」英文一致，
               故行高 1.08 倍、中英間距 2mm 與總站目的地相同；
               落客中文 20mm、英文 12mm 字級維持不退讓。
               整塊置中下格時，英文中心與單行 TO 英文中心重合。 */
            var tcLineH = 1.08;
            var enLineH = 1.08;
            var destGap = 2 * MM;
            function destBlockH() {
                return tcLines.length * tcSize * tcLineH +
                    (tcLines.length && enLines.length ? destGap : 0) +
                    enLines.length * enSize * enLineH;
            }
            if (isAlightingRoute) {
                if (destBlockH() > upperH - 4 * MM) {
                    var scale = Math.max(0.62, (upperH - 4 * MM) / destBlockH());
                    tcSize = Math.max(9 * MM, tcSize * scale);
                    enSize = Math.max(8 * MM, enSize * scale);
                }
            } else {
                /* 中文優先、英文讓位：目的地塊可向上借上格空間，
                   路線號上移適度縮小（保留最少約 30mm 路線區），
                   頂部永不越標題行下線。塊太高時先縮英文至
                   下限 7.8mm，仍太高才縮中文，不再同比例齊縮。 */
                var maxBlockH = contentH - 2 * MM - 2 * MM - 30 * MM;
                while (destBlockH() > maxBlockH && enSize > 7.8 * MM) {
                    enSize = Math.max(7.8 * MM, enSize - 0.5 * MM);
                }
                while (destBlockH() > maxBlockH && tcSize > 11 * MM) {
                    tcSize = Math.max(11 * MM, tcSize - 0.5 * MM);
                }
            }
            var blockH = destBlockH();
            var destTop = blockH <= upperH - 4 * MM
                ? lowerTop + (upperH - blockH) / 2
                : contentTop + contentH - 2 * MM - blockH;
            /* 虛擬格（Lo 2026-12-30 更正）：虛擬上格的上線是
               ROUTE NO. 路線號標題行的下格線（contentTop），
               不是白格頂；路線號字面高約 31.6mm 垂直置中於
               虛擬上格（標題下線至白格中線），頂部永不越標題
               下線遮 NO.。下格太長迫細時按比例縮字面高。
               字面高按實際量度（actualBoundingBoxAscent），
               不以估算比例置中，避免字體差異令頂部越線。 */
            var routeAreaTop = contentTop;
            var routeAreaBottom = Math.min(lowerTop, destTop - 2 * MM);
            var routeAreaH = Math.max(18 * MM, routeAreaBottom - routeAreaTop);
            var routeFam0 = "'Oswald','Archivo Narrow','Arial Narrow',sans-serif";
            function measuredCap(size) {
                /* actualBoundingBoxAscent 是由目前 textBaseline 量起：
                   標題行留下的 "middle" 會令量度只得約半個字面高，
                   反推字級便約放大一倍（B11 穿格，Lo 2026-12-30）。
                   量度前必須改回 alphabetic，並拒絕不合理量度。 */
                var prevBaseline = ctx.textBaseline;
                ctx.textBaseline = "alphabetic";
                ctx.font = "500 " + size + "px " + routeFam0;
                var asc = ctx.measureText("B8").actualBoundingBoxAscent;
                ctx.textBaseline = prevBaseline;
                if (!(asc >= size * 0.55 && asc <= size * 0.90)) {
                    return size * 0.72;
                }
                return asc;
            }
            var targetCap = Math.min(31.6 * MM, routeAreaH * 31.6 / 43.5);
            var routeSize = 43 * MM;
            routeSize = routeSize * targetCap / measuredCap(routeSize);
            var note = ((document.getElementById("signRouteNote") || {}).value || "").trim();
            var routeFam = "'Oswald','Archivo Narrow','Arial Narrow',sans-serif";
            function routeTextWidth(route, size) {
                var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(route);
                ctx.font = "500 " + size + "px " + routeFam;
                var w = ctx.measureText(m ? m[1] + m[2] : route).width;
                if (m && m[3]) {
                    ctx.font = "500 " + Math.round(size * 0.6) + "px " + routeFam;
                    w += ctx.measureText(m[3]).width;
                }
                return w;
            }
            /* 逗號細小、不踏底色（Lo 2026-12-30，3D, N3D 實物）：
               逗號只佔路線號之間白位，字級約路線號三分一；
               間距按前後路線有無色格計算，保證逗號與色格
               兩邊各留白位，不再用固定大間距加大逗號。 */
            var commaSizeRatio = 0.34;
            function commaWidth(size) {
                ctx.font = "500 " + Math.round(size * commaSizeRatio) +
                    "px " + routeFam;
                return ctx.measureText(",").width;
            }
            function gapAfter(idx, size) {
                if (idx >= list.length - 1) return 0;
                var prevPad = cellStyle(list[idx]).bg === "#ffffff" ? 0 : 4 * MM;
                var nextPad = cellStyle(list[idx + 1]).bg === "#ffffff" ? 0 : 4 * MM;
                return prevPad + 0.8 * MM + commaWidth(size) +
                    1.0 * MM + nextPad;
            }
            function routesWidth(size) {
                return list.reduce(function (sum, route, idx) {
                    return sum + routeTextWidth(route, size) + gapAfter(idx, size);
                }, 0);
            }
            var nWrap = note ? wrapFit(note, 34 * MM, 11 * MM, "700", "'Noto Sans TC',sans-serif") : null;
            var noteW = 0;
            if (nWrap) {
                ctx.font = "700 " + nWrap.size + "px 'Noto Sans TC',sans-serif";
                noteW = Math.max.apply(null, nWrap.lines.map(function (l) {
                    return ctx.measureText(l).width;
                }));
            }
            var availW = gw - 10 * MM;
            while (routeSize > 12 &&
                   routesWidth(routeSize) + (note ? 6 * MM + noteW : 0) > availW) {
                routeSize -= 1;
            }
            var routesW = routesWidth(routeSize);
            var groupW = routesW + (note ? 6 * MM + noteW : 0);
            var routesX = cx - groupW / 2;
            var routeCap = measuredCap(routeSize);
            var routeBaseline = routeAreaTop + routeAreaH / 2 + routeCap / 2;
            /* 每條帶底色路線只畫包住路線號的格（Lo 2026-12-30）：
               格闊跟路線號文字闊度加左右留白，格高跟字面高加
               上下留白，像平常路線格仔；不填滿虛擬上格，
               更不填下格目的地位置。分享路線每條各自一格。 */
            if (alightingGrid) {
                /* 上格格仔（Lo 2026-12-30）：最多 3 行，字面高與
                   現有最密正常格 6×5 相同，不擠細字；欄數最多 6。
                   4 條 2×2、5–6 條 3×2、7–8 條 4×2、9–10 條 5×2、
                   11–12 條 6×2、13–15 條 5×3、16–18 條 6×3。
                   下格落客中英大小／位置／行距全不退讓。 */
                var aGrid = list.length <= 4 ? [2, 2] :
                    list.length <= 6 ? [3, 2] :
                    list.length <= 8 ? [4, 2] :
                    list.length <= 10 ? [5, 2] :
                    list.length <= 12 ? [6, 2] :
                    list.length <= 15 ? [5, 3] : [6, 3];
                var aCols = aGrid[0], aRows = aGrid[1];
                var aCellW = gw / aCols, aCellH = upperH / aRows;
                var aFill = aCols <= 2 ? 0.82 : aCols === 3 ? 0.90 : 0.96;
                var aSize = aCellH * (aRows >= 3 ? 0.96 : 0.95);
                (function () {
                    function widest(size) {
                        ctx.font = "500 " + size + "px " + routeFam;
                        var w = 0;
                        list.slice(0, 18).forEach(function (route) {
                            var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(route);
                            w = Math.max(w, ctx.measureText(
                                m ? m[1] + m[2] : route).width);
                        });
                        return w;
                    }
                    while (aSize > 12 && widest(aSize) > aCellW * aFill) {
                        aSize -= 2;
                    }
                })();
                for (var ai = 0; ai < aCols * aRows; ai++) {
                    var ax = gx + (ai % aCols) * aCellW;
                    var ay = contentTop + Math.floor(ai / aCols) * aCellH;
                    var aRoute = list[ai];
                    if (aRoute) {
                        var aSt = cellStyle(aRoute);
                        if (aSt.bg !== "#ffffff") {
                            var aInset = Math.min(1.4 * MM,
                                aCellW * 0.045, aCellH * 0.045);
                            ctx.fillStyle = aSt.bg;
                            ctx.fillRect(ax + aInset, ay + aInset,
                                aCellW - aInset * 2, aCellH - aInset * 2);
                        }
                        var aBgInset = Math.min(1.4 * MM,
                            aCellW * 0.045, aCellH * 0.045);
                        var aBottom = ay + aCellH -
                            Math.max(aCellH * 0.10, aBgInset + 1.1 * MM);
                        drawRoute(aRoute, ax + aCellW / 2, aBottom,
                            aCellW, aCellH, aSt.fg, aFill, aSize);
                    }
                    ctx.strokeStyle = "#333333"; ctx.lineWidth = 2;
                    ctx.strokeRect(ax, ay, aCellW, aCellH);
                }
            } else {
                var boxPadX = 4 * MM, boxPadY = 2.5 * MM;
                var boxX = routesX;
                list.forEach(function (route, idx) {
                    var bw = routeTextWidth(route, routeSize);
                    var stBox = cellStyle(route);
                    if (stBox.bg !== "#ffffff") {
                        ctx.fillStyle = stBox.bg;
                        ctx.fillRect(boxX - boxPadX,
                            routeBaseline - routeCap - boxPadY,
                            bw + boxPadX * 2, routeCap + boxPadY * 2);
                    }
                    boxX += bw + gapAfter(idx, routeSize);
                });
                var drawX = routesX;
                list.forEach(function (route, idx) {
                    var w = routeTextWidth(route, routeSize);
                    drawRoute(route, drawX + w / 2, routeBaseline, w + 4 * MM,
                        routeSize, cellStyle(route).fg, 1, routeSize);
                    if (idx < list.length - 1) {
                        /* 細逗號置於色格外白位：前路線有色格就由格邊
                           再留 0.8mm，無色格就貼路線號後 0.8mm，
                           與下一色格亦留 1mm，兩邊都不踏底色。 */
                        ctx.fillStyle = "#111111";
                        ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
                        ctx.font = "500 " +
                            Math.round(routeSize * commaSizeRatio) + "px " + routeFam;
                        var prevPad = cellStyle(route).bg === "#ffffff" ? 0 : boxPadX;
                        ctx.fillText(",", drawX + w + prevPad + 0.8 * MM,
                            routeBaseline);
                    }
                    drawX += w + gapAfter(idx, routeSize);
                });
                if (note) {
                    /* 附加字在路線格外白底，黑字（960B「特別班次」實物） */
                    ctx.fillStyle = "#111111";
                    ctx.textAlign = "left"; ctx.textBaseline = "middle";
                    ctx.font = "700 " + nWrap.size + "px 'Noto Sans TC',sans-serif";
                    nWrap.lines.forEach(function (line, li) {
                        ctx.fillText(line, routesX + routesW + 6 * MM,
                            routeAreaTop + routeAreaH / 2 + (li - (nWrap.lines.length - 1) / 2) * nWrap.size * 1.25);
                    });
                }
            }
            setGroup("目的地");
            /* 下格目的地白底黑字，不跟路線格底色轉白字 */
            ctx.fillStyle = "#111111";
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            var destY = destTop;
            /* 落客中文跟大隊：TW-Kai 同往總站，大小行距不退讓。
               總站目的地逐行壓字（Lo 2026-12-31）：每行獨立量度，
               超出白格可用闊度才橫向壓該行入格；手動分行後
               該行放得落，壓字比例回復 1（不壓字）。中英互不掛鈎。 */
            tcLines.forEach(function (line) {
                drawDestLine(line, cx, destY + tcSize * tcLineH / 2,
                    tcSize, "400", DEST_TC_FAM, gw - 14 * MM);
                destY += tcSize * tcLineH;
            });
            if (tcLines.length && enLines.length) destY += destGap;
            enLines.forEach(function (line) {
                drawDestLine(line, cx, destY + enSize * enLineH / 2,
                    enSize, "700", DEST_EN_FAM, gw - 14 * MM);
                destY += enSize * enLineH;
            });
        }
        setGroup("路線格");
        for (var i = 0; (!oneByOne && signKind !== "alighting" && !singleCell) && i < cols * rows; i++) {
            var x = gx + (i % cols) * cellW, y = gy + titleH + Math.floor(i / cols) * cellH;
            var route = list[i];
            setGroup("路線格");
            if (route) {
                var st = cellStyle(route);
                if (st.bg !== "#ffffff") {
                    /* 格底色不填滿整個格子，與格線之間留少許白色空間 */
                    var inset = Math.min(1.4 * MM, cellW * 0.045, cellH * 0.045);
                    ctx.fillStyle = st.bg;
                    ctx.fillRect(x + inset, y + inset, cellW - inset * 2, cellH - inset * 2);
                }
                setGroup("路線號");
                /* 路線號上移貼原版（Lo 2026-12-30）：數字底與下格線
                   留約一成格高距離，且不穿出格底色留白邊範圍。 */
                var bgInset = Math.min(1.4 * MM, cellW * 0.045, cellH * 0.045);
                var routeBottom = y + cellH -
                    Math.max(cellH * 0.10, bgInset + 1.1 * MM);
                drawRoute(route, x + cellW / 2, routeBottom,
                    cellW, cellH * hRatio, st.fg, fillRatio, uniformSize);
            }
            ctx.strokeStyle = "#333333"; ctx.lineWidth = 2;
            ctx.strokeRect(x, y, cellW, cellH);
        }
        setGroup("格線");
        /* 經典格線色 #333333、線寬 2（Lo 2026-12-31 補回）：
           1×1／落客／總站一大格不經格仔迴圈，須在此明設，
           否則會沿用裁切記號的淺灰幼線。 */
        ctx.strokeStyle = "#333333"; ctx.lineWidth = 2;
        ctx.strokeRect(gx, gy, gw, gh);
        ctx.beginPath(); ctx.moveTo(gx, gy + titleH);
        ctx.lineTo(gx + gw, gy + titleH); ctx.stroke();
        /* 兩側直寫，超貼白格與圓邊 */
        /* 兩側直寫（Lo 2026-12-29 藍線）：13.5mm，士中心對正格區中線，
           巴頂站底掂藍線；總站「總」糸部作「小」用一點明體加描邊加粗。 */
        setGroup("兩側字");
        var side = terminus ? "總站" : "巴士站";
        /* 左右字統一傳承字體（Lo 2026-12-30）：「巴士站／總站」全用
           一點明體同一粗幼，「總／線」糸部作「小」，不再總細站粗。 */
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.font = "400 " + 13.5 * MM + "px 'I.Ming','Noto Serif TC',serif";
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.4;
        [gx - 11 * MM, gx + gw + 11 * MM].forEach(function (x) {
            var chars = side.split("");
            var midY = gy + titleH + (gh - titleH) / 2;
            var startY = midY - (chars.length - 1) * 8.45 * MM;
            chars.forEach(function (ch, i) {
                ctx.strokeText(ch, x, startY + i * 16.9 * MM);
                ctx.fillText(ch, x, startY + i * 16.9 * MM);
            });
        });
        setGroup("下方字");
        /* 下方英文 */
        var foot = terminus ? "TERMINUS" : "BUS STOP";
        var footSize = fitFont(foot, 128 * MM, 24 * MM, "700", "'Liberation Sans',Arial,sans-serif");
        ctx.font = "700 " + footSize + "px 'Liberation Sans',Arial,sans-serif";
        ctx.fillText(foot, cx, gy + gh + 17 * MM);
        setGroup("站名鐵牌");
        /* 站名牌：上白下紅，右上角站柱編號 */
        var px = cx - 78 * MM, pw = 156 * MM, py = cy + R + 8 * MM, ph = 48 * MM;
        /* 站名鐵牌圓角，跟隨原版（Lo 2026-12-29） */
        ctx.save();
        roundRectPath(px, py, pw, ph, 4.5 * MM);
        ctx.clip();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(px, py, pw, 11 * MM);
        ctx.fillStyle = val("signPlateColor");
        ctx.fillRect(px, py + 11 * MM, pw, ph - 11 * MM);
        ctx.restore();
        ctx.strokeStyle = "#999999"; ctx.lineWidth = 1.5;
        roundRectPath(px, py, pw, ph, 4.5 * MM);
        ctx.stroke();
        ctx.fillStyle = "#333333";
        ctx.font = "500 " + 5.5 * MM + "px 'Oswald',sans-serif";
        ctx.textAlign = "right";
        ctx.fillText(val("signPole").trim(), px + pw - 3 * MM, py + 5.5 * MM);
        /* 站名鐵牌大小不變（156×48mm），內容盡量放大、
           站名四周空間盡量減少（Lo 2026-12-30）：中英文字放大，
           上下貼近紅底範圍。短站名置中、正常字距，
           不拉開均分填滿闊度（Lo 2026-12-30 更正）。 */
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        var tc = val("signTc").trim();
        var tcFam = "'TW-Kai','DFKai-SB','KaiTi','Noto Serif TC',serif";
        var en = val("signEn").trim().toUpperCase();
        var targetW = pw - 12 * MM;
        var tcSize2 = fitFont(tc, targetW, 21 * MM, "400", tcFam);
        var enSize2 = fitFont(en, targetW, 12.5 * MM, "700",
            "'Liberation Sans',Arial,sans-serif");
        var redTop = py + 11 * MM, redH = ph - 11 * MM;
        var plateBlockH = tcSize2 + 2 * MM + enSize2 * 0.75;
        var tcY = redTop + (redH - plateBlockH) / 2 + tcSize2 / 2;
        var enY = tcY + tcSize2 / 2 + 2 * MM + enSize2 * 0.375;
        try { ctx.letterSpacing = "0px"; } catch (e) {}
        if (tc) {
            ctx.font = "400 " + tcSize2 + "px " + tcFam;
            ctx.fillText(tc, cx, tcY);
        }
        if (en) {
            ctx.font = "700 " + enSize2 + "px 'Liberation Sans',Arial,sans-serif";
            ctx.fillText(en, cx, enY);
        }
    }
    /* 欄位按站牌類型精簡（Lo 2026-12-30）：
       總站：前往總站中英＋附加字＋站名中英＋站柱＋路線號＋格數。
       個別落客站：只站名中英＋路線號（逗號分隔）＋附加字＋站柱，
       收起前往總站、排序及格數。
       多路線落客站：不需路線號輸入，收起路線號、排序及格數。
       普通中途站：收起前往總站及附加字，其餘不變。 */
    /* 路線 chips＋單一底色面板（Lo 2026-12-30 預想圖 v2）：
       撳路線 chip 選中一條，下方只展開該條一個面板；
       色片跟路線圖路線牌底色：自動／白／紅／綠／黑／香檳金／
       橙／深藍／淺藍／紫／自訂，
       常用色一撳套用，自訂展開色輪＋色碼＋CMYK，保留手動權利。
       色值用站牌判定色，保證同自動判定一致；
       手動／自訂色以路線號記住，排序後仍跟該路線。 */
    var SIGN_SWATCHES = [
        ["#ffffff", "白"], ["#e60012", "紅"], ["#009a44", "綠"],
        ["#111111", "黑"], ["#b9975b", "香檳金"],
        ["#f26522", "橙"], ["#003087", "深藍"],
        ["#0096d6", "淺藍"], ["#6d1f8c", "紫"]
    ];
    var selectedColorRoute = "";
    var customColorOpen = false;
    function hexToCmyk(hex) {
        var m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
        if (!m) return { c: 0, m: 0, y: 0, k: 0 };
        var n = parseInt(m[1], 16);
        var r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
        var k = 1 - Math.max(r, g, b);
        if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 };
        return {
            c: Math.round((1 - r - k) / (1 - k) * 100),
            m: Math.round((1 - g - k) / (1 - k) * 100),
            y: Math.round((1 - b - k) / (1 - k) * 100),
            k: Math.round(k * 100)
        };
    }
    function cmykToHex(c, m, y, k) {
        function f(v) { return Math.max(0, Math.min(100, Number(v) || 0)) / 100; }
        var rgb = [255 * (1 - f(c)) * (1 - f(k)),
                   255 * (1 - f(m)) * (1 - f(k)),
                   255 * (1 - f(y)) * (1 - f(k))];
        return "#" + rgb.map(function (v) {
            return Math.round(v).toString(16).padStart(2, "0");
        }).join("");
    }
    function swatchName(hex) {
        for (var i = 0; i < SIGN_SWATCHES.length; i++) {
            if (SIGN_SWATCHES[i][0] === hex) return SIGN_SWATCHES[i][1];
        }
        return "";
    }
    function refreshColorPanel() {
        var panel = document.getElementById("signRouteColorPanel");
        if (!panel) return;
        var route = selectedColorRoute;
        if (!route) { panel.hidden = true; return; }
        panel.hidden = false;
        var override = routeColorOverrides[route] || "";
        var effective = override || autoCellStyle(route).bg;
        document.getElementById("signColorPanelRoute").textContent = route + " 格底色";
        document.getElementById("signColorPanelState").textContent = !override
            ? "自動判定"
            : "手動：" + (swatchName(override) || "自訂");
        panel.querySelectorAll("[data-sign-swatch]").forEach(function (btn) {
            var v = btn.getAttribute("data-sign-swatch");
            var active = v === "auto" ? !override
                : v === "custom" ? (!!override && !swatchName(override)) || customColorOpen
                : override === v;
            btn.setAttribute("aria-pressed", active ? "true" : "false");
        });
        var row = document.getElementById("signCustomColorRow");
        if (row) row.hidden = !customColorOpen;
        /* 自訂欄同步現時底色，但不覆蓋用家正輸入的欄位 */
        var cmyk = hexToCmyk(effective);
        [["signCustomColor", effective], ["signCustomHex", effective],
         ["signCustomC", cmyk.c], ["signCustomM", cmyk.m],
         ["signCustomY", cmyk.y], ["signCustomK", cmyk.k]].forEach(function (pair) {
            var el = document.getElementById(pair[0]);
            if (el && document.activeElement !== el) el.value = pair[1];
        });
    }
    function renderRouteColorEditors() {
        var box = document.getElementById("signRouteColors");
        if (!box) return;
        var kind = val("signType");
        var uniq = [];
        routes().forEach(function (r) { if (uniq.indexOf(r) < 0) uniq.push(r); });
        var label = document.getElementById("signRouteColorsLabel");
        if (kind === "alighting" || isOneByOne() || !uniq.length) {
            box.hidden = true;
            box.textContent = "";
            if (label) label.hidden = true;
            selectedColorRoute = "";
            refreshColorPanel();
            return;
        }
        if (label) label.hidden = false;
        if (uniq.indexOf(selectedColorRoute) < 0) selectedColorRoute = uniq[0];
        box.hidden = false;
        box.textContent = "";
        uniq.forEach(function (route) {
            var chip = document.createElement("button");
            chip.type = "button";
            chip.className = "route-chip";
            chip.setAttribute("aria-pressed",
                route === selectedColorRoute ? "true" : "false");
            chip.setAttribute("aria-label", "更改 " + route + " 格底色");
            var dot = document.createElement("span");
            dot.className = "chip-dot";
            dot.style.background = cellStyle(route).bg;
            chip.appendChild(dot);
            chip.appendChild(document.createTextNode(route));
            chip.addEventListener("click", function () {
                selectedColorRoute = route;
                var override = routeColorOverrides[route] || "";
                customColorOpen = !!override && !swatchName(override);
                renderRouteColorEditors();
            });
            box.appendChild(chip);
        });
        refreshColorPanel();
    }
    function applySelectedRouteColor(hex) {
        if (!selectedColorRoute) return;
        if (hex) routeColorOverrides[selectedColorRoute] = hex;
        else delete routeColorOverrides[selectedColorRoute];
        renderRouteColorEditors();
        draw();
    }
    (function wireColorPanel() {
        var panel = document.getElementById("signRouteColorPanel");
        if (!panel) return;
        panel.querySelectorAll("[data-sign-swatch]").forEach(function (btn) {
            btn.addEventListener("click", function () {
                var v = btn.getAttribute("data-sign-swatch");
                if (v === "auto") {
                    customColorOpen = false;
                    applySelectedRouteColor("");
                } else if (v === "custom") {
                    customColorOpen = true;
                    refreshColorPanel();
                } else {
                    customColorOpen = false;
                    applySelectedRouteColor(v);
                }
            });
        });
        var color = document.getElementById("signCustomColor");
        if (color) color.addEventListener("input", function () {
            applySelectedRouteColor(color.value);
        });
        var hex = document.getElementById("signCustomHex");
        if (hex) hex.addEventListener("input", function () {
            var v = hex.value.trim();
            if (/^#[0-9a-f]{6}$/i.test(v)) applySelectedRouteColor(v.toLowerCase());
        });
        ["signCustomC", "signCustomM", "signCustomY", "signCustomK"].forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.addEventListener("input", function () {
                applySelectedRouteColor(cmykToHex(
                    val("signCustomC"), val("signCustomM"),
                    val("signCustomY"), val("signCustomK")));
            });
        });
    })();
    /* 款式下拉（同路線圖款式切換）＋類型分段掣：款式與類型分開，
       轉款不改類型、改類型不轉款；搜尋站柱、套裝切換、重新拆牌
       都保持目前款式（Lo 2026-12-31），不用手動轉回水晶。
       水晶現實無寫明巴士站／總站：水晶款收起「總站」，
       一般路線格掣改稱「路線格」（牌面不寫巴士站），落客多／個別
       保留並以水晶款式顯示。套裝內的總站牌在水晶款直接用
       1×1 大路線號（共享同行置中），不寫總站字眼、不加往／TO
       目的地（Lo 2027-01-01）。 */
    function setSignKind(kind) {
        var sel = document.getElementById("signType");
        sel.value = kind;
        sel.dispatchEvent(new Event("input", { bubbles: true }));
    }
    (function wireTypeSegmented() {
        document.querySelectorAll("[data-sign-type]").forEach(function (btn) {
            btn.addEventListener("click", function () {
                setSignKind(btn.getAttribute("data-sign-type"));
            });
        });
        var style = document.getElementById("signStyle");
        if (style) {
            style.value = currentStyle;
            style.addEventListener("change", function () {
                currentStyle = style.value === "crystal" ? "crystal" : "classic";
                try {
                    localStorage.setItem("waypost-sign-style", currentStyle);
                } catch (e) {}
                syncDestFields(); draw();
            });
        }
    })();
    function syncTypeSegmented() {
        var kind = val("signType");
        var style = document.getElementById("signStyle");
        if (style) style.value = currentStyle;
        document.querySelectorAll("[data-sign-type]").forEach(function (btn) {
            var t = btn.getAttribute("data-sign-type");
            btn.setAttribute("aria-pressed", t === kind ? "true" : "false");
            btn.hidden = isCrystal() && t === "terminus";
            if (t === "stop") {
                btn.innerHTML = isCrystal()
                    ? "路線格<small>ROUTES</small>"
                    : "巴士站<small>BUS STOP</small>";
            }
        });
    }
    /* 空白狀態：預覽提示，下載停用並講明原因，不出空白檔 */
    function downloadBlockReason() {
        var kind = val("signType"), n = routes().length;
        if (!val("signTc").trim() && !val("signEn").trim() &&
            !val("signPole").trim() && !n) {
            return "未有內容：搜尋站柱或手動填入後才可下載。";
        }
        if (kind === "stop" && !n) {
            return "請先輸入路線號，才可下載。";
        }
        if ((kind === "terminus" || kind === "alighting-route") && !n) {
            return "請先輸入路線號，才可下載。";
        }
        if (kind === "alighting-route" && n > 18) {
            return "個別落客站現有 " + n + " 條路線，上格格仔最多 18 條；" +
                "請分多張製作，才可下載，避免截斷。";
        }
        if (splitMode) {
            if (!splitGroups[0].length || !splitGroups[1].length) {
                return "分拆有一張沒有路線，請移回路線或取消分拆，才可下載。";
            }
            if (splitGroups[0].length > 30 || splitGroups[1].length > 30) {
                return "分拆後仍有一張超過 30 條（" + splitGroups[0].length +
                    "／" + splitGroups[1].length +
                    " 條），兩張不足以顯示全部；請減少路線或分多張手動製作。";
            }
        } else if (kind === "stop" && n > 30) {
            return "現有 " + n + " 條路線，超過一張 30 格；請先分拆兩張，才可下載，避免下載截斷版。";
        } else if (kind === "stop" ||
                   (kind === "terminus" && n > 1 && !isSharedTerminus())) {
            var manual = /^(\d+)x(\d+)$/.exec(val("signCols"));
            var cap = manual ? parseInt(manual[1], 10) * parseInt(manual[2], 10)
                : (n <= 4 ? 4 : n <= 8 ? 9 : n <= 13 ? 16 : n <= 20 ? 20 : 30);
            if (n > cap) {
                return "現有 " + n + " 條路線，超出所選格數 " + cap +
                    " 格；請改用較大格數或分拆，才可下載。";
            }
        }
        return "";
    }
    function syncBlankState() {
        var blank = !val("signTc").trim() && !val("signEn").trim() &&
            !val("signPole").trim() && !routes().length;
        var hint = document.getElementById("signBlankHint");
        if (hint) hint.hidden = !blank;
        var block = downloadBlockReason();
        var allBlock = block;
        if (setMode && signs.length > 1 && !splitMode) {
            var checked = signs.filter(function (s) { return s.checked; });
            allBlock = !checked.length ? "未有剔選站牌，全部下載不可用。"
                : checked.some(function (s) {
                    return ((s.kind === "terminus" ||
                            s.kind === "alighting-route") && !s.routes.length) ||
                        (s.kind === "stop" && !s.routes.length);
                }) ? "有剔選站牌未輸入路線號，全部下載不可用。"
                : checked.some(function (s) {
                    return s.kind === "stop" && !s.split && s.routes.length > 30;
                }) ? "有剔選巴士站牌超過 30 條未分拆，全部下載不可用。"
                : checked.some(function (s) {
                    return s.kind === "alighting-route" && s.routes.length > 18;
                }) ? "有剔選落客牌超過 18 條，全部下載不可用。" : "";
        }
        ["signDownload", "signDownloadSvg", "signDownloadPdf"]
            .forEach(function (id) {
                var el = document.getElementById(id);
                if (el) el.disabled = !!block;
            });
        ["signDownload2", "signDownloadSvg2", "signDownloadPdf2"]
            .forEach(function (id) {
                var el = document.getElementById(id);
                if (el) el.disabled = !!allBlock;
            });
        document.querySelectorAll("[data-dl]").forEach(function (btn) {
            btn.disabled = /2$/.test(btn.getAttribute("data-dl"))
                ? !!allBlock : !!block;
        });
        var dlHint = document.getElementById("signDownloadHint");
        if (dlHint) {
            var en = val("signEn").trim();
            var trunc = en.length >= 50 && en.indexOf("(") >= 0 &&
                en.lastIndexOf("(") > en.lastIndexOf(")");
            dlHint.textContent = block ||
                (trunc ? "英文站名可能被資料來源截斷，請核對並手動補全後才下載。" : "");
        }
    }
    /* 分拆介面同步：提示／面板 chips／預覽分頁／下載六掣 */
    function syncSplitUI() {
        var kind = val("signType");
        if (kind !== "stop" && splitMode) splitMode = false;
        reconcileSplit();
        var n = routes().length;
        var prompt = document.getElementById("signSplitPrompt");
        if (prompt) {
            var showPrompt = kind === "stop" && !splitMode && n >= 21 &&
                (n > 30 || !splitDismissed);
            prompt.hidden = !showPrompt;
            if (showPrompt) {
                document.getElementById("signSplitPromptText").textContent = n > 60
                    ? "現有 " + n + " 條路線，兩張每張 30 格亦不足以顯示全部；分拆兩張後仍會阻止下載，請分多張手動製作或減少路線。"
                    : n > 40
                    ? "現有 " + n + " 條路線，必須分拆兩張；兩張仍會較密（每張超過 20 條），如要跟官方每張不超過 20 條，建議分多張。自動按目的地大方向分組，可手動移組。"
                    : n > 30
                    ? "現有 " + n + " 條路線，超過一張 6×5／5×6 的 30 格，必須分拆兩張。自動按目的地大方向分組，通宵線跟目的地，不平均分；分拆後可手動移組。"
                    : "路線較多（" + n + " 條），建議分拆兩張，格仔較大較易讀。自動按目的地大方向分組，通宵線跟目的地，不平均分；亦可維持一張 " +
                    (n === 24 ? "4×6" : "6×5 或 5×6") + "。";
                var keep = document.getElementById("signSplitKeep");
                if (keep) keep.hidden = n > 30;
            }
        }
        var panel = document.getElementById("signSplitPanel");
        if (panel) {
            panel.hidden = !splitMode;
            if (splitMode) {
                [0, 1].forEach(function (idx) {
                    var g = gridForCount(Math.max(1, splitGroups[idx].length));
                    document.getElementById("signSplitTitle" + (idx + 1)).textContent =
                        (idx === 0 ? "第一張" : "第二張") + "・" + splitLabels[idx] +
                        "・" + splitGroups[idx].length + " 條・" + g[0] + "×" + g[1];
                    var box = document.getElementById("signSplitGroup" + (idx + 1));
                    box.textContent = "";
                    splitGroups[idx].forEach(function (route) {
                        var chip = document.createElement("button");
                        chip.type = "button";
                        chip.className = "route-chip split-chip";
                        chip.setAttribute("aria-pressed",
                            route === selectedSplitRoute ? "true" : "false");
                        var dinfo = routeDests[route] || {};
                        var dest = dinfo.all && dinfo.all.length > 1
                            ? dinfo.all.join("／") : (dinfo.tc || "");
                        chip.title = dest ? route + " 往" + dest : route;
                        var dot = document.createElement("span");
                        dot.className = "chip-dot";
                        dot.style.background = cellStyle(route).bg;
                        chip.appendChild(dot);
                        chip.appendChild(document.createTextNode(route));
                        chip.addEventListener("click", function () {
                            selectedSplitRoute =
                                selectedSplitRoute === route ? "" : route;
                            syncDestFields();
                        });
                        box.appendChild(chip);
                    });
                });
                var moveBtn = document.getElementById("signSplitMove");
                var fromGroup = splitGroups[0].indexOf(selectedSplitRoute) >= 0 ? 0
                    : splitGroups[1].indexOf(selectedSplitRoute) >= 0 ? 1 : -1;
                if (moveBtn) moveBtn.disabled = !selectedSplitRoute ||
                    fromGroup < 0 || splitGroups[fromGroup].length <= 1;
                var note = document.getElementById("signSplitNote");
                if (note) {
                    var unknownHere = splitUnknown.filter(function (r) {
                        return routes().indexOf(r) >= 0;
                    });
                    note.textContent = !Object.keys(routeDests).length
                        ? "手動輸入沒有目的地資料，自動分組只按排序分半；撳路線再按「移去另一張」手動確認分組。"
                        : unknownHere.length
                            ? "地區待確認：" + unknownHere.slice(0, 8).join("、") +
                              (unknownHere.length > 8
                                  ? " 等 " + unknownHere.length + " 條" : "") +
                              "（已放入較少路線一張，請撳路線移組確認）。其餘按目的地大方向分組，通宵線跟目的地。"
                            : "自動按目的地大方向分組，通宵線跟目的地，不平均分；撳路線再按「移去另一張」可手動調整，底色跟路線號保留。";
                }
            }
        }
        var tabs = document.getElementById("signSheetTabs");
        if (tabs) {
            tabs.hidden = !splitMode;
            tabs.querySelectorAll("[data-sheet]").forEach(function (btn) {
                var idx = parseInt(btn.getAttribute("data-sheet"), 10);
                btn.textContent = (idx === 0 ? "第一張" : "第二張") +
                    (splitMode ? "（" + splitGroups[idx].length + " 條）" : "");
                btn.setAttribute("aria-pressed",
                    idx === activeSheet ? "true" : "false");
            });
        }
        var setAll = setMode && signs.length > 1 && !splitMode;
        var row2 = document.getElementById("signDownloadRow2");
        if (row2) row2.hidden = !(splitMode || setAll);
        [["signDownload", "PNG"], ["signDownloadSvg", "SVG"],
         ["signDownloadPdf", "A4 PDF"]].forEach(function (pair) {
            var el = document.getElementById(pair[0]);
            if (el) el.textContent = splitMode ? pair[1] + "-1" : pair[1];
        });
        var allLabels = { signDownload2: "A4 PDF 全部",
            signDownloadSvg2: "SVG ZIP", signDownloadPdf2: "PNG ZIP" };
        Object.keys(allLabels).forEach(function (id) {
            var el2 = document.getElementById(id);
            if (!el2) return;
            var base = id.indexOf("Svg") >= 0 ? "SVG"
                : id.indexOf("Pdf") >= 0 ? "A4 PDF" : "PNG";
            el2.textContent = splitMode ? base + "-2" : allLabels[id];
        });
        document.querySelectorAll("[data-dl]").forEach(function (btn) {
            var id = btn.getAttribute("data-dl");
            var base = id.indexOf("Svg") >= 0 ? "SVG"
                : id.indexOf("Pdf") >= 0 ? "A4 PDF" : "PNG";
            var second = /2$/.test(id);
            btn.hidden = second && !(splitMode || setAll);
            btn.textContent = splitMode ? base + (second ? "-2" : "-1")
                : second ? allLabels[id] : base;
        });
        var gridField = document.getElementById("signGridField");
        if (gridField && splitMode) gridField.hidden = true;
        var count = document.getElementById("signRouteCount");
        if (count && splitMode) {
            count.textContent = n + " 條路線・分拆兩張";
        }
    }
    (function wireSplit() {
        function on(id, fn) {
            var el = document.getElementById(id);
            if (el) el.addEventListener("click", fn);
        }
        on("signSplitStart", function () { startSplit(); syncDestFields(); draw(); });
        on("signSplitKeep", function () { splitDismissed = true; syncDestFields(); });
        on("signSplitAuto", function () { startSplit(); syncDestFields(); draw(); });
        on("signSplitCancel", function () {
            splitMode = false; selectedSplitRoute = "";
            if (routes().length <= 30) splitDismissed = true;
            syncDestFields(); draw();
        });
        on("signSplitMove", function () {
            if (!selectedSplitRoute) return;
            var from = splitGroups[0].indexOf(selectedSplitRoute) >= 0 ? 0 : 1;
            splitGroups[from] = splitGroups[from].filter(function (r) {
                return r !== selectedSplitRoute;
            });
            splitGroups[1 - from] = sortRoutes(
                splitGroups[1 - from].concat([selectedSplitRoute]));
            activeSheet = 1 - from;
            splitManualMoved = true;
            syncDestFields(); draw();
        });
        document.querySelectorAll("[data-sheet]").forEach(function (btn) {
            btn.addEventListener("click", function () {
                activeSheet = parseInt(btn.getAttribute("data-sheet"), 10);
                syncDestFields(); draw();
            });
        });
    })();
    function renderOriginChoice() {
        var field = document.getElementById("signOriginChoiceField");
        var box = document.getElementById("signOriginChoice");
        if (!field || !box) return;
        field.hidden = !(val("signType") === "terminus" &&
                         routes().length <= 1 && originChoices.length > 1);
        box.textContent = "";
        originChoices.forEach(function (o, idx) {
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "route-chip";
            btn.textContent = "往" + (o.destTc || o.destEn || "") +
                (o.special ? "（特別班次）" : "");
            btn.setAttribute("aria-pressed",
                idx === selectedOrigin ? "true" : "false");
            btn.addEventListener("click", function () {
                applyOrigin(idx);
                syncDestFields();
                draw();
            });
            box.appendChild(btn);
        });
    }
    function applyOrigin(idx) {
        var o = originChoices[idx];
        if (!o) return;
        selectedOrigin = idx;
        document.getElementById("signDestTc").value = o.destTc || "";
        document.getElementById("signDestEn").value =
            (o.destEn || "").toUpperCase();
        normalizeDestFields();
        var noteEl = document.getElementById("signRouteNote");
        if (o.special) {
            /* 終點資料寫明特別班次：右方附加字預填（可改） */
            noteEl.value = "特別班次";
            autoNotePrefill = true;
        } else if (autoNotePrefill && noteEl.value === "特別班次") {
            /* 切回常規清走自動預填字，手改過的不覆蓋 */
            noteEl.value = "";
            autoNotePrefill = false;
        }
    }
    function syncDestFields() {
        captureSign();
        var kind = val("signType");
        syncTypeSegmented();
        var dest = document.getElementById("signDestFields");
        /* 總站每行一條多路線圓牌變多格、不繪目的地，欄位收起；
           同一行逗號共享總站經典款照繪往／TO，欄位顯示
           （2026-12-30）。水晶款總站直接 1×1、不加往／TO，
           目的地欄位收起（Lo 2027-01-01），資料保留切回經典款照用。 */
        if (dest) dest.hidden = !(kind === "terminus" &&
            (routes().length <= 1 || isSharedTerminus()));
        renderOriginChoice();
        var noteField = document.getElementById("signRouteNoteField");
        if (noteField) noteField.hidden = !(kind === "terminus" ||
            (kind === "alighting-route" && routes().length <= 3));
        var routesField = document.getElementById("signRoutesField");
        if (routesField) routesField.hidden = kind === "alighting";
        var sortRow = document.getElementById("signSortRow");
        if (sortRow) sortRow.hidden = kind === "alighting-route" || kind === "alighting" || isOneByOne();
        var gridField = document.getElementById("signGridField");
        if (gridField) gridField.hidden = kind === "alighting-route" ||
            kind === "alighting" || isSharedTerminus() ||
            (isCrystal() && kind === "terminus" && routes().length <= 1);
        var label = document.getElementById("signRoutesLabel");
        if (label) label.textContent = kind === "alighting-route" && routes().length > 3
            ? "路線號（每行一條，上格自動格仔顯示）"
            : kind === "alighting-route"
            ? "路線號（與其他路線分享可用逗號分隔，例如 3D, N3D）"
            : isOneByOne()
            ? "路線號（1×1 只輸入一條路線）"
            : isCrystal() && kind === "stop"
            ? "路線號（水晶站柱，格數組合跟經典紅鐵牌一致；格底色自動判定，可逐條更改）"
            : kind === "terminus"
            ? "路線號（同一行逗號分隔即共享一張總站牌，例如 3D, N3D；每行一條則多格）"
            : "路線號（每行一條；格底色自動判定，可逐條更改）";
        var routesEl = document.getElementById("signRoutes");
        if (routesEl) routesEl.rows =
            (kind === "alighting-route" && routes().length <= 3) || isOneByOne() ? 2 : 6;
        var count = document.getElementById("signRouteCount");
        if (count) {
            var n = routes().length;
            count.textContent = kind === "alighting" ? "" :
                n ? n + " 條路線" : "";
        }
        renderRouteColorEditors();
        syncSplitUI();
        renderSetList();
        syncBlankState();
    }
    (function wireSetPanel() {
        function on(id, fn) {
            var el = document.getElementById(id);
            if (el) el.addEventListener("click", fn);
        }
        var ret = document.getElementById("signSetReturn");
        if (ret) ret.addEventListener("change", rebuildSet);
        on("signSetAuto", rebuildSet);
        on("signSetMerge", function () {
            captureSign();
            var all = [];
            signs.forEach(function (s) {
                s.routes.forEach(function (r) {
                    if (all.indexOf(r) < 0) all.push(r);
                });
            });
            var allOrigin = poleRecords.length > 0 && poleRecords.every(
                function (r) { return r.role === "origin"; });
            signs = [makeSign(allOrigin ? "terminus" : "stop", sortRoutes(all))];
            loadSign(0);
        });
        on("signSetAdd", function () {
            captureSign();
            signs.push(makeSign("stop", []));
            loadSign(signs.length - 1);
        });
        on("signSetDup", function () {
            captureSign();
            var s = signs[activeSign];
            var copy = makeSign(s.kind, s.routes, s.destTc, s.destEn, s.note);
            copy.cols = s.cols; copy.split = s.split; copy.shared = s.shared;
            copy.splitGroups = s.splitGroups.map(function (g) { return g.slice(); });
            signs.splice(activeSign + 1, 0, copy);
            loadSign(activeSign + 1);
        });
        on("signSetDel", function () {
            if (signs.length <= 1) return;
            signs.splice(activeSign, 1);
            loadSign(Math.min(activeSign, signs.length - 1));
        });
    })();
    ["signType", "signTc", "signEn", "signPole", "signRoutes", "signCols", "signDestTc", "signDestEn",
     "signRouteNote", "signCircleColor", "signPlateColor"
    ].forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("input", function () { syncDestFields(); draw(); });
        el.addEventListener("change", function () { syncDestFields(); draw(); });
    });
    syncDestFields();
    /* 離開編輯格時將自動分行如實列回格內，方便直觀及事後調整 */
    ["signDestTc", "signDestEn"].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.addEventListener("blur", function () { normalizeDestFields(); draw(); });
    });
    var sortBtn = document.getElementById("signSortRoutes");
    if (sortBtn) sortBtn.addEventListener("click", function () {
        document.getElementById("signRoutes").value =
            sortRoutes(routes()).join(
                ((val("signType") === "alighting-route" && routes().length <= 3) ||
                 isSharedTerminus()) ? ", " : "\n");
        syncDestFields();
        draw();
    });
    (function () {
        var noteEl = document.getElementById("signRouteNote");
        if (noteEl) noteEl.addEventListener("input", function () {
            if (noteEl.value !== "特別班次") autoNotePrefill = false;
        });
    })();
    document.addEventListener("pole-selected", function (ev) {
        var d = ev.detail;
        routeDests = d.routeDests || {};
        splitMode = false; splitDismissed = false;
        activeSheet = 0; selectedSplitRoute = "";
        document.getElementById("signTc").value = d.tc || "";
        document.getElementById("signEn").value = (d.en || "").toUpperCase();
        document.getElementById("signPole").value = d.code || "";
        /* 切換站柱先清舊目的地／附加字，再按新站柱站種預選，
           不保留上一支站柱的總站／落客狀態（2026-12-30）。 */
        document.getElementById("signDestTc").value = "";
        document.getElementById("signDestEn").value = "";
        document.getElementById("signRouteNote").value = "";
        autoNotePrefill = false;
        /* 手動底色亦不帶到新站柱（Lo 2026-12-30 截圖 3D 變橙）：
           載入新站柱回復自動判定，龍運 E／S／A、通宵、隧道色
           即時生效，不被上一支站柱手動揀色殘留覆蓋。 */
        routeColorOverrides = {};
        poleRecords = d.records || [];
        var retEl = document.getElementById("signSetReturn");
        if (retEl) retEl.checked = false;
        signs = buildSignsFromRecords(false);
        setMode = signs.length > 0;
        if (setMode) {
            loadSign(0);
        } else {
            document.getElementById("signType").value = "stop";
            document.getElementById("signRoutes").value = d.routes.join("\n");
        }
        var summary = document.getElementById("poleLoadedSummary");
        if (summary) {
            summary.hidden = false;
            summary.textContent = "";
            var strong = document.createElement("b");
            strong.textContent = d.tc || "";
            summary.appendChild(strong);
            summary.appendChild(document.createTextNode(
                (d.code ? "・" + d.code : "") +
                "・" + d.routes.length + " 條路線（已載入，可在下面調整）" +
                (d.enTruncated ? "。英文站名可能被資料來源截斷，已去掉未完整尾段，請核對補全" : "") +
                (setMode ? "。已自動拆成 " + signs.length + " 張站牌套裝" : "")));
        }
        syncDestFields();
        draw();
        canvas.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    /* 下載：PNG（300 dpi）／分圖層 SVG／A4 PDF（600 dpi），
       檔名按站柱編號，其次中文站名，其次路線號。 */
    /* 下載檔案來源標示：只加入檔名及 metadata，不改圖面。 */
    var WAYPOST_UNOFFICIAL_NOTICE =
        "Waypost 非官方生成，與各巴士公司無關，未獲相關公司授權、認可或背書；資料只供參考，以官方公布為準。未經授權不要當作公司正式告示張貼。";
    function addPngMetadata(blob, title) {
        return blob.arrayBuffer().then(function (buffer) {
            var bytes = new Uint8Array(buffer);
            var signature = [137, 80, 78, 71, 13, 10, 26, 10];
            if (bytes.length < 33 || signature.some(function (value, i) {
                return bytes[i] !== value;
            }) || String.fromCharCode.apply(null, bytes.slice(12, 16)) !== "IHDR")
                return blob;
            var encoder = new TextEncoder();
            function chunk(keyword, text) {
                var data = Array.from(encoder.encode(keyword))
                    .concat([0, 0, 0, 0, 0], Array.from(encoder.encode(text)));
                var type = encoder.encode("iTXt");
                var out = new Uint8Array(12 + data.length);
                out.set([(data.length >>> 24) & 255,
                    (data.length >>> 16) & 255, (data.length >>> 8) & 255,
                    data.length & 255], 0);
                out.set(type, 4);
                out.set(data, 8);
                var crc = crc32(new Uint8Array(
                    Array.from(type).concat(data)));
                out.set([(crc >>> 24) & 255, (crc >>> 16) & 255,
                    (crc >>> 8) & 255, crc & 255], 8 + data.length);
                return out;
            }
            return new Blob([bytes.slice(0, 33),
                chunk("Title", title), chunk("Author", "Waypost"),
                chunk("Description", WAYPOST_UNOFFICIAL_NOTICE),
                bytes.slice(33)], { type: "image/png" });
        }).catch(function () { return blob; });
    }
    function pdfInfoObject(title) {
        function hex(text) {
            var out = "FEFF";
            for (var i = 0; i < text.length; i++)
                out += text.charCodeAt(i).toString(16)
                    .padStart(4, "0").toUpperCase();
            return "<" + out + ">";
        }
        return "<< /Title " + hex(title) + " /Author " + hex("Waypost") +
            " /Creator " + hex("Waypost") + " /Subject " +
            hex(WAYPOST_UNOFFICIAL_NOTICE) + " /Keywords " +
            hex("Waypost, unofficial, 非官方") + " >>";
    }
    function svgMetadata(title) {
        function esc(text) {
            return String(text).replace(/&/g, "&amp;")
                .replace(/</g, "&lt;").replace(/>/g, "&gt;");
        }
        return "<title>" + esc(title) + "</title>\n<desc>" +
            esc(WAYPOST_UNOFFICIAL_NOTICE) + "</desc>\n<metadata>" +
            esc(WAYPOST_UNOFFICIAL_NOTICE) + "</metadata>\n";
    }
    function signFileBase() {
        var raw = val("signPole").trim() || val("signTc").trim() ||
            routes().join("-") || "manual";
        return "waypost-unofficial-stop-sign-" + raw.replace(/[\\/:*?"<>|\s]+/g, "-") +
            (isCrystal() ? "-crystal" : "");
    }
    var WAYPOST_PRINT_NOTICE =
        "Waypost 非官方生成｜不得冒認為官方文件或誤導公眾";
    var PRINT_STRIP_MM = 7;
    function appendPrintNotice(source, scale) {
        var stripH = Math.round(PRINT_STRIP_MM * MM * scale);
        var out = document.createElement("canvas");
        out.width = source.width;
        out.height = source.height + stripH;
        var octx = out.getContext("2d");
        octx.fillStyle = "#fff";
        octx.fillRect(0, 0, out.width, out.height);
        octx.drawImage(source, 0, 0);
        octx.fillStyle = "#555";
        octx.font = (2.5 * MM * scale) +
            "px 'Noto Sans TC','PingFang TC',sans-serif";
        octx.textAlign = "right";
        octx.textBaseline = "middle";
        octx.fillText(WAYPOST_PRINT_NOTICE,
            out.width - 3 * MM * scale, source.height + stripH / 2);
        return out;
    }
    function downloadBlob(blob, filename) {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.target = "_blank";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
    }
    /* 以倍率重繪至離屏 canvas（座標不變，ctx 縮放） */
    function renderScaled(scale, sheet) {
        var c = document.createElement("canvas");
        c.width = W * scale; c.height = H * scale;
        var cctx = c.getContext("2d");
        cctx.scale(scale, scale);
        var old = ctx; ctx = cctx;
        try { draw(sheet); } finally { ctx = old; }
        return c;
    }
    function sheetSuffix(sheet) {
        return splitMode ? "-" + ((sheet == null ? activeSheet : sheet) + 1) : "";
    }
    function downloadPng(sheet) {
        appendPrintNotice(renderScaled(2, sheet), 2).toBlob(function (blob) {
            if (!blob) return;
            addPngMetadata(blob, "Waypost 非官方站牌").then(function (marked) {
                downloadBlob(marked,
                    signFileBase() + sheetSuffix(sheet) + "-A4-300dpi.png");
            });
        }, "image/png");
    }
    document.getElementById("signDownload").addEventListener("click", function () {
        confirmWaypostDownload(function () { downloadPng(splitMode ? 0 : null); });
    });
    var dlPng2 = document.getElementById("signDownload2");
    if (dlPng2) dlPng2.addEventListener("click", function () {
        confirmWaypostDownload(function () {
            if (splitMode) downloadPng(1); else downloadAllPdf();
        });
    });
    /* 分圖層向量 SVG：錄製繪圖指令，按元素分類群組，文字可編輯 */
    function buildLayeredSVG(sheet) {
        var esc = function (t) {
            return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;")
                .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
        };
        var measureCtx = document.createElement("canvas").getContext("2d");
        var groups = [], groupMap = {}, group = "背景", defs = [], clipSeq = 0;
        var imgCache = {};
        function imageHref(img) {
            var key = img.src || "";
            if (!imgCache[key]) {
                var c = document.createElement("canvas");
                c.width = img.naturalWidth || img.width;
                c.height = img.naturalHeight || img.height;
                c.getContext("2d").drawImage(img, 0, 0);
                imgCache[key] = c.toDataURL("image/png");
            }
            return imgCache[key];
        }
        var gradSeq = 0;
        function paint(v) {
            return v && v.__svgGradient ? "url(#" + v.__svgGradient + ")" : esc(v);
        }
        var rec = {
            fillStyle: "#000", strokeStyle: "#000", lineWidth: 1,
            font: "10px sans-serif", textAlign: "left",
            textBaseline: "alphabetic", letterSpacing: "0px",
            globalAlpha: 1, shadowColor: "rgba(0,0,0,0)",
            shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
            _m: [1, 0, 0, 1, 0, 0], _stack: [], _path: [],
            _clip: null,
            setGroup: function (name) { group = name; },
            _add: function (el) {
                if (this._clip) el = el.replace(/\/>$/,
                    ' clip-path="url(#' + this._clip + ')"/>');
                if (!groupMap[group]) {
                    groupMap[group] = [];
                    groups.push([group, groupMap[group]]);
                }
                groupMap[group].push(el);
            },
            _pt: function (x, y) {
                var m = this._m;
                return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
            },
            _transformAttr: function () {
                var m = this._m;
                return (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 &&
                    m[4] === 0 && m[5] === 0) ? ""
                    : ' transform="matrix(' + m.map(function (v) {
                        return +v.toFixed(3);
                    }).join(" ") + ')"';
            },
            save: function () {
                this._stack.push({ m: this._m.slice(),
                    fillStyle: this.fillStyle, strokeStyle: this.strokeStyle,
                    lineWidth: this.lineWidth, font: this.font,
                    textAlign: this.textAlign, textBaseline: this.textBaseline,
                    letterSpacing: this.letterSpacing, clip: this._clip,
                    shadowColor: this.shadowColor, shadowBlur: this.shadowBlur,
                    shadowOffsetX: this.shadowOffsetX,
                    shadowOffsetY: this.shadowOffsetY });
            },
            restore: function () {
                var s = this._stack.pop();
                if (!s) return;
                this._m = s.m; this.fillStyle = s.fillStyle;
                this.strokeStyle = s.strokeStyle; this.lineWidth = s.lineWidth;
                this.font = s.font; this.textAlign = s.textAlign;
                this.textBaseline = s.textBaseline;
                this.letterSpacing = s.letterSpacing; this._clip = s.clip;
                this.shadowColor = s.shadowColor; this.shadowBlur = s.shadowBlur;
                this.shadowOffsetX = s.shadowOffsetX;
                this.shadowOffsetY = s.shadowOffsetY;
            },
            translate: function (x, y) {
                var m = this._m;
                this._m = [m[0], m[1], m[2], m[3],
                    m[4] + m[0] * x + m[2] * y, m[5] + m[1] * x + m[3] * y];
            },
            scale: function (x, y) {
                var m = this._m;
                this._m = [m[0] * x, m[1] * x, m[2] * y, m[3] * y, m[4], m[5]];
            },
            createLinearGradient: function (x0, y0, x1, y1) {
                gradSeq++;
                var id = "grad" + gradSeq, stops = [];
                var g = { __svgGradient: id,
                    addColorStop: function (o, c) { stops.push([o, c]); } };
                /* 延遲寫入 defs，等 stop 加齊；用 getter 物件保存參照 */
                defs.push({ gradient: g, id: id, x0: x0, y0: y0,
                    x1: x1, y1: y1, stops: stops });
                return g;
            },
            rect: function (x, y, w, h) {
                this.moveTo(x, y); this.lineTo(x + w, y);
                this.lineTo(x + w, y + h); this.lineTo(x, y + h);
                this.closePath();
            },
            measureText: function (t) {
                measureCtx.font = this.font;
                return measureCtx.measureText(t);
            },
            beginPath: function () { this._path = []; },
            moveTo: function (x, y) {
                var p = this._pt(x, y);
                this._path.push("M" + p[0].toFixed(1) + " " + p[1].toFixed(1));
            },
            lineTo: function (x, y) {
                var p = this._pt(x, y);
                this._path.push("L" + p[0].toFixed(1) + " " + p[1].toFixed(1));
            },
            arcTo: function (x1, y1, x2, y2, r) {
                var p1 = this._pt(x1, y1), p2 = this._pt(x2, y2);
                var dx = p2[0] - p1[0], dy = p2[1] - p1[1];
                var len = Math.hypot(dx, dy) || 1;
                this._path.push("Q" + p1[0].toFixed(1) + " " + p1[1].toFixed(1) +
                    " " + (p1[0] + dx / len * r).toFixed(1) + " " +
                    (p1[1] + dy / len * r).toFixed(1));
            },
            arc: function (x, y, r, a0, a1) {
                var steps = 48;
                for (var i = 0; i <= steps; i++) {
                    var a = a0 + (a1 - a0) * i / steps;
                    var px = x + r * Math.cos(a), py = y + r * Math.sin(a);
                    if (i === 0 && !this._path.length) this.moveTo(px, py);
                    else this.lineTo(px, py);
                }
            },
            ellipse: function (x, y, rx, ry, rot, a0, a1) {
                var steps = 64;
                for (var i = 0; i <= steps; i++) {
                    var a = a0 + (a1 - a0) * i / steps;
                    var px = x + rx * Math.cos(a), py = y + ry * Math.sin(a);
                    if (i === 0 && !this._path.length) this.moveTo(px, py);
                    else this.lineTo(px, py);
                }
            },
            closePath: function () { this._path.push("Z"); },
            clip: function () {
                clipSeq++;
                this._clip = "clip" + clipSeq;
                defs.push('<clipPath id="' + this._clip + '"><path d="' +
                    this._path.join(" ") + '"/></clipPath>');
            },
            fill: function () {
                if (this._path.length) this._add('<path d="' +
                    this._path.join(" ") + '" fill="' + paint(this.fillStyle) + '"/>');
            },
            stroke: function () {
                if (this._path.length) this._add('<path d="' +
                    this._path.join(" ") + '" fill="none" stroke="' +
                    paint(this.strokeStyle) + '" stroke-width="' + this.lineWidth + '"/>');
            },
            fillRect: function (x, y, w, h) {
                var p = this._pt(x, y);
                this._add('<rect x="' + p[0].toFixed(1) + '" y="' + p[1].toFixed(1) +
                    '" width="' + (w * this._m[0]).toFixed(1) + '" height="' +
                    (h * this._m[3]).toFixed(1) + '" fill="' + paint(this.fillStyle) + '"/>');
            },
            strokeRect: function (x, y, w, h) {
                var p = this._pt(x, y);
                this._add('<rect x="' + p[0].toFixed(1) + '" y="' + p[1].toFixed(1) +
                    '" width="' + (w * this._m[0]).toFixed(1) + '" height="' +
                    (h * this._m[3]).toFixed(1) + '" fill="none" stroke="' +
                    paint(this.strokeStyle) + '" stroke-width="' + this.lineWidth + '"/>');
            },
            _text: function (text, x, y, stroke) {
                if (!String(text).trim()) return;
                var m = /^(?:(\d+|bold|normal)\s+)?([\d.]+)px\s+(.+)$/.exec(this.font);
                var size = m ? m[2] : 12;
                var weight = m && m[1] ? (m[1] === "bold" ? "700" : m[1]) : "400";
                var family = m ? m[3] : "sans-serif";
                var anchor = this.textAlign === "center" ? "middle"
                    : this.textAlign === "right" ? "end" : "start";
                var baseline = this.textBaseline === "middle"
                    ? ' dominant-baseline="middle"'
                    : this.textBaseline === "top"
                        ? ' dominant-baseline="hanging"' : "";
                var ls = parseFloat(this.letterSpacing) || 0;
                var scaled = this._m[0] !== 1 || this._m[3] !== 1;
                var p = scaled ? [x, y] : this._pt(x, y);
                this._add('<text x="' + p[0].toFixed(1) + '" y="' + p[1].toFixed(1) +
                    '" font-family="' + esc(family) + '" font-size="' + size +
                    '" font-weight="' + weight + '" fill="' +
                    (stroke ? "none" : paint(this.fillStyle)) + '"' +
                    (stroke ? ' stroke="' + esc(this.strokeStyle) +
                        '" stroke-width="' + this.lineWidth + '"' : "") +
                    ' text-anchor="' + anchor + '"' + baseline +
                    (ls ? ' letter-spacing="' + ls.toFixed(1) + '"' : "") +
                    (scaled ? this._transformAttr() : "") + ">" +
                    esc(text) + "</text>");
            },
            fillText: function (t, x, y) { this._text(t, x, y, false); },
            strokeText: function (t, x, y) { this._text(t, x, y, true); },
            drawImage: function (img, x, y, w, h, dx, dy, dw, dh) {
                if (arguments.length >= 9) {
                    clipSeq++;
                    var cid = "clip" + clipSeq;
                    var dp = this._pt(dx, dy);
                    defs.push('<clipPath id="' + cid + '"><rect x="' +
                        dp[0].toFixed(1) + '" y="' + dp[1].toFixed(1) +
                        '" width="' + (dw * this._m[0]).toFixed(1) +
                        '" height="' + (dh * this._m[3]).toFixed(1) +
                        '"/></clipPath>');
                    var iw = img.naturalWidth || img.width;
                    var ih = img.naturalHeight || img.height;
                    var sx = dw / w, sy = dh / h;
                    var shadowAlpha = /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/
                        .exec(this.shadowColor || "");
                    if (shadowAlpha && parseFloat(shadowAlpha[1]) > 0) {
                        clipSeq++;
                        var scid = "clip" + clipSeq;
                        defs.push('<clipPath id="' + scid + '"><rect x="' +
                            (dp[0] + this.shadowOffsetX).toFixed(1) +
                            '" y="' + (dp[1] + this.shadowOffsetY).toFixed(1) +
                            '" width="' + (dw * this._m[0]).toFixed(1) +
                            '" height="' + (dh * this._m[3]).toFixed(1) +
                            '"/></clipPath>');
                        this._add('<image x="' +
                            (dp[0] - x * sx * this._m[0] +
                                this.shadowOffsetX).toFixed(1) +
                            '" y="' + (dp[1] - y * sy * this._m[3] +
                                this.shadowOffsetY).toFixed(1) +
                            '" width="' + (iw * sx * this._m[0]).toFixed(1) +
                            '" height="' + (ih * sy * this._m[3]).toFixed(1) +
                            '" href="' + imageHref(img) +
                            '" clip-path="url(#' + scid + ')" opacity="' +
                            shadowAlpha[1] +
                            '" style="filter:brightness(0)"/>');
                    }
                    this._add('<image x="' + (dp[0] - x * sx * this._m[0]).toFixed(1) +
                        '" y="' + (dp[1] - y * sy * this._m[3]).toFixed(1) +
                        '" width="' + (iw * sx * this._m[0]).toFixed(1) +
                        '" height="' + (ih * sy * this._m[3]).toFixed(1) +
                        '" href="' + imageHref(img) +
                        '" clip-path="url(#' + cid + ')"/>');
                    return;
                }
                var p = this._pt(x, y);
                var sAlpha = /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/
                    .exec(this.shadowColor || "");
                if (sAlpha && parseFloat(sAlpha[1]) > 0) {
                    this._add('<image x="' +
                        (p[0] + this.shadowOffsetX).toFixed(1) +
                        '" y="' + (p[1] + this.shadowOffsetY).toFixed(1) +
                        '" width="' + (w * this._m[0]).toFixed(1) +
                        '" height="' + (h * this._m[3]).toFixed(1) +
                        '" href="' + imageHref(img) + '" opacity="' +
                        sAlpha[1] + '" style="filter:brightness(0) blur(' +
                        (this.shadowBlur / 2).toFixed(1) + 'px)"/>');
                }
                this._add('<image x="' + p[0].toFixed(1) + '" y="' + p[1].toFixed(1) +
                    '" width="' + (w * this._m[0]).toFixed(1) + '" height="' +
                    (h * this._m[3]).toFixed(1) + '" href="' + imageHref(img) + '"/>');
            }
        };
        var old = ctx; ctx = rec;
        try { draw(sheet); } finally { ctx = old; }
        var body = groups.map(function (g) {
            return '<g id="' + esc(g[0]) + '">\n' + g[1].join("\n") + "\n</g>";
        }).join("\n");
        var stripH = PRINT_STRIP_MM * MM;
        var notice = '<g id="Waypost非官方標示"><rect x="0" y="' + H +
            '" width="' + W + '" height="' + stripH.toFixed(1) +
            '" fill="#fff"/><text x="' + (W - 3 * MM).toFixed(1) +
            '" y="' + (H + stripH / 2).toFixed(1) +
            '" font-family="\'Noto Sans TC\',\'PingFang TC\',sans-serif" font-size="' +
            (2.5 * MM).toFixed(1) +
            '" fill="#555" text-anchor="end" dominant-baseline="middle">' +
            esc(WAYPOST_PRINT_NOTICE) + "</text></g>";
        return '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="' +
            (297 + PRINT_STRIP_MM) + 'mm" ' +
            'viewBox="0 0 ' + W + " " + (H + stripH).toFixed(1) + '">\n' +
            svgMetadata("Waypost 非官方站牌") +
            (defs.length ? "<defs>\n" + defs.map(function (d) {
                if (typeof d === "string") return d;
                return '<linearGradient id="' + d.id +
                    '" gradientUnits="userSpaceOnUse" x1="' + d.x0.toFixed(1) +
                    '" y1="' + d.y0.toFixed(1) + '" x2="' + d.x1.toFixed(1) +
                    '" y2="' + d.y1.toFixed(1) + '">' +
                    d.stops.map(function (st) {
                        return '<stop offset="' + st[0] +
                            '" stop-color="' + esc(st[1]) + '"/>';
                    }).join("") + "</linearGradient>";
            }).join("\n") + "\n</defs>\n" : "") +
            body + "\n" + notice + "\n</svg>";
    }
    function downloadSvg(sheet) {
        downloadBlob(new Blob([buildLayeredSVG(sheet)], { type: "image/svg+xml" }),
            signFileBase() + sheetSuffix(sheet) + "-A4.svg");
    }
    document.getElementById("signDownloadSvg").addEventListener("click", function () {
        confirmWaypostDownload(function () { downloadSvg(splitMode ? 0 : null); });
    });
    var dlSvg2 = document.getElementById("signDownloadSvg2");
    if (dlSvg2) dlSvg2.addEventListener("click", function () {
        confirmWaypostDownload(function () {
            if (splitMode) downloadSvg(1); else downloadAllZip("svg");
        });
    });
    /* A4 PDF：滿版 210×297mm，600 dpi 分條嵌入（同路線圖做法） */
    /* 套裝全部下載：逐張載入繪製，分拆牌展開兩頁，完成還原目前一張 */
    function checkedUnits() {
        captureSign();
        var units = [];
        signs.forEach(function (s, i) {
            if (!s.checked) return;
            if (s.split && s.kind === "stop") {
                units.push({ sign: i, sheet: 0 });
                units.push({ sign: i, sheet: 1 });
            } else units.push({ sign: i, sheet: null });
        });
        return units;
    }
    function unitFileName(unit, ext) {
        var s = signs[unit.sign];
        var tag = s.kind === "terminus" ? "terminus-" + s.routes.join("-")
            : s.kind === "stop" ? "bus-stop"
            : "alighting" + (s.routes.length === 1 ? "-" + s.routes[0] : "");
        return signFileBase() + "-" + String(unit.sign + 1).padStart(2, "0") +
            "-" + (isCrystal() ? "crystal-" : "") + tag + (unit.sheet == null ? "" : "-" + (unit.sheet + 1)) +
            "-A4." + ext;
    }
    function withUnit(unit, fn) {
        var keep = activeSign;
        loadSign(unit.sign);
        try { return fn(unit.sheet); }
        finally { if (activeSign !== keep) loadSign(keep); }
    }
    function makePDFBlob(sourceCanvases) {
        var tiles = 6, pageW = 595.28, pageH = 841.89;
        var canvases = sourceCanvases.map(function (c) {
            return appendPrintNotice(c, 4);
        });
        var pages = canvases.map(function (big) {
            var tileH = Math.ceil(big.height / tiles), tileBytes = [];
            for (var t = 0; t < tiles; t++) {
                var c = document.createElement("canvas");
                c.width = big.width;
                c.height = Math.min(tileH, big.height - t * tileH);
                c.getContext("2d").drawImage(big, 0, t * tileH,
                    big.width, c.height, 0, 0, big.width, c.height);
                var bin = atob(c.toDataURL("image/jpeg", 0.92).split(",")[1]);
                var bytes = new Uint8Array(bin.length);
                for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                tileBytes.push({ bytes: bytes, h: c.height });
            }
            var content = "";
            var fit = Math.min(pageW / big.width, pageH / big.height);
            var imgW = big.width * fit, imgH = big.height * fit;
            var imgX = (pageW - imgW) / 2, imgTop = (pageH + imgH) / 2;
            tileBytes.forEach(function (tile, t) {
                var hPt = imgH * tile.h / big.height;
                var y = imgTop - imgH * (t * tileH + tile.h) / big.height;
                content += "q " + imgW.toFixed(2) + " 0 0 " + hPt.toFixed(2) +
                    " " + imgX.toFixed(2) + " " + y.toFixed(2) +
                    " cm /Im" + t + " Do Q\n";
            });
            return { big: big, tileBytes: tileBytes, content: content };
        });
        var encoder = new TextEncoder(), parts = [], offsets = [], length = 0;
        function push(d) {
            var b = typeof d === "string" ? encoder.encode(d) : d;
            parts.push(b); length += b.length;
        }
        function object(num, body) {
            offsets[num] = length;
            push(num + " 0 obj\n");
            if (typeof body === "string") push(body); else body();
            push("\nendobj\n");
        }
        /* 物件編號：1 Catalog、2 Pages、每頁 1 Page + tiles 圖 + 1 Contents */
        var per = tiles + 2;
        var kids = pages.map(function (_, i) { return (3 + i * per) + " 0 R"; }).join(" ");
        push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
        object(1, "<< /Type /Catalog /Pages 2 0 R >>");
        object(2, "<< /Type /Pages /Kids [" + kids + "] /Count " + pages.length + " >>");
        pages.forEach(function (page, pi) {
            var base = 3 + pi * per;
            var xobjects = page.tileBytes.map(function (_, t) {
                return "/Im" + t + " " + (base + 1 + t) + " 0 R";
            }).join(" ");
            object(base, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pageW +
                " " + pageH + "] /Resources << /XObject << " + xobjects +
                " >> >> /Contents " + (base + 1 + tiles) + " 0 R >>");
            page.tileBytes.forEach(function (tile, t) {
                object(base + 1 + t, function () {
                    push("<< /Type /XObject /Subtype /Image /Width " + page.big.width +
                        " /Height " + tile.h + " /ColorSpace /DeviceRGB " +
                        "/BitsPerComponent 8 /Filter /DCTDecode /Length " +
                        tile.bytes.length + " >>\nstream\n");
                    push(tile.bytes);
                    push("\nendstream");
                });
            });
            object(base + 1 + tiles, "<< /Length " + page.content.length +
                " >>\nstream\n" + page.content + "endstream");
        });
        var infoObj = 3 + pages.length * per;
        object(infoObj, pdfInfoObject("Waypost 非官方站牌"));
        var total = infoObj + 1, xrefPos = length;
        var xref = "xref\n0 " + total + "\n0000000000 65535 f \n";
        for (var i = 1; i < total; i++) {
            xref += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
        }
        push(xref);
        push("trailer\n<< /Size " + total + " /Root 1 0 R /Info " + infoObj +
            " 0 R >>\nstartxref\n" +
            xrefPos + "\n%%EOF");
        return new Blob(parts, { type: "application/pdf" });
    }
    function makeSignPDFBlob(sheet) {
        return makePDFBlob([renderScaled(4, sheet)]);
    }
    function downloadPdf(sheet) {
        downloadBlob(makeSignPDFBlob(sheet),
            signFileBase() + sheetSuffix(sheet) + "-A4.pdf");
    }
    function downloadAllPdf() {
        var units = checkedUnits();
        if (!units.length) return;
        var canvases = units.map(function (u) {
            return withUnit(u, function (sheet) { return renderScaled(4, sheet); });
        });
        downloadBlob(makePDFBlob(canvases), signFileBase() + "-all-A4.pdf");
    }
    /* ZIP（不壓縮 store）：PNG／SVG 套裝一檔下載，不用外部庫 */
    var CRC_TABLE = null;
    function crc32(bytes) {
        if (!CRC_TABLE) {
            CRC_TABLE = [];
            for (var n = 0; n < 256; n++) {
                var c = n;
                for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
                CRC_TABLE[n] = c >>> 0;
            }
        }
        var crc = 0xFFFFFFFF;
        for (var i = 0; i < bytes.length; i++) {
            crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
        }
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }
    function makeZipBlob(files) {
        if (!files.some(function (f) {
            return f.name === "README-waypost-unofficial.txt";
        })) files = [{ name: "README-waypost-unofficial.txt",
            bytes: new TextEncoder().encode(
                "Waypost 非官方生成\n\n" + WAYPOST_UNOFFICIAL_NOTICE + "\n")
        }].concat(files);
        var encoder = new TextEncoder(), parts = [], central = [], offset = 0;
        function u16(v) { return new Uint8Array([v & 255, (v >> 8) & 255]); }
        function u32(v) {
            return new Uint8Array([v & 255, (v >> 8) & 255,
                (v >> 16) & 255, (v >>> 24) & 255]);
        }
        files.forEach(function (f) {
            var name = encoder.encode(f.name), crc = crc32(f.bytes);
            var local = [u32(0x04034b50), u16(20), u16(0x0800), u16(0),
                u16(0), u16(0), u32(crc), u32(f.bytes.length),
                u32(f.bytes.length), u16(name.length), u16(0), name, f.bytes];
            local.forEach(function (p) { parts.push(p); });
            var localLen = local.reduce(function (a, p) { return a + p.length; }, 0);
            central.push([u32(0x02014b50), u16(20), u16(20), u16(0x0800),
                u16(0), u16(0), u16(0), u32(crc), u32(f.bytes.length),
                u32(f.bytes.length), u16(name.length), u16(0), u16(0),
                u16(0), u16(0), u32(0), u32(offset), name]);
            offset += localLen;
        });
        var centralLen = 0;
        central.forEach(function (entry) {
            entry.forEach(function (p) { parts.push(p); centralLen += p.length; });
        });
        [u32(0x06054b50), u16(0), u16(0), u16(files.length),
         u16(files.length), u32(centralLen), u32(offset), u16(0)]
            .forEach(function (p) { parts.push(p); });
        return new Blob(parts, { type: "application/zip" });
    }
    function downloadAllZip(kind) {
        var units = checkedUnits();
        if (!units.length) return;
        var jobs = units.map(function (u) {
            if (kind === "svg") {
                var svg = withUnit(u, function (sheet) {
                    return buildLayeredSVG(sheet);
                });
                return Promise.resolve({ name: unitFileName(u, "svg"),
                    bytes: new TextEncoder().encode(svg) });
            }
            var canvasEl = withUnit(u, function (sheet) {
                return appendPrintNotice(renderScaled(2, sheet), 2);
            });
            return new Promise(function (resolve) {
                canvasEl.toBlob(function (blob) {
                    addPngMetadata(blob, "Waypost 非官方站牌")
                        .then(function (marked) {
                            return marked.arrayBuffer();
                        }).then(function (buf) {
                        resolve({ name: unitFileName(u, "png"),
                            bytes: new Uint8Array(buf) });
                    });
                }, "image/png");
            });
        });
        Promise.all(jobs).then(function (files) {
            downloadBlob(makeZipBlob(files),
                signFileBase() + "-all-" + kind + ".zip");
        });
    }
    document.getElementById("signDownloadPdf").addEventListener("click", function () {
        confirmWaypostDownload(function () { downloadPdf(splitMode ? 0 : null); });
    });
    var dlPdf2 = document.getElementById("signDownloadPdf2");
    if (dlPdf2) dlPdf2.addEventListener("click", function () {
        confirmWaypostDownload(function () {
            if (splitMode) downloadPdf(1); else downloadAllZip("png");
        });
    });
    loadRouteColors();
    fetch("assets/dest-corridors.json", { cache: "no-cache" })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (data) {
            destCorridors = data.corridors || {};
            if (splitMode && !splitManualMoved) {
                var res = autoSplitGroups(routes());
                splitGroups = res.groups;
                splitLabels = res.labels;
                splitUnknown = res.unknown;
            } else if (splitMode) {
                refreshSplitLabels();
            }
            syncDestFields(); draw();
        }).catch(function () { /* 查表失敗退回關鍵字判定 */ });
    if (document.fonts && document.fonts.load) {
        Promise.all([
            document.fonts.load("400 40px 'TW-Kai'"), document.fonts.load("400 40px 'I.Ming'"),
            document.fonts.load("700 40px 'Liberation Sans'"), document.fonts.load("400 40px 'Liberation Sans'"),
            document.fonts.load("500 40px 'Oswald'"), document.fonts.load("700 40px 'Figtree'"),
            document.fonts.load("500 40px 'Noto Sans TC'")
        ]).then(function () { loadLogo().then(draw); }).catch(function () { loadLogo().then(draw); });
    } else {
        loadLogo().then(draw);
    }
    draw();
})();
