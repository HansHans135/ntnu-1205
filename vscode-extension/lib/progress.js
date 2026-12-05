// VS Code 版的黑市、成就、寶物庫：資料和規則都直接用網頁版的（out/shop.cjs、out/achievements.cjs、out/loot.cjs），
// 這裡只處理 VS Code 版跟網頁版不一樣的地方：
//   - 成就：拿掉 VS Code 不可能達成的（鏡頭、手機、67 手勢、金庫密碼鎖、通緝令），加上幾個 VS Code 才有的
//   - 道具：拿掉 VS Code 用不到的（夜市耳塞只擋麥克風噪音，VS Code 版沒有麥克風）
//   - 給 webview 的目錄（catalog）：只放畫面要的欄位，不送函式
// 全部是純函式，方便在 Node 裡測試。
const { SKINS, ITEMS, MAPS } = require('../out/shop.cjs');
const { ACHIEVEMENTS } = require('../out/achievements.cjs');
const { LOOT, RARITY } = require('../out/loot.cjs');

const SKIP_ACHIEVEMENTS = ['no-phone', 'facedown', 'busted', 'safecracker', 'poster-1', 'poster-10'];
const SKIP_ITEMS = ['earplugs'];

const won = c => c.s?.success === true;
const ownsAll = (c, list) => !!c.shop && list.every(x => c.shop.owned.includes(x.id));

// ctx 跟網頁版一樣，另外多 lootCount（寶物庫收集幾種）
const VSCODE_ONLY = [
  { id: 'vs-glued', name: '黏在編輯器上', desc: '完成 25 分鐘以上的行動，一次都沒離開 VS Code、也沒發呆', test: c => won(c) && c.s.mode === 'vscode' && c.s.goalSec >= 1500 && !c.s.distractSec?.appSwitch && !c.s.distractSec?.away },
  { id: 'vs-commit-20', name: '提交狂魔', desc: '行動中累積推了 20 個 commit', test: c => c.stats?.commitsTotal >= 20 },
  { id: 'vs-vault-half', name: '半座博物館', desc: `寶物庫收集 ${Math.ceil(LOOT.length / 2)} 種寶物`, test: c => c.lootCount >= Math.ceil(LOOT.length / 2) },
  { id: 'vs-vault-full', name: '博物館館長', desc: `寶物庫 ${LOOT.length} 種寶物全部到手`, test: c => c.lootCount >= LOOT.length },
  { id: 'vs-wardrobe', name: '衣櫃爆滿', desc: '買齊黑市所有小偷外觀', test: c => ownsAll(c, SKINS) },
  { id: 'vs-world', name: '環遊世界', desc: '解鎖所有地圖', test: c => ownsAll(c, MAPS) },
];

const VS_ACHIEVEMENTS = [...ACHIEVEMENTS.filter(a => !SKIP_ACHIEVEMENTS.includes(a.id)), ...VSCODE_ONLY];
const VS_ITEMS = ITEMS.filter(i => !SKIP_ITEMS.includes(i.id));

// 回傳這次新達成的成就（還沒存檔）
function evaluate(ctx, unlocked = {}) {
  return VS_ACHIEVEMENTS.filter(a => !unlocked[a.id] && a.test(ctx));
}

// 檢查並回傳 { unlocked: 新的解鎖紀錄, fresh: 這次新解鎖的 [{ id, name, desc }] }
function unlock(ctx, unlocked = {}, now = new Date()) {
  const fresh = evaluate(ctx, unlocked);
  if (!fresh.length) return { unlocked, fresh: [] };
  const next = { ...unlocked };
  for (const a of fresh) next[a.id] = now.toISOString();
  return { unlocked: next, fresh: fresh.map(({ id, name, desc }) => ({ id, name, desc })) };
}

// 給 webview 畫黑市、成就、寶物庫用的固定資料
function catalog() {
  return {
    skins: SKINS.map(({ id, name, desc, price, look }) => ({ id, name, desc, price, look })),
    maps: MAPS.map(({ id, name, desc, price }) => ({ id, name, desc, price })),
    items: VS_ITEMS.map(({ id, name, desc, price }) => ({ id, name, desc, price })),
    achievements: VS_ACHIEVEMENTS.map(({ id, name, desc }) => ({ id, name, desc })),
    loot: LOOT.map(({ id, name, desc, kind, rarity, filter }) => ({ id, name, desc, kind, rarity, filter })),
    rarity: RARITY,
  };
}

module.exports = { VS_ACHIEVEMENTS, VS_ITEMS, SKIP_ACHIEVEMENTS, SKIP_ITEMS, evaluate, unlock, catalog };
