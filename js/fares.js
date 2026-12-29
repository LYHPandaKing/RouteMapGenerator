/* 八達通轉乘及雙向分段收費：按需載入本網站每日整理嘅逐線 JSON */
(function () {
  var btn = document.getElementById("faresLoad");
  var out = document.getElementById("faresResult");
  if (!btn || !out) return;
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function currentRoute() {
    var el = document.getElementById("routeInput") || document.querySelector("[name=route]");
    var v = el && el.value ? el.value.trim().toUpperCase() : "";
    if (!v) {
      var m = document.body.textContent.match(/\b([A-Z]?\d{1,3}[A-Z]?)\b/);
      v = m ? m[1] : "";
    }
    return v;
  }
  function renderReport(rep, label) {
    var h = "";
    if (label) h += "<h3>" + esc(label) + "</h3>";
    var inter = rep.interchanges || [], sec = rep.sectionFares || [];
    h += "<h4>八達通轉乘優惠</h4>";
    if (!inter.length) h += "<p>未有資料（來源未找到紀錄，不代表沒有優惠）。</p>";
    else {
      h += "<ul>" + inter.map(function (r) {
        return "<li>第二程 " + esc(r.secondRoute) + " 往" + esc(r.secondDest) +
          "；轉乘站：" + esc(r.interchangeStop) +
          (r.timeLimitMinutes ? "；時限 " + r.timeLimitMinutes + " 分鐘" : "") +
          (r.discountText ? "；" + esc(r.discountText) + "（成人）" : "") +
          (r.remarks && r.remarks.length ? "；" + esc(r.remarks.join("；")) : "") + "</li>";
      }).join("") + "</ul>";
    }
    h += "<h4>雙向分段收費</h4>";
    if (!sec.length) h += "<p>未有資料（來源未找到紀錄，不代表沒有安排）。</p>";
    else {
      h += "<ul>" + sec.map(function (r) {
        return "<li>" + esc(r.fareText || "") + " " + esc(r.desc || "") +
          (r.readerLocations && r.readerLocations.length
            ? "；拍卡位置：" + esc(r.readerLocations.join("、")) : "") +
          (r.sourceUrl ? '；<a href="' + esc(r.sourceUrl) + '" target="_blank" rel="noopener">官方通告</a>' : "") +
          "</li>";
      }).join("") + "</ul>";
    }
    return h;
  }
  btn.addEventListener("click", function () {
    var route = currentRoute();
    if (!route) { out.innerHTML = "<p>請先搜尋或填寫路線編號。</p>"; return; }
    out.innerHTML = "<p>載入中…</p>";
    var ops = ["joint", "kmb", "ctb", "nlb"];
    (function next(i) {
      if (i >= ops.length) {
        out.innerHTML = "<p>未有資料：此路線暫未有轉乘或雙向分段紀錄（不代表沒有優惠）。</p>";
        return;
      }
      fetch("assets/fares/" + ops[i] + "/" + encodeURIComponent(route) + ".json")
        .then(function (r) { if (!r.ok) throw 0; return r.json(); })
        .then(function (d) {
          var h = "<p>路線 " + esc(d.route) + "；資料更新：" +
            esc((d.retrievedAt || "").replace("T", " ").slice(0, 16)) + " UTC" +
            (d.stale ? "（上次更新失敗，顯示舊資料）" : "") +
            "<br>" + esc(d.source || "") + "，以官方公布為準。</p>";
          if (d.reports) {
            h += d.reports.map(function (rep) {
              return renderReport(rep, rep.operator === "kmb" ? "九巴報告" : "城巴報告");
            }).join("");
          } else h += renderReport(d, "");
          out.innerHTML = h;
        })
        .catch(function () { next(i + 1); });
    })(0);
  });
})();
