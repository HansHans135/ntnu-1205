// 手機遙控感測：電腦負責畫面與鏡頭，手機蓋在桌上負責「有沒有被拿起來」。
// 兩邊用 WebRTC DataChannel 直連（PeerJS），只有配對時會經過 PeerJS 的公開信令伺服器，
// 之後的資料不經過任何伺服器，所以 Vercel 這種不能開 WebSocket 的部署也能用。
//
// 電腦：createRemoteHost() → 顯示 QR Code（網址帶 ?pair=代碼）→ signals 跟其他感測器一樣併進引擎
// 手機：startRemoteController(代碼) → 跑原本的手機蓋下感測器，每 250ms 把狀態送給電腦

import Peer from 'peerjs';
import { createPhoneSensor } from './phone.js';

const ID_PREFIX = 'focus-thief-';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 去掉容易看錯的 0/O、1/I/L
const SEND_EVERY = 250;
const STALE_SEC = 2.5;   // 這麼久沒收到手機的訊息，視為手機切到別的 App（JS 被暫停）或斷線
const OPEN_TIMEOUT = 10000;

const randomCode = () => Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');

export function createRemoteHost() {
  let peer = null, conn = null, timer = 0;
  const out = {
    signals: { phone: false, appSwitch: false },
    code: '',
    connected: false,   // 曾經連上且目前連線中
    paired: false,      // 曾經連上過（之後斷線就算分心）
    faceDown: false,
    hasOrientation: false,
    lastSeen: 0,
    url() {
      return `${location.origin}${location.pathname}?pair=${out.code}`;
    },
    // 向信令伺服器註冊代碼；代碼被別人用走就換一個
    async open() {
      for (let i = 0; i < 3; i++) {
        out.code = randomCode();
        try {
          peer = await openPeer(ID_PREFIX + out.code);
          break;
        } catch (e) {
          if (e?.type !== 'unavailable-id' || i === 2) throw e;
        }
      }
      peer.on('connection', c => {
        conn?.close();
        conn = c;
        c.on('open', () => { out.connected = true; out.paired = true; out.lastSeen = performance.now(); });
        c.on('data', onData);
        c.on('close', () => { if (conn === c) out.connected = false; });
      });
      // 配對後信令斷掉不影響已經建立的直連，重新連上信令只是為了讓手機重整後還能再連進來
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
      timer = setInterval(update, 200);
    },
    stop() {
      clearInterval(timer);
      try { conn?.open && conn.send({ type: 'end' }); } catch { /* 忽略 */ }
      // 留一點時間讓 end 訊息送出去
      const p = peer;
      setTimeout(() => p?.destroy(), 300);
      peer = conn = null;
      out.connected = false;
    },
  };

  function onData(d) {
    if (!d || d.type !== 'state') return;
    out.lastSeen = performance.now();
    out.faceDown = !!d.faceDown;
    out.hasOrientation = !!d.hasOrientation;
    out.signals.phone = !!d.phone;
    out.signals.appSwitch = !!d.appSwitch;
  }

  function update() {
    if (!out.paired) return;
    const stale = !out.connected || (performance.now() - out.lastSeen) / 1000 > STALE_SEC;
    if (stale) out.signals.appSwitch = true;
  }

  return out;
}

export function startRemoteController(code, { onStatus = () => {}, onEnd = () => {} } = {}) {
  const ph = createPhoneSensor();
  let peer = null, conn = null, timer = 0, ended = false;
  const hostId = ID_PREFIX + code.toUpperCase();

  const send = () => {
    if (!conn?.open) return;
    try {
      conn.send({ type: 'state', phone: ph.signals.phone, appSwitch: ph.signals.appSwitch, faceDown: ph.faceDown, hasOrientation: ph.hasOrientation });
    } catch { /* 下一輪再送 */ }
  };

  function connect() {
    if (ended || !peer || peer.destroyed || conn?.open) return;
    onStatus('connecting');
    const c = conn = peer.connect(hostId, { reliable: true });
    conn.on('open', () => onStatus('connected'));
    conn.on('data', d => {
      if (d?.type !== 'end') return;
      ended = true;
      onEnd();
      stop();
    });
    conn.on('close', () => { if (!ended && conn === c) { onStatus('lost'); setTimeout(connect, 1500); } });
  }

  function onVis() {
    if (document.visibilityState === 'hidden') {
      // 切走前最後送一次，電腦那邊之後收不到心跳也會判定分心
      ph.signals.appSwitch = true;
      send();
    } else if (!ended && !conn?.open) {
      connect();
    }
  }

  function stop() {
    clearInterval(timer);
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
      onStatus('signaling');
      peer = await openPeer();
      // 找不到電腦（還沒開配對畫面或代碼過期）：每 3 秒再試
      peer.on('error', e => {
        if (e?.type !== 'peer-unavailable' || ended) return;
        onStatus('no-host');
        setTimeout(() => { if (!conn?.open) connect(); }, 3000);
      });
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
      document.addEventListener('visibilitychange', onVis);
      timer = setInterval(send, SEND_EVERY);
      connect();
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
