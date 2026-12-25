/* PWA 離線外殼：快取網站本身，搜尋／ETA 等網絡資料不快取。 */
var CACHE = "rmg-shell-v314";
var SHELL = [
    "./", "./index.html", "./display.html", "./manifest.webmanifest",
    "./style.css?v=314",
    "./js/api.js?v=314", "./js/model.js?v=314", "./js/draw.js?v=314",
    "./js/osm.js?v=314", "./js/govdata.js?v=314", "./js/database.js?v=314",
    "./js/download.js?v=314", "./js/eta.js?v=314", "./js/hkbus.js?v=314",
    "./js/app.js?v=314", "./js/mobile-shell.js?v=314",
    "./assets/icon-192.png", "./assets/icon-512.png",
    "./assets/kmb-logo.svg", "./assets/bbi-logo.svg",
    "./assets/route-number-font.woff2"
];
self.addEventListener("install", function (e) {
    e.waitUntil(caches.open(CACHE).then(function (c) {
        return Promise.all(SHELL.map(function (u) {
            return c.add(u).catch(function () {});
        }));
    }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
    e.waitUntil(caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) {
            return k === CACHE ? null : caches.delete(k);
        }));
    }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
    if (e.request.method !== "GET") return;
    var url = new URL(e.request.url);
    if (url.origin !== self.location.origin) return;
    e.respondWith(
        fetch(e.request).then(function (res) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
            return res;
        }).catch(function () {
            return caches.match(e.request, { ignoreSearch: true });
        })
    );
});
