import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SKINS, ITEMS, MAPS, normalize, balance, buy, equip, takeLoadout, skinLook } from '../src/services/shop.js';
import { mapTheme } from '../src/game/maps.js';
import { createEngine } from '../src/game/engine.js';

// 背包裡每種道具都有一格，沒買的是 0
const emptyBag = () => Object.fromEntries(ITEMS.map(it => [it.id, 0]));
const run = (eng, sec, signals = {}, step = 0.1) => {
  for (let t = 0; t < sec - 1e-9; t += step) eng.tick(step, signals);
};

test('商品目錄：id 不重複、預設外觀免費、價格是正整數', () => {
  const ids = [...SKINS, ...MAPS, ...ITEMS].map(p => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(SKINS[0].price, 0);
  assert.equal(MAPS[0].price, 0);
  for (const p of [...SKINS.slice(1), ...MAPS.slice(1), ...ITEMS]) assert.ok(Number.isInteger(p.price) && p.price > 0, p.id);
  const perks = ['lockpicks', 'decoys', 'curry', 'boba', 'badge', 'energy', 'jacket', 'earplugs', 'box', 'snack', 'glowstick', 'luckycat'];
  for (const it of ITEMS) assert.ok(perks.includes(it.perk), it.id);
  assert.equal(new Set(ITEMS.map(it => it.perk)).size, ITEMS.length, '每種道具對應不同的效果');
});

test('新道具買了會帶進下一場，ids 給結算畫面用', () => {
  let shop = normalize(null);
  for (const id of ['curry', 'boba', 'luckycat']) shop = buy(shop, 1000, id).shop;
  assert.equal(shop.spent, 300 + 50 + 100);
  const r = takeLoadout(shop);
  assert.deepEqual(r.perks, { boba: 1, luckycat: 1, curry: 1 });
  assert.deepEqual(r.ids, ['boba', 'luckycat', 'curry']);
  const e = createEngine({ goalSec: 600, perks: r.perks });
  assert.equal(e.state.curry, 1);
  assert.equal(e.state.boba, 1);
  assert.equal(e.state.perks.luckycat, true);
});

test('壞掉或舊版的存檔會被整理成合法格式', () => {
  const s = normalize({ spent: -5, owned: ['scarf', 'nope', 'lab'], equipped: 'lab', map: 'space', bag: { lockpick: '2', decoy: -1, junk: 9 } });
  assert.equal(s.spent, 0);
  assert.deepEqual(s.owned, ['classic', 'museum', 'scarf', 'lab']);
  assert.equal(s.equipped, 'classic'); // 地圖不能當外觀
  assert.equal(s.map, 'museum');       // 沒買的地圖不能用
  assert.deepEqual(s.bag, { ...emptyBag(), lockpick: 2, decoy: 0 });
  assert.deepEqual(normalize(null).owned, ['classic', 'museum']);
});

test('買外觀：扣可用金幣、直接換上；買過不能再買；錢不夠不能買', () => {
  let shop = normalize(null);
  const r = buy(shop, 100, 'scarf');
  assert.equal(r.ok, true);
  shop = r.shop;
  assert.equal(shop.spent, 60);
  assert.equal(shop.equipped, 'scarf');
  assert.equal(balance(100, shop), 40);
  assert.equal(buy(shop, 100, 'scarf').reason, 'owned');
  assert.equal(buy(shop, 100, 'tophat').reason, 'coins');
  assert.equal(buy(shop, 100, 'what').reason, 'unknown');
  // 換回預設外觀
  shop = equip(shop, 'classic');
  assert.equal(shop.equipped, 'classic');
  assert.equal(equip(shop, 'gold').equipped, 'classic'); // 沒買的不能換
  assert.deepEqual(skinLook('nope'), SKINS[0].look);
});

test('五張新地圖：買了直接換上，可以切回美術館，主題欄位齊全', () => {
  assert.equal(MAPS.length, 6);
  const keys = Object.keys(MAPS[0].theme).sort();
  for (const m of MAPS) {
    assert.deepEqual(Object.keys(m.theme).sort(), keys, m.id);
    assert.equal(m.theme.artifacts.length, 5, m.id);
    assert.ok(['arch', 'rect', 'round'].includes(m.theme.window), m.id);
    assert.ok(['rain', 'snow', 'none'].includes(m.theme.weather), m.id);
  }
  let shop = normalize(null);
  const r = buy(shop, 1000, 'bank');
  assert.equal(r.ok, true);
  shop = r.shop;
  assert.equal(shop.map, 'bank');
  assert.equal(shop.equipped, 'classic'); // 外觀不受影響
  shop = equip(shop, 'museum');
  assert.equal(shop.map, 'museum');
  assert.equal(equip(shop, 'space').map, 'museum'); // 沒買的不能換
  assert.equal(mapTheme('nope'), MAPS[0].theme);
});

test('買道具可以疊加，開場每種帶一個', () => {
  let shop = normalize(null);
  for (const id of ['lockpick', 'lockpick', 'decoy']) shop = buy(shop, 1000, id).shop;
  assert.deepEqual(shop.bag, { ...emptyBag(), lockpick: 2, decoy: 1 });
  let r = takeLoadout(shop);
  assert.deepEqual(r.perks, { lockpicks: 1, decoys: 1 });
  assert.deepEqual(r.used, ['備用開鎖器', '替身玩偶']);
  assert.deepEqual(r.shop.bag, { ...emptyBag(), lockpick: 1, decoy: 0 });
  r = takeLoadout(r.shop);
  assert.deepEqual(r.perks, { lockpicks: 1 });
  r = takeLoadout(r.shop);
  assert.deepEqual(r.perks, {});
  assert.deepEqual(r.used, []);
});

test('備用開鎖器：開局就能用', () => {
  const e = createEngine({ goalSec: 600, perks: { lockpicks: 1 } });
  assert.equal(e.state.lockpicks, 1);
  assert.equal(e.state.bonusLockpicks, 1);
  run(e, 1.5, { phone: true });
  assert.equal(e.useLockpick(), true);
});

test('替身玩偶：第一次被抓不退進度、不算被抓，第二次照常', () => {
  const e = createEngine({ goalSec: 300, perks: { decoys: 1 } });
  const caught = [];
  e.on((t, d) => t === 'caught' && caught.push(d));
  run(e, 100);
  run(e, 5, { phone: true });
  assert.equal(e.state.caught, 0);
  assert.equal(e.state.decoysUsed, 1);
  assert.ok(Math.abs(e.state.focusSec - 100) < 1e-6);
  assert.deepEqual(caught[0], { lost: 0, decoy: true });
  run(e, 10);
  run(e, 5, { phone: true });
  assert.equal(e.state.caught, 1);
  assert.ok(e.state.focusSec < 110);
});

test('外觀：look 只用 render.js 認得的欄位和帽子，照價格排序，買了直接換上', () => {
  const KEYS = ['hat', 'scarf', 'tail', 'cape', 'phones', 'halo', 'horns', 'accent', 'rim'];
  const HATS = [undefined, 'tophat', 'cat', 'crown', 'helmet', 'santa', 'cowboy', 'chef', 'ninja', 'detective', 'none'];
  for (const k of SKINS) {
    for (const key of Object.keys(k.look)) assert.ok(KEYS.includes(key), `${k.id}.${key}`);
    assert.ok(HATS.includes(k.look.hat), `${k.id} 的帽子 ${k.look.hat}`);
    assert.ok([undefined, true, 'devil'].includes(k.look.tail), k.id);
    assert.ok(k.name && k.desc, k.id);
  }
  assert.equal(SKINS.length, 16);
  for (let i = 1; i < SKINS.length; i++) assert.ok(SKINS[i].price >= SKINS[i - 1].price, `${SKINS[i].id} 價格要照順序`);
  const r = buy(normalize(null), 1000, 'santa');
  assert.equal(r.ok, true);
  assert.equal(r.shop.equipped, 'santa');
  assert.equal(skinLook('santa').hat, 'santa');
  assert.equal(skinLook('devil').tail, 'devil');
});
