import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, computeCoins, AWAY_GRACE } from '../src/game/engine.js';

const run = (eng, sec, signals = {}, step = 0.1) => {
  for (let t = 0; t < sec - 1e-9; t += step) eng.tick(step, signals);
};

test('專心時進度前進、懷疑度不低於 0', () => {
  const e = createEngine({ goalSec: 60 });
  run(e, 10);
  assert.ok(Math.abs(e.state.focusSec - 10) < 1e-6);
  assert.equal(e.state.suspicion, 0);
});

test('分心時進度暫停、懷疑度依速率上升', () => {
  const e = createEngine({ goalSec: 60 });
  run(e, 1, { phone: true });
  assert.equal(e.state.focusSec, 0);
  assert.ok(Math.abs(e.state.suspicion - 24) < 1e-6);
  run(e, 1, { noise: true });
  assert.ok(Math.abs(e.state.suspicion - 32) < 1e-6);
});

test('懷疑度 50 躲藏、低於 40 恢復潛行', () => {
  const e = createEngine({ goalSec: 600 });
  run(e, 2.2, { phone: true });
  assert.equal(e.state.phase, 'hide');
  run(e, 2.5);
  assert.equal(e.state.phase, 'sneak');
});

test('懷疑度 100 被抓：退回 10% 進度（最多 60 秒）', () => {
  const e = createEngine({ goalSec: 300 });
  run(e, 100);
  const caught = [];
  e.on((t, d) => t === 'caught' && caught.push(d));
  run(e, 5, { phone: true });
  assert.equal(e.state.caught, 1);
  assert.equal(caught.length, 1);
  assert.ok(Math.abs(e.state.focusSec - 70) < 1e-6);

  const long = createEngine({ goalSec: 3000 });
  run(long, 200, {}, 1);
  run(long, 5, { phone: true });
  assert.ok(Math.abs(long.state.focusSec - 140) < 1e-6);
});

test('被抓後警報期間進度不動', () => {
  const e = createEngine({ goalSec: 300 });
  run(e, 50);
  run(e, 4.3, { phone: true });
  assert.equal(e.state.phase, 'alarm');
  const f = e.state.focusSec;
  run(e, 1);
  assert.equal(e.state.focusSec, f);
});

test('離開座位有寬限期，超過才加懷疑度，寬限期內不算專心', () => {
  const e = createEngine({ goalSec: 600 });
  run(e, AWAY_GRACE - 0.5, { away: true });
  assert.equal(e.state.suspicion, 0);
  assert.equal(e.state.focusSec, 0);
  run(e, 2, { away: true });
  assert.ok(e.state.suspicion > 0);
});

test('commit 換開鎖器，使用後懷疑度 −40', () => {
  const e = createEngine({ goalSec: 600 });
  assert.equal(e.useLockpick(), false);
  run(e, 2.5, { phone: true });
  e.addCommits(1);
  assert.equal(e.state.lockpicks, 1);
  assert.equal(e.useLockpick(), true);
  assert.ok(Math.abs(e.state.suspicion - 20) < 1e-6);
  assert.equal(e.state.phase, 'sneak');
});

test('累積專注達標就成功並結算金幣', () => {
  const e = createEngine({ goalSec: 120 });
  e.addCommits(2);
  run(e, 130, {}, 0.5);
  assert.equal(e.state.finished, true);
  assert.equal(e.state.success, true);
  assert.equal(e.state.coins, 30 + 30);
});

test('金幣公式', () => {
  assert.equal(computeCoins({ focusSec: 600, success: false, commits: 0, caught: 0 }), 100);
  assert.equal(computeCoins({ focusSec: 600, success: true, commits: 1, caught: 2 }), 155);
  assert.equal(computeCoins({ focusSec: 0, success: false, commits: 0, caught: 3 }), 0);
});
