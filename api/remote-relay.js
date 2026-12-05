// 手機遙控感測的 HTTP 中繼：手機每 250ms POST 自己的狀態，電腦每 250ms POST 一次拿回最新狀態。
// 走一般 HTTPS，跟網頁同一個網域，學校 Wi-Fi 擋 WebRTC 或手機 4G 打不通 P2P 時也連得上。
// 狀態只放在這個 Node 行程的記憶體裡（Docker / scripts/serve.mjs、Vite dev 都是單一行程）；
// Vercel 多個實例之間不共用記憶體，所以前端同時保留 PeerJS 直連當備援。
//
// POST { code, role: 'host', claim?, end? } → { ok, state, age }   age = 距離手機上次回報的毫秒數，沒收過就 null
// POST { code, role: 'phone', state }       → { ok, host, ended } host = 電腦最近有在輪詢

import { readJson, send } from './_lib/http.js';

const ROOM_TTL = 10 * 60_000;  // 兩邊都超過這麼久沒動靜就清掉
const HOST_ALIVE = 5_000;      // 電腦這麼久內有輪詢，代碼就算有人在用
const MAX_ROOMS = 2_000;

const rooms = new Map();

function sweep(now) {
  for (const [code, r] of rooms) if (now - Math.max(r.hostT, r.phoneT) > ROOM_TTL) rooms.delete(code);
}

function cleanState(s) {
  s = s && typeof s === 'object' ? s : {};
  return { phone: !!s.phone, appSwitch: !!s.appSwitch, faceDown: !!s.faceDown, hasOrientation: !!s.hasOrientation };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  let body;
  try {
    body = await readJson(req, 2_048);
  } catch {
    return send(res, 400, { error: 'bad json' });
  }
  const code = String(body.code || '').toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(code)) return send(res, 400, { error: 'bad code' });

  const now = Date.now();
  if (rooms.size > MAX_ROOMS) sweep(now);
  let r = rooms.get(code);

  if (body.role === 'host') {
    if (body.claim) {
      // 代碼被另一台電腦用走：讓電腦換一個
      if (r && now - r.hostT < HOST_ALIVE) return send(res, 409, { error: 'code in use' });
      if (rooms.size >= MAX_ROOMS) return send(res, 503, { error: 'busy' });
      r = { hostT: now, phoneT: 0, state: null, ended: false };
      rooms.set(code, r);
    }
    if (!r) return send(res, 404, { error: 'no room' });
    r.hostT = now;
    if (body.end) r.ended = true;
    return send(res, 200, { ok: true, state: r.state, age: r.phoneT ? now - r.phoneT : null });
  }

  if (body.role === 'phone') {
    if (!r) return send(res, 200, { ok: false, host: false, ended: false });
    r.phoneT = now;
    r.state = cleanState(body.state);
    return send(res, 200, { ok: true, host: now - r.hostT < HOST_ALIVE, ended: r.ended });
  }

  send(res, 400, { error: 'bad role' });
}
