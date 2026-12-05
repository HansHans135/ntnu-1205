import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINES, pickLine } from '../src/game/chatter.js';
import { MAPS } from '../src/game/maps.js';

test('每種情境都有台詞，而且都是非空字串', () => {
  for (const kind of ['idle', 'suspicious', 'alarm', 'calm', 'ko', 'arrive', 'door']) {
    assert.ok(LINES[kind]?.length >= 3, kind);
    for (const l of LINES[kind]) assert.ok(typeof l === 'string' && l.length > 0 && l.length <= 40, l);
  }
  for (const m of MAPS) assert.ok(Array.isArray(m.theme.lines) && m.theme.lines.length >= 2, m.id);
});

test('不會連續講最近講過的台詞', () => {
  const recent = [];
  const said = [];
  for (let i = 0; i < 8; i++) said.push(pickLine('suspicious', { recent, random: () => 0 }));
  // suspicious 有 7 句：前 7 句都不重複
  assert.equal(new Set(said.slice(0, 7)).size, 7);
  assert.ok(recent.length <= 8);
});

test('平常的台詞會混進地圖專屬台詞，其他情境不會', () => {
  const extra = ['只有這張地圖才有的台詞'];
  const last = LINES.idle.length; // random 接近 1 時挑到最後一句，也就是地圖台詞
  assert.equal(pickLine('idle', { extra, random: () => 0.9999 }), extra[0]);
  assert.ok(LINES.alarm.includes(pickLine('alarm', { extra, random: () => 0.9999 })));
  assert.ok(last > 0);
});

test('不認得的情境就講平常的台詞', () => {
  assert.ok(LINES.idle.includes(pickLine('nope', { random: () => 0 })));
});
