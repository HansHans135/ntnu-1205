// 專注小偷 VS Code 版的畫面（webview）。只負責畫：遊戲規則跑在擴充主程式（extension.js），
// 這裡收到狀態就交給網頁版同一支 render.js 畫，收到事件就放特效和字幕。
// ./game/ 底下的檔案由 build.mjs 從網頁版 src/ 複製過來，不要直接改。
import { createRenderer } from './game/render.js';
import { createRestScene } from './game/rest.js';
import { mapTheme } from './game/maps.js';
import { music, sfx, restMusic } from './game/music.js';
import { ITEM_ICONS } from './game/item-icons.js';

const vscode = acquireVsCodeApi();
const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];

const canvas = $('#scene');
const renderer = createRenderer(canvas);
renderer.resize();
let resizeQueued = false;
const queueResize = () => {
  if (resizeQueued) return;
  resizeQueued = true;
  requestAnimationFrame(() => { resizeQueued = false; renderer.resize(); if (rest) restScene.resize(); });
};
addEventListener('resize', queueResize);
new ResizeObserver(queueResize).observe(document.body);

const TITLE_VIEW = { mode: 'title', progress: 0, suspicion: 0, phase: 'sneak' };
let view = TITLE_VIEW;
let prefs = { minutes: 25, rest: 5, mode: 'vscode', sound: false };
const FOCUS_RANGE = [1, 180];
const REST_RANGE = [1, 60];
const inRange = (v, [lo, hi]) => Number.isInteger(v) && v >= lo && v <= hi;
let settings = { leaveGraceSec: 90, idleMin: 5, countCommits: true };
let audioOwner = true;  // 側邊欄和大畫面同時開著時，只讓一邊出聲
let mode = 'vscode';
let subtitleTimer = 0;
// 黑市／成就／寶物庫：catalog 是固定的商品與寶物資料，progress 是存檔（都由擴充主程式送來）
let catalog = { skins: [], maps: [], items: [], achievements: [], loot: [], rarity: {} };
let progress = { shop: { owned: [], equipped: 'classic', map: 'museum', bag: {}, spent: 0 }, balance: 0, loot: {}, achievements: {} };

const fmt = sec => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const post = msg => vscode.postMessage(msg);
const sound = () => prefs.sound && audioOwner;

function show(name) {
  document.body.dataset.screen = name;
}

// ── 大廳 ──
function syncLobby() {
  $$('#minutes button').forEach(b => b.classList.toggle('on', Number(b.dataset.min) === prefs.minutes));
  $$('#rests button').forEach(b => b.classList.toggle('on', Number(b.dataset.rest) === prefs.rest));
  syncCustom('#min-custom', prefs.minutes, '#minutes button', 'min');
  syncCustom('#rest-custom', prefs.rest, '#rests button', 'rest');
  $('#rest-go').innerHTML = `休息 ${prefs.rest} 分鐘<span class="arrow"></span>`;
  $$('#modes button').forEach(b => b.classList.toggle('on', b.dataset.mode === prefs.mode));
  $('#sound').textContent = `音效：${prefs.sound ? '開' : '關'}`;
  $('#rules').textContent = prefs.mode === 'demo'
    ? '示範模式：行動中用畫面下方的按鈕假裝分心，不會偵測 VS Code，適合 Demo。'
    : `在 VS Code 裡打字、看程式碼就算專心。離開 VS Code 超過 ${settings.leaveGraceSec} 秒，或 ${settings.idleMin} 分鐘沒動編輯器，警衛就會起疑。${settings.countCommits ? '這場推的 commit 會在背景換成鑰匙。' : ''}`;
}

function renderStats(st) {
  if (!st) return;
  $('#st-coins').textContent = st.coins.toLocaleString();
  $('#st-heists').textContent = st.heists;
  $('#st-focus').textContent = `${st.focusMin} 分`;
  $('#st-streak').textContent = `${st.streak} 天`;
  $('#st-loot').textContent = ''; // 寶物收藏改在大廳的「寶物庫」入口顯示
}

function savePrefs(next) {
  prefs = { ...prefs, ...next };
  syncLobby();
  post({ type: 'prefs', prefs });
}

$('#minutes').addEventListener('click', e => {
  const b = e.target.closest('[data-min]');
  if (b) { ui(); savePrefs({ minutes: Number(b.dataset.min) }); }
});
$('#rests').addEventListener('click', e => {
  const b = e.target.closest('[data-rest]');
  if (b) { ui(); savePrefs({ rest: Number(b.dataset.rest) }); }
});

// 自訂時間：數字不是按鈕上的那幾個，就顯示在輸入框裡、輸入框亮起來（跟網頁版一樣）
function syncCustom(sel, value, buttons, key) {
  const el = $(sel);
  const preset = $$(buttons).some(b => Number(b.dataset[key]) === value);
  el.classList.toggle('on', !preset);
  if (document.activeElement !== el) el.value = preset ? '' : String(value);
}
function bindCustom(sel, key, range) {
  const el = $(sel);
  el.addEventListener('input', () => {
    const v = Number(el.value);
    if (inRange(v, range)) savePrefs({ [key]: v });
  });
  el.addEventListener('change', () => {
    const v = Math.round(Number(el.value));
    if (el.value !== '' && Number.isFinite(v)) savePrefs({ [key]: Math.min(range[1], Math.max(range[0], v)) });
    el.blur();
    syncLobby();
  });
  el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); });
}
bindCustom('#min-custom', 'minutes', FOCUS_RANGE);
bindCustom('#rest-custom', 'rest', REST_RANGE);

$('#modes').addEventListener('click', e => {
  const b = e.target.closest('[data-mode]');
  if (b) { ui(); savePrefs({ mode: b.dataset.mode }); }
});
$('#sound').addEventListener('click', () => {
  savePrefs({ sound: !prefs.sound });
  music.setMuted(!sound());
  if (sound()) { music.start(); music.setTension(0.05); sfx.ui(); } else music.stop();
});
$('#open-panel').addEventListener('click', () => post({ type: 'openPanel' }));
$('#start').addEventListener('click', () => { ui(); startClicked(); });
$('#again').addEventListener('click', () => { ui(); startClicked(); });
$('#back').addEventListener('click', () => { ui(); post({ type: 'back' }); });
$('#rest-go').addEventListener('click', () => { ui(); post({ type: 'rest' }); });
$('#rest-skip').addEventListener('click', () => { ui(); post({ type: 'rest-skip' }); });
$('#rest-again').addEventListener('click', () => { ui(); startClicked(); });
$('#rest-back').addEventListener('click', () => { ui(); post({ type: 'back' }); });
$('#abort').addEventListener('click', () => { ui(); post({ type: 'abort' }); });

function startClicked() {
  if (sound()) music.start(); // 這一下點擊順便讓瀏覽器允許出聲
  post({ type: 'start', minutes: prefs.minutes, mode: prefs.mode });
}

function ui() {
  if (sound()) sfx.ui();
}

// 示範模式：點一下開始假裝分心，再點一下停
$('#demo-pad').addEventListener('click', e => {
  const b = e.target.closest('[data-signal]');
  if (!b) return;
  const on = !b.classList.contains('on');
  b.classList.toggle('on', on);
  post({ type: 'demo', signal: b.dataset.signal, on });
});

// ── 潛行中 ──
$('#h-meter').innerHTML = '<i></i>'.repeat(20);
let hud = null;
$('#pick').addEventListener('click', () => post({ type: 'lockpick' }));
const cache = new Map();
function put(sel, prop, value) {
  const key = `${sel}|${prop}`;
  if (cache.get(key) === value) return;
  cache.set(key, value);
  const el = $(sel);
  if (prop === 'text') el.textContent = value;
  else if (prop === 'class') el.className = value;
  else if (prop === 'hidden' || prop === 'disabled') el[prop] = value;
  else el.style.setProperty(prop, value);
}

function setupGame(m) {
  mode = m;
  cache.clear();
  $('#demo-pad').hidden = m !== 'demo';
  $$('#demo-pad button').forEach(b => b.classList.remove('on'));
  $('#subtitle').className = 'subtitle';
}

function applyState(snap, chips = []) {
  if (!snap) return;
  view = snap.view;
  const h = snap.hud;
  put('#h-time', 'text', fmt(h.focusSec));
  put('#h-goal', 'text', `/ ${fmt(h.goalSec)}`);
  put('#h-route', 'width', `${Math.min(100, (h.focusSec / h.goalSec) * 100).toFixed(1)}%`);
  put('#h-susp', 'text', String(Math.round(h.suspicion)));
  const lit = Math.round(h.suspicion / 5);
  if (cache.get('meter') !== lit) {
    cache.set('meter', lit);
    $$('#h-meter i').forEach((el, i) => { el.className = i < lit ? `on ${i >= 13 ? 'hot' : i >= 8 ? 'warn' : ''}` : ''; });
  }
  const tone = h.phase === 'alarm' ? 'hot' : h.phase === 'hide' ? 'warn' : h.flow ? 'flow' : '';
  put('#h-alert', 'class', `hud-alert ${tone}`);
  put('#h-status', 'class', `status ${tone}`);
  put('#h-status', 'text', h.phase === 'alarm' ? '警報' : h.phase === 'hide' ? '躲藏中' : h.distracted ? '停止前進' : '潛行中');
  put('#h-sub', 'text', `警衛 ×${h.guards}`);
  // 心流：還沒進入時顯示連續專心的計時，進入後變成金色
  put('#h-flow', 'text', h.flow ? `心流中・金幣 +${Math.round((h.flowBonus ?? 0.2) * 100)}%` : h.streak >= 5 ? `連續專心 ${fmt(h.streak)} / ${fmt(h.flowAt)}` : '');
  hud = h;
  put('#pick', 'hidden', !(h.lockpicks > 0));
  put('#pick-n', 'text', String(h.lockpicks || 0));
  put('#pick', 'disabled', h.phase === 'alarm');
  put('#h-flow', 'class', h.flow ? 'sub flow' : 'sub');
  const html = chips.map(c => `<span class="${c.tone === 'grace' ? 'grace' : ''}">${escapeHtml(c.text)}</span>`).join('');
  if (cache.get('chips') !== html) {
    cache.set('chips', html);
    $('#chips').innerHTML = html;
  }
  if (sound()) music.setTension(h.phase === 'alarm' ? 1 : h.suspicion / 100);
}

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function subtitle(head, text, tone = '') {
  const el = $('#subtitle');
  el.className = `subtitle show ${tone}`;
  el.innerHTML = `<small>${escapeHtml(head)}</small>${escapeHtml(text)}`;
  clearTimeout(subtitleTimer);
  subtitleTimer = setTimeout(() => el.classList.remove('show'), 3600);
}

// 跟網頁版 main.js 的 onEngineEvent 一樣的反應
function onEvent(name, data = {}) {
  switch (name) {
    case 'hide':
      if (sound()) sfx.hide();
      if (hud?.box) subtitle('警衛起疑了', '小偷躲進瓦楞紙箱裡。回到程式碼上，懷疑度會降得比平常快一倍。', 'warn');
      else subtitle('警衛起疑了', '小偷躲進陰影裡。回到程式碼上，讓他冷靜下來。', 'warn');
      break;
    case 'caught':
      if (sound()) sfx.alarm();
      renderer.caught();
      if (data.decoy) subtitle('替身玩偶擋下了', '警衛抓到的是玩偶，進度沒有退回。', 'warn');
      else if (data.badge) subtitle('被發現了', `岩壁徽章擋下一半，進度只退回 ${fmt(Math.round(data.lost || 0))}`, 'danger');
      else subtitle('被發現了', `警報響起，進度退回 ${fmt(Math.round(data.lost || 0))}`, 'danger');
      break;
    case 'lockpick':
      if (sound()) sfx.lockpick();
      renderer.lockpick();
      subtitle('開鎖器', '警衛的注意力被引開了。');
      break;
    case 'item':
      onItem(data);
      break;
    case 'alarm-end':
      subtitle('警報解除', '再試一次，這次別再分心。');
      break;
    case 'guard':
      if (data.added) subtitle('又一位警衛', `分心被注意到了，現在有 ${data.guards} 位警衛。`, 'warn');
      break;
    case 'flow':
      if (sound()) { sfx.achievement(); music.setFlow(true); }
      subtitle('進入心流', `連續專心 ${fmt(data.at)}，小偷全身發光。接下來的專注，金幣多 ${Math.round((hud?.flowBonus ?? 0.2) * 100)}%。`);
      break;
    case 'flow-end':
      music.setFlow(false);
      subtitle('心流中斷', '分心了。再連續專心一段時間，就能回到心流。', 'warn');
      break;
    case 'key-auto':
      if (sound()) sfx.lockpick();
      renderer.lockpick();
      subtitle('有人替你引開了警衛', '一把神秘的鑰匙派上用場。它是哪來的？結算時揭曉。', 'warn');
      break;
    // commit：背景安靜地換成鑰匙，不出聲、不跳字幕，跟網頁版一樣
  }
}

// 黑市道具在場上發動（跟網頁版 main.js 的 onItem 一樣）
function onItem({ id, knocked, grace } = {}) {
  if (id === 'curry') {
    if (sound()) sfx.vault();
    const beam = $('#fx-beam');
    beam.classList.remove('go');
    void beam.offsetWidth;
    beam.classList.add('go');
    subtitle('EX咖哩棒！', `一道咖哩色的光束掃過走廊，${knocked} 位增援警衛全倒，懷疑度歸零。`);
  } else if (id === 'boba') {
    if (sound()) sfx.commit();
    subtitle('珍奶救了你', '要來支援的警衛先去排隊買半糖少冰了，懷疑度沒有跳。', 'warn');
  } else if (id === 'jacket') {
    subtitle('佔位外套', `椅背上的外套讓警衛以為你還在，${grace} 秒內回來就沒事。`, 'warn');
  }
}

// ── 結算 ──
const RARITY_NAME = { common: '普通', rare: '稀有', legendary: '傳說' };
const RARITY_COLOR = { common: '#B9B3A4', rare: '#6FB4FF', legendary: '#F1C46B' };
const lootCanvas = document.createElement('canvas');
lootCanvas.width = lootCanvas.height = 200;
const lootRenderer = createRenderer(lootCanvas);

function showResult(r, { fresh = true } = {}) {
  if (!r) return;
  show('result');
  view = { ...view, mode: 'result', success: r.success, progress: r.success ? 1 : view.progress, phase: 'sneak' };
  music.setFlow(false);
  if (r.success && fresh) {
    renderer.vaultOpened();
    if (sound()) sfx.vault();
  }
  const card = $('.card');
  card.classList.toggle('fail', !r.success);
  $('#r-eyebrow').textContent = r.success ? 'OPERATION COMPLETE' : 'OPERATION ABORTED';
  $('#r-title').textContent = r.success ? '金庫已開啟' : '行動中止';
  $('#r-focus').textContent = fmt(r.focusSec);
  $('#r-caught').textContent = r.caught;
  $('#r-coins').textContent = `+${r.coins}`;
  $('#r-commits').textContent = r.commits;
  const notes = [];
  if (r.flowSec >= 1) notes.push(`心流 ${fmt(r.flowSec)}（金幣 +20%）`);
  if (r.commits) notes.push(`commit 換到 ${r.commits} 把鑰匙${r.keysUsed ? `，用掉 ${r.keysUsed} 把替你引開警衛` : ''}`);
  if (r.guardsKnocked) notes.push(`打暈 ${r.guardsKnocked} 位警衛`);
  if (r.streakUp) notes.push(`連續專注 ${r.streak} 天`);
  $('#r-line').textContent = notes.join('　·　');
  $('#r-items').textContent = r.items || '';
  $('#r-achv').innerHTML = (r.achievements || []).map(a => `<p><i class="badge-mark">${escapeHtml(a.name[0])}</i><b>${escapeHtml(a.name)}</b><small>${escapeHtml(a.desc)}</small></p>`).join('');
  if (fresh && r.achievements?.length && sound()) setTimeout(() => sfx.achievement(), 700);
  const box = $('#r-loot');
  box.hidden = !r.loot;
  if (r.loot) {
    const color = RARITY_COLOR[r.loot.rarity] || RARITY_COLOR.common;
    box.style.setProperty('--rar', color);
    $('#r-loot-name').textContent = r.loot.name;
    $('#r-loot-rar').textContent = `${RARITY_NAME[r.loot.rarity] || ''}${r.loot.isNew ? '・新收藏' : ''}`;
    $('#r-loot-desc').textContent = r.loot.desc;
    lootRenderer.trophy(r.loot.kind);
    const c = $('#r-loot-icon');
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(lootCanvas, 0, 0, c.width, c.height);
    c.style.filter = r.loot.filter || '';
  }
}

// ── 休息：安全屋畫面跟網頁版同一支 rest.js，倒數以主程式給的結束時間為準 ──
const REST_TIPS = [
  '站起來伸展一下肩膀和脖子。',
  '喝口水，看看窗外遠方 20 秒。',
  '跟著圓圈呼吸：吸氣四秒，吐氣六秒。',
  '這段時間別滑手機，讓大腦真的休息。',
  '起來走一走，讓血液流回腿上。',
  '閉上眼睛，聽一下音樂就好。',
];
const BREATH_IN = 4, BREATH_OUT = 6;
const ease = t => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));
const restCanvas = $('#rest-scene');
const restScene = createRestScene(restCanvas);
let rest = null; // { total, endsAt, done, tip, tipAt }

function showRest(info, { skipped = false, fresh = true } = {}) {
  if (!info) return;
  const entering = !rest || document.body.dataset.screen !== 'rest';
  rest = { ...(rest || { tip: 0, tipAt: 0 }), total: info.total, endsAt: info.endsAt, done: info.done };
  show('rest');
  if (entering) {
    restScene.resize();
    music.stop();
    if (sound() && !info.done) restMusic.start();
    $('#rest-title').textContent = info.total >= 900 ? '長休息：好好放鬆一下' : '回安全屋喘口氣';
    $('#rest-tip').textContent = REST_TIPS[0];
  }
  $('#rest').classList.toggle('done', info.done);
  $('#rest-skip').hidden = info.done;
  $('#rest-again').hidden = !info.done;
  $('#rest-back').hidden = !info.done;
  if (info.done) {
    restMusic.stop();
    if (fresh && !skipped && sound()) sfx.chime();
    $('#rest-title').textContent = skipped ? '休息結束' : '天亮了，休息結束';
    $('#rest-tip').textContent = '準備好了就再潛入一次。';
  }
}

function leaveRest() {
  if (!rest) return;
  rest = null;
  restMusic.stop();
}

function restFrame(dt) {
  const left = rest.done ? 0 : Math.max(0, (rest.endsAt - Date.now()) / 1000);
  const progress = rest.total > 0 ? 1 - left / rest.total : 1;
  const cyc = (performance.now() / 1000) % (BREATH_IN + BREATH_OUT);
  const inhale = cyc < BREATH_IN;
  const breath = inhale ? ease(cyc / BREATH_IN) : 1 - ease((cyc - BREATH_IN) / BREATH_OUT);
  restScene.frame(dt, { progress, breath });
  put('#rest-time', 'text', fmt(Math.ceil(left)));
  put('#breath', '--b', breath.toFixed(3));
  put('#breath-text', 'text', inhale ? '吸氣' : '吐氣');
  rest.tipAt += dt;
  if (rest.tipAt > 20 && !rest.done) {
    rest.tipAt = 0;
    rest.tip = (rest.tip + 1) % REST_TIPS.length;
    $('#rest-tip').textContent = REST_TIPS[rest.tip];
  }
}

function toLobby(stats) {
  leaveRest();
  show('lobby');
  view = TITLE_VIEW;
  renderer.reset();
  music.setTension(0.05);
  music.setFlow(false);
  renderStats(stats);
  syncLobby();
}

// ── 黑市、成就、寶物庫（大廳點進去的頁面，只在這個 webview 裡切換，不經過主程式） ──
const PAGES = ['shop', 'achv', 'vault'];
let shopTab = 'skins';
const coin = n => `<i class="coin"></i>${Number(n).toLocaleString()}`;
const count = obj => Object.values(obj || {}).reduce((a, b) => a + b, 0);
const lookOf = id => (catalog.skins.find(k => k.id === id) || catalog.skins[0] || {}).look || {};

function applyProgress(p) {
  progress = p;
  renderer.setSkin(lookOf(p.shop.equipped));
  renderer.setMap(mapTheme(p.shop.map));
  $('#m-shop').textContent = `可用 ${p.balance.toLocaleString()} 金幣`;
  $('#m-achv').textContent = `${catalog.achievements.filter(a => p.achievements[a.id]).length}/${catalog.achievements.length}`;
  $('#m-vault').textContent = `${catalog.loot.filter(l => p.loot[l.id]).length}/${catalog.loot.length}`;
  const bag = catalog.items.filter(it => p.shop.bag[it.id] > 0).map(it => it.name);
  $('#bag-line').textContent = bag.length ? `下一場帶上：${bag.join('、')}` : '';
  const screen = document.body.dataset.screen;
  if (screen === 'shop') renderShop();
  else if (screen === 'achv') renderAchv();
  else if (screen === 'vault') renderVault();
}

function openPage(name) {
  if (!PAGES.includes(name)) return;
  show(name);
  if (name === 'shop') renderShop();
  else if (name === 'achv') renderAchv();
  else renderVault();
  $(`#${name}`).scrollTop = 0;
}

$('#menu').addEventListener('click', e => {
  const b = e.target.closest('[data-go]');
  if (b) { ui(); openPage(b.dataset.go); }
});
for (const b of $$('[data-back]')) b.addEventListener('click', () => { ui(); show('lobby'); });

// 外觀卡片：共用一個離屏 renderer 畫好再貼到各卡片
const iconCanvas = document.createElement('canvas');
iconCanvas.width = 240;
iconCanvas.height = 260;
const iconRenderer = createRenderer(iconCanvas);

function renderShop() {
  const { shop, balance } = progress;
  $('#shop-coins').textContent = balance.toLocaleString();
  $('#shop-skin-count').textContent = `${catalog.skins.filter(k => shop.owned.includes(k.id)).length}/${catalog.skins.length}`;
  $('#shop-map-count').textContent = `${catalog.maps.filter(m => shop.owned.includes(m.id)).length}/${catalog.maps.length}`;
  $('#shop-bag-count').textContent = `背包 ${count(shop.bag)}`;
  for (const b of $$('[data-shop-tab]')) b.setAttribute('aria-selected', String(b.dataset.shopTab === shopTab));
  $('#shop-note').textContent = {
    skins: '買了永久擁有，可以隨時換。',
    maps: '買了永久擁有，換地圖只換場景，玩法不變。',
    items: '消耗品：下一場開始時，背包裡每種各自動帶一個上場。',
  }[shopTab];
  const grid = $('#shop-grid');
  grid.className = `grid ${shopTab}`;
  const owned = (id, price) => {
    const on = shop.equipped === id || shop.map === id;
    if (on) return '<button class="btn" disabled>使用中</button>';
    if (shop.owned.includes(id)) return `<button class="btn" data-equip="${id}">換上</button>`;
    return `<button class="btn buy" data-buy="${id}" ${balance < price ? 'disabled title="金幣不足"' : ''}>${coin(price)}</button>`;
  };
  if (shopTab === 'skins') {
    grid.innerHTML = catalog.skins.map(k => `<div class="shop-card ${shop.equipped === k.id ? 'on' : ''}"><canvas data-skin="${k.id}"></canvas><b>${escapeHtml(k.name)}</b><p>${escapeHtml(k.desc)}</p>${owned(k.id, k.price)}</div>`).join('');
    for (const c of $$('#shop-grid canvas')) {
      iconRenderer.portrait(lookOf(c.dataset.skin), 1.3, 0.6);
      const d = Math.min(devicePixelRatio || 1, 2);
      c.width = Math.round(c.clientWidth * d) || 240;
      c.height = Math.round(c.clientHeight * d) || 260;
      c.getContext('2d').drawImage(iconCanvas, 0, 0, c.width, c.height);
    }
  } else if (shopTab === 'maps') {
    grid.innerHTML = catalog.maps.map(m => {
      const src = mapThumbs.get(m.id);
      return `<div class="shop-card ${shop.map === m.id ? 'on' : ''}"><img class="map-thumb" data-map="${m.id}" alt="" ${src ? `src="${src}"` : ''}><b>${escapeHtml(m.name)}</b><p>${escapeHtml(m.desc)}</p>${owned(m.id, m.price)}</div>`;
    }).join('');
    queueMapThumbs();
  } else {
    grid.innerHTML = catalog.items.map(it => `<div class="shop-card item"><div class="item-icon">${ITEM_ICONS[it.id] || ''}</div><b>${escapeHtml(it.name)}</b><p>${escapeHtml(it.desc)}</p><span class="have">持有 ×${shop.bag[it.id] || 0}</span><button class="btn buy" data-buy="${it.id}" ${balance < it.price ? 'disabled title="金幣不足"' : ''}>${coin(it.price)}</button></div>`).join('');
  }
}

$('.tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-shop-tab]');
  if (!b) return;
  ui();
  shopTab = b.dataset.shopTab;
  renderShop();
  $('#shop').scrollTop = 0;
});
$('#shop-grid').addEventListener('click', e => {
  const buyBtn = e.target.closest('[data-buy]');
  const eq = e.target.closest('[data-equip]');
  if (buyBtn && !buyBtn.disabled) { if (sound()) sfx.commit(); post({ type: 'buy', id: buyBtn.dataset.buy }); }
  else if (eq) { ui(); post({ type: 'equip', id: eq.dataset.equip }); }
});

// 地圖預覽圖：一個藏在畫面外的 renderer 實際畫一張，打開黑市時在背景一張一張產生，之後沿用
const mapThumbs = new Map();
let thumb = null;
function queueMapThumbs() {
  const id = catalog.maps.map(m => m.id).find(k => !mapThumbs.has(k));
  if (!id) return;
  setTimeout(() => {
    if (document.body.dataset.screen !== 'shop' || mapThumbs.has(id)) return;
    if (!thumb) {
      const c = document.createElement('canvas');
      c.style.cssText = 'position:fixed;left:-10000px;top:0;width:400px;height:250px;pointer-events:none';
      document.body.append(c);
      thumb = { c, r: createRenderer(c) };
      thumb.r.resize();
    }
    thumb.r.setMap(mapTheme(id));
    thumb.r.setSkin(lookOf(progress.shop.equipped));
    thumb.r.reset();
    for (let i = 0; i < 16; i++) thumb.r.frame(0.1, { mode: 'game', progress: 0.06, suspicion: 0, phase: 'sneak', guards: 1 });
    mapThumbs.set(id, thumb.c.toDataURL('image/jpeg', 0.82));
    const img = $(`#shop-grid img[data-map="${id}"]`);
    if (img) img.src = mapThumbs.get(id);
    queueMapThumbs();
  }, 30);
}

const fmtDate = iso => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};

function renderAchv() {
  const got = progress.achievements;
  $('#achv-count').textContent = `${catalog.achievements.filter(a => got[a.id]).length}/${catalog.achievements.length}`;
  // 解鎖的排前面，其餘照原本順序
  const list = [...catalog.achievements].sort((a, b) => (got[b.id] ? 1 : 0) - (got[a.id] ? 1 : 0));
  $('#achv-list').innerHTML = list.map(a => `
    <div class="achv ${got[a.id] ? '' : 'locked'}">
      <i class="badge-mark">${escapeHtml(a.name[0])}</i>
      <div><b>${escapeHtml(a.name)}</b><span>${escapeHtml(a.desc)}</span>${got[a.id] ? `<time>${fmtDate(got[a.id])}</time>` : ''}</div>
    </div>`).join('');
}

function drawLoot(c, item, colored = true) {
  lootRenderer.trophy(item.kind);
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.drawImage(lootCanvas, 0, 0, c.width, c.height);
  c.style.filter = colored ? item.filter || '' : 'brightness(0) opacity(0.55)';
}

function renderVault() {
  const col = progress.loot;
  $('#vault-count').textContent = `${catalog.loot.filter(l => col[l.id]).length}/${catalog.loot.length}`;
  const grid = $('#vault-grid');
  grid.innerHTML = '';
  // 傳說、稀有、普通分開排
  const order = { legendary: 0, rare: 1, common: 2 };
  for (const item of [...catalog.loot].sort((a, b) => order[a.rarity] - order[b.rarity])) {
    const got = col[item.id];
    const rar = catalog.rarity[item.rarity] || { name: '', color: '#B9B3A4' };
    const card = document.createElement('button');
    card.className = `loot-card${got ? '' : ' locked'}`;
    card.style.setProperty('--rar', rar.color);
    card.innerHTML = '<canvas width="140" height="140"></canvas><b></b><span class="rar"></span>';
    card.querySelector('b').textContent = got ? item.name : '？？？';
    card.querySelector('.rar').textContent = got ? `${rar.name} ×${got.count}` : rar.name;
    drawLoot(card.querySelector('canvas'), item, !!got);
    if (got) card.addEventListener('click', () => openViewer(item, got));
    else card.disabled = true;
    grid.append(card);
  }
}

function openViewer(item, got) {
  const rar = catalog.rarity[item.rarity] || { name: '', color: '#B9B3A4' };
  const v = $('#viewer');
  v.style.setProperty('--rar', rar.color);
  drawLoot($('#viewer-icon'), item);
  $('#viewer-rar').textContent = rar.name;
  $('#viewer-name').textContent = item.name;
  $('#viewer-desc').textContent = item.desc;
  $('#viewer-meta').textContent = `第一次偷到：${fmtDate(got.first)}　·　共 ${got.count} 件`;
  v.hidden = false;
  ui();
}
$('#viewer-close').addEventListener('click', () => { $('#viewer').hidden = true; });
$('#viewer').addEventListener('click', e => { if (e.target.id === 'viewer') $('#viewer').hidden = true; });

// 在黑市買東西解鎖成就時，跳一個小通知
let toastTimer = 0;
function toastAchievements(list = []) {
  if (!list.length) return;
  const el = $('#toast');
  el.innerHTML = list.map(a => `<p><i class="badge-mark">${escapeHtml(a.name[0])}</i><span><small>解鎖成就</small><b>${escapeHtml(a.name)}</b></span></p>`).join('');
  el.classList.add('show');
  if (sound()) sfx.achievement();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4200);
}

// ── 擴充主程式傳來的訊息 ──
addEventListener('message', ({ data: m }) => {
  if (!m || typeof m !== 'object') return;
  switch (m.type) {
    case 'init':
      prefs = { ...prefs, ...m.prefs };
      settings = { ...settings, ...m.settings };
      audioOwner = m.audioOwner !== false;
      music.setMuted(!sound());
      if (m.catalog) catalog = m.catalog;
      if (m.progress) applyProgress(m.progress);
      renderStats(m.stats);
      syncLobby();
      if (m.screen === 'game' && m.snap) { show('game'); setupGame(m.mode); applyState(m.snap, m.chips); }
      else if (m.screen === 'result' && m.result) { if (m.snap) view = m.snap.view; showResult(m.result, { fresh: false }); }
      else if (m.screen === 'rest' && m.rest) showRest(m.rest, { fresh: false });
      else toLobby(m.stats);
      break;
    case 'start':
      leaveRest();
      prefs = { ...prefs, minutes: m.minutes, mode: m.mode };
      syncLobby();
      renderer.reset();
      setupGame(m.mode);
      show('game');
      if (sound()) { music.start(); music.setTension(0); }
      subtitle('行動開始', m.used?.length ? `帶上：${m.used.join('、')}` : m.mode === 'demo' ? '保持專注，小偷就會前進。用下方按鈕假裝分心。' : '回去寫程式吧，小偷會自己前進。');
      break;
    case 'state':
      applyState(m.snap, m.chips);
      break;
    case 'event':
      onEvent(m.name, m.data);
      break;
    case 'result':
      showResult(m.result);
      renderStats(m.stats);
      break;
    case 'lobby':
      toLobby(m.stats);
      break;
    case 'rest':
      showRest(m.rest, { skipped: m.skipped });
      break;
    case 'settings':
      settings = { ...settings, ...m.settings };
      syncLobby();
      break;
    case 'progress':
      applyProgress(m.progress);
      break;
    case 'achievements':
      toastAchievements(m.list);
      break;
    case 'audio':
      audioOwner = !!m.owner;
      music.setMuted(!sound());
      if (!sound()) { music.stop(); restMusic.stop(); }
      break;
  }
});

// ── 畫面迴圈 ──
let last = performance.now();
function loop(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  // 休息時只畫安全屋，潛行場景先停著
  if (rest && document.body.dataset.screen === 'rest') restFrame(dt);
  else renderer.frame(dt, view);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
syncLobby();
post({ type: 'ready' });
