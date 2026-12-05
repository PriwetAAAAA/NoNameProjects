// NoName Chatter — service worker: показ уведомлений + push от сервера
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

// --- клик по уведомлению: фокус на чат или открыть его ---
self.addEventListener('notificationclick', function (e) {
    e.notification.close();
    var url = (e.notification.data && e.notification.data.url) || '/nnchat.html';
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
    var data = { title: 'NoName Chatter', body: 'Новое сообщение', url: '/nnchat.html', tag: 'nn-chat' };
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
            data: { url: data.url || '/nnchat.html' }
        })
    );
});
