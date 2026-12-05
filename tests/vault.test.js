import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVaultLock, angleGap, TUMBLERS, TIME_LIMIT, HIT_BONUS, PERFECT_BONUS, MISS_WIDEN } from '../src/game/vault.js';

// 一直轉到指針進入金色區域
const spinToZone = lock => {
  for (let i = 0; i < 5000 && !lock.inZone(); i++) lock.update(0.002);
  assert.ok(lock.inZone(), '轉得到金色區域');
};

test('angleGap 取最短距離', () => {
  assert.equal(angleGap(10, 350), 20);
  assert.equal(angleGap(0, 180), 180);
  assert.equal(angleGap(-30, 30), 60);
});

test('目標一開始不在指針上，要等一下', () => {
  for (let i = 0; i < 20; i++) {
    const lock = createVaultLock({ random: () => i / 20 });
    assert.equal(lock.inZone(), false);
  }
});

test('三道都一次對準：完美開鎖、拿滿獎勵，方向每道反轉', () => {
  const lock = createVaultLock();
  const dirs = [];
  for (let i = 0; i < TUMBLERS.length; i++) {
    dirs.push(lock.state.dir);
    spinToZone(lock);
    assert.equal(lock.press(), i === TUMBLERS.length - 1 ? 'open' : 'hit');
  }
  assert.deepEqual(dirs, [1, -1, 1]);
  assert.ok(lock.opened && lock.perfect);
  assert.equal(lock.bonus, TUMBLERS.length * HIT_BONUS + PERFECT_BONUS);
  assert.equal(lock.press(), 'done');
});

test('沒對準：失手、區域變寬，那一道不算一次解開', () => {
  const lock = createVaultLock({ random: () => 0.5 });
  const w = lock.state.width;
  assert.equal(lock.press(), 'miss');
  assert.equal(lock.state.width, w + MISS_WIDEN);
  spinToZone(lock);
  lock.press();
  for (let i = 1; i < TUMBLERS.length; i++) { spinToZone(lock); lock.press(); }
  assert.ok(lock.opened);
  assert.equal(lock.perfect, false);
  assert.equal(lock.bonus, (TUMBLERS.length - 1) * HIT_BONUS);
});

test('時間到就結束，只拿已經解開的獎勵', () => {
  const lock = createVaultLock();
  spinToZone(lock);
  lock.press();
  for (let t = 0; t < TIME_LIMIT + 1; t += 0.05) lock.update(0.05);
  assert.ok(lock.state.done && lock.state.timedOut);
  assert.equal(lock.opened, false);
  assert.equal(lock.bonus, HIT_BONUS);
  assert.equal(lock.press(), 'done');
});
