// 地圖主題：每個欄位都是 render.js 認得的值，VS Code 套件的地圖選單跟著同步
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAPS, mapTheme } from '../src/game/maps.js';
import { LOOT } from '../src/services/loot.js';

const ONE_OF = {
  orb: ['moon', 'sun', 'earth', 'none'],
  skyline: ['city', 'mountains', 'sea', 'forest', 'volcano', 'none'],
  weather: ['rain', 'snow', 'sakura', 'leaves', 'embers', 'bubbles', 'fireflies', 'lanterns', 'none'],
  ambient: ['', 'sakura', 'leaves', 'embers', 'bubbles', 'fireflies'],
  window: ['arch', 'rect', 'round', 'gothic', 'hex'],
  decor: ['', 'lanterns', 'banners', 'shelves', 'neon'],
  floorStyle: ['', 'tiles', 'planks', 'grid'],
};
const RGB = /^\d{1,3},\d{1,3},\d{1,3}$/;

test('每張地圖的主題欄位都是 render.js 認得的值', () => {
  const kinds = new Set(LOOT.map(l => l.kind));
  for (const m of MAPS) {
    const t = m.theme;
    for (const [key, list] of Object.entries(ONE_OF)) assert.ok(list.includes(t[key]), `${m.id}.${key} = ${t[key]}`);
    assert.equal(t.sky.length, 3, m.id);
    assert.equal(t.wall.length, 3, m.id);
    assert.equal(t.floor.length, 2, m.id);
    for (const c of [t.light, t.warm, t.glass, ...t.floor, ...t.decorColors]) assert.match(c, RGB, m.id);
    if (t.fog) assert.match(t.fog, RGB, m.id);
    if (t.skyline === 'city') assert.ok(t.cityLights.length >= 2, `${m.id} 城市要有窗燈顏色`);
    if (t.decor) assert.ok(t.decorColors.length >= 1, `${m.id} 有裝飾就要有顏色`);
    if (t.decor === 'neon') assert.ok(t.signs.length >= 1, `${m.id} 霓虹招牌要有字`);
    assert.equal(t.artifacts.length, 5, m.id);
    for (const k of t.artifacts) assert.ok(kinds.has(k), `${m.id} 的展示品 ${k}`);
    assert.ok(m.name && m.desc && t.lines.length >= 2, m.id);
  }
});

test('地圖照價格排序、id 不重複，新的變化都至少有一張地圖用到', () => {
  assert.equal(new Set(MAPS.map(m => m.id)).size, MAPS.length);
  for (let i = 1; i < MAPS.length; i++) assert.ok(MAPS[i].price > MAPS[i - 1].price, MAPS[i].id);
  for (const [key, list] of Object.entries(ONE_OF)) {
    if (key === 'weather' || key === 'ambient') continue;
    for (const v of list) {
      if (v === '' || v === 'none') continue;
      assert.ok(MAPS.some(m => m.theme[key] === v), `${key} = ${v} 沒有地圖用到`);
    }
  }
  // 窗外天氣和室內飄浮物共用同一套粒子，用在哪一邊都算
  for (const v of ONE_OF.weather) {
    if (v === 'none') continue;
    assert.ok(MAPS.some(m => m.theme.weather === v || m.theme.ambient === v), `粒子 ${v} 沒有地圖用到`);
  }
  assert.equal(mapTheme('volcano').window, 'hex');
});

test('VS Code 套件的地圖選單跟 MAPS 一致', () => {
  const pkg = JSON.parse(readFileSync(new URL('../vscode-extension/package.json', import.meta.url), 'utf8'));
  const setting = pkg.contributes.configuration.properties['focusThief.map'];
  assert.deepEqual(setting.enum, MAPS.map(m => m.id));
  assert.deepEqual(setting.enumDescriptions, MAPS.map(m => m.name));
});
