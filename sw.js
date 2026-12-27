/* PWA 已移除：清除舊快取並取消登記。 */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) {
    e.waitUntil(caches.keys().then(function (ks) {
        return Promise.all(ks.map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.registration.unregister(); })
      .then(function () { return self.clients.claim(); }));
});
