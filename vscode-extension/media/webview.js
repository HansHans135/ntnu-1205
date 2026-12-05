// 專注小偷 VS Code 版的畫面（webview）。只負責畫：遊戲規則跑在擴充主程式（extension.js），
// 這裡收到狀態就交給網頁版同一支 render.js 畫，收到事件就放特效和字幕。
// ./game/ 底下的檔案由 build.mjs 從網頁版 src/ 複製過來，不要直接改。
import { createRenderer } from './game/render.js';
import { mapTheme } from './game/maps.js';
import { music, sfx } from './game/music.js';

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
  requestAnimationFrame(() => { resizeQueued = false; renderer.resize(); });
};
addEventListener('resize', queueResize);
new ResizeObserver(queueResize).observe(document.body);

const TITLE_VIEW = { mode: 'title', progress: 0, suspicion: 0, phase: 'sneak' };
let view = TITLE_VIEW;
let prefs = { minutes: 25, mode: 'vscode', sound: false };
let settings = { leaveGraceSec: 90, idleMin: 5, countCommits: true };
let audioOwner = true;  // 側邊欄和大畫面同時開著時，只讓一邊出聲
let mode = 'vscode';
let subtitleTimer = 0;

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
  $('#st-loot').textContent = st.lootTotal ? `收藏櫃 ${st.loot}/${st.lootTotal}：每次打開金庫抽一件戰利品` : '';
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
const cache = new Map();
function put(sel, prop, value) {
  const key = `${sel}|${prop}`;
  if (cache.get(key) === value) return;
  cache.set(key, value);
  const el = $(sel);
  if (prop === 'text') el.textContent = value;
  else if (prop === 'class') el.className = value;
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
  put('#h-flow', 'text', h.flow ? '心流中・金幣 +20%' : h.streak >= 5 ? `連續專心 ${fmt(h.streak)} / ${fmt(h.flowAt)}` : '');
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
      subtitle('警衛起疑了', '小偷躲進陰影裡。回到程式碼上，讓他冷靜下來。', 'warn');
      break;
    case 'caught':
      if (sound()) sfx.alarm();
      renderer.caught();
      subtitle('被發現了', `警報響起，進度退回 ${fmt(Math.round(data.lost || 0))}`, 'danger');
      break;
    case 'alarm-end':
      subtitle('警報解除', '再試一次，這次別再分心。');
      break;
    case 'guard':
      if (data.added) subtitle('又一位警衛', `分心被注意到了，現在有 ${data.guards} 位警衛。`, 'warn');
      break;
    case 'flow':
      if (sound()) { sfx.achievement(); music.setFlow(true); }
      subtitle('進入心流', `連續專心 ${fmt(data.at)}，小偷全身發光。接下來的專注，金幣多 20%。`);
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

function toLobby(stats) {
  show('lobby');
  view = TITLE_VIEW;
  renderer.reset();
  music.setTension(0.05);
  music.setFlow(false);
  renderStats(stats);
  syncLobby();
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
      renderer.setMap(mapTheme(settings.map));
      renderStats(m.stats);
      syncLobby();
      if (m.screen === 'game' && m.snap) { show('game'); setupGame(m.mode); applyState(m.snap, m.chips); }
      else if (m.screen === 'result' && m.result) { if (m.snap) view = m.snap.view; showResult(m.result, { fresh: false }); }
      else toLobby(m.stats);
      break;
    case 'start':
      prefs = { ...prefs, minutes: m.minutes, mode: m.mode };
      syncLobby();
      renderer.reset();
      setupGame(m.mode);
      show('game');
      if (sound()) { music.start(); music.setTension(0); }
      subtitle('行動開始', m.mode === 'demo' ? '保持專注，小偷就會前進。用下方按鈕假裝分心。' : '回去寫程式吧，小偷會自己前進。');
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
    case 'settings':
      settings = { ...settings, ...m.settings };
      renderer.setMap(mapTheme(settings.map));
      syncLobby();
      break;
    case 'audio':
      audioOwner = !!m.owner;
      music.setMuted(!sound());
      if (!sound()) music.stop();
      break;
  }
});

// ── 畫面迴圈 ──
let last = performance.now();
function loop(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  renderer.frame(dt, view);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
syncLobby();
post({ type: 'ready' });
