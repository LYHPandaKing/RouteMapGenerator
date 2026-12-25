/* 動態屏報站播放佇列：離開總站先播歡迎詞，完結後播下一站；
   之後 GPS／實時到站推算每推進一站，播該下一站。
   三語次序固定廣東話、英文、普通話，逐段播完先播下一段。
   音檔先用本機預生成快取，未有就即場生成（生成管線由
   announce-voice 提供 __announceBlob），唔用固定／內置聲線。 */
(function () {
"use strict";
var LANGS = ["yue", "en", "zh"];
var ctx = null; /* {project, dir, stops, disp} */
var queue = []; /* {kind:"welcome"|"next"|"arrived", stopIdx, item} */
var playing = false, token = 0, audio = null, audioUrl = null;
var welcomed = false, lastNextIdx = null, arrivedDone = false;
function enabled() {
  try { return localStorage.getItem("rmg-announce-enabled") === "1"; }
  catch (e) { return false; }
}
function audioKey(lang, text) {
  var h = 5381, t = lang + "\n" + text;
  for (var i = 0; i < t.length; i++)
    h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
  return lang + "/" + h.toString(36) + "/" + text.length;
}
function idbGet(key) {
  return new Promise(function (res) {
    try {
      var r = indexedDB.open("announce-voice-local", 3);
      r.onupgradeneeded = function () {
        var db = r.result;
        ["modelFiles", "jobs", "audio"].forEach(function (s) {
          if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
        });
      };
      r.onsuccess = function () {
        try {
          var rq = r.result.transaction("audio").objectStore("audio")
            .get(key);
          rq.onsuccess = function () { res(rq.result || null); };
          rq.onerror = function () { res(null); };
        } catch (e) { res(null); }
      };
      r.onerror = function () { res(null); };
    } catch (e) { res(null); }
  });
}
function items() {
  if (!ctx || !ctx.project) return [];
  var p = ctx.project, dir = ctx.dir;
  try {
    var snap = JSON.parse(
      localStorage.getItem("rmg-announce-items-v1") || "null");
    if (snap && snap.dirs && Array.isArray(snap.dirs[dir]) &&
        snap.dirs[dir].length &&
        String(snap.routeNo || "") === String(p.routeNo || ""))
      return snap.dirs[dir];
  } catch (e) {}
  try {
    var saved = JSON.parse(p.announceText || "{}");
    if (Array.isArray(saved[dir]) && saved[dir].length)
      return saved[dir];
  } catch (e) {}
  return [];
}
function stopName(i) {
  var s = ctx && ctx.stops[i];
  if (!s) return {tc: "", en: ""};
  return ctx.disp ? ctx.disp(s) : {tc: s.tc || "", en: s.en || ""};
}
function nextItem(stopIdx) {
  var list = items(), n = ctx.stops.length;
  var name = stopName(stopIdx);
  if (list.length) {
    if (ctx.project.layout !== "circular") {
      /* items: 0 歡迎，1..n-2 中途站，n-1 總站下一站，n 到達總站
         舊版 items 無總站下一站一項時改用下方合成文字 */
      var it = list[stopIdx];
      if (it && stopIdx < n - 1) return it;
      if (it && stopIdx === n - 1 &&
          list.length >= n + 1) return it;
    } else {
      for (var i = 1; i < list.length - 1; i++)
        if (list[i].label === name.tc) return list[i];
    }
  }
  return {label: name.tc,
    yue: "下一站係：" + name.tc + "。",
    en: "The next stop is: " + name.en + ".",
    zh: "下一站是：" + name.tc + "。"};
}
function welcomeItem() {
  var list = items();
  return list.length ? list[0] : null;
}
function arrivedItem() {
  var list = items();
  return list.length ? list[list.length - 1] : null;
}
async function blobFor(lang, text) {
  if (!text) return null;
  var cached = await idbGet(audioKey(lang, text));
  if (cached && cached.blob) return cached.blob;
  if (typeof window.__announceBlob === "function") {
    var r = await window.__announceBlob(lang, text, function () {});
    return r && r.blob ? r.blob : r;
  }
  return null;
}
function playBlob(blob, myToken) {
  return new Promise(function (res) {
    if (myToken !== token) return res();
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = URL.createObjectURL(blob);
    audio = new Audio(audioUrl);
    audio.onended = function () { res(); };
    audio.onerror = function () { res(); };
    var p = audio.play();
    if (p && p.catch) p.catch(function () { res(); });
  });
}
async function playItem(item, myToken) {
  if (!item) return;
  for (var i = 0; i < LANGS.length; i++) {
    if (myToken !== token) return;
    var blob = null;
    try { blob = await blobFor(LANGS[i], item[LANGS[i]]); }
    catch (e) { blob = null; }
    if (blob && myToken === token) await playBlob(blob, myToken);
  }
}
async function pump() {
  if (playing) return;
  playing = true;
  var myToken = token;
  try {
    while (queue.length && myToken === token) {
      var job = queue.shift();
      await playItem(job.item, myToken);
    }
  } finally {
    playing = false;
    if (queue.length && myToken === token) pump();
  }
}
function enqueue(job) {
  if (!enabled() || !ctx) return;
  /* 未播嘅下一站只保留最新一站，避免塞車後連播過時站名；
     歡迎詞同到達總站唔會被取代 */
  if (job.kind === "next")
    queue = queue.filter(function (j) { return j.kind !== "next"; });
  queue.push(job);
  pump();
}
window.AnnouncePlay = {
  setContext: function (project, dir, stops, disp) {
    ctx = {project: project, dir: dir, stops: stops || [], disp: disp};
  },
  unlock: function () {
    /* 跟隨／GPS 按鈕手勢內解鎖自動播放 */
    try {
      var a = new Audio();
      a.muted = true;
      var p = a.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  },
  reset: function () {
    token++; queue = []; welcomed = false;
    lastNextIdx = null; arrivedDone = false;
    if (audio) { try { audio.pause(); } catch (e) {} audio = null; }
  },
  /* 巴士離開總站：先歡迎詞，完結後先播下一站（佇列保證次序） */
  departed: function (nextIdx) {
    if (!enabled() || welcomed) return;
    welcomed = true;
    enqueue({kind: "welcome", item: welcomeItem()});
    if (nextIdx != null && nextIdx >= 0) {
      lastNextIdx = nextIdx;
      enqueue({kind: "next", stopIdx: nextIdx,
               item: nextItem(nextIdx)});
    }
  },
  /* GPS／到站推算推進到新下一站 */
  nextStop: function (stopIdx) {
    if (!enabled() || stopIdx == null || stopIdx < 0) return;
    if (stopIdx === lastNextIdx) return;
    lastNextIdx = stopIdx;
    enqueue({kind: "next", stopIdx: stopIdx,
             item: nextItem(stopIdx)});
  },
  arrived: function () {
    if (!enabled() || arrivedDone) return;
    arrivedDone = true;
    enqueue({kind: "arrived", item: arrivedItem()});
  }
};
})();
