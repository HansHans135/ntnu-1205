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
