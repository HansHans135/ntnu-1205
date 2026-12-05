import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, computeCoins, flowThreshold, AWAY_GRACE, GUARD_ALERT, GUARD_GAP, MAX_GUARDS, FLOW_SEC, KEY_AUTO_AT } from '../src/game/engine.js';

const run = (eng, sec, signals = {}, step = 0.1) => {
  for (let t = 0; t < sec - 1e-9; t += step) eng.tick(step, signals);
};

test('專心時進度前進、懷疑度不低於 0', () => {
  const e = createEngine({ goalSec: 60 });
  run(e, 10);
  assert.ok(Math.abs(e.state.focusSec - 10) < 1e-6);
  assert.equal(e.state.suspicion, 0);
});

test('分心時進度暫停、懷疑度依速率上升（多一位警衛 ×1.25）', () => {
  const e = createEngine({ goalSec: 60 });
  run(e, 1, { phone: true });
  assert.equal(e.state.focusSec, 0);
  assert.ok(Math.abs(e.state.suspicion - (GUARD_ALERT + 24 * 1.25)) < 1e-6);
  run(e, 1, { noise: true });
  assert.ok(Math.abs(e.state.suspicion - (GUARD_ALERT + 24 * 1.25 + 8 * 1.25)) < 1e-6);
});

test('懷疑度 50 躲藏、低於 40 恢復潛行', () => {
  const e = createEngine({ goalSec: 600 });
  run(e, 1.4, { phone: true });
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

test('商店開鎖器手動使用，懷疑度 −40', () => {
  const e = createEngine({ goalSec: 600, random: () => 1, perks: { lockpicks: 1 } });
  run(e, 1.5, { phone: true });
  assert.equal(e.state.lockpicks, 1);
  assert.equal(e.useLockpick(), true);
  assert.equal(e.useLockpick(), false);
  assert.ok(Math.abs(e.state.suspicion - (GUARD_ALERT + 24 * 1.25 * 1.5 - 40)) < 1e-6);
  assert.equal(e.state.phase, 'sneak');
});

test('commit 換成隱藏鑰匙，不給手動開鎖器；快被抓時自動用掉', () => {
  const e = createEngine({ goalSec: 600, random: () => 1 });
  e.addCommits(1);
  assert.equal(e.state.lockpicks, 0);
  assert.equal(e.state.keys, 1);
  const auto = [];
  e.on((t, d) => t === 'key-auto' && auto.push(d));
  run(e, 3.5, { phone: true });
  assert.equal(auto.length, 1);
  assert.equal(e.state.keysUsed, 1);
  assert.equal(e.state.keys, 0);
  assert.equal(e.state.caught, 0);
  assert.ok(e.state.suspicion < KEY_AUTO_AT);
});

test('每次開始分心多一位警衛、懷疑度跳一下；持續分心或短暫閃爍不重複加', () => {
  const e = createEngine({ goalSec: 600 });
  const events = [];
  e.on((t, d) => t === 'guard' && events.push(d));
  assert.equal(e.state.guards, 1);
  run(e, 0.1, { phone: true });
  assert.equal(e.state.guards, 2);
  assert.ok(Math.abs(e.state.suspicion - (GUARD_ALERT + 24 * 1.25 * 0.1)) < 1e-6);
  run(e, 2, { phone: true });
  assert.equal(e.state.guards, 2);
  // 專心不到 GUARD_GAP 秒又分心：不算新的一次
  run(e, GUARD_GAP - 1, {});
  run(e, 0.1, { noise: true });
  assert.equal(e.state.guards, 2);
  // 專心滿 GUARD_GAP 秒再分心：再多一位
  run(e, GUARD_GAP + 0.1, {});
  run(e, 0.1, { noise: true });
  assert.equal(e.state.guards, 3);
  assert.deepEqual(events.map(d => d.guards), [2, 3]);
});

test('警衛有上限，到上限後分心仍會讓懷疑度跳一下', () => {
  const e = createEngine({ goalSec: 6000 });
  for (let i = 0; i < MAX_GUARDS + 2; i++) {
    run(e, 60, {}, 0.5);
    run(e, 0.1, { noise: true });
  }
  assert.equal(e.state.guards, MAX_GUARDS);
  assert.equal(e.state.guardsAdded, MAX_GUARDS - 1);
  run(e, 60, {}, 0.5);
  const calm = e.state.suspicion;
  run(e, 0.1, { noise: true });
  assert.ok(e.state.suspicion - calm >= GUARD_ALERT);
});

test('警衛越多，分心時懷疑度漲越快', () => {
  const one = createEngine({ goalSec: 6000 });
  const three = createEngine({ goalSec: 6000 });
  for (let i = 0; i < 2; i++) { run(three, 60, {}, 0.5); run(three, 0.1, { noise: true }); }
  run(three, 60, {}, 0.5);
  assert.equal(three.state.guards, 3);
  run(one, 0.1, { noise: true });
  run(three, 0.1, { noise: true });
  const s1 = one.state.suspicion, s3 = three.state.suspicion;
  run(one, 1, { noise: true });
  run(three, 1, { noise: true });
  assert.ok(Math.abs((one.state.suspicion - s1) - 8 * 1.25) < 1e-6);
  assert.ok(Math.abs((three.state.suspicion - s3) - 8 * 1.75) < 1e-6);
});

test('commit 有機率打暈多出來的警衛，原本那位不會被打暈', () => {
  let roll = 0;
  const e = createEngine({ goalSec: 6000, random: () => roll });
  const commits = [];
  e.on((t, d) => t === 'commit' && commits.push(d));
  for (let i = 0; i < 2; i++) { run(e, 60, {}, 0.5); run(e, 0.1, { noise: true }); }
  assert.equal(e.state.guards, 3);
  roll = 0.99;
  e.addCommits(1);
  assert.equal(e.state.guards, 3);
  roll = 0;
  e.addCommits(5);
  assert.equal(e.state.guards, 1);
  assert.equal(e.state.guardsKnocked, 2);
  assert.equal(e.state.keys, 6);
  assert.deepEqual(commits.map(d => d.knocked), [0, 2]);
});

test('累積專注達標就成功並結算金幣', () => {
  const e = createEngine({ goalSec: 120 });
  e.addCommits(2);
  run(e, 130, {}, 0.5);
  assert.equal(e.state.finished, true);
  assert.equal(e.state.success, true);
  // 2 分鐘目標：連續專心 30 秒進入心流，之後 90 秒多 20% → floor((120 + 18) / 6) = 23，成功 ×1.5 = 34，加 2 個 commit
  assert.ok(Math.abs(e.state.flowSec - 90) < 1e-6);
  assert.equal(e.state.coins, 34 + 30);
});

test('心流：連續專心滿門檻進入，分心就中斷，心流中的專注金幣多 20%', () => {
  assert.equal(flowThreshold(25 * 60), FLOW_SEC);
  assert.equal(flowThreshold(60), 20);
  assert.equal(flowThreshold(10 * 60), 150);
  const e = createEngine({ goalSec: 25 * 60 });
  const events = [];
  e.on((t, d) => (t === 'flow' || t === 'flow-end') && events.push(t));
  run(e, FLOW_SEC - 1, {}, 0.5);
  assert.equal(e.state.flow, false);
  run(e, 1.5, {}, 0.5);
  assert.equal(e.state.flow, true);
  run(e, 60, {}, 0.5);
  assert.ok(Math.abs(e.state.flowSec - 60.5) < 1e-6);
  run(e, 0.5, { phone: true });
  assert.equal(e.state.flow, false);
  assert.deepEqual(events, ['flow', 'flow-end']);
  // 再專心一次門檻才會回來
  run(e, 10, {}, 0.5);
  assert.equal(e.state.flow, false);
  assert.equal(e.state.flowCount, 1);
});

test('心流金幣：心流的專注時間額外算 20%', () => {
  assert.equal(computeCoins({ focusSec: 600, success: false, commits: 0, caught: 0, flowSec: 300 }), 110);
  assert.equal(computeCoins({ focusSec: 600, success: false, commits: 0, caught: 0 }), 100);
});

test('金幣公式', () => {
  assert.equal(computeCoins({ focusSec: 600, success: false, commits: 0, caught: 0 }), 100);
  assert.equal(computeCoins({ focusSec: 600, success: true, commits: 1, caught: 2 }), 155);
  assert.equal(computeCoins({ focusSec: 0, success: false, commits: 0, caught: 3 }), 0);
});
