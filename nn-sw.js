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

// --- статика: сначала сеть, при обрыве — кэш (свежесть + скорость) ---
var NN_CACHE = 'nn-static-v2';

self.addEventListener('activate', function (e) {
    e.waitUntil(caches.keys().then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k.indexOf('nn-static-') === 0 && k !== NN_CACHE; })
                                .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
    var req = e.request;
    if (req.method !== 'GET') return;

    var url = new URL(req.url);
    if (url.origin !== location.origin) return;
    if (!/\.(css|js|png|jpg|jpeg|svg|woff2?|ico)$/i.test(url.pathname)) return;

    e.respondWith(
        fetch(req).then(function (res) {
            if (res && res.ok) {
                var copy = res.clone();
                caches.open(NN_CACHE).then(function (c) { c.put(req, copy); });
            }
            return res;
        }).catch(function () {
            return caches.match(req);
        })
    );
});
