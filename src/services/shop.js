// 金幣商店：小偷外觀與地圖（買了永久擁有、可隨時切換），以及消耗型道具（存在背包，下一場開始時每種自動帶一個）。
// 只存在這台裝置的 localStorage。可用金幣 = 戰績的累積金幣 − 已花費；首頁的「累積金幣」與成就判斷不會因為購物變少。
// 除了 loadShop／saveShop，其餘都是純函式，方便測試。

import { MAPS } from '../game/maps.js';

export { MAPS };
const KEY = 'focus-thief:shop';

// 外觀：look 交給 render.js 畫在小偷身上（hat：帽子種類、scarf：圍巾、tail：尾巴、accent：圍巾／皇冠的顏色、rim：輪廓光顏色）
export const SKINS = [
  { id: 'classic', name: '夜行者', desc: '經典毛帽，低調的開始。', price: 0, look: {} },
  { id: 'scarf', name: '紅圍巾', desc: '在風中飄動的紅圍巾，潛入也要有型。', price: 60, look: { scarf: true, accent: '#c8323c' } },
  { id: 'tophat', name: '紳士怪盜', desc: '高禮帽，偷東西也要講禮貌。', price: 150, look: { hat: 'tophat' } },
  { id: 'cat', name: '貓耳怪盜', desc: '貓耳加長尾巴，腳步更輕。', price: 250, look: { hat: 'cat', tail: true } },
  { id: 'neon', name: '霓虹駭客', desc: '綠色霓虹輪廓光配螢光圍巾，賽博風格。', price: 400, look: { scarf: true, accent: '#1fd18a', rim: 'rgba(90,255,170,0.95)' } },
  { id: 'gold', name: '黃金大盜', desc: '金色輪廓光加皇冠，傳說級的排場。', price: 800, look: { hat: 'crown', accent: '#d9a441', rim: 'rgba(255,205,110,0.95)' } },
];

// 道具：perk 對應 engine 的 createEngine({ perks })
export const ITEMS = [
  { id: 'lockpick', name: '備用開鎖器', desc: '下一場開局就有 1 支開鎖器，不用等 commit。', price: 40, perk: 'lockpicks' },
  { id: 'decoy', name: '替身玩偶', desc: '下一場第一次被抓時，警衛抓到的是玩偶：進度不退、不算被抓。', price: 80, perk: 'decoys' },
];

// owned：買過的外觀與地圖 id；equipped：目前外觀；map：目前地圖
const fresh = () => ({ spent: 0, owned: ['classic', 'museum'], equipped: 'classic', map: 'museum', bag: {} });
const isOwnable = id => SKINS.some(k => k.id === id) || MAPS.some(m => m.id === id);

// 讀進來的資料可能是舊版或被手動改過，整理成合法的格式
export function normalize(raw) {
  const s = { ...fresh(), ...(raw && typeof raw === 'object' ? raw : {}) };
  s.spent = Math.max(0, Number(s.spent) || 0);
  s.owned = [...new Set(['classic', 'museum', ...(Array.isArray(s.owned) ? s.owned : [])])].filter(isOwnable);
  if (!s.owned.includes(s.equipped) || !SKINS.some(k => k.id === s.equipped)) s.equipped = 'classic';
  if (!s.owned.includes(s.map) || !MAPS.some(m => m.id === s.map)) s.map = 'museum';
  const bag = {};
  for (const it of ITEMS) bag[it.id] = Math.max(0, Math.floor(Number(s.bag?.[it.id]) || 0));
  s.bag = bag;
  return s;
}

export const balance = (coins, shop) => Math.max(0, (coins || 0) - shop.spent);

// 買東西：成功回傳 { ok: true, shop }，失敗回傳 { ok: false, reason: 'unknown' | 'owned' | 'coins', shop }
export function buy(shop, coins, id) {
  const skin = SKINS.find(k => k.id === id);
  const map = MAPS.find(m => m.id === id);
  const item = ITEMS.find(i => i.id === id);
  const product = skin || map || item;
  if (!product) return { ok: false, reason: 'unknown', shop };
  if ((skin || map) && shop.owned.includes(id)) return { ok: false, reason: 'owned', shop };
  if (balance(coins, shop) < product.price) return { ok: false, reason: 'coins', shop };
  const next = { ...shop, spent: shop.spent + product.price, owned: [...shop.owned], bag: { ...shop.bag } };
  if (skin || map) {
    next.owned.push(id);
    if (skin) next.equipped = id; // 買了直接換上
    else next.map = id;
  } else {
    next.bag[id] = (next.bag[id] || 0) + 1;
  }
  return { ok: true, shop: next };
}

export function equip(shop, id) {
  if (!shop.owned.includes(id)) return shop;
  return MAPS.some(m => m.id === id) ? { ...shop, map: id } : { ...shop, equipped: id };
}

// 開始一場行動時呼叫：背包裡每種道具各拿一個出來
export function takeLoadout(shop) {
  const bag = { ...shop.bag };
  const perks = {};
  const used = [];
  for (const it of ITEMS) {
    if (bag[it.id] > 0) {
      bag[it.id] -= 1;
      perks[it.perk] = (perks[it.perk] || 0) + 1;
      used.push(it.name);
    }
  }
  return { shop: { ...shop, bag }, perks, used };
}

export const skinLook = id => (SKINS.find(k => k.id === id) || SKINS[0]).look;

export function loadShop() {
  try {
    return normalize(JSON.parse(localStorage.getItem(KEY) || 'null'));
  } catch {
    return fresh();
  }
}

export function saveShop(shop) {
  try { localStorage.setItem(KEY, JSON.stringify(shop)); } catch { /* 無痕模式等情況存不了就算了 */ }
}
