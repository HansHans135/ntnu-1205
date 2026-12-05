// 商店的 10 個新道具：每個道具在引擎裡的效果
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createEngine, computeCoins, flowThreshold, AWAY_GRACE, GUARD_GAP, UNHIDE_AT, HIDE_AT,
  JACKET_GRACE, CURRY_AT,
} from '../src/game/engine.js';

const run = (eng, sec, signals = {}, step = 0.1) => {
  for (let t = 0; t < sec - 1e-9; t += step) eng.tick(step, signals);
};
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} ${a} ≠ ${b}`);
const events = e => {
  const list = [];
  e.on((type, data) => list.push({ type, ...data }));
  return list;
};

test('夜市耳塞：噪音的懷疑度減半，其他分心不受影響', () => {
  const base = createEngine({ goalSec: 600 });
  const ear = createEngine({ goalSec: 600, perks: { earplugs: 1 } });
  run(base, 2, { noise: true });
  run(ear, 2, { noise: true });
  near(base.state.suspicion, 10 + 8 * 1.25 * 2, '沒耳塞');
  near(ear.state.suspicion, 10 + 4 * 1.25 * 2, '有耳塞');
  const ear2 = createEngine({ goalSec: 600, perks: { earplugs: 1 } });
  run(ear2, 1, { phone: true });
  near(ear2.state.suspicion, 10 + 24 * 1.25, '看手機照常');
});

test('佔位外套：離開座位 30 秒內都不算分心，超過原本 6 秒時提示一次', () => {
  const e = createEngine({ goalSec: 600, perks: { jacket: 1 } });
  const ev = events(e);
  run(e, 20, { away: true });
  assert.equal(e.state.awayGrace, JACKET_GRACE);
  assert.equal(e.state.suspicion, 0);
  assert.deepEqual(e.state.active, []);
  assert.equal(e.state.jacketUsed, 1);
  assert.deepEqual(ev.filter(x => x.type === 'item'), [{ type: 'item', id: 'jacket', grace: JACKET_GRACE }]);
  run(e, 11, { away: true });
  assert.deepEqual(e.state.active, ['away']);
  assert.ok(e.state.suspicion > 0);

  const base = createEngine({ goalSec: 600 });
  run(base, AWAY_GRACE + 1, { away: true });
  assert.deepEqual(base.state.active, ['away']);
});

test('岩壁徽章：被抓時退回的進度減半，並記下少退了多少', () => {
  const e = createEngine({ goalSec: 300, perks: { badge: 1 } });
  const ev = events(e);
  run(e, 100);
  run(e, 5, { phone: true });
  assert.equal(e.state.caught, 1);
  near(e.state.focusSec, 100 - 15, '只退 15 秒（原本 30 秒）');
  near(e.state.badgeSaved, 15);
  const caught = ev.find(x => x.type === 'caught');
  near(caught.lost, 15);
  assert.equal(caught.badge, true);
});

test('珍奶：第一次分心不加警衛、懷疑度不跳；之後照常', () => {
  const e = createEngine({ goalSec: 600, perks: { boba: 1 } });
  const ev = events(e);
  run(e, 0.1, { phone: true });
  assert.equal(e.state.guards, 1);
  assert.equal(e.state.bobaUsed, 1);
  near(e.state.suspicion, 2.4, '只有看手機本身的 0.1 秒');
  assert.ok(ev.some(x => x.type === 'item' && x.id === 'boba'));
  assert.ok(!ev.some(x => x.type === 'guard'));
  run(e, GUARD_GAP + 1);
  run(e, 0.1, { phone: true });
  assert.equal(e.state.guards, 2);
});

test('猛牛能量飲：進入心流需要的時間減半', () => {
  const base = createEngine({ goalSec: 3600 });
  const e = createEngine({ goalSec: 3600, perks: { energy: 1 } });
  assert.equal(base.state.flowAt, flowThreshold(3600));
  assert.equal(e.state.flowAt, flowThreshold(3600) / 2);
  run(e, e.state.flowAt + 1);
  assert.equal(e.state.flow, true);
  run(base, e.state.flowAt + 1);
  assert.equal(base.state.flow, false);
});

test('綠色那包：增援警衛帶來的加速減半', () => {
  const base = createEngine({ goalSec: 600 });
  const e = createEngine({ goalSec: 600, perks: { snack: 1 } });
  run(base, 1, { phone: true });
  run(e, 1, { phone: true });
  near(base.state.suspicion, 10 + 24 * 1.25);
  near(e.state.suspicion, 10 + 24 * 1.125);
});

test('瓦楞紙箱：躲藏時專心，懷疑度降得快一倍；沒在躲時照常', () => {
  const base = createEngine({ goalSec: 600 });
  const e = createEngine({ goalSec: 600, perks: { box: 1 } });
  for (const x of [base, e]) run(x, 1.5, { phone: true });
  assert.equal(e.state.phase, 'hide');
  assert.ok(e.state.suspicion >= HIDE_AT);
  run(base, 1);
  run(e, 1);
  near(base.state.suspicion, 55 - 6);
  near(e.state.suspicion, 55 - 12);
  near(e.state.boxSec, 1);
  run(e, 2); // 降到 40 以下就回到潛行，之後照平常的速度
  assert.equal(e.state.phase, 'sneak');
  assert.ok(e.state.suspicion < UNHIDE_AT);
  const before = e.state.boxSec;
  run(e, 1);
  near(e.state.boxSec, before, '潛行時不算紙箱');
});

test('演唱會螢光棒：心流金幣加成從 20% 變 50%', () => {
  const base = createEngine({ goalSec: 120 });
  const e = createEngine({ goalSec: 120, perks: { glowstick: 1 } });
  run(base, 121);
  run(e, 121);
  assert.equal(e.state.flowBonus, 0.5);
  assert.ok(e.state.flowSec > 60);
  assert.equal(e.state.coins, computeCoins({ ...e.state, flowBonus: 0.5 }));
  assert.ok(e.state.coins > base.state.coins);
  assert.equal(computeCoins({ focusSec: 600, flowSec: 600, success: false, commits: 0, caught: 0 }), 120);
  assert.equal(computeCoins({ focusSec: 600, flowSec: 600, flowBonus: 0.5, success: false, commits: 0, caught: 0 }), 150);
});

test('招財貓：結算金幣 +30%，commit 的金幣不加成', () => {
  const base = createEngine({ goalSec: 600 });
  const e = createEngine({ goalSec: 600, perks: { luckycat: 1 } });
  for (const x of [base, e]) {
    x.addCommits(2);
    run(x, 601);
  }
  assert.equal(base.state.success, true);
  assert.equal(e.state.coins - 30, Math.floor((base.state.coins - 30) * 1.3));
});

test('EX咖哩棒：第 3 位警衛到場時發動，增援全倒、懷疑度歸零，只發動一次', () => {
  const e = createEngine({ goalSec: 600, perks: { curry: 1 } });
  const ev = events(e);
  run(e, 0.1, { phone: true });           // 第 2 位警衛
  assert.equal(e.state.guards, 2);
  run(e, GUARD_GAP + 1);
  run(e, 0.1, { phone: true });           // 第 3 位警衛 → 咖哩棒
  assert.equal(e.state.curryUsed, 1);
  assert.equal(e.state.curryKnocked, CURRY_AT - 1);
  assert.equal(e.state.guards, 1);
  assert.equal(e.state.guardsKnocked, 2);
  assert.ok(e.state.suspicion < 3, `懷疑度歸零後只剩這 0.1 秒：${e.state.suspicion}`);
  assert.deepEqual(ev.filter(x => x.type === 'item'), [{ type: 'item', id: 'curry', knocked: 2 }]);
  for (let i = 0; i < 2; i++) {
    run(e, GUARD_GAP + 1);
    run(e, 0.1, { phone: true });
  }
  assert.equal(e.state.guards, 3, '用過就沒了');
  assert.equal(e.state.curryUsed, 1);
});

test('珍奶＋EX咖哩棒：珍奶先擋掉第一次，咖哩棒等真的有 3 位警衛才發動', () => {
  const e = createEngine({ goalSec: 600, perks: { boba: 1, curry: 1 } });
  const ids = [];
  e.on((type, d) => type === 'item' && ids.push(d.id));
  for (let i = 0; i < 3; i++) {
    run(e, 0.1, { phone: true });
    run(e, GUARD_GAP + 1);
  }
  assert.deepEqual(ids, ['boba', 'curry']);
  assert.equal(e.state.guards, 1);
});

test('沒帶道具時一切照舊', () => {
  const e = createEngine({ goalSec: 600 });
  assert.equal(e.state.awayGrace, AWAY_GRACE);
  assert.equal(e.state.flowBonus, 0.2);
  assert.equal(e.state.coinBoost, 0);
  assert.equal(e.state.curry, 0);
  assert.deepEqual(Object.values(e.state.perks).filter(Boolean), []);
});
