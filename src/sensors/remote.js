// 手機遙控感測：電腦負責畫面與鏡頭，手機蓋在桌上負責「有沒有被拿起來」。
// 兩條路同時跑，哪條先通就用哪條，任何一條還活著就算連線中：
//   1. HTTP 中繼（api/remote-relay.js）：一般 HTTPS 輪詢、跟網頁同網域，擋 WebRTC 的 Wi-Fi、4G 都能過，主要靠這條
//   2. WebRTC DataChannel 直連（PeerJS）：中繼不能用時（例如 Vercel 多實例）的備援，配對時會經過 PeerJS 公開信令
//
// 電腦：createRemoteHost() → 顯示 QR Code（網址帶 ?pair=代碼）→ signals 跟其他感測器一樣併進引擎
// 手機：startRemoteController(代碼) → 跑原本的手機蓋下感測器，每 250ms 把狀態送給電腦

import Peer from 'peerjs';
import { createPhoneSensor } from './phone.js';

const ID_PREFIX = 'focus-thief-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 去掉容易看錯的 0/O、1/I/L
const RELAY = '/api/remote-relay';
const SEND_EVERY = 250;
const STALE_SEC = 2.5;   // 這麼久沒收到手機的訊息，視為手機切到別的 App（JS 被暫停）或斷線
const OPEN_TIMEOUT = 10000;
const RELAY_TIMEOUT = 4000;

const randomCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

// 回傳 { status, data }；網路錯誤或逾時 status = 0
async function relay(body, { keepalive = false } = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), RELAY_TIMEOUT);
  try {
    const r = await fetch(RELAY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ac.signal,
      keepalive,
      cache: 'no-store',
    });
    let data = null;
    try { data = await r.json(); } catch { /* 不是 JSON（例如被代理換成錯誤頁） */ }
    return { status: r.status, data };
  } catch {
    return { status: 0, data: null };
  } finally {
    clearTimeout(t);
  }
}

export function createRemoteHost() {
  let peer = null, conn = null, timer = 0, pollTimer = 0, polling = false, relayOk = false, stopped = false;
  let relaySeen = 0, peerSeen = 0;
  const out = {
    signals: { phone: false, appSwitch: false },
    code: '',
    connected: false,   // 目前至少有一條路收得到手機
    paired: false,      // 曾經連上過（之後斷線就算分心）
    faceDown: false,
    hasOrientation: false,
    lastSeen: 0,
    url() {
      return `${location.origin}${location.pathname}?pair=${out.code}`;
    },
    // 先向自己的中繼登記代碼（很快），PeerJS 在背景開；中繼不能用才等 PeerJS
    async open() {
      let peerErr = null;
      for (let i = 0; i < 5; i++) {
        out.code = randomCode();
        const r = await relay({ code: out.code, role: 'host', claim: true });
        if (r.status === 409) continue;
        relayOk = r.status === 200 && r.data?.ok;
        if (relayOk) {
          openPeer(ID_PREFIX + out.code).then(attachPeer, () => { /* 有中繼就好 */ });
          break;
        }
        try {
          attachPeer(await openPeer(ID_PREFIX + out.code));
          break;
        } catch (e) {
          peerErr = e;
          if (e?.type !== 'unavailable-id') break;
        }
      }
      if (!relayOk && !peer) throw peerErr || new Error('連不上配對伺服器，請確認網路');
      if (relayOk) pollTimer = setInterval(poll, SEND_EVERY);
      timer = setInterval(update, 200);
    },
    stop() {
      stopped = true;
      clearInterval(timer);
      clearInterval(pollTimer);
      if (relayOk) relay({ code: out.code, role: 'host', end: true }, { keepalive: true });
      try { conn?.open && conn.send({ type: 'end' }); } catch { /* 忽略 */ }
      // 留一點時間讓 end 訊息送出去
      const p = peer;
      setTimeout(() => p?.destroy(), 300);
      peer = conn = null;
      out.connected = false;
    },
  };

  function attachPeer(p) {
    if (stopped) return p.destroy();
    peer = p;
    peer.on('connection', c => {
      conn?.close();
      conn = c;
      c.on('open', () => { peerSeen = performance.now(); });
      c.on('data', d => { if (d?.type === 'state') { peerSeen = performance.now(); apply(d); } });
      c.on('close', () => { if (conn === c) peerSeen = 0; });
    });
    // 配對後信令斷掉不影響已經建立的直連，重新連上信令只是為了讓手機重整後還能再連進來
    peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
    peer.on('error', () => { /* 中繼還在就不影響 */ });
  }

  async function poll() {
    if (polling || stopped) return;
    polling = true;
    const r = await relay({ code: out.code, role: 'host' });
    polling = false;
    if (stopped) return;
    // 伺服器重開過，房間不見了：重新登記同一個代碼，手機那邊不用重掃
    if (r.status === 404) return void relay({ code: out.code, role: 'host', claim: true });
    const { state, age } = r.data || {};
    if (r.status !== 200 || !state || age == null || age > STALE_SEC * 1000) return;
    const seen = performance.now() - age;
    if (seen <= relaySeen) return;   // 同一筆已經處理過
    relaySeen = seen;
    apply(state);
  }

  function apply(d) {
    out.faceDown = !!d.faceDown;
    out.hasOrientation = !!d.hasOrientation;
    out.signals.phone = !!d.phone;
    out.signals.appSwitch = !!d.appSwitch;
  }

  function update() {
    const now = performance.now();
    out.lastSeen = Math.max(relaySeen, peerSeen);
    out.connected = (now - out.lastSeen) / 1000 <= STALE_SEC;
    if (out.connected) out.paired = true;
    if (out.paired && !out.connected) out.signals.appSwitch = true;
  }

  return out;
}

export function startRemoteController(code, { onStatus = () => {}, onEnd = () => {} } = {}) {
  const ph = createPhoneSensor();
  let peer = null, conn = null, timer = 0, statusTimer = 0, sending = false, ended = false;
  let relayHostAt = 0, relayNoRoom = false, peerNoHost = false, everConnected = false, lastStatus = '';
  code = code.toUpperCase();
  const hostId = ID_PREFIX + code;

  const state = () => ({ phone: ph.signals.phone, appSwitch: ph.signals.appSwitch, faceDown: ph.faceDown, hasOrientation: ph.hasOrientation });

  function end() {
    if (ended) return;
    ended = true;
    onEnd();
    stop();
  }

  async function sendRelay(keepalive = false) {
    if (sending && !keepalive) return;
    sending = true;
    const r = await relay({ code, role: 'phone', state: state() }, { keepalive });
    sending = false;
    if (r.status !== 200 || !r.data) return;
    relayNoRoom = !r.data.ok;
    if (r.data.host) relayHostAt = performance.now();
    if (r.data.ended) end();
  }

  function sendPeer() {
    if (!conn?.open) return;
    try { conn.send({ type: 'state', ...state() }); } catch { /* 下一輪再送 */ }
  }

  const send = () => { sendRelay(); sendPeer(); };

  function refreshStatus() {
    if (ended) return;
    const relayUp = performance.now() - relayHostAt < STALE_SEC * 1000;
    let st;
    if (relayUp || conn?.open) st = 'connected';
    else if (relayNoRoom || peerNoHost) st = 'no-host';
    else st = everConnected ? 'lost' : 'connecting';
    if (st === 'connected') everConnected = true;
    if (st !== lastStatus) onStatus(lastStatus = st);
  }

  function connect() {
    if (ended || !peer || peer.destroyed || conn?.open) return;
    const c = conn = peer.connect(hostId, { reliable: true });
    c.on('open', () => { peerNoHost = false; });
    c.on('data', d => { if (d?.type === 'end') end(); });
    c.on('close', () => { if (!ended && conn === c) setTimeout(connect, 1500); });
  }

  function startPeer() {
    openPeer().then(p => {
      if (ended) return p.destroy();
      peer = p;
      // 找不到電腦（還沒開配對畫面，或電腦只連得上中繼）：每 3 秒再試
      peer.on('error', e => {
        if (e?.type !== 'peer-unavailable' || ended) return;
        peerNoHost = true;
        setTimeout(() => { if (!conn?.open) connect(); }, 3000);
      });
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
      connect();
    }, () => { /* 信令連不上就只靠中繼 */ });
  }

  function onVis() {
    if (document.visibilityState === 'hidden') {
      // 切走前最後送一次，電腦那邊之後收不到心跳也會判定分心
      ph.signals.appSwitch = true;
      sendPeer();
      sendRelay(true);
    } else if (!ended) {
      send();
      if (!conn?.open) connect();
    }
  }

  function stop() {
    clearInterval(timer);
    clearInterval(statusTimer);
    document.removeEventListener('visibilitychange', onVis);
    ph.stop();
    const p = peer;
    setTimeout(() => p?.destroy(), 300);
  }

  return {
    sensor: ph,
    // 一定要在使用者點擊時呼叫（iOS 的方向感測權限）
    async start() {
      const granted = await ph.requestPermission();
      await ph.start();
      onStatus(lastStatus = 'connecting');
      document.addEventListener('visibilitychange', onVis);
      timer = setInterval(send, SEND_EVERY);
      statusTimer = setInterval(refreshStatus, 300);
      send();
      startPeer();
      return granted;
    },
    stop,
  };
}

function openPeer(id) {
  return new Promise((resolve, reject) => {
    const p = id ? new Peer(id) : new Peer();
    const fail = e => { clearTimeout(t); p.destroy(); reject(e); };
    const t = setTimeout(() => fail(new Error('連不上配對伺服器，請確認網路')), OPEN_TIMEOUT);
    p.on('error', fail);
    p.once('open', () => { clearTimeout(t); p.off('error', fail); resolve(p); });
  });
}
