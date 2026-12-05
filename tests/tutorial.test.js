import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUTORIAL, newSim, stepSim, tutorialScene, crossedCues, shouldShowTutorial, tutorialSeen, markTutorialSeen } from '../src/game/tutorial.js';

test('教學步驟：id 不重複、文字齊全、只有一步可以互動、特效都認得', () => {
  assert.equal(new Set(TUTORIAL.map(s => s.id)).size, TUTORIAL.length);
  for (const s of TUTORIAL) {
    assert.ok(s.eyebrow && s.title && s.text && s.tip, s.id);
    for (const c of s.cues || []) {
      assert.ok(['caught', 'flow', 'key', 'vault'].includes(c.fx), c.fx);
      if (s.loop) assert.ok(c.at < s.loop, `${s.id} 的特效要在重播前觸發`);
    }
  }
  assert.equal(TUTORIAL.filter(s => s.hold).length, 1);
  assert.equal(TUTORIAL.at(-1).id, 'vault');
});

test('第一次來才自動跳出；看過或玩過就跳過', () => {
  assert.equal(shouldShowTutorial({ seen: false, sessions: 0 }), true);
  assert.equal(shouldShowTutorial({ seen: true, sessions: 0 }), false);
  assert.equal(shouldShowTutorial({ seen: false, sessions: 3 }), false);
  assert.equal(shouldShowTutorial(), true);
  // 沒有 localStorage（例如這裡的 Node）也不會丟錯
  assert.equal(tutorialSeen(), false);
  assert.doesNotThrow(() => markTutorialSeen());
});

test('模擬分心：按住懷疑度上升、超過 50 躲起來，放開慢慢降回來', () => {
  let s = { ...newSim(), touched: true };
  for (let i = 0; i < 20; i++) s = stepSim(s, 0.1, true);
  assert.ok(s.susp > 50 && s.phase === 'hide');
  assert.equal(s.guards, 2);
  for (let i = 0; i < 60; i++) s = stepSim(s, 0.1, false);
  assert.ok(s.susp < 40 && s.phase === 'sneak');
  const prog = s.prog;
  s = stepSim(s, 1, false);
  assert.ok(s.prog > prog, '專心時繼續前進');
  // 再分心一次多一位警衛，最多 3 位
  for (let i = 0; i < 3; i++) {
    s = stepSim(s, 0.1, true);
    for (let k = 0; k < 30; k++) s = stepSim(s, 0.1, false);
  }
  assert.equal(s.guards, 3);
  // 一直按著懷疑度也不會滿（滿了是下一步「被抓」在教）
  for (let i = 0; i < 100; i++) s = stepSim(s, 0.1, true);
  assert.equal(s.susp, 95);
});

test('玩家還沒按過按鈕時，自己示範分心再專心', () => {
  let s = newSim();
  for (let i = 0; i < 20; i++) s = stepSim(s, 0.1, false);
  assert.ok(s.susp > 50, '前 2.4 秒自動分心');
  for (let i = 0; i < 36; i++) s = stepSim(s, 0.1, false);
  assert.ok(s.susp < 40, '之後自動專心');
  // 按過一次就交給玩家：放開就不會再自動分心
  s = stepSim({ ...s, touched: true }, 0.1, false);
  for (let i = 0; i < 60; i++) s = stepSim(s, 0.1, false);
  assert.equal(s.susp, 0);
});

test('腳本畫面：被抓、心流、鑰匙、金庫各在對的時間出現', () => {
  assert.equal(tutorialScene('alarm', 2).phase, 'alarm');
  assert.equal(tutorialScene('alarm', 7.9).phase, 'sneak');
  assert.equal(tutorialScene('flow', 0.5).flow, false);
  assert.equal(tutorialScene('flow', 1).flow, true);
  assert.ok(tutorialScene('key', 2.99).suspicion > 85);
  assert.ok(tutorialScene('key', 3.01).suspicion <= 50);
  const v = tutorialScene('vault', 1);
  assert.equal(v.mode, 'result');
  assert.equal(v.success, true);
  assert.equal(v.progress, 1);
  assert.ok(tutorialScene('focus', 10).progress > tutorialScene('focus', 1).progress);
});

test('特效：經過時間點觸發一次，重播時再觸發', () => {
  const step = { loop: 8, cues: [{ at: 3, fx: 'key' }] };
  assert.deepEqual(crossedCues(step, -1, 0), []);
  assert.deepEqual(crossedCues(step, 2.9, 3.05), ['key']);
  assert.deepEqual(crossedCues(step, 3.05, 3.2), []);
  assert.deepEqual(crossedCues(step, 7.95, 0.02), []);
  assert.deepEqual(crossedCues({ loop: 8, cues: [{ at: 0.01, fx: 'key' }] }, 7.95, 0.02), ['key']);
  assert.deepEqual(crossedCues({}, 0, 1), []);
});
