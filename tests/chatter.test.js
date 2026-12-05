import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUARDS, LINES, pickLine, pickGuard } from '../src/game/chatter.js';
import { MAPS } from '../src/game/maps.js';

test('每種情境都有台詞，而且都是非空字串', () => {
  for (const kind of ['idle', 'suspicious', 'alarm', 'calm', 'ko', 'arrive', 'door']) {
    assert.ok(LINES[kind]?.length >= 2, kind);
    for (const l of LINES[kind]) assert.ok(typeof l === 'string' && l.length > 0 && l.length <= 40, l);
  }
  for (const m of MAPS) assert.ok(Array.isArray(m.theme.lines) && m.theme.lines.length >= 2, m.id);
});

test('五位警衛：名字、個性不重複，每位至少 5 句自己的台詞', () => {
  assert.ok(GUARDS.length >= 5);
  assert.equal(new Set(GUARDS.map(g => g.id)).size, GUARDS.length);
  assert.equal(new Set(GUARDS.map(g => g.name)).size, GUARDS.length);
  for (const g of GUARDS) {
    assert.ok(g.name && g.trait, g.id);
    assert.ok(g.idle.length >= 5, g.id);
    for (const kind of Object.keys(g)) {
      if (!Array.isArray(g[kind])) continue;
      assert.ok(LINES[kind], `${g.id}.${kind} 不是認得的情境`);
      for (const l of g[kind]) assert.ok(l.length > 0 && l.length <= 40, l);
    }
  }
  // LINES.idle 是全部警衛平常台詞的總和
  assert.equal(LINES.idle.length, GUARDS.reduce((n, g) => n + g.idle.length, 0));
});

test('平常講自己的台詞加上地圖專屬台詞，不會講到別人的', () => {
  const wang = GUARDS.find(g => g.id === 'wang');
  const extra = ['只有這張地圖才有的台詞'];
  const allowed = new Set([...wang.idle, ...extra]);
  const recent = [];
  for (let i = 0; i < 30; i++) assert.ok(allowed.has(pickLine('idle', { guard: wang, extra, recent })));
  // 最後一句是地圖台詞
  assert.equal(pickLine('idle', { guard: wang, extra, random: () => 0.9999 }), extra[0]);
});

test('其他情境：有自己版本的警衛會講自己的，也會混進共用台詞', () => {
  const ling = GUARDS.find(g => g.id === 'ling');
  const said = new Set();
  let i = 0;
  const seq = () => ((i++ * 0.137) % 1);
  for (let k = 0; k < 40; k++) said.add(pickLine('suspicious', { guard: ling, random: seq }));
  assert.ok(ling.suspicious.some(l => said.has(l)));
  assert.ok(LINES.suspicious.some(l => said.has(l)));
  // 沒有自己版本的情境就講共用的
  const bo = GUARDS.find(g => g.id === 'bo');
  assert.ok(LINES.ko.includes(pickLine('ko', { guard: bo, random: () => 0 })));
});

test('不會連續講最近講過的台詞', () => {
  const recent = [];
  const said = [];
  for (let i = 0; i < 5; i++) said.push(pickLine('suspicious', { recent, random: () => 0 }));
  assert.equal(new Set(said).size, 5);
  assert.ok(recent.length <= 8);
});

test('新上場的警衛不會跟場上的撞名，滿了就重複', () => {
  const used = GUARDS.slice(0, 4).map(g => g.id);
  assert.equal(pickGuard(used, () => 0).id, GUARDS[4].id);
  assert.ok(GUARDS.includes(pickGuard(GUARDS.map(g => g.id))));
});

test('不認得的情境就講平常的台詞', () => {
  assert.ok(LINES.idle.includes(pickLine('nope', { random: () => 0 })));
});
