import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportPayload, templateReport } from '../src/services/report.js';
import { createEngine } from '../src/game/engine.js';

test('67 被抓包：戰報資料帶 busted，模板戰報會寫刑場', () => {
  const e = createEngine({ goalSec: 600 });
  for (let i = 0; i < 300; i++) e.tick(0.1);
  e.bust();
  const p = reportPayload({ ...e.state });
  assert.equal(p.busted, true);
  assert.equal(p.success, false);
  assert.match(templateReport(p), /比了 67/);
  assert.match(templateReport(p), /刑場/);
  assert.equal(reportPayload({ ...createEngine({ goalSec: 60 }).state }).busted, false);
});
