// NoName Chatter — прокси к Supabase через Cloudflare Worker
// Зачем: некоторые провайдеры рвут соединения к *.supabase.co напрямую.
// Воркер принимает запрос на свой адрес и пересылает его в Supabase.
//
// Как развернуть (5 минут, бесплатно):
// 1. https://dash.cloudflare.com → Workers & Pages → Create → Worker
// 2. Вставить этот код целиком, Deploy
// 3. Скопировать адрес вида https://xxxx-xxxx.workers.dev
// 4. Прислать адрес — я впишу его в чат.

const SUPABASE = 'https://phqorijqnkngxbvsyqli.supabase.co';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
  'Access-Control-Expose-Headers': '*'
};

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }

    const url = new URL(request.url);
    const target = SUPABASE + url.pathname + url.search;

    // заголовки, которые нельзя пересылать как есть
    const headers = new Headers(request.headers);
    headers.delete('host');
    headers.delete('cf-connecting-ip');
    headers.delete('cf-ipcountry');
    headers.delete('cf-ray');
    headers.delete('x-forwarded-proto');
    headers.delete('x-real-ip');
    headers.set('origin', SUPABASE);
    headers.set('referer', SUPABASE + '/');

    // realtime (websocket) пересылаем как есть
    const upgrade = request.headers.get('upgrade');
    if (upgrade && upgrade.toLowerCase() === 'websocket') {
      return fetch(target, { headers, method: request.method });
    }

    let body = null;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      body = await request.arrayBuffer();
    }

    const res = await fetch(target, {
      method: request.method,
      headers,
      body,
      redirect: 'follow'
    });

    const out = new Headers(res.headers);
    Object.keys(CORS).forEach(function (k) { out.set(k, CORS[k]); });

    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
  }
};
