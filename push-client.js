// NoName Chatter — push-подписка для системных уведомлений (Windows / Android)
// Работает вместе с nn-sw.js (один service worker на весь сайт).
(function () {
    var SB_URL = 'https://phqorijqnkngxbvsyqli.supabase.co';
    var SB_KEY = 'sb_publishable_8WhmMVAwFrADpdKq-Dv9Vw_zhBXi3PC';

    // ПУБЛИЧНЫЙ VAPID-ключ (приватный живёт только в секретах Supabase)
    var VAPID_PUBLIC = 'BGrC_EOMzi7RYLO6kbN540Ck1vQ4Z3xtRl1BfJHU08oDdhaCJ-ufUMd1D6jgDpl-GLpZlOfgkkoRKIlzsI-Qyrw';

    function b64ToU8(base64String) {
        var padding = '='.repeat((4 - base64String.length % 4) % 4);
        var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
        var raw = atob(base64);
        var out = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; ++i) out[i] = raw.charCodeAt(i);
        return out;
    }

    function headers() {
        return {
            'apikey': SB_KEY,
            'Authorization': 'Bearer ' + SB_KEY,
            'Content-Type': 'application/json'
        };
    }

    function canPush() {
        return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
    }

    async function getReg() {
        var reg = await navigator.serviceWorker.register('nn-sw.js');
        await navigator.serviceWorker.ready;
        return reg;
    }

    async function saveSub(sub) {
        var user = {};
        try { user = JSON.parse(localStorage.getItem('steam_user') || '{}'); } catch (_) {}
        if (!user.id) return false;
        var json = sub.toJSON();
        var body = {
            user_id: user.id,
            endpoint: sub.endpoint,
            p256dh: json.keys.p256dh,
            auth: json.keys.auth,
            ua: navigator.userAgent
        };
        var r = await fetch(SB_URL + '/rest/v1/push_subs?on_conflict=endpoint', {
            method: 'POST',
            headers: Object.assign(headers(), { 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
            body: JSON.stringify(body)
        });
        return r.ok;
    }

    async function dropSub(endpoint) {
        await fetch(SB_URL + '/rest/v1/push_subs?endpoint=eq.' + encodeURIComponent(endpoint), {
            method: 'DELETE',
            headers: headers()
        }).catch(function () {});
    }

    async function subscribe() {
        if (!canPush()) return { ok: false, reason: 'unsupported' };

        var reg = await getReg();
        var sub = await reg.pushManager.getSubscription();

        if (!sub) {
            var perm = await Notification.requestPermission();
            if (perm !== 'granted') return { ok: false, reason: perm };
            sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: b64ToU8(VAPID_PUBLIC)
            });
        }

        await saveSub(sub);
        return { ok: true, sub: sub };
    }

    async function unsubscribe() {
        var reg = await getReg();
        var sub = await reg.pushManager.getSubscription();
        if (!sub) return;
        await dropSub(sub.endpoint);
        await sub.unsubscribe();
    }

    async function syncToggle() {
        var cb = document.getElementById('pushToggle');
        var hint = document.getElementById('pushHint');
        if (!cb) return;

        if (!canPush()) {
            cb.disabled = true;
            if (hint) hint.textContent = 'Браузер не поддерживает push';
            return;
        }

        try {
            var reg = await getReg();
            var sub = await reg.pushManager.getSubscription();
            cb.checked = !!sub && Notification.permission === 'granted';
        } catch (_) {}

        if (hint) {
            if (Notification.permission === 'denied') {
                hint.textContent = 'Уведомления заблокированы в настройках сайта';
                cb.disabled = true;
            } else {
                hint.textContent = cb.checked
                    ? 'Уведомления включены — они придут даже при закрытой вкладке'
                    : 'Разреши уведомления, чтобы получать сообщения вне чата';
            }
        }
    }

    document.addEventListener('DOMContentLoaded', function () {
        var cb = document.getElementById('pushToggle');
        if (!cb) return;

        syncToggle();

        cb.addEventListener('change', async function () {
            var hint = document.getElementById('pushHint');
            cb.disabled = true;
            try {
                if (cb.checked) {
                    var res = await subscribe();
                    if (!res.ok) {
                        cb.checked = false;
                        if (hint) {
                            hint.textContent = res.reason === 'denied'
                                ? 'Уведомления заблокированы — включи их в настройках сайта'
                                : 'Не удалось включить уведомления';
                        }
                    } else if (hint) {
                        hint.textContent = 'Уведомления включены — они придут даже при закрытой вкладке';
                    }
                } else {
                    await unsubscribe();
                    if (hint) hint.textContent = 'Уведомления выключены';
                }
            } catch (e) {
                cb.checked = !cb.checked;
                if (hint) hint.textContent = 'Ошибка: ' + (e.message || e);
            }
            cb.disabled = false;
        });
    });
})();
