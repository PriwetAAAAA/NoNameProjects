// NoName Chatter — service worker: показ уведомлений + push от сервера
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

// --- клик по уведомлению: фокус на чат или открыть его ---
self.addEventListener('notificationclick', function (e) {
    e.notification.close();
    var url = (e.notification.data && e.notification.data.url) || '/nnchat/';
    e.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
            for (var i = 0; i < list.length; i++) {
                var c = list[i];
                if (c.url.indexOf('/nnchat') !== -1 && 'focus' in c) return c.focus();
            }
            return self.clients.openWindow(url);
        })
    );
});

// --- push от Supabase Edge Function ---
self.addEventListener('push', function (event) {
    var data = { title: 'NoName Chatter', body: 'Новое сообщение', url: '/nnchat/', tag: 'nn-chat' };
    try {
        if (event.data) {
            var incoming = event.data.json();
            for (var k in incoming) data[k] = incoming[k];
        }
    } catch (_) {
        try { data.body = event.data.text(); } catch (__) {}
    }

    event.waitUntil(
        self.registration.showNotification(data.title, {
            body: data.body,
            icon: 'mascot.png',
            badge: 'mascot.png',
            tag: data.tag || 'nn-chat',
            renotify: true,
            data: { url: data.url || '/nnchat/' }
        })
    );
});

// --- кэш статики: повторные открытия почти мгновенные ---
var NN_CACHE = 'nn-static-v1';
var NN_ASSETS = ['/style.css', '/app.js', '/nnchat.html', '/chat_mobile.html', '/logo-mascot.png', '/drop.png'];

self.addEventListener('install', function (e) {
    e.waitUntil(caches.open(NN_CACHE).then(function (c) { return c.addAll(NN_ASSETS).catch(function () {}); }));
});

self.addEventListener('fetch', function (e) {
    var req = e.request;
    if (req.method !== 'GET') return;
    var url = new URL(req.url);
    if (url.origin !== location.origin) return;

    var isAsset = /\.(css|js|png|jpg|jpeg|svg|woff2?|ico)$/i.test(url.pathname);
    if (!isAsset) return;

    e.respondWith(
        caches.match(req).then(function (hit) {
            var net = fetch(req).then(function (res) {
                if (res && res.ok) {
                    var copy = res.clone();
                    caches.open(NN_CACHE).then(function (c) { c.put(req, copy); });
                }
                return res;
            }).catch(function () { return hit; });
            return hit || net;
        })
    );
});
