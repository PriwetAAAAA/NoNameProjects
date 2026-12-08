'use strict';

const APP_ID = 'noname-drop-file-transfer-v1';
const RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.nostr.band',
  'wss://relay.snort.social',
  'wss://nostr-pub.wellorder.net',
  'wss://relay.primal.net'
];
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const $ = (id) => document.getElementById(id);

let room = null;
let fileAction = null;
let role = null;
let sendFiles = [];
let connectedPeer = null;
let sending = false;
let connectTimer = null;
let hostHintTimer = null;

function clearConnectTimer() {
  if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
  if (hostHintTimer) { clearTimeout(hostHintTimer); hostHintTimer = null; }
}

function resetRoom() {
  try { if (room) room.leave(); } catch (e) {}
  room = null;
  fileAction = null;
  connectedPeer = null;
}

/* ---------------- utils ---------------- */
function genCode(len = 6) {
  const a = new Uint32Array(len);
  crypto.getRandomValues(a);
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHABET[a[i] % ALPHABET.length];
  return s;
}
function fmtBytes(n) {
  if (n < 1024) return n + ' Б';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' КБ';
  if (n < 1073741824) return (n / 1048576).toFixed(1) + ' МБ';
  return (n / 1073741824).toFixed(2) + ' ГБ';
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function uint8ToBase64(bytes) {
  let bin = '';
  const STEP = 0x8000;
  for (let i = 0; i < bytes.length; i += STEP) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + STEP));
  }
  return btoa(bin);
}
const isAndroid = () => typeof window.AndroidBridge !== 'undefined' && window.AndroidBridge;

function makeConfig() {
  return {
    appId: APP_ID,
    relayConfig: { urls: RELAYS },
    rtcConfig: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        // TURN — для строгих NAT/мобильного интернета
        {
          urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turns:openrelay.metered.ca:443'],
          username: 'openrelayproject',
          credential: 'openrelayproject'
        }
      ]
    }
  };
}

/* ---------------- status ---------------- */
function setStatus(which, text, cls) {
  const el = which === 'send' ? $('sendStatus') : $('receiveStatus');
  el.textContent = text;
  el.className = 'status' + (cls ? ' ' + cls : '');
}

/* ---------------- progress items ---------------- */
function addProgress(ul, name, size) {
  const li = document.createElement('li');
  li.innerHTML = '<div class="meta"><span class="nm">' + esc(name) + '</span><span class="pct">' + fmtBytes(size) + '</span></div><div class="bar"><i></i></div>';
  ul.appendChild(li);
  return li;
}
function updateProgress(li, received, total) {
  const pct = total > 0 ? Math.min(100, Math.floor((received * 100) / total)) : 100;
  const pctEl = li.querySelector('.pct');
  const bar = li.querySelector('.bar i');
  pctEl.textContent = total > 0 ? (fmtBytes(received) + ' · ' + pct + '%') : fmtBytes(received);
  bar.style.width = pct + '%';
}
function finishItem(li, text) {
  const pctEl = li.querySelector('.pct');
  pctEl.textContent = text;
  pctEl.className = 'pct done-tag';
  li.querySelector('.bar i').style.width = '100%';
}
function addSaveButton(li, url, name) {
  const b = document.createElement('button');
  b.className = 'btn secondary save-btn';
  b.type = 'button';
  b.textContent = 'Скачать';
  b.onclick = () => {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  };
  li.appendChild(b);
}

/* ---------------- send panel ---------------- */
function setupSendPanel() {
  const dz = $('sendDrop');
  const input = $('sendInput');
  $('pickSendBtn').onclick = () => input.click();
  dz.onclick = (e) => { if (e.target !== $('pickSendBtn')) input.click(); };
  input.onchange = () => { addSendFiles([...input.files]); input.value = ''; };
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
  dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('drag'); addSendFiles([...e.dataTransfer.files]); });
  $('createCodeBtn').onclick = createCode;
  $('copyCodeBtn').onclick = copyCode;
}
function addSendFiles(list) {
  for (const f of list) sendFiles.push(f);
  renderSendList();
}
function renderSendList() {
  const ul = $('sendList');
  ul.innerHTML = '';
  sendFiles.forEach((f, i) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'fname';
    name.textContent = f.name;
    const size = document.createElement('span');
    size.className = 'fsize';
    size.textContent = fmtBytes(f.size);
    const x = document.createElement('button');
    x.className = 'x';
    x.type = 'button';
    x.textContent = '✕';
    x.onclick = () => { sendFiles.splice(i, 1); renderSendList(); };
    li.append(name, size, x);
    ul.appendChild(li);
  });
  // хостить можно и без файлов — код создаётся сразу
  $('createCodeBtn').disabled = false;

  // если получатель уже подключён и файлы появились — отправляем сразу
  if (connectedPeer && sendFiles.length && !sending) startSend();
}

function createCode() {
  if (room) return;
  const code = genCode();
  role = 'send';
  room = Trystero.joinRoom(makeConfig(), code);
  fileAction = room.makeAction('file');

  room.onPeerJoin = (peerId) => {
    connectedPeer = peerId;
    if (sendFiles.length) {
      setStatus('send', 'Подключено! Отправляю…', 'ok');
      startSend();
    } else {
      setStatus('send', 'Подключено. Выбери файлы — отправка начнётся сама.', 'ok');
    }
  };
  room.onPeerLeave = (peerId) => {
    if (peerId === connectedPeer) {
      connectedPeer = null;
      setStatus('send', 'Получатель отключился.', 'err');
    }
  };

  $('createCodeBtn').disabled = true;
  $('sendCodeBox').hidden = false;
  $('sendCode').textContent = code;

  clearConnectTimer();
  hostHintTimer = setTimeout(() => {
    if (!connectedPeer) {
      setStatus('send', 'Пока никто не подключился. Введи код на втором устройстве.', '');
    }
  }, 20000);

  setStatus('send', sendFiles.length
    ? 'Код готов. Введи его на другом устройстве.'
    : 'Код готов. Введи его на другом устройстве и выбери файлы.', 'ok');
}

async function startSend() {
  if (sending) return;
  if (!sendFiles.length) {
    setStatus('send', 'Сначала выбери файлы.', 'err');
    return;
  }
  if (!connectedPeer) {
    setStatus('send', 'Жду подключения по коду.', '');
    return;
  }
  sending = true;
  const files = sendFiles.slice();
  const progressEl = $('sendProgress');
  progressEl.innerHTML = '';
  const items = files.map((f) => addProgress(progressEl, f.name, f.size));
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const meta = {
      id: 'f' + Math.random().toString(36).slice(2),
      name: f.name,
      size: f.size,
      mime: f.type || 'application/octet-stream'
    };
    try {
      await fileAction.send(f, {
        target: connectedPeer,
        metadata: meta,
        onProgress: (percent) => updateProgress(items[i], Math.floor(percent * f.size), f.size)
      });
      finishItem(items[i], 'Отправлено');
    } catch (e) {
      finishItem(items[i], 'Ошибка отправки');
    }
  }
  setStatus('send', 'Готово — файлы отправлены. Можно добавить ещё.', 'ok');
  sendFiles = [];
  renderSendList();
  sending = false;
}

function copyCode() {
  const code = $('sendCode').textContent;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code).catch(() => fallbackCopy(code));
  } else {
    fallbackCopy(code);
  }
}
function fallbackCopy(code) {
  const ta = document.createElement('textarea');
  ta.value = code;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch (e) { /* ignore */ }
  ta.remove();
}

/* ---------------- receive panel ---------------- */
function setupReceivePanel() {
  const inp = $('receiveCode');
  $('connectBtn').onclick = connect;
  inp.addEventListener('input', () => {
    inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  });
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') connect(); });
}

function connect() {
  const code = $('receiveCode').value.trim().toUpperCase();
  if (code.length < 4) { setStatus('recv', 'Введи 6-значный код', 'err'); return; }
  if (room) resetRoom();
  clearConnectTimer();
  setStatus('recv', 'Ищу устройство по коду…');
  role = 'receive';
  room = Trystero.joinRoom(makeConfig(), code);
  fileAction = room.makeAction('file');
  setupReceiveAction();

  room.onPeerJoin = (peerId) => {
    clearConnectTimer();
    connectedPeer = peerId;
    setStatus('recv', 'Подключено. Ожидаю файлы…', 'ok');
  };
  room.onPeerLeave = (peerId) => {
    if (peerId === connectedPeer) {
      connectedPeer = null;
      setStatus('recv', 'Отправитель отключился.', 'err');
    }
  };

  connectTimer = setTimeout(() => {
    if (connectedPeer) return;
    resetRoom();
    setStatus('recv', 'Не удалось соединиться за 25 секунд. Проверь интернет и код — и попробуй снова.', 'err');
  }, 25000);
}

const incoming = new Map();

function setupReceiveAction() {
  fileAction.onReceiveProgress = (percent, ctx) => {
    const meta = (ctx && ctx.metadata) || {};
    if (!meta.id) return;
    let rec = incoming.get(meta.id);
    if (!rec) {
      rec = { meta, item: addProgress($('receiveProgress'), meta.name, meta.size) };
      incoming.set(meta.id, rec);
    }
    updateProgress(rec.item, Math.floor(percent * (meta.size || 0)), meta.size || 0);
  };
  fileAction.onMessage = (data, ctx) => {
    const meta = (ctx && ctx.metadata) || {};
    let rec = incoming.get(meta.id);
    if (!rec) {
      rec = { meta, item: addProgress($('receiveProgress'), meta.name, meta.size) };
      incoming.set(meta.id, rec);
    }
    handleFileData(data, meta, rec);
    incoming.delete(meta.id);
  };
}

function handleFileData(data, meta, rec) {
  let buf;
  if (data instanceof ArrayBuffer) buf = data;
  else if (data instanceof Uint8Array) buf = data.buffer;
  else if (data instanceof Blob) { readBlob(data, meta, rec); return; }
  else buf = null;

  if (buf == null) return;

  if (isAndroid()) {
    const bridge = window.AndroidBridge;
    bridge.saveStart(meta.name, meta.mime, buf.byteLength);
    const bytes = new Uint8Array(buf);
    const CH = 512 * 1024;
    for (let off = 0; off < bytes.length; off += CH) {
      bridge.saveChunk(uint8ToBase64(bytes.subarray(off, off + CH)));
    }
    bridge.saveEnd();
    finishItem(rec.item, 'Сохранено в Downloads');
  } else {
    const blob = new Blob([buf], { type: meta.mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    finishItem(rec.item, 'Готово');
    addSaveButton(rec.item, url, meta.name);
  }
}

function readBlob(blob, meta, rec) {
  blob.arrayBuffer().then((buf) => {
    handleFileData(buf, meta, rec);
  });
}

/* ---------------- init ---------------- */
function init() {
  if (typeof Trystero === 'undefined' || !Trystero.joinRoom) {
    setStatus('send', 'Не удалось загрузить модуль передачи. Обнови страницу.', 'err');
    return;
  }
  setupSendPanel();
  setupReceivePanel();
  $('createCodeBtn').disabled = false;
  window.addEventListener('beforeunload', () => { try { if (room) room.leave(); } catch (e) {} });
}
init();
