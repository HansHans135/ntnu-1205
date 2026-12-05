import { test } from 'node:test';
import assert from 'node:assert/strict';
import { printDistance, findSamePhoto, knownList, relicRarity, newRelic, bumpRelic, mergeRelic, offlineInfo, SAME_PHOTO } from '../src/services/relics.js';

const fill = hex => hex.repeat(192);
test('照片指紋距離：平均每個色值差多少，格式不對當成完全不像', () => {
  assert.equal(printDistance(fill('80'), fill('80')), 0);
  assert.equal(printDistance(fill('00'), fill('ff')), 255);
  assert.equal(printDistance(fill('80'), fill('85')), 5);
  assert.equal(printDistance('abc', fill('00')), 255);
  assert.equal(printDistance(null, fill('00')), 255);
});

test('同一張照片：在門檻內挑最像的那件，超過門檻就不算', () => {
  const list = [
    { id: 'a', hashes: [fill('20')] },
    { id: 'b', hashes: [fill('f0'), fill('80')] },
  ];
  assert.equal(findSamePhoto(list, fill('22')).id, 'a');
  assert.equal(findSamePhoto(list, fill('7a')).id, 'b');
  assert.equal(findSamePhoto(list, fill('80').slice(0, -2) + 'ff', SAME_PHOTO).id, 'b');
  assert.equal(findSamePhoto(list, fill('50')), null);
  assert.equal(findSamePhoto([], fill('20')), null);
});

test('新收藏與 ×1：次數累加、記住新照片雜湊（最多 8 個）、不改名字和圖', () => {
  const now = new Date('2026-12-06T10:00:00Z');
  const r = newRelic({ key: 'coffee mug', name: '不眠者聖杯', desc: '喝完就能再撐一小時。', image: 'data:image/png;base64,AA', hash: fill('00'), rarity: 'rare', source: 'ai', style: 'art' }, now);
  assert.equal(r.count, 1);
  assert.deepEqual(r.hashes, [fill('00')]);
  assert.equal(r.first, now.toISOString());
  const later = new Date('2026-12-07T10:00:00Z');
  const b = bumpRelic(r, fill('11'), later);
  assert.equal(b.count, 2);
  assert.equal(b.name, r.name);
  assert.equal(b.image, r.image);
  assert.equal(b.last, later.toISOString());
  assert.deepEqual(b.hashes, [fill('00'), fill('11')]);
  assert.equal(bumpRelic(b, fill('11')).hashes.length, 2);
  let x = b;
  for (let i = 0; i < 12; i++) x = bumpRelic(x, fill(i.toString(16).padStart(2, '0')));
  assert.equal(x.hashes.length, 8);
  assert.deepEqual(knownList([r]), [{ id: r.id, key: 'coffee mug', name: '不眠者聖杯' }]);
});

test('稀有度沿用戰利品機率；離線鑑定有名字和說明', () => {
  assert.equal(relicRarity({ focusSec: 60, caught: 0 }, () => 0), 'legendary');
  assert.equal(relicRarity({ focusSec: 60, caught: 0 }, () => 0.99), 'common');
  assert.equal(relicRarity({ focusSec: 60, caught: 0 }, () => 0.1), 'rare');
  const o = offlineInfo(() => 0);
  assert.equal(o.key, 'mystery');
  assert.ok(o.name && o.desc);
});

test('重新鑑定認出是另一件：次數相加、照片指紋合併去重，名字用被併入的那件', () => {
  const a = { id: 'a', name: '不眠者聖杯', count: 3, hashes: [fill('10'), fill('20')] };
  const b = { id: 'b', name: '可疑的桌上之物', count: 2, hashes: [fill('20'), fill('30')] };
  const m = mergeRelic(a, b, new Date('2026-12-06T01:00:00Z'));
  assert.equal(m.id, 'a');
  assert.equal(m.name, '不眠者聖杯');
  assert.equal(m.count, 5);
  assert.deepEqual(m.hashes, [fill('10'), fill('20'), fill('30')]);
  assert.equal(m.last, '2026-12-06T01:00:00.000Z');
});
