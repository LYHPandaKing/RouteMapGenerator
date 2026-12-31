/* 報站文字共用編輯器：路線圖卡 10（完整編輯）同報站頁
（快改下一站／全部站點）共用同一套邏輯、同一份資料。
逐站自訂存 entry.ann，歡迎詞／結束詞存
project.announceCustom；欄位預填自動分析，改到同自動
一樣即當冇自訂。保存去邊由各頁 onSave 決定。 */
(function () {
"use strict";
var STOP_TYPES = ["stop", "bbi", "hospital", "hotel", "mtr", "kcr"];
function hasCustom(obj) {
return!!(obj && ((obj.speak && Object.keys(obj.speak).length) ||
(obj.disp && Object.keys(obj.disp).length)));
}
function esc(s) {
return String(s == null? "": s).replace(/[&<>"']/g, function (c) {
return {"&": "&amp;", "<": "&lt;", ">": "&gt;",
'"': "&quot;", "'": "&#39;"}[c];
});
}
/* 自動分析結果（同乘車顯示同一套 led.js／tts.js 邏輯） */
function autoFor(project, entry) {
var L = window.LedAnnouncer, T = window.LocalTts;
var cleaned = L && L._supplement
? L._supplement(entry, L._supplementOpts(project || {})): entry;
var tc = cleaned.tc || "", en = cleaned.en || "";
var dispTc = L? L._tcPages(tc).join("|"): tc;
var dispEn = L? L._enPages(en, tc).join("|").replace(/\n/g, "^"): en;
var speakTc = T? T.cleanTc(tc): tc;
var speakEn = T? T.expandEnAbbr(T.parenEn(en, false, tc)): en;
return {dispTc: dispTc, dispEn: dispEn, dispZh: dispTc,
speakTc: speakTc, speakEn: speakEn, speakZh: speakTc,
abbr: dispTc.replace(/[|^]/g, "")!== tc.replace(/\s/g, "") ||
dispEn.replace(/[|^]/g, " ").replace(/\s+/g, " ").trim()
.toUpperCase()!== en.replace(/\s+/g, " ").trim().toUpperCase()};
}
function autoSpecial(project, kind) {
var p = project || {};
var route = String(p.routeNo || "").toUpperCase();
var fw = route.replace(/[A-Z0-9]/g, function (c) {
return String.fromCharCode(c.charCodeAt(0) + 0xFEE0);
});
var plan = window.LocalTts && LocalTts.autoPlan
? LocalTts.autoPlan(kind, p): [];
var speak = {};
plan.forEach(function (it) { speak[it.key] = it.text;});
if (kind === "arrived") return {
dispTc: "巴士總站|多謝乘搭", dispZh: "巴士總站|多謝乘搭",
dispEn: "THANK YOU^FOR TRAVELLING",
speakTc: speak.yue || "", speakEn: speak.en || "",
speakZh: speak.zh || "", abbr: false};
return {dispTc: fw, dispZh: fw, dispEn: route,
speakTc: speak.yue || "", speakEn: speak.en || "",
speakZh: speak.zh || "", abbr: false};
}
function modifiedCount(project) {
var p = project || {}, stops = 0;
["outbound", "inbound"].forEach(function (dir) {
(p[dir] || []).forEach(function (e) {
if (STOP_TYPES.indexOf(e.type) >= 0 && hasCustom(e.ann)) stops++;
});
});
var c = p.announceCustom || {};
return {stops: stops,
welcome: hasCustom(c.welcome), arrived: hasCustom(c.arrived)};
}
function norm(s) {
return String(s == null? "": s)
.replace(/[！-～]/g, function (c) {
return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
})
.toUpperCase()
.replace(/[\s|^·‧・\-–—_\/\\,，、:：;；.。()（）\[\]「」『』'"'’‘&＋+]/g, "");
}
/* 清單藍字「朗讀」只喺朗讀同顯示有出入先顯示（Lo 2026-12-28） */
function speakDiff(it, auto) {
var obj = (it.entry? it.entry.ann: it.obj) || {};
function eff(kind, lang, autoVal) {
return (obj[kind] && obj[kind][lang]) || autoVal || "";
}
if (it.kind!== "stop") {
var t = eff("speak", "yue", auto.speakTc);
return t.length > 42? t.slice(0, 42) + "…": t;
}
var parts = [];
var dispTc = eff("disp", "yue", auto.dispTc);
var speakTc = eff("speak", "yue", auto.speakTc);
if (norm(speakTc)!== norm(dispTc)) parts.push(speakTc);
var dispZh = eff("disp", "zh", dispTc);
var speakZh = eff("speak", "zh", speakTc);
if (norm(speakZh)!== norm(dispZh) && norm(speakZh)!== norm(speakTc))
parts.push("普通話 " + speakZh);
var dispEn = eff("disp", "en", auto.dispEn);
var speakEn = eff("speak", "en", auto.speakEn);
if (speakEn && norm(speakEn)!== norm(dispEn)) parts.push(speakEn);
return parts.join(" · ");
}
function dispEff(it, auto) {
var obj = (it.entry? it.entry.ann: it.obj) || {};
function eff(kind, lang, autoVal) {
return (obj[kind] && obj[kind][lang]) || autoVal || "";
}
return {tc: eff("disp", "yue", auto.dispTc),
en: eff("disp", "en", auto.dispEn)};
}

function create(opts) {
opts = opts || {};
var tabsEl = opts.tabs, listEl = opts.list;
var filterBtns = Array.prototype.slice.call(opts.filters || []);
var searchEl = opts.search || null;
var tab = opts.tab || "outbound", filter = "all";
var openKey = opts.openKey || null, splitZh = false;
function project() { return opts.getProject? opts.getProject(): null;}
function isCircular() {
var p = project();
return!!(p && p.layout === "circular");
}
function tabs() {
return isCircular()
? [{v: "circular", label: "循環線", big: true},
{v: "welcome", label: "歡迎／結束"}]
: [{v: "outbound", label: "去程"},
{v: "inbound", label: "回程"},
{v: "welcome", label: "歡迎／結束"}];
}
function items() {
var p = project();
if (!p) return [];
if (tab === "welcome") {
var c = p.announceCustom || {};
return [{key: "welcome", name: "歡迎詞", kind: "welcome",
obj: c.welcome},
{key: "arrived", name: "結束詞", kind: "arrived",
obj: c.arrived}];
}
var dirs = tab === "circular"? ["outbound", "inbound"]: [tab];
var out = [];
dirs.forEach(function (dir) {
(p[dir] || []).forEach(function (e, i) {
if (STOP_TYPES.indexOf(e.type) >= 0)
out.push({key: dir + ":" + i, dir: dir, idx: i, entry: e,
name: e.tc || e.en || "（無站名）", kind: "stop"});
});
});
return out;
}
function objOf(it) {
var p = project();
if (it.kind === "stop") {
if (!it.entry.ann) it.entry.ann = {};
return it.entry.ann;
}
if (!p.announceCustom)
p.announceCustom = {welcome: {}, arrived: {}};
if (!p.announceCustom[it.kind]) p.announceCustom[it.kind] = {};
return p.announceCustom[it.kind];
}
function save(it) { if (opts.onSave) opts.onSave(it);}
function filterMatch(it, f) {
if (f === "all") return true;
if (f === "mod") return hasCustom(it.entry? it.entry.ann: it.obj);
return!!(it.entry && autoFor(project(), it.entry).abbr);
}
function editEl(it, auto) {
var obj = objOf(it);
function get(kind, lang, autoVal) {
return (obj[kind] && obj[kind][lang]) || autoVal || "";
}
var wrap = document.createElement("div");
wrap.className = "ann-edit";
var fields = [
["disp", "yue", "顯示 · 廣／普", auto && auto.dispTc],
["disp", "en", "顯示 · 英", auto && auto.dispEn],
["speak", "yue", "朗讀 · 廣／普", auto && auto.speakTc],
["speak", "en", "朗讀 · 英", auto && auto.speakEn]
];
if (splitZh) {
fields.splice(1, 0, ["disp", "zh", "顯示 · 普通話",
(obj.disp && obj.disp.zh) || (auto && (auto.dispZh || auto.dispTc))]);
fields.push(["speak", "zh", "朗讀 · 普通話",
(obj.speak && obj.speak.zh) ||
(auto && (auto.speakZh || auto.speakTc))]);
}
wrap.innerHTML =
'<div class="hint">自動分析（可直接改）</div>' +
fields.map(function (f) {
var kind = f[0], lang = f[1], label = f[2], autoVal = f[3];
return "<label>" + label + "</label>" +
(it.kind!== "stop" && kind === "speak"
? '<textarea class="ann-field" rows="4" data-kind="' + kind +
'" data-lang="' + lang + '" data-auto="' + esc(autoVal || "") +
'">' + esc(get(kind, lang, autoVal)) + "</textarea>"
: '<input type="text" class="ann-field" data-kind="' + kind +
'" data-lang="' + lang + '" data-auto="' + esc(autoVal || "") +
'" value="' + esc(get(kind, lang, autoVal)) + '">');
}).join("") +
'<label><input type="checkbox" class="ann-split-zh"' +
(splitZh? " checked": "") + "> 分開普通話</label>" +
'<div class="ann-btns">' +
'<button type="button" data-ins="|">| 同語轉頁</button>' +
'<button type="button" data-ins="^">^ 英文分行</button>' +
'<button type="button" class="ann-reset">還原自動</button>' +
'<button type="button" class="ann-trial">試播</button>' +
'<button type="button" class="ann-done">完成</button>' +
"</div>";
var lastField = null;
wrap.querySelectorAll(".ann-field").forEach(function (input) {
input.addEventListener("focus", function () { lastField = input;});
input.addEventListener("input", function () {
var kind = input.dataset.kind, lang = input.dataset.lang;
var text = input.value.trim();
var isAuto = text === (input.dataset.auto || "").trim();
function setLang(l, t) {
if (t) { if (!obj[kind]) obj[kind] = {}; obj[kind][l] = t;}
else if (obj[kind]) {
delete obj[kind][l];
if (!Object.keys(obj[kind]).length) delete obj[kind];
}
}
setLang(lang, isAuto? "": text);
if (!splitZh && lang === "yue") setLang("zh", "");
save(it);
});
});
wrap.querySelectorAll("[data-ins]").forEach(function (b) {
b.addEventListener("click", function () {
var f = lastField || wrap.querySelector(".ann-field");
if (!f) return;
var pos = f.selectionStart!= null
? f.selectionStart: f.value.length;
f.value = f.value.slice(0, pos) + b.dataset.ins + f.value.slice(pos);
f.dispatchEvent(new Event("input", {bubbles: true}));
f.focus();
});
});
wrap.querySelector(".ann-split-zh")
.addEventListener("change", function (e) {
splitZh = e.target.checked; render();
});
wrap.querySelector(".ann-reset").addEventListener("click", function () {
delete obj.speak; delete obj.disp; save(it); render();
});
wrap.querySelector(".ann-done").addEventListener("click", function () {
if (opts.onDone) { opts.onDone(it); return;}
openKey = null; render();
});
wrap.querySelector(".ann-trial").addEventListener("click", function () {
if (opts.onTrial && opts.onTrial(it, wrap)) return;
if (!("speechSynthesis" in window)) return;
var yue = wrap.querySelector('[data-kind="speak"][data-lang="yue"]');
var en = wrap.querySelector('[data-kind="speak"][data-lang="en"]');
var zh = wrap.querySelector('[data-kind="speak"][data-lang="zh"]');
speechSynthesis.cancel();
[[yue && yue.value, "zh-HK"], [en && en.value, "en-HK"],
[zh && zh.value, "zh-CN"]].forEach(function (pair) {
var text = pair[0], lang = pair[1];
if (!text ||!text.trim()) return;
var u = new SpeechSynthesisUtterance(
it.kind === "stop"
? (lang === "zh-HK"? "下一站係：": "The next stop is: ") + text
: text);
u.lang = lang;
speechSynthesis.speak(u);
});
});
return wrap;
}
function render() {
if (!tabsEl ||!listEl ||!project()) return;
var ts = tabs();
if (!ts.some(function (t) { return t.v === tab;})) tab = ts[0].v;
tabsEl.innerHTML = ts.map(function (t) {
return '<button type="button" data-ann-tab="' + t.v + '" class="' +
(t.big? "ann-circular ": "") + (tab === t.v? "active": "") +
'">' + t.label + "</button>";
}).join("");
tabsEl.querySelectorAll("[data-ann-tab]").forEach(function (b) {
b.addEventListener("click", function () {
tab = b.dataset.annTab; openKey = null; render();
});
});
filterBtns.forEach(function (b) {
b.classList.toggle("active", filter === b.dataset.annFilter);
var n = items().filter(function (it) {
return filterMatch(it, b.dataset.annFilter);
}).length;
b.textContent = {all: "全部", abbr: "有簡稱", mod: "已修改"}[
b.dataset.annFilter] + " " + n;
});
var q = (searchEl? searchEl.value: "").trim();
var list = items().filter(function (it) {
return filterMatch(it, filter) &&
(!q || it.name.indexOf(q) >= 0 ||
(it.entry &&
(it.entry.en || "").toLowerCase()
.indexOf(q.toLowerCase()) >= 0));
});
listEl.innerHTML = list.length? "":
'<div class="ann-row">沒有符合的站點。</div>';
list.forEach(function (it, n) {
var auto = it.entry? autoFor(project(), it.entry)
: autoSpecial(project(), it.kind);
var mod = hasCustom(it.entry? it.entry.ann: it.obj);
var row = document.createElement("div");
row.className = "ann-row" + (openKey === it.key? " open": "");
row.dataset.annKey = it.key;
var de = dispEff(it, auto), sd = speakDiff(it, auto);
row.innerHTML =
(mod? '<span class="ann-badge">已修改</span>': "") +
'<div class="ann-name">' +
(tab === "welcome"? "": (n + 1) + ". ") + esc(it.name) +
"</div>" +
'<div class="ann-auto"><span class="d">顯示 ' + esc(de.tc) +
(de.en? " · " + esc(de.en): "") + "</span>" +
(sd? '<br><span class="s">朗讀 ' + esc(sd) + "</span>": "") +
"</div>";
row.addEventListener("click", function () {
openKey = openKey === it.key? null: it.key;
render();
});
listEl.appendChild(row);
if (openKey === it.key) listEl.appendChild(editEl(it, auto));
});
if (opts.onRender) opts.onRender();
}
filterBtns.forEach(function (b) {
b.addEventListener("click", function () {
filter = b.dataset.annFilter; render();
});
});
if (searchEl) searchEl.addEventListener("input", render);
return {
render: render,
setTarget: function (newTab, key) {
tab = newTab || tab; openKey = key || null;
filter = "all";
if (searchEl) searchEl.value = "";
render();
},
showAll: function () {
filter = "all";
if (searchEl) searchEl.value = "";
render();
},
modifiedCount: function () { return modifiedCount(project());},
getTab: function () { return tab;},
getOpenKey: function () { return openKey;}
};
}
window.AnnounceEditor = {
create: create, hasCustom: hasCustom,
modifiedCount: modifiedCount, autoFor: autoFor,
autoSpecial: autoSpecial
};
})();
