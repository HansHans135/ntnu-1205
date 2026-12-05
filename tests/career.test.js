import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelInfo, xpToNext, sessionXp, applySession, stageChecks, STAGES, rankOf } from '../src/services/career.js';

const base = { mode: 'camera', goalSec: 1500, focusSec: 1500, flowSec: 0, success: true, caught: 0, commits: 0, guardsAdded: 0 };

test('等級：經驗累積到門檻就升級，稱號跟著變', () => {
  assert.deepEqual(levelInfo(0), { level: 1, into: 0, need: 120, rank: '見習扒手' });
  assert.equal(levelInfo(119).level, 1);
  assert.equal(levelInfo(120).level, 2);
  assert.equal(levelInfo(120 + 170).level, 3);
  assert.equal(xpToNext(3), 220);
  assert.equal(rankOf(3), '巷弄夜貓');
  assert.equal(rankOf(25), '傳說怪盜');
});

test('一場的經驗：專注、心流、成功、零被抓、commit', () => {
  const xp = sessionXp({ ...base, flowSec: 600, commits: 2 });
  assert.equal(xp.total, 250 + 50 + 30 + 20 + 20);
  assert.equal(sessionXp({ ...base, success: false, focusSec: 30, caught: 1 }).total, 5);
});

test('關卡：照順序一關一關打，條件都達成才過關', () => {
  let r = applySession({ xp: 0, cleared: 0 }, { ...base, success: false });
  assert.equal(r.stage.passed, false);
  assert.equal(r.career.cleared, 0);
  r = applySession({ xp: 0, cleared: 0 }, base);
  assert.equal(r.stage.passed, true);
  assert.equal(r.stageReward, STAGES[0].reward);
  assert.equal(r.career.cleared, 1);
  // 珠寶店：15 分鐘、被抓最多 1 次
  const jewel = { xp: 0, cleared: 2 };
  assert.equal(applySession(jewel, { ...base, caught: 2 }).stage.passed, false);
  assert.equal(applySession(jewel, { ...base, goalSec: 600, focusSec: 600 }).stage.passed, false);
  assert.equal(applySession(jewel, { ...base, caught: 1 }).stage.passed, true);
});

test('示範模式不看時間條件，心流只要 10 秒', () => {
  const bank = STAGES.findIndex(s => s.id === 'bank');
  const demo = { ...base, mode: 'demo', goalSec: 60, focusSec: 60, flowSec: 12 };
  assert.equal(applySession({ xp: 0, cleared: bank }, demo).stage.passed, true);
  assert.equal(applySession({ xp: 0, cleared: bank }, { ...demo, mode: 'camera' }).stage.passed, false);
  assert.ok(stageChecks(STAGES[bank], null, { demo: true }).some(c => c.waived));
});

test('全部過關之後只累積經驗', () => {
  const r = applySession({ xp: 10, cleared: STAGES.length }, base);
  assert.equal(r.stage, null);
  assert.equal(r.stageReward, 0);
  assert.equal(r.career.cleared, STAGES.length);
  assert.ok(r.career.xp > 10);
});
