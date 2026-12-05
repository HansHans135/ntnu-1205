// 現實戰利品：專注結束後拍下（或上傳）桌上的一樣東西，AI 取名、畫成收藏品或摳圖，收進收藏櫃。
// 同一類東西不再生圖，直接 ×1：先在本機比照片指紋（同一張／幾乎一樣的照片，不用連網），再請伺服器的視覺模型比對已有收藏。
// 圖片存在 IndexedDB 的 relics（跟通緝令圖庫同一個資料庫），只留在這台裝置。
// 檔案前半是純函式（方便測試），後半才用到 DOM／fetch。

import { lootOdds } from './loot.js';
import { run } from './gallery.js';

const STORE = 'relics';
export const RELIC_MIN_FOCUS = 60; // 沒打開金庫的話，至少要專心這麼多秒才能帶走
export const SAME_PHOTO = 10; // 照片指紋平均每個色值相差多少以內（0～255）算同一張照片
const PHOTO = 512;           // 送到伺服器的照片邊長（JPEG）
const ICON = 320;            // 存進收藏櫃的圖邊長（PNG，去背）

const OFFLINE_NAMES = ['可疑的桌上之物', '來路不明的寶貝', '書桌深處的遺物', '沒人認領的珍品', '神秘的私人物品'];
const OFFLINE_DESC = ['鑑定師今天請假，只好先收著。', '看起來很普通，但小偷堅持要帶走。', '等網路回來再請專家鑑定。'];

// 照片指紋：8×8 彩色縮圖的 RGB，每個值兩個十六進位字元（共 384 字）。
// 不用感知雜湊是因為書桌照片背景大多是單色，雜湊幾乎全是 0，不同東西也會撞在一起
export function printDistance(a, b) {
  if (!a || !b || a.length !== b.length || a.length % 2) return 255;
  let sum = 0;
  for (let i = 0; i < a.length; i += 2) sum += Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16));
  return sum / (a.length / 2);
}

// 收藏裡和這張照片最像、而且夠像的那一件
export function findSamePhoto(list, hash, max = SAME_PHOTO) {
  let best = null, bestD = max + 1;
  for (const r of list) {
    for (const h of r.hashes || []) {
      const d = printDistance(h, hash);
      if (d < bestD) { best = r; bestD = d; }
    }
  }
  return best;
}

// 給伺服器比對用的精簡清單
export const knownList = list => list.map(r => ({ id: r.id, name: r.name, key: r.key }));

// 新收藏的稀有度沿用戰利品的機率：專心越久、零被抓越容易稀有
export function relicRarity(stats, random = Math.random) {
  const o = lootOdds(stats);
  const r = random();
  return r < o.legendary ? 'legendary' : r < o.legendary + o.rare ? 'rare' : 'common';
}

// photo：原始照片（512px JPEG），重新鑑定時要用
export function newRelic({ key, name, desc, image, photo, hash, rarity, source, style }, now = new Date()) {
  const at = now.toISOString();
  return { id: `r${now.getTime()}`, key: key || 'mystery', name, desc, image, photo, hashes: hash ? [hash] : [], rarity, source, style, count: 1, first: at, last: at };
}

// 重新鑑定後認出是另一件收藏：次數和照片指紋併過去
export function mergeRelic(into, from, now = new Date()) {
  const hashes = [...new Set([...(into.hashes || []), ...(from.hashes || [])])].slice(-8);
  return { ...into, count: (into.count || 1) + (from.count || 1), last: now.toISOString(), hashes };
}

// 同一類東西再拿到一次：×1，順便記住這張照片的雜湊，之後同一張就不用再問 AI
export function bumpRelic(r, hash, now = new Date()) {
  const hashes = hash && !r.hashes?.includes(hash) ? [...(r.hashes || []), hash].slice(-8) : r.hashes || [];
  return { ...r, count: (r.count || 1) + 1, last: now.toISOString(), hashes };
}

export function offlineInfo(random = Math.random) {
  return {
    key: 'mystery',
    name: OFFLINE_NAMES[Math.floor(random() * OFFLINE_NAMES.length)],
    desc: OFFLINE_DESC[Math.floor(random() * OFFLINE_DESC.length)],
  };
}

// ── 以下需要瀏覽器 ──

export async function listRelics() {
  try {
    const all = await run('readonly', st => st.getAll(), STORE);
    return (all || []).sort((a, b) => b.last.localeCompare(a.last));
  } catch {
    return [];
  }
}

export async function saveRelic(r) {
  try { await run('readwrite', st => st.put(r), STORE); return true; } catch { return false; }
}

export async function deleteRelic(id) {
  try { await run('readwrite', st => st.delete(id), STORE); } catch { /* 忽略 */ }
}

const loadImage = src => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});

// 照片（File、data URL 或 video 畫面）→ 置中裁成正方形的 512px JPEG ＋ 感知雜湊
export async function prepPhoto(src) {
  let img = src;
  if (src instanceof Blob) {
    const url = URL.createObjectURL(src);
    try { img = await loadImage(url); } finally { URL.revokeObjectURL(url); }
  } else if (typeof src === 'string') img = await loadImage(src);
  const w = img.videoWidth || img.naturalWidth || img.width;
  const h = img.videoHeight || img.naturalHeight || img.height;
  const side = Math.min(w, h);
  const c = document.createElement('canvas');
  c.width = c.height = PHOTO;
  c.getContext('2d').drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, PHOTO, PHOTO);
  return { image: c.toDataURL('image/jpeg', 0.85), hash: photoPrint(c) };
}

function photoPrint(src) {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, 8, 8);
  const d = g.getImageData(0, 0, 8, 8).data;
  let out = '';
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) out += d[i + k].toString(16).padStart(2, '0');
  return out;
}

// AI 圖是白底：從四邊往內把連著的白色變透明，邊緣半透明，再裁掉空白、縮成 320px PNG
export async function cutoutWhite(src) {
  const img = await loadImage(src);
  const W = Math.min(img.width, 768), H = Math.round(img.height * W / img.width);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, W, H);
  const data = g.getImageData(0, 0, W, H);
  const p = data.data;
  const white = i => Math.min(p[i], p[i + 1], p[i + 2]);
  const seen = new Uint8Array(W * H);
  const stack = [];
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
  while (stack.length) {
    const k = stack.pop();
    if (seen[k]) continue;
    seen[k] = 1;
    const v = white(k * 4);
    if (v < 200) continue;
    // 越白越透明：240 以上全透明，200～240 漸變（抗鋸齒邊緣）
    p[k * 4 + 3] = v >= 240 ? 0 : Math.round(255 * (240 - v) / 40);
    const x = k % W;
    if (x > 0) stack.push(k - 1);
    if (x < W - 1) stack.push(k + 1);
    if (k >= W) stack.push(k - W);
    if (k < W * (H - 1)) stack.push(k + W);
  }
  g.putImageData(data, 0, 0);
  // 不透明的範圍
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (p[(y * W + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) { x0 = 0; y0 = 0; x1 = W - 1; y1 = H - 1; }
  const side = Math.max(x1 - x0, y1 - y0) * 1.12;
  const out = document.createElement('canvas');
  out.width = out.height = ICON;
  out.getContext('2d').drawImage(c, (x0 + x1) / 2 - side / 2, (y0 + y1) / 2 - side / 2, side, side, 0, 0, ICON, ICON);
  return out.toDataURL('image/png');
}

// 沒有 AI 時：照片本身裁成圓形當收藏圖
export async function photoBadge(src) {
  const img = await loadImage(src);
  const c = document.createElement('canvas');
  c.width = c.height = ICON;
  const g = c.getContext('2d');
  g.beginPath();
  g.arc(ICON / 2, ICON / 2, ICON * 0.44, 0, Math.PI * 2);
  g.clip();
  g.drawImage(img, ICON * 0.06, ICON * 0.06, ICON * 0.88, ICON * 0.88);
  return c.toDataURL('image/png');
}

// 回傳 { match, key, name, desc, image? }；沒有 key 或網路失敗回 null（呼叫的人改用離線版）
export async function fetchRelic({ image, style, known }, timeoutMs = 100000) {
  try {
    const r = await fetch('/api/real-loot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image, style, known }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await r.json().catch(() => ({}));
    if (data.match || data.name) return data;
    return null;
  } catch {
    return null;
  }
}

// 整個流程：比對 → 取名生圖 → 存檔。回傳 { relic, isNew, via }
// via：photo（本機認出同一張）、ai（AI 認出同類）、new（新收藏）、offline（沒有 AI）
export async function claimRelic({ photo, style, stats, onStage = () => {} }) {
  const list = await listRelics();
  const same = findSamePhoto(list, photo.hash);
  if (same) {
    const relic = bumpRelic(same, photo.hash);
    await saveRelic(relic);
    return { relic, isNew: false, via: 'photo' };
  }
  onStage('identify');
  const info = await fetchRelic({ image: photo.image, style, known: knownList(list) });
  const hit = info?.match && list.find(r => r.id === info.match);
  if (hit) {
    const relic = bumpRelic(hit, photo.hash);
    await saveRelic(relic);
    return { relic, isNew: false, via: 'ai' };
  }
  onStage('draw');
  let image = null;
  if (info?.image) image = await cutoutWhite(info.image).catch(() => null);
  const relic = newRelic({
    ...(info?.name ? info : offlineInfo()),
    image: image || await photoBadge(photo.image),
    photo: photo.image,
    hash: photo.hash,
    rarity: relicRarity(stats),
    source: image ? 'ai' : 'photo',
    style,
  });
  await saveRelic(relic);
  return { relic, isNew: true, via: info ? 'new' : 'offline' };
}

// 舊的收藏沒存原始照片：把收藏圖鋪在深色底上轉成 JPEG 將就用
async function relicPhoto(r) {
  if (r.photo) return r.photo;
  const img = await loadImage(r.image);
  const c = document.createElement('canvas');
  c.width = c.height = PHOTO;
  const g = c.getContext('2d');
  g.fillStyle = '#20232b';
  g.fillRect(0, 0, PHOTO, PHOTO);
  g.drawImage(img, 0, 0, PHOTO, PHOTO);
  return c.toDataURL('image/jpeg', 0.85);
}

// 重新鑑定一件收藏（離線鑑定的、或不滿意名字）：回傳 { relic, merged, ok }
// AI 認出是另一件收藏就併過去（這件刪掉）；不然換名字和說明，有新圖就換圖。次數和稀有度不變
export async function reidentifyRelic(r, onStage = () => {}) {
  const photo = await relicPhoto(r);
  const list = (await listRelics()).filter(x => x.id !== r.id);
  onStage('identify');
  const info = await fetchRelic({ image: photo, style: r.style, known: knownList(list) });
  if (!info) return { relic: r, merged: false, ok: false };
  const hit = info.match && list.find(x => x.id === info.match);
  if (hit) {
    const relic = mergeRelic(hit, r);
    await saveRelic(relic);
    await deleteRelic(r.id);
    return { relic, merged: true, ok: true };
  }
  let image = null;
  if (info.image) {
    onStage('draw');
    image = await cutoutWhite(info.image).catch(() => null);
  }
  const relic = { ...r, key: info.key || r.key, name: info.name || r.name, desc: info.desc || r.desc, photo, ...(image ? { image, source: 'ai' } : {}) };
  await saveRelic(relic);
  return { relic, merged: false, ok: true };
}
