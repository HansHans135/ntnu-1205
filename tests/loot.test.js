import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOT, RARITY, lootOdds, rollLoot, addLoot, lootById } from '../src/services/loot.js';

const KINDS = ['vase', 'gem', 'crown', 'mask', 'egg', 'gold', 'jade', 'chip', 'scroll', 'watch', 'cabbage', 'meat', 'trophy'];

test('戰利品目錄：id 不重複、稀有度與形狀都認得、三種稀有度都有', () => {
  assert.equal(new Set(LOOT.map(l => l.id)).size, LOOT.length);
  for (const l of LOOT) {
    assert.ok(RARITY[l.rarity], l.id);
    assert.ok(KINDS.includes(l.kind), l.id);
    assert.equal(typeof l.filter, 'string', l.id);
    assert.ok(l.name && l.desc, l.id);
  }
  for (const r of Object.keys(RARITY)) assert.ok(LOOT.some(l => l.rarity === r), r);
  assert.equal(lootById('king-crown').rarity, 'legendary');
});

test('機率：專心越久、零被抓，越容易出稀有和傳說，而且有上限', () => {
  const demo = lootOdds({ focusSec: 60, caught: 2 });
  const full = lootOdds({ focusSec: 25 * 60, caught: 1 });
  const perfect = lootOdds({ focusSec: 25 * 60, caught: 0 });
  assert.ok(Math.abs(demo.legendary - 0.022) < 1e-9);
  assert.ok(full.legendary > demo.legendary && full.rare > demo.rare);
  assert.ok(perfect.legendary > full.legendary && perfect.rare > full.rare);
  const huge = lootOdds({ focusSec: 10 * 3600, caught: 0 });
  assert.equal(huge.legendary, 0.15);
  assert.equal(huge.rare, 0.45);
  for (const o of [demo, full, perfect, huge]) assert.ok(Math.abs(o.legendary + o.rare + o.common - 1) < 1e-9);
});

test('抽獎：依擲出的數字落在對應的稀有度', () => {
  const stats = { focusSec: 60, caught: 1 };
  assert.equal(rollLoot(stats, () => 0).rarity, 'legendary');
  let n = 0;
  const seq = v => () => (n++ === 0 ? v : 0);
  assert.equal(rollLoot(stats, seq(0.1)).rarity, 'rare');
  n = 0;
  assert.equal(rollLoot(stats, seq(0.9)).rarity, 'common');
  // 大量抽：三種都抽得到
  const seen = new Set();
  for (let i = 0; i < 2000; i++) seen.add(rollLoot({ focusSec: 1500, caught: 0 }).rarity);
  assert.deepEqual([...seen].sort(), ['common', 'legendary', 'rare']);
});

test('收藏：第一次拿到算新收藏，之後累加數量、保留第一次的時間', () => {
  const t1 = new Date('2026-12-05T10:00:00Z');
  const t2 = new Date('2026-12-06T10:00:00Z');
  let r = addLoot({}, 'gold-bars', t1);
  assert.equal(r.isNew, true);
  r = addLoot(r.col, 'gold-bars', t2);
  assert.equal(r.isNew, false);
  assert.deepEqual(r.col['gold-bars'], { count: 2, first: t1.toISOString() });
});

test('新寶物：每種新形狀都有普通版和更稀有的版本，三種稀有度的數量', () => {
  for (const kind of ['scroll', 'watch', 'cabbage', 'meat', 'trophy']) {
    const list = LOOT.filter(l => l.kind === kind);
    assert.ok(list.some(l => l.rarity === 'common'), `${kind} 有普通版`);
    assert.ok(list.some(l => l.rarity !== 'common'), `${kind} 有稀有或傳說版`);
  }
  const count = r => LOOT.filter(l => l.rarity === r).length;
  assert.deepEqual([count('common'), count('rare'), count('legendary')], [14, 10, 6]);
  for (const id of ['jadeite-cabbage', 'meat-shaped-stone', 'hackathon-cup']) assert.equal(lootById(id).rarity, 'legendary', id);
});
