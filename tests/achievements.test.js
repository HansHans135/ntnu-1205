import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACHIEVEMENTS, evaluate } from '../src/services/achievements.js';
import { createEngine, MAX_GUARDS } from '../src/game/engine.js';

const ids = list => list.map(a => a.id).sort();
const base = { success: true, mode: 'demo', goalSec: 60, caught: 0, guardsAdded: 0, maxGuards: 1, commits: 0 };

test('成就 id 不重複，每個都有名稱與說明', () => {
  assert.equal(new Set(ACHIEVEMENTS.map(a => a.id)).size, ACHIEVEMENTS.length);
  for (const a of ACHIEVEMENTS) assert.ok(a.name && a.desc && typeof a.test === 'function');
});

test('空的 ctx 不會解鎖任何成就（也不會丟錯）', () => {
  assert.deepEqual(evaluate({}), []);
  assert.deepEqual(evaluate({ posters: 0 }), []);
});

test('第一次乾淨地成功：初次得手、全身而退、來無影去無蹤', () => {
  const got = ids(evaluate({ s: base, stats: { streak: 1, heists: 1, coins: 10 }, posters: 0, hour: 14 }));
  assert.deepEqual(got, ['clean', 'first-heist', 'ghost']);
});

test('失敗的場次只會拿到不需要成功的成就', () => {
  const got = ids(evaluate({ s: { ...base, success: false, commits: 2 }, stats: { streak: 3 }, hour: 2 }));
  assert.deepEqual(got, ['coder', 'streak-3']);
});

test('已解鎖的不會重複出現', () => {
  const got = ids(evaluate({ s: base, hour: 14 }, { 'first-heist': '2026-12-05T00:00:00Z', clean: 'x' }));
  assert.deepEqual(got, ['ghost']);
});

test('時段、長度、警衛、密碼鎖、圖庫', () => {
  const s = { ...base, goalSec: 3000, caught: 3, guardsAdded: 6, maxGuards: MAX_GUARDS, vaultPerfect: true };
  const got = ids(evaluate({ s, hour: 6, posters: 10 }));
  assert.deepEqual(got, ['comeback', 'early-bird', 'first-heist', 'full-house', 'marathon', 'poster-1', 'poster-10', 'safecracker', 'tomato']);
});

test('engine 記錄最多同時幾位警衛，金庫獎勵只加在成功的場次', () => {
  const e = createEngine({ goalSec: 10 });
  for (let i = 0; i < 3; i++) {
    for (let t = 0; t < 0.3; t += 0.1) e.tick(0.1, { noise: true });
    for (let t = 0; t < 3.2; t += 0.1) e.tick(0.1);
  }
  assert.equal(e.state.maxGuards, 4);
  e.addCommits(5); // 可能打暈警衛，maxGuards 不會變
  assert.equal(e.state.maxGuards, 4);
  for (let t = 0; t < 20 && !e.state.finished; t += 0.1) e.tick(0.1);
  assert.ok(e.state.success);
  const coins = e.state.coins;
  e.addVaultBonus(50, true);
  assert.equal(e.state.coins, coins + 50);
  assert.equal(e.state.vaultPerfect, true);

  const f = createEngine({ goalSec: 10 });
  f.abort();
  f.addVaultBonus(50);
  assert.equal(f.state.vaultBonus, 0);
});

test('商店道具的成就：咖哩之王、半糖少冰、紙箱忍者、金蟬脫殼、全副武裝', () => {
  const s = { curryUsed: 1, bobaUsed: 1, boxSec: 12, decoysUsed: 1 };
  assert.deepEqual(ids(evaluate({ s, carried: ['a', 'b', 'c', 'd', 'e'] })), ['item-boba', 'item-box', 'item-curry', 'item-decoy', 'loadout-5']);
  assert.deepEqual(ids(evaluate({ s: { boxSec: 9.9 }, carried: ['a', 'b', 'c', 'd'] })), []);
});

test('真的引擎跑一場：EX咖哩棒發動就拿到咖哩之王', () => {
  const e = createEngine({ goalSec: 600, perks: { curry: 1 } });
  for (let i = 0; i < 2; i++) {
    for (let t = 0; t < 0.1; t += 0.1) e.tick(0.1, { phone: true });
    for (let t = 0; t < 4; t += 0.1) e.tick(0.1);
  }
  e.tick(0.1, { phone: true });
  assert.equal(e.state.curryUsed, 1);
  assert.ok(ids(evaluate({ s: e.state })).includes('item-curry'));
});

test('散財童子：只看商店存檔，在黑市買東西的當下也能解鎖', () => {
  assert.deepEqual(ids(evaluate({ shop: { spent: 1000 } })), ['spender']);
  assert.deepEqual(ids(evaluate({ shop: { spent: 999 } })), []);
});

test('現行犯：比 67 被押走，失敗的場次也算', () => {
  assert.deepEqual(ids(evaluate({ s: { ...base, success: false, busted: true } })), ['busted']);
});

test('千鈞一髮：懷疑度衝到 95 以上還沒被抓', () => {
  assert.ok(ids(evaluate({ s: { ...base, maxSuspicion: 96 } })).includes('close-call'));
  assert.ok(!ids(evaluate({ s: { ...base, maxSuspicion: 96, caught: 1 } })).includes('close-call'));
  assert.ok(!ids(evaluate({ s: { ...base, maxSuspicion: 94 } })).includes('close-call'));
});

test('斷捨離：鏡頭或手機模式、25 分鐘以上、一秒都沒碰手機', () => {
  const s = { ...base, mode: 'camera', goalSec: 1500, distractSec: { phone: 0, appSwitch: 3, away: 0, noise: 0 } };
  assert.ok(ids(evaluate({ s })).includes('no-phone'));
  assert.ok(!ids(evaluate({ s: { ...s, distractSec: { ...s.distractSec, phone: 0.5 } } })).includes('no-phone'));
  assert.ok(!ids(evaluate({ s: { ...s, mode: 'demo' } })).includes('no-phone'));
  assert.ok(!ids(evaluate({ s: { ...s, goalSec: 1200 } })).includes('no-phone'));
});

test('物我兩忘、爆肝工程師', () => {
  assert.deepEqual(ids(evaluate({ s: { flowSec: 1200 } })), ['flow-20']);
  assert.deepEqual(ids(evaluate({ s: { flowSec: 1199 } })), []);
  assert.deepEqual(ids(evaluate({ s: { commits: 5 } })), ['coder', 'commit-5']);
});

test('週末戰士：週六、週日成功才算', () => {
  for (const day of [0, 6]) assert.ok(ids(evaluate({ s: base, day })).includes('weekend'), `day ${day}`);
  assert.ok(!ids(evaluate({ s: base, day: 3 })).includes('weekend'));
  assert.ok(!ids(evaluate({ s: { ...base, success: false }, day: 6 })).includes('weekend'));
});

test('累積型的進階成就：風雨無阻、江洋大盜、大富翁、百鍊成鋼', () => {
  const got = ids(evaluate({ stats: { streak: 30, heists: 50, coins: 5000, totalFocusSec: 360000 } }));
  assert.deepEqual(got, ['coins-1000', 'coins-5000', 'heists-10', 'heists-50', 'hours-10', 'hours-100', 'streak-3', 'streak-30', 'streak-7']);
  const almost = ids(evaluate({ stats: { streak: 29, heists: 49, coins: 4999, totalFocusSec: 359999 } }));
  assert.deepEqual(almost, ['coins-1000', 'heists-10', 'hours-10', 'streak-3', 'streak-7']);
});
