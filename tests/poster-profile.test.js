import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildProfile, cleanContext, dangerGrade, profileLine, THEMES } from '../api/_lib/poster-profile.js';
import { sanitize } from '../api/heist-report.js';
import { posterPrompt } from '../api/wanted-poster.js';

const stats = o => sanitize({ goalSec: 1500, focusSec: 1400, elapsedSec: 1500, coins: 230, ...o });
const themesOver = (s, kind, base = {}) => {
  const count = {};
  for (let seed = 0; seed < 400; seed++) {
    const t = buildProfile(s, kind, cleanContext({ hour: 15, ...base, seed })).theme;
    count[t] = (count[t] || 0) + 1;
  }
  return count;
};

test('同一個 seed 得到同一份設定（前後端一致）', () => {
  const s = stats({ distractSec: { phone: 30 } });
  const ctx = cleanContext({ hour: 23, minute: 5, streak: 3, seed: 4242 });
  assert.deepEqual(buildProfile(s, 'wanted', ctx), buildProfile(s, 'wanted', ctx));
});

test('海報風格跟著玩法走，但保留隨機驚喜', () => {
  const phone = themesOver(stats({ caught: 2, distractSec: { phone: 90 } }), 'wanted');
  assert.ok(phone.tabloid / 400 > 0.65 && phone.tabloid / 400 < 0.85, `滑手機多半是八卦週刊：${JSON.stringify(phone)}`);
  assert.ok(Object.keys(phone).length >= 4, '其餘落在隨機池');
  assert.ok(themesOver(stats({ caught: 1, distractSec: { away: 60 } }), 'wanted').missing > 250);
  assert.ok(themesOver(stats({ caught: 1, distractSec: { noise: 60 } }), 'wanted').concert > 250);
  assert.ok(themesOver(stats({ caught: 1, distractSec: { appSwitch: 60 } }), 'wanted').error > 250);
  assert.ok(themesOver(stats({ caught: 1, commits: 2, distractSec: { phone: 60 } }), 'wanted').hacker > 250);
  assert.ok(themesOver(stats({ caught: 1, distractSec: { phone: 3 } }), 'wanted', { hour: 2 }).midnight > 250);
});

test('零破綻一定是傳說大盜；逮捕通知單用自己的主題池', () => {
  assert.deepEqual(themesOver(stats({ distractSec: {} }), 'wanted'), { legend: 400 });
  const arrest = themesOver(stats({ caught: 3, focusSec: 400, distractSec: { away: 200 } }), 'arrest');
  assert.deepEqual(Object.keys(arrest).sort(), ['booking', 'courtroom', 'headline']);
});

test('危險等級', () => {
  assert.equal(dangerGrade(stats({ distractSec: {} })), 'S');
  assert.equal(dangerGrade(stats({ caught: 1, distractSec: { phone: 100 } })), 'A');
  assert.equal(dangerGrade(stats({ caught: 4, distractSec: { phone: 900 } })), 'D');
});

test('prompt 帶入主題風格、代號、等級、作案時間與目標文物', () => {
  const s = stats({ caught: 1, distractSec: { away: 60 } });
  const p = { ...buildProfile(s, 'wanted', cleanContext({ hour: 1, minute: 7, streak: 5, seed: 9 })), theme: 'missing' };
  const text = posterPrompt(s, { crime: '擅離崗位', comment: '椅子比他還專心。', alias: '空椅子先生' }, false, 'wanted', p);
  assert.match(text, /missing person/);
  assert.match(text, /"MISSING" and below it "尋人啟事"/);
  assert.match(text, /代號：空椅子先生/);
  assert.match(text, new RegExp(p.artifactEn));
  assert.match(profileLine(p), /危險等級 A・案件 FT-0009・作案 深夜 01:07・連續作案第 5 天/);
  assert.match(text, /連續作案第 5 天/);
});

test('每個主題都有離線版需要的欄位', () => {
  for (const [id, t] of Object.entries(THEMES)) {
    for (const k of ['name', 'header', 'sub', 'style', 'paper', 'ink', 'accent', 'photo']) assert.ok(t[k], `${id}.${k}`);
    assert.match(t.ink, /^#[0-9a-f]{6}$/i, `${id}.ink 要是 #rrggbb`);
  }
});

test('cleanContext 只收數字', () => {
  assert.deepEqual(cleanContext({ hour: '25', minute: -1, streak: 'x', seed: 1e9 }), { hour: 23, minute: 0, streak: 0, seed: 999999 });
});
