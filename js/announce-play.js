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
var unlocked = false, unlockWaiters = [];
var GAP_MS = 350; /* 官方三語之間短停頓，唔係生成等待 */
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
async function blobFor(lang, text, priority) {
  if (!text) return null;
  var cached = await idbGet(audioKey(lang, text));
  if (cached && cached.blob) return cached.blob;
  if (typeof window.__announceBlob !== "function") return null;
  var lastErr = null;
  for (var attempt = 0; attempt < 2; attempt++) {
    try {
      var r = await window.__announceBlob(lang, text, function () {}, priority);
      var blob = r && r.blob ? r.blob : r;
      if (blob) return blob;
    } catch (e) { lastErr = e; }
    if (attempt === 0) await new Promise(function (res) {
      setTimeout(res, 600); });
  }
  if (lastErr) throw lastErr;
  return null;
}
/* 整段三語先全部備妥（快取或生成）先開始播，語言之間
   只留固定短停頓，唔會播完廣東話先等英文生成。 */
function prepareItem(job, priority) {
  if (job.prepared) return job.prepared;
  job.prepared = (async function () {
    var blobs = [];
    for (var i = 0; i < LANGS.length; i++) {
      var blob = null;
      try { blob = await blobFor(LANGS[i], job.item[LANGS[i]], priority); }
      catch (e) {
        try { window.dispatchEvent(new CustomEvent(
          "announce-play-error",
          {detail: {lang: LANGS[i], message: e.message}})); }
        catch (_) {}
      }
      blobs.push(blob);
    }
    return blobs;
  })();
  return job.prepared;
}
function ensureAudio() {
  if (!audio) {
    audio = new Audio();
    audio.preload = "auto";
    try { audio.playsInline = true; } catch (e) {}
  }
  return audio;
}
function waitUnlock(myToken) {
  if (unlocked) return Promise.resolve();
  try { window.dispatchEvent(new CustomEvent(
    "announce-play-blocked")); } catch (e) {}
  return new Promise(function (res) {
    unlockWaiters.push(function () { res(); });
    /* token 改變（重置／停跟隨）時唔好永久等 */
    var iv = setInterval(function () {
      if (myToken !== token || unlocked) { clearInterval(iv); res(); }
    }, 500);
  });
}
function playBlob(blob, myToken) {
  return new Promise(function (res) {
    if (myToken !== token) return res();
    var a = ensureAudio();
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = URL.createObjectURL(blob);
    a.src = audioUrl;
    var done = false;
    function finish() { if (!done) { done = true; res(); } }
    a.onended = finish;
    a.onerror = finish;
    (async function attempt() {
      while (!done && myToken === token) {
        try {
          await a.play();
          unlocked = true;
          return; /* 等 onended */
        } catch (e) {
          if (e && (e.name === "NotAllowedError" ||
                    e.name === "NotSupportedError" && !unlocked)) {
            /* 未解鎖唔跳過呢段：等用家點按畫面後原段重播 */
            unlocked = false;
            await waitUnlock(myToken);
            continue;
          }
          return finish();
        }
      }
      finish();
    })();
  });
}
async function playItem(job, myToken) {
  if (!job || !job.item) return;
  var blobs = await prepareItem(job);
  var played = 0;
  for (var i = 0; i < blobs.length; i++) {
    if (myToken !== token) return;
    if (!blobs[i]) continue;
    if (played) await new Promise(function (res) {
      setTimeout(res, GAP_MS); });
    if (myToken !== token) return;
    await playBlob(blobs[i], myToken);
    played++;
  }
}
async function pump() {
  if (playing) return;
  playing = true;
  var myToken = token;
  try {
    while (queue.length && myToken === token) {
      var job = queue.shift();
      /* 播放目前一段時，背景備妥下一段三語（如歡迎詞播緊，
         同時預備下一站），到時即連貫播 */
      if (queue.length && queue[0].item) prepareItem(queue[0], "low");
      await playItem(job, myToken);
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
  /* 隊首高優先備妥；其後段落低優先背景備妥，唔會排喺
     目前段英文／普通話之前，又可喺播放時預備好下一站 */
  if (job.item) prepareItem(job,
    queue.length === 1 && !playing ? "high" : "low");
  pump();
}
window.AnnouncePlay = {
  setContext: function (project, dir, stops, disp) {
    ctx = {project: project, dir: dir, stops: stops || [], disp: disp};
    /* 動態屏本身亦可預生成：將全程三語項目交畀生成模組，
       唔倚賴主頁開住先收到 display-opened 廣播 */
    try {
      var all = [], seen = {};
      function add(it) {
        if (!it) return;
        var k = (it.label || "") + "|" + (it.yue || "");
        if (seen[k]) return; seen[k] = 1; all.push(it);
      }
      add(welcomeItem());
      for (var i = 1; i < ctx.stops.length; i++) add(nextItem(i));
      add(arrivedItem());
      window.__announceItemsOverride = all;
      window.__announceDir = dir;
    } catch (e) {}
  },
  unlock: function () {
    /* 跟隨／GPS 按鈕或點按畫面手勢內，用同一播放器播
       無聲片段解鎖；之後三語共用此播放器連貫播 */
    try {
      var a = ensureAudio();
      if (!playing && a.paused) {
        a.muted = true;
        a.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEA" +
          "EAgAEAAAEABAAEACAAAACAAAgAAgAAQAAAgAAABAAEAAQAAAgAA";
        var p = a.play();
        var done = function () {
          a.muted = false; unlocked = true;
          var w = unlockWaiters; unlockWaiters = [];
          w.forEach(function (fn) { fn(); });
        };
        if (p && p.then) p.then(done).catch(function () {
          a.muted = false; });
        else done();
      } else {
        unlocked = true;
        var w2 = unlockWaiters; unlockWaiters = [];
        w2.forEach(function (fn) { fn(); });
      }
    } catch (e) {}
  },
  reset: function () {
    token++; queue = []; welcomed = false;
    lastNextIdx = null; arrivedDone = false;
    if (audio) { try { audio.pause(); audio.removeAttribute("src");
      audio.load(); } catch (e) {} }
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
