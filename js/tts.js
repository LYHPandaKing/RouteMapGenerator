/* 本機報站聲音：用裝置系統聲線（Web Speech）即時合成廣東話／英文／
   普通話，唔下載模型、唔用克隆聲。優先本機聲線（localService），
   冇本機聲先用系統其他聲線並喺狀態列註明；冇廣東話聲就跳過廣東話，
   唔用普通話冒充。觸發點沿用動態屏既有 AnnouncePlay 介面。 */
(function () {
"use strict";
var LANGS = [
  {key: "yue", label: "廣東話", pref: ["yue", "zh-hk", "zh-yue"]},
  {key: "en", label: "英文", pref: ["en-hk", "en-gb", "en-us", "en"]},
  {key: "zh", label: "普通話", pref: ["zh-cn", "zh-tw", "zh"]}
];
var COMPANY = {
  kmb: ["九龍巴士公司", "Kowloon Motor Bus Company", "九龙巴士公司"],
  lwb: ["龍運巴士公司", "Long Win Bus Company", "龙运巴士公司"],
  ctb: ["城巴有限公司", "Citybus Limited", "城巴有限公司"],
  nwfb: ["新世界第一巴士服務有限公司",
         "New World First Bus Services Limited", "新世界第一巴士服务有限公司"],
  nlb: ["新大嶼山巴士有限公司", "New Lantao Bus Company Limited",
        "新大屿山巴士有限公司"],
  mtr: ["港鐵巴士", "MTR Bus", "港铁巴士"],
  kcr: ["九廣鐵路巴士", "Kowloon-Canton Railway Bus", "九广铁路巴士"],
  blank: ["巴士公司", "the bus company", "巴士公司"]
};
var enabled = false, unlocked = false, welcomePending = false;
var speakGen = 0; /* 舊句取消後嘅回調唔可以完成新一組播報 */
var arrivedSpoken = false, lastNextIdx = -1, lastNextAt = 0;
var ctx = null; /* {project, dir, stops, disp, idx} */
try { enabled = localStorage.getItem("rmg-tts") === "1"; } catch (e) {}
/* 預設聲線：跟 Flippy 本機聲取向，女聲優先，唔俾用家揀。
   iOS/macOS: Sin-ji／Samantha／Ting-Ting；
   Windows: Tracy／Zira·Aria／Huihui·Yaoyao；
   Android: Google 女聲（名稱多數只寫語言，靠 female 標記） */
var NAME_PREF = {
  yue: ["sin-ji", "sinji", "tracy", "cantonese female", "female"],
  en: ["samantha", "zira", "aria", "jenny", "karen", "moira",
       "tessa", "fiona", "serena", "female"],
  zh: ["ting-ting", "tingting", "mei-jia", "meijia", "huihui",
       "yaoyao", "xiaoxiao", "female"]
};
var MALE = /\b(alex|daniel|fred|aaron|arthur|gordon|lee|reed|rishi|tom|eddy|grandpa|rocko|david|george|james|li-mu|limu|kangkang|male)\b/i;

function synth() {
  return ("speechSynthesis" in window) ? window.speechSynthesis : null;
}
function voices() {
  var s = synth();
  return s ? (s.getVoices() || []) : [];
}
function langOf(v) { return String(v.lang || "").toLowerCase().replace(/_/g, "-"); }
function matches(v, key) {
  var lang = langOf(v), name = String(v.name || "");
  if (key === "yue")
    return lang.indexOf("yue") === 0 || lang === "zh-hk" ||
      /cantonese|粵|廣東|广东/i.test(name);
  if (key === "en") return lang.indexOf("en") === 0;
  /* 普通話：zh 但唔係香港／粵語 */
  return lang.indexOf("zh") === 0 && lang !== "zh-hk" &&
    lang.indexOf("yue") < 0 && !/cantonese|粵|廣東|广东/i.test(name);
}
function score(v, pref, key) {
  var lang = langOf(v), sc = 0, name = String(v.name || "").toLowerCase();
  (NAME_PREF[key] || []).forEach(function (n, i) {
    if (name.indexOf(n) >= 0) sc = Math.max(sc, 300 - i * 15);
  });
  if (/enhanced|premium|neural|natural/.test(name)) sc += 20;
  if (MALE.test(name)) sc -= 150;
  pref.forEach(function (p, i) {
    if (lang === p) sc = Math.max(sc, 100 - i * 10);
    else if (lang.indexOf(p) === 0) sc = Math.max(sc, 60 - i * 10);
  });
  if (v.localService) sc += 25; /* 本機聲優先 */
  if (v.default) sc += 2;
  return sc;
}
function candidates(key) {
  var l = LANGS.filter(function (x) { return x.key === key; })[0];
  return voices().filter(function (v) { return matches(v, key); })
    .sort(function (a, b) { return score(b, l.pref, key) - score(a, l.pref, key); });
}
function pickVoice(key) {
  var list = candidates(key);
  return list.length ? list[0] : null;
}
function availability() {
  return LANGS.map(function (l) {
    var v = pickVoice(l.key);
    return {key: l.key, label: l.label, voice: v,
            local: !!(v && v.localService)};
  });
}

function numZh(s) {
  /* 路線號前綴字母（A41P／N241／NA52／B1／P960／HK1）：
     字母照讀、數字讀中文，唔好成串原樣交俾中文聲線 */
  var m = String(s || "").match(/^([A-Za-z]*)(\d+)([A-Za-z]*)$/);
  if (!m) return String(s || "");
  var d = "零一二三四五六七八九";
  /* 三位數字逐字讀（Lo 2026-12-28）：600 六零零、108 一零八，
     唔讀六百／一百零八；連前後綴字母（如 N241、P960）一樣 */
  if (m[2].length === 3)
    return m[1].toUpperCase() +
      m[2].split("").map(function (c) { return d[+c]; }).join("") +
      m[3].toUpperCase();
  var n = +m[2], r = "";
  if (n >= 1000) { r += d[Math.floor(n / 1000)] + "千"; n %= 1000; }
  if (n >= 100) { r += d[Math.floor(n / 100)] + "百"; n %= 100; }
  if (n >= 10) {
    var t = Math.floor(n / 10);
    r += (t > 1 ? d[t] : "") + "十"; n %= 10;
  }
  if (n) r += d[n];
  return m[1].toUpperCase() + (r || "零") + m[3].toUpperCase();
}
function routeEn(s) {
  /* 英文三位數字逐字讀，0 讀 O：600 Six O O、108 One O Eight；
     一／兩位照舊交聲線讀（16 sixteen） */
  var m = String(s || "").match(/^([A-Za-z]*)(\d+)([A-Za-z]*)$/);
  if (!m || m[2].length !== 3) return String(s || "");
  var w = ["O", "One", "Two", "Three", "Four",
           "Five", "Six", "Seven", "Eight", "Nine"];
  var parts = [];
  if (m[1]) parts.push(m[1].toUpperCase().split("").join(" "));
  m[2].split("").forEach(function (c) { parts.push(w[+c]); });
  if (m[3]) parts.push(m[3].toUpperCase().split("").join(" "));
  return parts.join(" ");
}
/* 地區名前綴（Lo 2026-12-27）：冠地區名嘅站名，地區名唔重要，
   必要站名係後面條街（新蒲崗四美街→四美街）。只喺餘下係
   完整街名（X街／X道／X路／X里／X巷）先略去，避免斬錯
   黃大仙下邨、牛頭角道呢類地區名本身係站名一部分嘅情況。
   中英文統一：重要性以中文判斷，英文跟隨同一決定——中文
   刪括號地標，英文括號（EKCC 等）同步刪；中文刪地區名，
   英文地區名同步刪；中文保留，英文亦保留。唔再各刪各。 */
var DISTRICTS=[
 ["新蒲崗","San Po Kong"],["土瓜灣","To Kwa Wan"],["紅磡","Hung Hom"],
 ["何文田","Ho Man Tin"],["九龍灣","Kowloon Bay"],["牛頭角","Ngau Tau Kok"],
 ["觀塘","Kwun Tong"],["藍田","Lam Tin"],["油塘","Yau Tong"],
 ["將軍澳","Tseung Kwan O"],["調景嶺","Tiu Keng Leng"],["坑口","Hang Hau"],
 ["寶琳","Po Lam"],["柴灣","Chai Wan"],["筲箕灣","Shau Kei Wan"],
 ["西灣河","Sai Wan Ho"],["鰂魚涌","Quarry Bay"],["北角","North Point"],
 ["炮台山","Fortress Hill"],["天后","Tin Hau"],["銅鑼灣","Causeway Bay"],
 ["灣仔","Wan Chai"],["金鐘","Admiralty"],["上環","Sheung Wan"],
 ["西營盤","Sai Ying Pun"],["石塘咀","Shek Tong Tsui"],
 ["堅尼地城","Kennedy Town"],["香港仔","Aberdeen"],["黃竹坑","Wong Chuk Hang"],
 ["鴨脷洲","Ap Lei Chau"],["赤柱","Stanley"],["淺水灣","Repulse Bay"],
 ["跑馬地","Happy Valley"],["樂富","Lok Fu"],["黃大仙","Wong Tai Sin"],
 ["慈雲山","Tsz Wan Shan"],["鑽石山","Diamond Hill"],["彩虹","Choi Hung"],
 ["九龍城","Kowloon City"],["啟德","Kai Tak"],["馬頭圍","Ma Tau Wai"],
 ["大角咀","Tai Kok Tsui"],["旺角","Mong Kok"],["太子","Prince Edward"],
 ["深水埗","Sham Shui Po"],["長沙灣","Cheung Sha Wan"],
 ["荔枝角","Lai Chi Kok"],["美孚","Mei Foo"],["葵涌","Kwai Chung"],
 ["葵芳","Kwai Fong"],["青衣","Tsing Yi"],["荃灣","Tsuen Wan"],
 ["屯門","Tuen Mun"],["元朗","Yuen Long"],["天水圍","Tin Shui Wai"],
 ["上水","Sheung Shui"],["粉嶺","Fanling"],["大埔","Tai Po"],
 ["沙田","Sha Tin"],["馬鞍山","Ma On Shan"],["火炭","Fo Tan"],
 ["大圍","Tai Wai"],["西貢","Sai Kung"],["清水灣","Clear Water Bay"],
 ["東涌","Tung Chung"],["尖沙咀","Tsim Sha Tsui"],["佐敦","Jordan"],
 ["油麻地","Yau Ma Tei"],["九龍塘","Kowloon Tong"],["石硤尾","Shek Kip Mei"],
 ["長洲","Cheung Chau"],["梅窩","Mui Wo"],["大澳","Tai O"]];
function districtPrefix(t){
 var best=null;
 DISTRICTS.forEach(function(d){
  if(t.indexOf(d[0])!==0) return;
  var rest=t.slice(d[0].length);
  if(/^.{2,}(街|道|路|里|巷)$/.test(rest)&&
     (!best||d[0].length>best[0].length)) best=d;
 });
 return best;
}
function tcAnalyze(name){
 var actions=[], prevEssential=false;
 /* 異體字正字化（廣埸→廣場、德褔→德福、大菴→大庵）：
    點陣字庫冇異體字會出方框，朗讀亦未必識讀；
    方括號註記（[上午特別路線]）係資料註記，唔係站名。 */
 var text=String(name||"").replace(/埸/g,"場").replace(/褔/g,"福")
  .replace(/菴/g,"庵").replace(/\[[^\]]*\]|【[^】]*】/g,"")
  .replace(/[（(]([^）)]*)[）)]/g,
  function(m,c,off,whole){
   c=c.trim();
   var act;
   if(!c) act="drop";
   /* 落客站唔係必要資訊（Lo 2026-12-28，九巴）：報站顯示同朗讀隱藏 */
   else if(c==="落客站") act="drop";
   /* 括號內只係地區名（形點（元朗））屬地區補充，收起 */
   else if(DISTRICTS.some(function(d){return d[0]===c;})) act="drop";
   else if(/^(經|近|往|向)/.test(c)) act="drop";
   /* （循環線）係路線性質唔係站名：報站顯示／朗讀唔出
      （路線圖白框照舊顯示，唔受影響） */
   else if(/循環線/.test(c)) act="drop";
   /* 拉丁字地標括號（觀塘（apm）、屯門站（V City））係附近
      商場，刪走；編號括號（A1／C1／Y11月台）係月台／站位
      指示，保留括號 */
   else if(/^[A-Za-z][A-Za-z ]*$/.test(c)&&
     (/(站|總站|交匯處|轉車站|碼頭|廣場|中心)$/.test(
       whole.slice(0,off).replace(/[（(][^）)]*[）)]/g,"").trim())||
      DISTRICTS.some(function(d){return d[0]===
       whole.slice(0,off).replace(/[（(][^）)]*[）)]/g,"").trim();})))
    act="drop";
   else if(/[A-Za-z0-9]/.test(c)) act="keepParen";
   else{
    var before=whole.slice(0,off).replace(/[（(][^）)]*[）)]/g,"");
    var after=whole.slice(off+m.length).replace(/[（(][^）)]*[）)]/g,"");
    var essential=/^[東南西北上下內外](面|邊|翼|座|期|閘|門|入口|出口)?$/.test(c)||
     /(分校|分院|校舍|總部|北閘|南閘|東閘|西閘|入口|出口)$/.test(c)||
     /^第[一二三四五六七八九十0-9]+(期|座|層)$/.test(c);
    /* 雙括號：坑口（北）（將軍澳醫院）、安泰（南）（恆泰樓）
       第一個係必要方向、第二個係地標設施，刪第二個 */
    if(prevEssential&&!essential) act="drop";
    else if(essential) act="keep";
    else if(Array.from(before+c+after).length<=6) act="keep";
    else if(before.length>=3&&/(站|總站|交匯處|轉車站|碼頭|機場|隧道|大橋|中心|廣場|公園|醫院|大學|學院|中學|小學)$/.test(before))
     act="drop";
    else act="keep";
   }
   prevEssential=(act==="keep"&&
    /^[東南西北上下內外](面|邊|翼|座|期|閘|門|入口|出口)?$/.test(c));
   actions.push(act);
   return act==="drop"?"":act==="keepParen"?m:c;
  });
 var district=null;
 var cm=text.match(/^(.+?)[,，]\s*([^,，]+)$/);
 if(cm){
  var cd=DISTRICTS.filter(function(d){return d[0]===cm[2].trim();})[0];
  if(cd){ district=cd; text=cm[1].trim(); }
 }
 if(!district){
  var d=districtPrefix(text.replace(/\s+/g,""));
  if(d){ district=d; text=text.replace(/\s+/g,"").slice(d[0].length); }
 }
 /* 非括號尾綴「XX總站 落客站／XX落客站」同樣隱藏；
    「上落客站」係站名本身（上＋落客）唔刪，淨係落客站唔刪 */
 text=text.replace(/[\s\-–—]*落客站\s*$/,function(m,off,whole){
  var before=whole.slice(0,off).trim();
  return (before&&!/上$/.test(before))?"":m; }).trim();
 return {text:text,actions:actions,district:district};
}
function parenTc(name){ return tcAnalyze(name).text; }
function parenEn(name,mark,tcName){
 var dec=tcName?tcAnalyze(tcName):null, idx=0;
 /* 方括號註記（[AM]）刪走；點號縮寫正規化
    （H.K.U.S.T.→HKUST、H.K.→HK），顯示同朗讀先識處理 */
 var out=String(name||"").replace(/\[[^\]]*\]/g," ")
  .replace(/\b(?:[A-Za-z]\.){2,}/g,function(m){
    return m.replace(/\./g,""); })
  .replace(/\(([^)]*)\)/g,
  function(m,c,off,whole){
   c=c.trim(); var act=dec?dec.actions[idx]:null; idx++;
   /* 英文括號只係地區名（YOHO MALL (YUEN LONG)）屬地區補充，
      中文無對應括號都要同步收起，唔好中英唔統一 */
   if(/^alighting(\s+stop)?$/i.test(c)) return " ";
   if(/^(circular|cir\.?)$/i.test(c)) return " ";
   if(DISTRICTS.some(function(d){
        return d[1].toLowerCase()===c.toLowerCase();})) return " ";
   if(act==="drop") return " ";
   if(act==="keep") return (mark?" \u0001":" ")+c+" ";
   if(act==="keepParen") return m;
   if(!c) return "";
   if(/^(via|near|opp\.?|opposite)\b/i.test(c)) return "";
   if(/^[A-Z]?\d+[A-Z]?$/i.test(c)) return m;
   var before=whole.slice(0,off).replace(/\([^)]*\)/g,"").trim();
   var essential=/^(north|south|east|west|upper|lower)(\s+(gate|entrance|exit|wing))?$/i.test(c)||
    /\b(campus|branch|headquarters)$/i.test(c);
   if(essential) return (mark?" \u0001":" ")+c+" ";
   var stripped=(before+" "+c).replace(/\s+/g," ").trim();
   if(stripped.length<=34) return (mark?" \u0001":" ")+c+" ";
   if(before.length>=8&&/\b(station|terminus|interchange|pier|airport|tunnel|bridge|centre|center|plaza|park|hospital|university|college|school)$/i.test(before))
    return " ";
   return (mark?" \u0001":" ")+c+" ";
  });
 if(dec&&dec.district){
  var en=dec.district[1].replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
  out=out.replace(new RegExp("^\\s*"+en+"\\b[\\s,]*","i"),"")
         .replace(new RegExp("[,\\s]*\\b"+en+"\\s*$","i"),"");
 }
 /* 英文尾加地區名但中文站名冇（石埗路 Shek Po Road Tin
    Shui Wai）屬補充資料，官方只顯示 SHEK PO ROAD，朗讀
    同步收起；中文有地區名（元朗警署）就保留。 */
 if(tcName) DISTRICTS.forEach(function(d){
  if(tcName.indexOf(d[0])>=0) return;
  var e2=d[1].replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
  out=out.replace(new RegExp("[,\\s]+\\b"+e2+"\\s*$","i"),"");
 });
 /* 英文尾綴 Alighting Stop／Alighting 同中文落客站同步隱藏；
    Boarding and Alighting 係上落客、唔刪 */
 out=out.replace(/[\s,\-–—]*\(?alighting(\s+stop)?\)?\s*$/i,function(m,g,off,whole){
  var before=whole.slice(0,off).trim();
  return (before&&!/\bboarding\s+and$/i.test(before))?"":m; });
 /* 資料有唔成對右括號（...MARKET)）唔好顯示／讀出 */
 out=out.replace(/\(([^)]*)$/,"$1").replace(/^([^(]*)\)/,"$1");
 return out.replace(/ +/g," ").trim();
}
function cleanTc(s) {
  return parenTc(String(s || "")).replace(/[,，]/g, "，")
    .replace(/\s*[/／·・‧]\s*/g, "、")
    .replace(/\s+/g, " ").trim();
}
/* 英文朗讀改寫（只改送入 TTS 嘅文字，顯示站名不變）：
   系統英文聲線遇到唔識嘅短羅馬拼音音節（Nga／Chi／Ho 等）
   會逐個字母拼讀。做法係將呢啲音節改寫成英文聲線識讀、
   近似粵語讀音嘅拼法；真正縮寫（CLP／MTR 等）保留；BBI 統一讀 Bus-bus Interchange
   大楷，照逐字母讀。全大楷總站名先還原成音節再改寫，
   唔好俾聲線當縮寫拼。 */
var EN_ACRONYM = {
  clp: "CLP", mtr: "MTR", kmb: "KMB", ctb: "CTB", lwb: "LWB",
  nlb: "NLB", gmb: "GMB", ive: "IVE", hku: "HKU",
  hkbu: "HKBU", hkust: "HKUST", cuhk: "CUHK", cityu: "CityU",
  polyu: "PolyU", hsbc: "HSBC", hzb: "HZMB", hzmb: "HZMB",
  lrt: "LRT", ltr: "LTR", lr: "LR", skh: "SKH", cad: "CAD",
  bbq: "BBQ", ywca: "YWCA", ymca: "YMCA",
  tvb: "TVB", ifc: "IFC", tko: "TKO", hk: "HK", pti: "PTI", emsd: "EMSD", hkdi: "HKDI", ccc: "CCC",
  cnec: "CNEC", hkfyg: "HKFYG", aia: "AIA", citic: "CITIC"
};
var EN_SAY = {
  /* 兩字母音節 */
  po: "poh", on: "ohn", wo: "woh", fu: "foo", ma: "mah",
  ha: "hah", wu: "woo", ho: "hoh", uk: "ook", yi: "yee",
  to: "toh", ko: "koh", yu: "yoo", ka: "kah", oi: "oy",
  fo: "foh", au: "ow", lo: "loh", so: "soh", ap: "ahp",
  la: "lah", fa: "fah", wa: "wah", mi: "mee", ng: "ung",
  ta: "tah", li: "lee", un: "oon", bo: "boh", ki: "kee",
  mo: "moh", pa: "pah", ku: "koo", lu: "loo", ah: "ah",
  go: "goh", ju: "joo", sa: "sah", ea: "ee-ah",
  /* 三字母音節（易被拼讀／讀錯） */
  nga: "nah", chi: "chee", tsz: "tsee", sze: "see",
  che: "cheh", yue: "yoo-eh", muk: "mook", kuk: "kook",
  kwo: "kwoh", kwa: "kwah", kwu: "kwoo", tiu: "tee-oo",
  fuk: "fook", luk: "look", pik: "pick", tik: "tick",
  yip: "yip", hip: "hip", kip: "kip", pak: "pahk",
  tak: "tahk", kok: "gock", lok: "lock", mok: "mock",
  hok: "hock", pok: "pock", sok: "sock", tok: "tock",
  wai: "why", kai: "kye", lai: "lye", sai: "sigh",
  tai: "tie", hai: "high", nai: "nigh", pai: "pie",
  dai: "dye", fai: "fye", mau: "mow", hau: "how",
  kau: "cow", lau: "low", yau: "yow", sau: "sow",
  tau: "tow", wah: "wah", cha: "chah", sha: "shah",
  kei: "kay", mei: "may", lei: "lay", hei: "hay",
  tei: "tay", pei: "pay", fei: "fay", kee: "kee",
  yee: "yee", foo: "foo", woo: "woo", hoi: "hoy",
  choi: "choy", loi: "loy", mui: "mooy", pui: "pooy",
  sui: "sooy", hui: "hooy", lui: "looy", chui: "chooy",
  kiu: "kee-oo", hiu: "hee-oo", siu: "see-oo",
  yiu: "yee-oo", chiu: "chee-oo", liu: "lee-oo",
  kam: "gum", lam: "lahm", tam: "tahm", sam: "sahm",
  nam: "nahm", yam: "yahm", hom: "hohm", sum: "sum",
  lun: "loon", mun: "moon", sun: "soon", wun: "woon",
  pun: "poon", tun: "toon", fun: "foon", kun: "koon",
  yin: "yeen", lin: "leen", kin: "keen", hin: "heen",
  sin: "seen", tin: "teen", fan: "fahn", man: "mahn",
  san: "sahn", wan: "wahn", yan: "yahn", kan: "kahn",
  lan: "lahn", tan: "tahn", pan: "pahn",
  sheung: "seung", leung: "leung", yeung: "yeung",
  keung: "keung", shui: "shoy", yuen: "yoon",
  luen: "loon", chuen: "choon", sham: "sahm",
  shan: "sahn", shek: "seck", chak: "chahk",
  yat: "yaht", fat: "faht", tat: "taht", pat: "paht",
  kat: "kaht", wat: "waht", sat: "saht",
  /* ng-／ts- 開首（英文聲線易拼或讀成 en-／tee-ess-） */
  ngau: "now", ngan: "nahn", ngam: "nahm", ngai: "nigh",
  ngong: "nong", ngor: "noh", ngo: "noh", ngu: "noo",
  tsim: "chim", tsui: "choy", tsuen: "choon", tsing: "ching",
  tseung: "cheung", tsau: "chow", tsat: "chaht",
  tsan: "chahn", tsin: "cheen", tsun: "choon",
  tso: "choh", tsa: "chah", tse: "cheh", tsi: "chee",
  /* kw- 開首 */
  kwai: "kwhy", kwun: "kwoon", kwong: "kwong",
  kwok: "kwock", kwan: "kwahn",
  /* 常見縮寫讀法 */
  st: "Street", rd: "Road", est: "Estate", ctr: "Centre",
  sch: "School", opp: "opposite", ltd: "Limited",
  no: "number", dr: "Doctor", ave: "Avenue",
  bldg: "Building", dept: "Department", govt: "Government", "gov't": "Government",
  hosp: "Hospital", univ: "University", intl: "International"
};
function speakEnName(s) {
  var t = String(s || "")
    /* St. 喺專名前係 Saint，喺街名後先係 Street */
    .replace(/\bSt\.?\s+(?=[A-Z])/g, "Saint ")
    .replace(/\bNo\.?\s+(?=\d)/g, "number ");
  return t.replace(/[A-Za-z]+(?:'[A-Za-z]+)?/g,
    function (w) {
      var low = w.toLowerCase();
      if (EN_ACRONYM[low]) return EN_ACRONYM[low];
      if (EN_SAY[low]) return EN_SAY[low];
      /* 全大楷而唔係縮寫：還原大小楷，避免逐字母拼 */
      if (w.length > 1 && w === w.toUpperCase())
        return w.charAt(0) + w.slice(1).toLowerCase();
      return w;
    });
}
/* 官方顯示縮寫嘅播報展開（Lo 2026-12-27）：報站屏因雙行
   限制用縮寫顯示（HZMB／KITEC），播報要讀完整站名。
   同 led.js 顯示詞典反向。分辨原則：縮寫係長設施名嘅
   官方簡稱先展開；本身係正式名稱、照字母讀嘅
   （CLP／MTR／IFC）唔展開；BBI 顯示保留、朗讀統一 Bus-bus Interchange（Lo 2026-12-28）。未知縮寫唔亂估，
   照字母讀。英文資料本身已係全名就直接讀全名。 */
var EN_SPEECH_FULL = {
  bbi: "Bus-bus Interchange",
  hzmb: "Hong Kong-Zhuhai-Macao Bridge",
  kitec: "Kowloon Bay International Trade and Exhibition Centre",
  ekcc: "East Kowloon Cultural Centre",
  hkcec: "Hong Kong Convention and Exhibition Centre",
  icc: "International Commerce Centre",
  hkust: "Hong Kong University of Science and Technology",
  cuhk: "Chinese University of Hong Kong",
  hkbu: "Hong Kong Baptist University",
  cityu: "City University of Hong Kong",
  hkmu: "Hong Kong Metropolitan University",
  eduhk: "Education University of Hong Kong",
  hsuhk: "Hang Seng University of Hong Kong",
  hksyu: "Hong Kong Shue Yan University",
  ive: "Institute of Vocational Education",
  hkdi: "Hong Kong Design Institute",
  hkia: "Hong Kong International Airport",
  awe: "AsiaWorld-Expo"
};
function expandEnAbbr(s) {
  return String(s || "")
    .replace(/\s*&\s*/g, " and ")
    .replace(/\bKLN\b/g, "Kowloon")
    .replace(/\bGov['’]?t\b/gi, "Government")
    .replace(/\bHK\b/g, "Hong Kong")
    .replace(/\bHK\s+PolyU\b/gi, "Hong Kong Polytechnic University")
    .replace(/\bPolyU\b/gi, "Hong Kong Polytechnic University")
    .replace(/[A-Za-z]+/g, function (w) {
    return EN_SPEECH_FULL[w.toLowerCase()] || w;
  });
}
function cleanEn(s, tc) {
  return speakEnName(expandEnAbbr(parenEn(String(s || ""), false, tc)
    .replace(/\s*[/／]\s*/g, ", ")
    .replace(/\bBBI\s*-\s*/gi, "BBI, ")
    .replace(/\s+/g, " ").trim()));
}
/* 編輯欄預填用可讀全名，唔好將 TTS 拼讀改寫（nah chee 等）
   寫入欄位；真正播報時先做拼讀改寫。 */
function cleanEnReadable(s, tc) {
  return expandEnAbbr(parenEn(String(s || ""), false, tc)
    .replace(/\s+/g, " ").trim());
}
function termini() {
  var p = ctx.project, stops = ctx.stops;
  var top = ctx.disp(p.terminusTop || {}),
      bot = ctx.disp(p.terminusBottom || {});
  var from, to;
  if (p.layout === "circular") {
    from = stops[0] ? ctx.disp(stops[0]) : top;
    to = stops[stops.length - 1] ? ctx.disp(stops[stops.length - 1]) : bot;
  } else if (ctx.dir === "inbound") { from = bot; to = top; }
  else { from = top; to = bot; }
  if (!from.tc && stops[0]) from = ctx.disp(stops[0]);
  if (!to.tc && stops.length) to = ctx.disp(stops[stops.length - 1]);
  return {from: from, to: to};
}
/* 用家自訂報站朗讀文字：逐站存喺條目 ann.speak（只填站名
   讀法，句式照舊），歡迎詞／結束詞存 project.announceCustom
   （填全文）。自訂文字照字面朗讀，唔再自動改寫／縮寫展開；
   留空用自動生成。 */
function annSpeak(obj, key) {
  var t = obj && obj.speak && obj.speak[key];
  return typeof t === "string" && t.trim() ? t.trim() : "";
}
function customSpeak(kind, key) {
  var c = ctx.project.announceCustom || {};
  return annSpeak(c[kind], key);
}
function welcomeTexts(autoOnly) {
  var p = ctx.project, t = termini();
  var comp = COMPANY[p.companyPreset] || COMPANY.blank;
  var route = String(p.routeNo || ""), rz = numZh(route);
  return [
    {key: "yue", text: (autoOnly ? "" : customSpeak("welcome", "yue")) ||
      "各位乘客，歡迎乘搭" + comp[0] + rz +
      "線。本班車將由" + cleanTc(t.from.tc) + "開往" + cleanTc(t.to.tc) +
      "。中途將有廣播，提示各位乘客落車。祝各位旅途愉快。"},
    {key: "en", text: (autoOnly ? "" : customSpeak("welcome", "en")) ||
      "Dear passengers, on behalf of " + comp[1] +
      ", I would like to welcome you on board our route number " + routeEn(route) +
      ((autoOnly ? cleanEnReadable(t.to.en, t.to.tc)
        : cleanEn(t.to.en, t.to.tc))
        ? " to " + (autoOnly ? cleanEnReadable(t.to.en, t.to.tc)
            : cleanEn(t.to.en, t.to.tc)) : "") +
      ". Further announcements will be made as we approach various " +
      "midway bus stops. It is our pleasure to have you on board " +
      "and we wish you a pleasant journey."},
    {key: "zh", text: (autoOnly ? "" : customSpeak("welcome", "zh")) ||
      "各位乘客，欢迎乘坐" + comp[2] + rz +
      "线。本班车将由" + cleanTc(t.from.tc) + "开往" + cleanTc(t.to.tc) +
      "。中途将有广播，提示各位乘客下车。祝各位旅途愉快。"}
  ];
}
function nextTexts(idx) {
  var st = ctx.stops[idx];
  if (!st) return [];
  var d = ctx.disp(st), out = [];
  var sy = annSpeak(st.ann, "yue"), se = annSpeak(st.ann, "en"),
      sz = annSpeak(st.ann, "zh");
  if (sy || d.tc) out.push({key: "yue",
    text: "下一站係：" + (sy || cleanTc(d.tc)) + "。"});
  if (se || d.en) out.push({key: "en",
    text: "The next stop is: " + (se || cleanEn(d.en, d.tc)) + "."});
  if (sz || d.tc) out.push({key: "zh",
    text: "下一站是：" + (sz || cleanTc(d.tc)) + "。"});
  return out;
}
function arrivedTexts(autoOnly) {
  var p = ctx.project, t = termini();
  var route = String(p.routeNo || ""), rz = numZh(route);
  return [
    {key: "yue", text: (autoOnly ? "" : customSpeak("arrived", "yue")) ||
      "各位乘客，本班車已經到達" + cleanTc(t.to.tc) +
      "，請各位乘客落車，多謝乘搭" + rz + "線。"},
    {key: "en", text: (autoOnly ? "" : customSpeak("arrived", "en")) ||
      "We have now arrived at " + ((autoOnly
        ? cleanEnReadable(t.to.en, t.to.tc) : cleanEn(t.to.en, t.to.tc))
        || "the terminus") +
      ". All passengers please alight here. Thank you for travelling " +
      "on our route number " + routeEn(route) + "."},
    {key: "zh", text: (autoOnly ? "" : customSpeak("arrived", "zh")) ||
      "各位乘客，本班车已经到达" + cleanTc(t.to.tc) +
      "，请各位乘客下车，多谢乘坐" + rz + "线。"}
  ];
}

/* 播一組三語：先取消舊句，避免跳站後追唔上或重疊。
   onDone 喺成組讀完（或全部冇聲線／出錯）先呼叫，
   歡迎播報靠佢知幾時先轉下一站。 */
/* 靜音模式真相（Lo 實測＋WebKit bug 333519）：
   speechSynthesis 係系統朗讀服務，唔經網頁音訊通道，
   navigator.audioSession.type="playback" 只管 Web Audio，
   管唔到朗讀；靜音模式下朗讀會被封，冇網頁 API 可繞過。
   <audio> 媒體元素先不受靜音影響，所以真正方案係本機模型
   生成音訊再經 <audio> 播放（需下載模型，待 Lo 決定）。
   現時做足可做嘅：啟動媒體通道（靜音循環 <audio>＋
   playback 類別）令部分 iOS 版本朗讀跟媒體通道，並偵測
   朗讀有冇真係開始，冇開始就明示，唔再扮有聲。 */
var mediaEl = null, lastSilentFail = false, statusFn = null;
var currentUtterance = null; /* 保留引用防 GC 食句（聲音失去） */
var resumeTimer = null;
function guardResume() {
  if (resumeTimer) return;
  resumeTimer = setInterval(function () {
    var s = synth();
    if (!s || (!s.speaking && !s.pending)) {
      clearInterval(resumeTimer); resumeTimer = null; return;
    }
    if (s.paused) s.resume(); /* iOS 背景／PiP 會暫停朗讀 */
  }, 1000);
}
function claimPlayback() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback";
  } catch (e) {}
  if (!mediaEl) {
    try {
      /* 1 秒靜音 WAV blob，循環播放佔媒體通道 */
      var sr = 8000, buf = new ArrayBuffer(44 + sr * 2),
          v = new DataView(buf);
      var wstr = function (o, t) {
        for (var i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i));
      };
      wstr(0, "RIFF"); v.setUint32(4, 36 + sr * 2, true);
      wstr(8, "WAVEfmt "); v.setUint32(16, 16, true);
      v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
      v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      wstr(36, "data"); v.setUint32(40, sr * 2, true);
      mediaEl = new Audio(URL.createObjectURL(
        new Blob([buf], {type: "audio/wav"})));
      mediaEl.loop = true; mediaEl.volume = 0.01;
      mediaEl.setAttribute("playsinline", "");
    } catch (e) { mediaEl = null; }
  }
  /* 唔再播靜音循環：實測會同系統朗讀搶音訊通道令聲音失去；
     只保留 audioSession 類別設定 */
}
function releasePlayback() {
  if (mediaEl && !mediaEl.paused) mediaEl.pause();
}
function speak(items, onDone, tries) {
  claimPlayback();
  /* iOS 聲線清單非同步載入：未載入就等 voiceschanged／重試，
     唔好當冇聲線直接完成（歡迎／中途無聲根源之一） */
  if (!voices().length && (tries || 0) < 20) {
    setTimeout(function () { speak(items, onDone, (tries || 0) + 1); }, 250);
    return;
  }
  var gen = ++speakGen;
  var s = synth();
  var done = function () {
    if (onDone && gen === speakGen) onDone();
  };
  if (!enabled || !s || !items.length) {
    if (onDone) setTimeout(done, 0);
    return;
  }
  /* iOS cancel 後同 tick speak 會食咗新句：只喺真係播緊先取消，
     並延遲少少先排新句 */
  var wasSpeaking = s.speaking || s.pending;
  if (wasSpeaking) s.cancel();
  var pending = 0;
  items.forEach(function (it) {
    var v = pickVoice(it.key);
    if (!v) return; /* 冇嗰語聲線就跳過，唔冒充 */
    var u = new SpeechSynthesisUtterance(it.text);
    u.voice = v;
    u.lang = v.lang || (it.key === "yue" ? "zh-HK" :
      it.key === "en" ? "en-GB" : "zh-CN");
    u.rate = it.key === "en" ? 0.95 : 0.92;
    u.pitch = 1;
    pending++;
    var settled = false, started = false;
    u.onstart = function () {
      started = true;
      if (lastSilentFail) {
        lastSilentFail = false;
        if (statusFn) statusFn("");
      }
    };
    /* 靜音模式封朗讀時 onstart 永不觸發：2.5 秒未開始就
       明示並放行狀態機，唔好無聲卡住歡迎程序 */
    (function checkStarted(n) {
      setTimeout(function () {
        if (started || settled || gen !== speakGen) return;
        var ss = synth();
        if (ss && (ss.speaking || ss.pending) && n < 12) {
          checkStarted(n + 1); return;
        }
        lastSilentFail = true;
        if (statusFn) statusFn("朗讀未有開始：裝置靜音模式會封系統" +
          "朗讀，網頁無法繞過。請關閉靜音模式。");
        if (u.onend) u.onend();
      }, 2500);
    })(0);
    u.onend = u.onerror = function () {
      if (settled) return;
      settled = true;
      if (--pending <= 0) done();
    };
    if (wasSpeaking) setTimeout(function () {
      if (gen === speakGen) s.speak(u);
    }, 250);
    else s.speak(u);
    currentUtterance = u;
  });
  if (s.paused) s.resume();
  if (!pending && onDone) setTimeout(done, 0);
}

/* 逐語播一句（LED 同步用）：onStart 喺聲音真係開始嗰刻呼叫，
   onEnd 喺該語讀完先呼叫，下一語由呼叫者決定幾時開始，
   唔再三語一次過排隊。冇聲線／靜音封朗讀就以估算時間
   放行，唔好卡住顯示狀態機。 */
function estimateMs(it) {
  if (it.key === "en")
    return Math.min(20000, 900 + it.text.split(/\s+/).length * 400);
  return Math.min(20000, 900 + it.text.length * 230);
}
function speakItem(it, hooks, tries) {
  hooks = hooks || {};
  claimPlayback();
  if (!voices().length && (tries || 0) < 20) {
    setTimeout(function () { speakItem(it, hooks, (tries || 0) + 1); }, 250);
    return;
  }
  var gen = ++speakGen;
  var s = synth(), v = enabled && s ? pickVoice(it.key) : null;
  if (!v) { /* 冇聲線／聲音關：估算時間後放行 */
    if (hooks.onStart) hooks.onStart();
    setTimeout(function () {
      if (gen === speakGen && hooks.onEnd) hooks.onEnd(true);
    }, Math.min(estimateMs(it), 6000));
    return;
  }
  var wasSpeaking = s.speaking || s.pending;
  if (wasSpeaking) s.cancel();
  var u = new SpeechSynthesisUtterance(it.text);
  u.voice = v;
  u.lang = v.lang || (it.key === "yue" ? "zh-HK" :
    it.key === "en" ? "en-GB" : "zh-CN");
  u.rate = it.key === "en" ? 0.95 : 0.92;
  u.pitch = 1;
  var settled = false, started = false;
  u.onstart = function () {
    started = true;
    if (lastSilentFail) {
      lastSilentFail = false;
      if (statusFn) statusFn("");
    }
    if (gen === speakGen && hooks.onStart) hooks.onStart();
  };
  (function checkStarted(n) {
    setTimeout(function () {
      if (started || settled || gen !== speakGen) return;
      var ss = synth();
      /* 仲排緊隊／播緊就等，唔好逾時誤殺令下一語 cancel 呢句 */
      if (ss && (ss.speaking || ss.pending) && n < 12) {
        checkStarted(n + 1); return;
      }
      lastSilentFail = true;
      if (statusFn) statusFn("朗讀未有開始：裝置靜音模式會封系統" +
        "朗讀，網頁無法繞過。請關閉靜音模式。");
      if (u.onend) u.onend();
    }, 2500);
  })(0);
  u.onend = u.onerror = function () {
    if (settled) return;
    settled = true;
    if (gen === speakGen && hooks.onEnd) hooks.onEnd(!started);
  };
  currentUtterance = u;
  if (wasSpeaking) setTimeout(function () {
    if (gen === speakGen) s.speak(u);
  }, 250);
  else s.speak(u);
  if (s.paused) s.resume();
  guardResume();
}

var api = {
  isEnabled: function () { return enabled; },
  availability: availability,
  candidates: candidates,
  setEnabled: function (on) {
    enabled = !!on;
    try { localStorage.setItem("rmg-tts", enabled ? "1" : "0"); } catch (e) {}
    if (!enabled) {
      speakGen++; var s = synth(); if (s) s.cancel();
      releasePlayback();
    }
    else api.unlock();
  },
  /* 用戶點按時解鎖（iOS 要求手勢先出聲） */
  unlock: function () {
    var s = synth();
    if (!s || !enabled || unlocked) return;
    unlocked = true;
    claimPlayback();
    /* 唔播無聲句解鎖：iOS 會卡住佇列令之後真正報站無聲 */
    if (s.paused) s.resume();
  },
  setContext: function (project, dir, stops, disp, idx) {
    ctx = {project: project || {}, dir: dir, stops: stops || [],
           disp: disp || function (e) { return e; }, idx: idx || 0};
  },
  armWelcome: function () { welcomePending = true; },
  /* 同步狀態機用：攞三語文字計劃，逐語播，隨時取消目前一句 */
  plan: function (kind, idx) {
    if (!ctx) return [];
    if (kind === "welcome") { welcomePending = false; return welcomeTexts(); }
    if (kind === "arrived") return arrivedTexts();
    return nextTexts(idx);
  },
  /* 主頁報站文字編輯預填：唔理自訂、唔改播報 context，
     回傳自動生成三語朗讀稿（英文可讀全名）。 */
  autoPlan: function (kind, project) {
    var old = ctx, p = project || {};
    ctx = {project: p, dir: "outbound",
      stops: (p.outbound || []).filter(function (e) {
        return e && (e.tc || e.en);
      }),
      disp: function (e) { return e; }, idx: 0};
    try {
      return kind === "arrived" ? arrivedTexts(true) : welcomeTexts(true);
    } finally { ctx = old; }
  },
  speakItem: speakItem,
  cancelCurrent: function () {
    speakGen++;
    var s = synth();
    if (s && (s.speaking || s.pending)) s.cancel();
  },
  /* 只播歡迎詞三語，讀完先 onDone；下一站由顯示狀態機
     喺歡迎完成嗰刻先觸發，唔再歡迎＋下一站一次過排隊 */
  welcome: function (onDone) {
    if (!ctx || !welcomePending) {
      if (onDone) setTimeout(onDone, 0);
      return;
    }
    welcomePending = false;
    speak(welcomeTexts(), onDone);
  },
  departed: function (idx) {
    if (!ctx) return;
    var items = welcomePending ? welcomeTexts() : [];
    welcomePending = false;
    items = items.concat(nextTexts(idx));
    lastNextIdx = idx; lastNextAt = Date.now(); ctx.idx = idx;
    speak(items);
  },
  nextStop: function (idx) {
    if (!ctx) return;
    /* 同站短時間重複觸發去重（ETA／GPS 雙路徑） */
    if (idx === lastNextIdx && Date.now() - lastNextAt < 8000) return;
    lastNextIdx = idx; lastNextAt = Date.now(); ctx.idx = idx;
    if (welcomePending) { api.departed(idx); return; }
    speak(nextTexts(idx));
  },
  arrived: function () {
    if (!ctx || arrivedSpoken) return;
    arrivedSpoken = true;
    speak(arrivedTexts());
  },
  reset: function () {
    speakGen++; /* 作廢舊組 onDone */
    var s = synth();
    if (s) s.cancel();
    welcomePending = false;
    arrivedSpoken = false;
    lastNextIdx = -1; lastNextAt = 0;
  },
  /* 開啟嗰下即刻試播目前下一站，確認有聲 */
  preview: function () {
    if (!ctx || !ctx.stops.length) return;
    var idx = Math.min(Math.max(0, ctx.idx || 0), ctx.stops.length - 1);
    if (idx === 0 && ctx.project.layout !== "circular" &&
        ctx.stops.length > 1) idx = 1;
    lastNextIdx = -1;
    speak(nextTexts(idx));
  },
  onStatus: function (fn) { statusFn = fn; },
  speakEnName: speakEnName, cleanTc: cleanTc, cleanEn: cleanEn, expandEnAbbr: expandEnAbbr, parenEn: parenEn,
  silentFailed: function () { return lastSilentFail; },
  onVoicesChanged: function (fn) {
    var s = synth();
    if (s && "onvoiceschanged" in s) s.onvoiceschanged = fn;
  }
};
window.AnnouncePlay = api;
window.LocalTts = api;
})();
