// 金庫戰利品：每次成功打開金庫抽一件寶物，收進檔案室的「收藏櫃」。
// 分普通／稀有／傳說；專心越久、整場零被抓，越容易開出稀有和傳說。
// 只存在這台裝置的 localStorage。除了 loadLoot／saveLoot，其餘都是純函式，方便測試。

const KEY = 'focus-thief:loot';

export const RARITY = {
  common: { name: '普通', color: '#B9B3A4' },
  rare: { name: '稀有', color: '#6FB4FF' },
  legendary: { name: '傳說', color: '#F1C46B' },
};

// kind：render.js 畫文物的形狀（vase gem crown mask egg gold jade chip）；filter：預覽圖的 CSS 濾鏡，讓同形狀的寶物看得出差別
export const LOOT = [
  { id: 'night-vase', rarity: 'common', kind: 'vase', filter: '', name: '青花小瓶', desc: '看起來很貴，其實是夜市買的。' },
  { id: 'coin-pouch', rarity: 'common', kind: 'gold', filter: 'hue-rotate(-20deg)', name: '一袋銅板', desc: '剛好夠買一份鹽酥雞。' },
  { id: 'wood-mask', rarity: 'common', kind: 'mask', filter: '', name: '木雕面具', desc: '怎麼看都像在對你笑。' },
  { id: 'glass-bead', rarity: 'common', kind: 'gem', filter: '', name: '綠色玻璃珠', desc: '警衛說是寶石，你心裡有數。' },
  { id: 'pink-egg', rarity: 'common', kind: 'egg', filter: '', name: '粉紅彩蛋', desc: '搖一搖，裡面好像有東西。' },
  { id: 'old-chip', rarity: 'common', kind: 'chip', filter: '', name: '舊晶片', desc: '上面寫著「請勿拆」。' },
  { id: 'jade-charm', rarity: 'common', kind: 'jade', filter: '', name: '小玉珮', desc: '阿嬤說戴著會考試順利。' },
  { id: 'silver-crown', rarity: 'rare', kind: 'crown', filter: 'grayscale(1) brightness(1.35)', name: '銀月小皇冠', desc: '只有在月光下才會發亮。' },
  { id: 'sapphire', rarity: 'rare', kind: 'gem', filter: 'hue-rotate(70deg)', name: '深海藍寶石', desc: '據說從沉船裡撈上來的。' },
  { id: 'celadon', rarity: 'rare', kind: 'vase', filter: 'hue-rotate(-50deg)', name: '雨過天青瓷', desc: '顏色像下過雨的天空。' },
  { id: 'gold-bars', rarity: 'rare', kind: 'gold', filter: '', name: '三根金條', desc: '重到差點搬不動。' },
  { id: 'imperial-egg', rarity: 'rare', kind: 'egg', filter: 'hue-rotate(120deg)', name: '皇家彩蛋', desc: '每一道花紋都是手工雕的。' },
  { id: 'quantum-chip', rarity: 'rare', kind: 'chip', filter: 'hue-rotate(150deg)', name: '量子晶片', desc: '同時是開著也是關著的。' },
  { id: 'king-crown', rarity: 'legendary', kind: 'crown', filter: '', name: '國王的皇冠', desc: '戴上它，連警衛都會鞠躬。' },
  { id: 'imperial-seal', rarity: 'legendary', kind: 'jade', filter: '', name: '傳國玉璽', desc: '傳說中專注之人才拿得起。' },
  { id: 'starry-heart', rarity: 'legendary', kind: 'gem', filter: 'hue-rotate(-130deg)', name: '星空之心', desc: '裡面有一整片銀河。' },
];

// 機率：基本 2% 傳說、20% 稀有；每專注 1 分鐘傳說 +0.2%、稀有 +0.6%，零被抓再各加 3%、5%；上限 15%、45%。
// 例：1 分鐘 Demo 約 2% / 21%；25 分鐘零被抓 10% / 40%
export function lootOdds({ focusSec = 0, caught = 0 } = {}) {
  const min = Math.max(0, focusSec) / 60;
  const perfect = caught === 0;
  const legendary = Math.min(0.15, 0.02 + min * 0.002 + (perfect ? 0.03 : 0));
  const rare = Math.min(0.45, 0.2 + min * 0.006 + (perfect ? 0.05 : 0));
  return { legendary, rare, common: 1 - legendary - rare };
}

export function rollLoot(stats, random = Math.random) {
  const o = lootOdds(stats);
  const r = random();
  const rarity = r < o.legendary ? 'legendary' : r < o.legendary + o.rare ? 'rare' : 'common';
  const pool = LOOT.filter(l => l.rarity === rarity);
  return pool[Math.floor(random() * pool.length) % pool.length];
}

// 收藏：{ [id]: { count, first } }。回傳新的收藏與是不是第一次拿到
export function addLoot(col, id, now = new Date()) {
  const had = col[id];
  const next = { ...col, [id]: { count: (had?.count || 0) + 1, first: had?.first || now.toISOString() } };
  return { col: next, isNew: !had };
}

export const lootById = id => LOOT.find(l => l.id === id);

export function loadLoot() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    const col = {};
    for (const [id, v] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
      if (lootById(id) && v && Number(v.count) > 0) col[id] = { count: Math.floor(Number(v.count)), first: String(v.first || '') };
    }
    return col;
  } catch {
    return {};
  }
}

export function saveLoot(col) {
  try { localStorage.setItem(KEY, JSON.stringify(col)); } catch { /* 無痕模式等情況存不了就算了 */ }
}
