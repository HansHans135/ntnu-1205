import { createEngine, SIGNAL_LABELS, computeCoins } from './game/engine.js';
import { createRenderer } from './game/render.js';
import { createVaultLock, TIME_LIMIT as VAULT_TIME } from './game/vault.js';
import { music, sfx } from './audio/music.js';
import { createCameraSensor } from './sensors/camera.js';
import { createMicSensor } from './sensors/mic.js';
import { createPhoneSensor } from './sensors/phone.js';
import { loadStats, recordSession, currentStreak } from './services/storage.js';
import { SKINS, ITEMS, loadShop, saveShop, balance, buy, equip, takeLoadout, skinLook } from './services/shop.js';
import { MAPS, mapTheme } from './game/maps.js';
import { LOOT, RARITY, rollLoot, addLoot, loadLoot, saveLoot } from './services/loot.js';
import { reportPayload, fetchReport } from './services/report.js';
import { startCommitWatcher } from './services/github.js';
import { fetchWanted, posterContext, stampArrest } from './services/wanted.js';
import { savePoster, listPosters, deletePoster, countPosters } from './services/gallery.js';
import { ACHIEVEMENTS, loadAchievements, unlockAchievements } from './services/achievements.js';
import QRCode from 'qrcode';

const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];
const params = new URLSearchParams(location.search);
const SPEED = Math.max(1, Number(params.get('speed')) || 1); // 測試用：?speed=20 快轉
const PREFS_KEY = 'focus-thief:prefs';

// ── 狀態 ──
const isTouch = matchMedia('(pointer: coarse)').matches;
const prefs = loadPrefs();
let screen = 'title';
let engine = null;
let sensors = {};
let demoSignals = { phone: false, away: false, noise: false, appSwitch: false };
let stopCommits = null;
let logicTimer = null;
let lastLogic = 0;
let result = null;
let typing = 0;
let subtitleTimer = 0;
let snaps = null;   // 鏡頭模式的隨機截圖（專注／抬頭），感測器關掉後還要用
let poster = null;  // 通緝令／逮捕通知單：{ id, at, kind, status, result }
let viewing = null; // 全螢幕檢視中的海報：{ id?, kind, image }
let vault = null;   // 金庫密碼鎖小遊戲：{ lock, resolve, ending }

const canvas = $('#scene');
const renderer = createRenderer(canvas);
renderer.resize();
// 手機轉向、網址列收合、LINE/IG 內建瀏覽器時 window resize 可能太早觸發或根本不觸發，
// canvas 像素尺寸沒跟上就會被 CSS 拉伸變形，所以直接觀察 canvas 本身的尺寸
let resizeQueued = false;
const queueResize = () => {
  if (resizeQueued) return;
  resizeQueued = true;
  requestAnimationFrame(() => { resizeQueued = false; renderer.resize(); });
};
if ('ResizeObserver' in window) new ResizeObserver(queueResize).observe(canvas);
addEventListener('resize', queueResize);
addEventListener('orientationchange', () => setTimeout(queueResize, 300));
window.visualViewport?.addEventListener('resize', queueResize);
renderer.onLightning(() => sfx.thunder());
renderer.setSkin(skinLook(loadShop().equipped));
renderer.setMap(mapTheme(loadShop().map));

function loadPrefs() {
  const def = { mode: isTouch ? 'phone' : 'camera', minutes: 25, repo: '', mic: true, wanted: true, muted: false };
  try { return { ...def, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return def; }
}
function savePrefs() {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* 忽略 */ }
}

// ── 畫面切換 ──
function show(name) {
  screen = name;
  for (const s of $$('.screen')) s.toggleAttribute('data-active', s.id === `screen-${name}`);
}

function refreshTitleStats() {
  const s = loadStats();
  $('#shop-balance').textContent = balance(s.coins, loadShop()).toLocaleString();
  $('[data-stat=coins]').textContent = s.coins.toLocaleString();
  $('[data-stat=streak]').textContent = `${currentStreak(s)} 天`;
  $('[data-stat=heists]').textContent = s.heists;
  $('[data-stat=focus]').textContent = `${Math.floor(s.totalFocusSec / 60)} 分`;
  $('#archive-count').textContent = `${Object.keys(loadAchievements()).length}/${ACHIEVEMENTS.length}`;
}

// ── 簡報設定 ──
function syncBriefing() {
  for (const b of $$('.mode')) b.setAttribute('aria-checked', String(b.dataset.mode === prefs.mode));
  for (const b of $$('.durations button')) b.setAttribute('aria-pressed', String(Number(b.dataset.min) === prefs.minutes));
  $('#repo').value = prefs.repo;
  $('#use-mic').checked = prefs.mic;
  $('#mic-toggle').hidden = prefs.mode !== 'camera';
  $('#use-wanted').checked = prefs.wanted;
  $('#wanted-toggle').hidden = prefs.mode !== 'camera';
}
$$('.mode').forEach(b => b.addEventListener('click', () => {
  prefs.mode = b.dataset.mode;
  if (prefs.mode === 'demo' && prefs.minutes > 5) prefs.minutes = 1;
  savePrefs(); syncBriefing(); sfx.ui();
}));
$$('.durations button').forEach(b => b.addEventListener('click', () => {
  prefs.minutes = Number(b.dataset.min); savePrefs(); syncBriefing(); sfx.ui();
}));
$('#repo').addEventListener('change', e => { prefs.repo = e.target.value.trim(); savePrefs(); });
$('#use-mic').addEventListener('change', e => { prefs.mic = e.target.checked; savePrefs(); });
$('#use-wanted').addEventListener('change', e => { prefs.wanted = e.target.checked; savePrefs(); });

// ── 準備畫面 ──
function prep({ title, text = '', visual = 'spinner', actions = [] }) {
  show('prep');
  $('#prep-title').textContent = title;
  $('#prep-text').innerHTML = text;
  $('#prep-visual').innerHTML = visual === 'spinner' ? '<div class="spinner"></div>'
    : visual === 'phone' ? '<div class="phone-flip"></div>'
    : visual.startsWith('count:') ? `<div class="count">${visual.slice(6)}</div>` : '';
  const box = $('#prep-actions');
  box.innerHTML = '';
  for (const a of actions) {
    const b = document.createElement('button');
    b.className = `btn ${a.primary ? 'primary' : ''} wide`;
    b.textContent = a.label;
    b.addEventListener('click', a.onClick);
    box.appendChild(b);
  }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
let prepToken = 0;

async function startHeist() {
  const token = ++prepToken;
  const mode = prefs.mode;
  music.start();
  music.setTension(0.1);
  sensors = {};
  demoSignals = { phone: false, away: false, noise: false, appSwitch: false };

  try {
    if (mode === 'camera') {
      const cam = createCameraSensor({ snapshots: prefs.wanted });
      prep({ title: '啟動監視系統', text: '請允許使用鏡頭。畫面只在這台裝置上分析。' });
      await cam.start(msg => { if (msg && token === prepToken) $('#prep-text').textContent = msg; });
      sensors.camera = cam;
      if (prefs.mic) await startMic(token);
    } else if (mode === 'phone') {
      const ph = createPhoneSensor();
      const granted = await ph.requestPermission();
      await ph.start();
      sensors.phone = ph;
      const ok = await waitFaceDown(ph, granted, token);
      if (!ok) return;
    }
  } catch (e) {
    if (token !== prepToken) return;
    stopSensors();
    return prep({
      title: '感測器無法啟動',
      text: `${friendlyError(e)}<br>可以改用示範模式繼續。`,
      visual: '',
      actions: [
        { label: '改用示範模式', primary: true, onClick: () => { prefs.mode = 'demo'; savePrefs(); startHeist(); } },
        { label: '返回簡報', onClick: () => { show('briefing'); } },
      ],
    });
  }
  if (token !== prepToken) return;
  begin(mode);
}

function friendlyError(e) {
  const n = e?.name || '';
  if (n === 'NotAllowedError') return '權限被拒絕了，請在瀏覽器網址列旁重新允許。';
  if (n === 'NotFoundError') return '找不到鏡頭或麥克風。';
  if (!window.isSecureContext) return '手機上必須用 HTTPS 才能使用鏡頭與感測器。';
  return `發生錯誤：${e?.message || e}`;
}

async function startMic(token) {
  const mic = createMicSensor();
  try {
    await mic.start();
  } catch {
    return; // 沒有麥克風就只用鏡頭
  }
  sensors.mic = mic;
  for (let i = 3; i > 0; i--) {
    if (token !== prepToken) return;
    prep({ title: '量測環境底噪', text: '請保持安靜幾秒鐘。', visual: `count:${i}` });
    await wait(1000);
  }
  while (mic.calibrating) await wait(100);
}

async function waitFaceDown(ph, granted, token) {
  return new Promise(resolve => {
    let downFor = 0, done = false;
    const finish = ok => { if (done) return; done = true; clearInterval(iv); resolve(ok); };
    const skip = { label: '沒有感測器，只偵測切換 App', onClick: () => finish(true) };
    const back = { label: '返回簡報', onClick: () => { finish(false); stopSensors(); show('briefing'); } };
    prep({
      title: '把手機蓋下',
      text: '螢幕朝下放在桌上，行動就會開始。<br>拿起來或切到別的 App，警衛就會發現你。',
      visual: 'phone',
      actions: granted ? [back] : [skip, back],
    });
    const started = performance.now();
    const iv = setInterval(() => {
      if (token !== prepToken) return finish(false);
      if (ph.faceDown) downFor += 0.1; else downFor = 0;
      if (downFor >= 1.2) {
        if (navigator.vibrate) navigator.vibrate(60);
        finish(true);
      }
      // 等了幾秒都沒有方向資料，提供略過選項
      if (!ph.hasOrientation && performance.now() - started > 2500 && $('#prep-actions').children.length < 2) {
        prep({ title: '把手機蓋下', text: '這台裝置沒有回報方向感測資料。', visual: 'phone', actions: [skip, back] });
      }
    }, 100);
  });
}

// ── 開始行動 ──
function begin(mode) {
  // 商店道具：背包裡每種自動帶一個進這場
  const loadout = takeLoadout(loadShop());
  saveShop(loadout.shop);
  engine = createEngine({ goalSec: prefs.minutes * 60, mode, perks: loadout.perks });
  renderer.reset();
  result = null;
  poster = null;
  snaps = mode === 'camera' && prefs.wanted ? sensors.camera?.snapshots : null;
  engine.on(onEngineEvent);
  show('game');
  setupHud(mode);
  subtitle('行動開始', loadout.used.length ? `帶上了${loadout.used.join('、')}。保持專注，小偷就會前進。` : '保持專注，小偷就會前進。');
  if (prefs.repo || mode !== 'demo') {
    stopCommits = startCommitWatcher({
      repo: prefs.repo,
      since: new Date(),
      onNew: n => engine?.addCommits(n),
    });
  }
  lastLogic = performance.now();
  logicTimer = setInterval(logicTick, 100);
  window.__ft = { engine, renderer, demoSignals, get poster() { return poster; }, get vault() { return vault?.lock; } };
}

function setupHud(mode) {
  const feed = $('#feed');
  $('#demo-pad').hidden = mode !== 'demo';
  feed.hidden = mode === 'demo';
  feed.classList.toggle('compact', mode !== 'camera');
  $('#mic-meter').hidden = !sensors.mic;
  $('#feed-text').textContent = mode === 'camera' ? (snaps ? 'LOCAL · 通緝令截圖' : 'LOCAL · 不上傳') : '手機感測中';
  $('#hud-goal').textContent = `/ ${fmt(prefs.minutes * 60)}`;
  const meter = $('#hud-meter');
  meter.innerHTML = '<i></i>'.repeat(20);
  hudCache.clear();
  updateHud();
}

function currentSignals() {
  const s = { ...demoSignals };
  for (const sen of Object.values(sensors)) {
    for (const [k, v] of Object.entries(sen.signals || {})) s[k] = s[k] || v;
  }
  return s;
}

function logicTick() {
  if (!engine || engine.state.finished) return;
  const now = performance.now();
  let dt = (now - lastLogic) / 1000;
  lastLogic = now;
  // 手機切到別的 App 時 JS 會被暫停，回來時把空白的時間補算成「切換 App」
  if (dt > 1.5 && engine.state.mode === 'phone') {
    let left = dt;
    while (left > 0 && !engine.state.finished) {
      const step = Math.min(0.25, left);
      engine.tick(step, { appSwitch: true });
      left -= step;
    }
    return;
  }
  dt = Math.min(dt, 1.5) * SPEED;
  // 快轉時拆成小步，避免跳過門檻事件
  while (dt > 0 && !engine.state.finished) {
    const step = Math.min(0.1, dt);
    engine.tick(step, currentSignals());
    dt -= step;
  }
  checkWanted();
}

// 剩 30 秒時才送去做通緝令：海報的代號、風格、危險等級都看玩法數字，太早送每張都長一樣
// 目標不到一分鐘就在 80% 時做
function checkWanted() {
  const s = engine.state;
  if (!snaps?.focus || poster || s.finished) return;
  const due = s.goalSec > 60 ? s.goalSec - s.focusSec <= 30 : s.focusSec >= s.goalSec * 0.8;
  if (due) makePoster('wanted');
}

function makePoster(kind) {
  const s = engine.state;
  const stats = { ...reportPayload(s), coins: s.finished ? s.coins : computeCoins({ ...s, success: false }) };
  const now = new Date();
  const p = { id: `p${now.getTime()}`, at: now.toISOString(), kind, status: 'pending', result: null };
  poster = p;
  if (sensors.camera) sensors.camera.snapping = false; // 通緝令已經在做，不用再截圖、跑臉部模型
  const context = posterContext(currentStreak(loadStats()));
  finishPoster(p, fetchWanted({ kind, stats, focusImage: snaps.focus, upImage: snaps.up, context }));
}

function finishPoster(p, job) {
  p.job = job;
  job.then(r => {
    if (poster !== p || p.job !== job) return;
    p.status = 'done';
    p.result = r;
    syncPoster();
    keepPoster(p);
  });
  syncPoster();
}

// 撤退：不重新生成，直接在已經做好（或做好之後）的通緝令蓋上「落網」章
function arrestPoster() {
  const p = poster;
  p.kind = 'arrest';
  p.status = 'pending';
  finishPoster(p, p.job.then(async r => ({ ...r, image: await stampArrest(r.image) })));
}

// 做好的海報收進圖庫；撤退蓋章後用同一個 id 覆蓋
function keepPoster(p) {
  const r = p.result;
  savePoster({
    id: p.id, at: p.at, kind: p.kind, image: r.image, source: r.source,
    alias: r.alias || '', themeName: r.profile?.themeName || '', crime: r.crime || '',
  }).then(async ok => {
    if (ok) announce(unlockAchievements({ posters: await countPosters() }));
  });
}

const POSTER_LABEL = { wanted: '通緝令', arrest: '逮捕通知單' };
function syncPoster() {
  const box = $('#res-poster');
  box.hidden = !poster;
  if (!poster) return;
  const done = poster.status === 'done';
  box.classList.toggle('pending', !done);
  const r = poster.result;
  $('#res-poster-label').textContent = done
    ? `${POSTER_LABEL[poster.kind]}・${r.profile?.themeName ?? ''}${r.alias ? `\n代號 ${r.alias}` : ''}`
    : `${POSTER_LABEL[poster.kind]}製作中…`;
  const img = $('#res-poster-img');
  if (done) img.src = poster.result.image;
  else img.removeAttribute('src');
  img.alt = POSTER_LABEL[poster.kind];
}

function openPoster() {
  if (poster?.status !== 'done') return;
  openPosterView({ kind: poster.kind, image: poster.result.image });
}

// fromGallery：從圖庫打開的才有「刪除」
function openPosterView(entry, fromGallery = false) {
  viewing = entry;
  const { image } = entry;
  $('#poster-view-img').src = image;
  const a = $('#poster-download');
  a.href = image;
  a.download = `focus-thief-${entry.kind}.${image.startsWith('data:image/png') ? 'png' : 'jpg'}`;
  $('#poster-share').hidden = !navigator.canShare;
  $('#poster-delete').hidden = !fromGallery;
  $('#poster-view').hidden = false;
}

// 手機上用系統分享，可以直接丟到 IG 限時動態
async function sharePoster() {
  const { image, kind } = viewing || {};
  if (!image) return;
  try {
    const blob = await (await fetch(image)).blob();
    const file = new File([blob], `focus-thief-${kind}.${blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: blob.type });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: '專注小偷' });
  } catch { /* 使用者取消分享 */ }
}

function onEngineEvent(type, data) {
  switch (type) {
    case 'hide':
      sfx.hide();
      subtitle('警衛起疑了', '小偷躲進陰影裡。回到工作上，讓他冷靜下來。', 'warn');
      break;
    case 'caught':
      sfx.alarm();
      renderer.caught();
      navigator.vibrate?.([200, 80, 200]);
      if (data.decoy) subtitle('替身玩偶擋下了', '警衛抓到的是玩偶，進度沒有退回。', 'warn');
      else subtitle('被發現了', `警報響起，進度退回 ${fmt(Math.round(data.lost))}`, 'danger');
      break;
    case 'alarm-end':
      subtitle('警報解除', '再試一次，這次別再分心。');
      break;
    case 'lockpick':
      sfx.lockpick();
      renderer.lockpick();
      subtitle('開鎖器', '警衛的注意力被引開了。');
      break;
    case 'guard':
      if (data.added) subtitle('又一位警衛', `分心被注意到了，懷疑度上升。現在有 ${data.guards} 位警衛。`, 'warn');
      break;
    case 'flow':
      sfx.achievement();
      music.setFlow(true);
      subtitle('進入心流', `連續專心 ${fmt(data.at)}，小偷全身發光。接下來的專注，金幣多 20%。`);
      break;
    case 'flow-end':
      music.setFlow(false);
      subtitle('心流中斷', '分心了。再連續專心一段時間，就能回到心流。', 'warn');
      break;
    case 'commit':
      sfx.commit();
      if (data.knocked) {
        sfx.lockpick();
        subtitle('偵測到新 commit', `獲得開鎖器 ×${data.n}，還順手打暈了 ${data.knocked} 位警衛！`);
      } else {
        subtitle('偵測到新 commit', `獲得開鎖器 ×${data.n}`);
      }
      break;
    case 'finish':
      endHeist(data.success);
      break;
  }
}

function subtitle(head, text, tone = '') {
  const el = $('#subtitle');
  el.className = `subtitle show ${tone}`;
  el.innerHTML = `<small>${head}</small>${text}`;
  clearTimeout(subtitleTimer);
  subtitleTimer = setTimeout(() => el.classList.remove('show'), 3600);
}

const fmt = sec => {
  sec = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
};

// HUD 每一幀都會跑，但只有值真的變了才寫進 DOM，避免每幀觸發樣式重算
const hudCache = new Map();
function put(sel, prop, value) {
  const key = `${sel}|${prop}`;
  if (hudCache.get(key) === value) return;
  hudCache.set(key, value);
  const el = $(sel);
  if (prop === 'text') el.textContent = value;
  else if (prop === 'class') el.className = value;
  else if (prop === 'disabled') el.disabled = value;
  else el.style.setProperty(prop, value);
}

function updateHud() {
  const s = engine.state;
  put('#hud-time', 'text', fmt(s.focusSec));
  put('#hud-route', 'width', `${((s.focusSec / s.goalSec) * 100).toFixed(1)}%`);
  put('#hud-susp', 'text', String(Math.round(s.suspicion)));
  const lit = Math.round(s.suspicion / 5);
  if (hudCache.get('meter') !== lit) {
    hudCache.set('meter', lit);
    $$('#hud-meter i').forEach((el, i) => {
      el.className = i < lit ? `on ${i >= 13 ? 'hot' : i >= 8 ? 'warn' : ''}` : '';
    });
  }
  const tone = s.phase === 'alarm' ? 'hot' : s.phase === 'hide' ? 'warn' : '';
  put('.hud-alert', 'class', `hud-alert ${tone}`);
  put('#hud-status', 'class', `status ${tone}`);
  put('#hud-status', 'text', s.phase === 'alarm' ? '警報' : s.phase === 'hide' ? '躲藏中' : s.distracted ? '停止前進' : '潛行中');
  put('#hud-picks', 'text', String(s.lockpicks));
  put('#hud-guards', 'text', `警衛 ×${s.guards}`);
  // 心流：還沒進入時顯示連續專心的計時，進入後變成金色徽章
  put('#hud-flow', 'text', s.flow ? '心流中 · 金幣 +20%' : s.streak >= 5 ? `連續專心 ${fmt(s.streak)} / ${fmt(s.flowAt)}` : '');
  put('#hud-flow', 'class', s.flow ? 'flow-badge mono on' : 'flow-badge mono');
  put('[data-action=lockpick]', 'disabled', s.lockpicks <= 0 || s.phase === 'alarm');
  put('#hud-coins', 'text', String(computeCoins({ focusSec: s.focusSec, success: false, commits: s.commits, caught: s.caught, flowSec: s.flowSec })));

  // 目前生效中的分心
  const chips = s.active.map(k => `<span>${SIGNAL_LABELS[k]}</span>`);
  if (s.awaySec > 0 && !s.active.includes('away')) chips.push(`<span class="grace">離開座位 ${Math.ceil(6 - s.awaySec)}</span>`);
  const html = chips.join('');
  if (hudCache.get('distract') !== html) {
    hudCache.set('distract', html);
    $('#distract').innerHTML = html;
  }

  for (const b of $$('.demo-pad [data-signal]')) b.classList.toggle('on', !!demoSignals[b.dataset.signal]);
  if (sensors.mic) {
    put('#mic-meter i', 'width', `${Math.round(sensors.mic.level * 100)}%`);
    put('#mic-meter i', 'class', sensors.mic.signals.noise ? 'loud' : '');
  }
  if (sensors.camera) drawFeed();
  if (sensors.phone && !sensors.phone.hasOrientation) $('#feed-text').textContent = '只偵測切換 App';
}

// 監視器畫面：影像直接用 <video> 顯示（鏡像、灰階交給 CSS 由 GPU 處理），
// canvas 只疊偵測框與掃描線，而且只在辨識結果更新時重畫（一秒幾次，不是每幀）
const feedCtx = $('#feed-canvas').getContext('2d');
let feedDets = null;
function drawFeed() {
  const cam = sensors.camera;
  const v = cam.video;
  if (!v.isConnected) $('#feed').prepend(v);
  if (v.readyState < 2 || cam.detections === feedDets) return;
  feedDets = cam.detections;
  const c = feedCtx.canvas;
  feedCtx.clearRect(0, 0, c.width, c.height);
  feedCtx.save();
  feedCtx.translate(c.width, 0);
  feedCtx.scale(-1, 1);
  const kx = c.width / v.videoWidth, ky = c.height / v.videoHeight;
  for (const d of feedDets) {
    if (d.label !== 'cell phone' && d.label !== 'person') continue;
    const phone = d.label === 'cell phone';
    feedCtx.strokeStyle = phone ? '#e5384a' : 'rgba(143,182,232,0.9)';
    feedCtx.lineWidth = phone ? 2 : 1;
    const { originX, originY, width, height } = d.box;
    feedCtx.strokeRect(originX * kx, originY * ky, width * kx, height * ky);
  }
  feedCtx.restore();
  for (const d of feedDets) {
    if (d.label !== 'cell phone' && d.label !== 'person') continue;
    const { originX, originY, width } = d.box;
    feedCtx.fillStyle = d.label === 'cell phone' ? '#e5384a' : 'rgba(143,182,232,0.9)';
    feedCtx.font = '500 14px "JetBrains Mono", monospace';
    feedCtx.fillText(`${d.label === 'cell phone' ? 'PHONE' : 'PERSON'} ${Math.round(d.score * 100)}`, c.width - (originX + width) * kx + 4, originY * ky + 16);
  }
  // 掃描線
  feedCtx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = 0; y < c.height; y += 3) feedCtx.fillRect(0, y, c.width, 1);
}

// ── 結算 ──
function stopSensors() {
  for (const s of Object.values(sensors)) s.stop?.();
  sensors = {};
}

async function endHeist(success) {
  clearInterval(logicTimer);
  stopCommits?.();
  stopCommits = null;
  stopSensors();
  const s = engine.state;
  // 失敗就在剩 30 秒時做好的通緝令蓋「落網」章；還沒做（提早撤退或沒截到圖）就現在補做
  if (snaps?.focus && screen === 'game') {
    if (!poster) makePoster(success ? 'wanted' : 'arrest');
    else if (!success) arrestPoster();
  }
  // 成功的話先玩金庫密碼鎖，獎勵金幣算進這場再存戰績；中途回首頁也照樣存
  const lock = success ? await playVault() : null;
  if (lock) engine.addVaultBonus(lock.bonus, lock.perfect);
  const { streakUp, stats } = recordSession({ ...s });
  const achievements = unlockAchievements({ s: { ...s }, stats, posters: await countPosters(), hour: new Date().getHours() });
  // 打開金庫就抽一件戰利品，收進檔案室的收藏櫃
  let loot = null;
  if (success) {
    const item = rollLoot({ focusSec: s.focusSec, caught: s.caught });
    const r = addLoot(loadLoot(), item.id);
    saveLoot(r.col);
    loot = { item, isNew: r.isNew };
  }
  result = { payload: reportPayload(s), streakUp, stats, achievements, lock, loot };
  if (screen !== 'game') return;
  music.setTension(0);
  music.setFlow(false);
  if (success) {
    renderer.vaultOpened();
    sfx.vault();
  }
  await wait(success ? 2400 : 600);
  if (screen !== 'game') return;
  showResult(success);
}

// ── 金庫密碼鎖小遊戲 ──
const dialCanvas = $('#vault-dial');
const dialCtx = dialCanvas.getContext('2d');

function playVault() {
  return new Promise(resolve => {
    vault = { lock: createVaultLock(), resolve, ending: false };
    const dpr = Math.min(2, devicePixelRatio || 1);
    dialCanvas.width = dialCanvas.height = Math.round(300 * dpr);
    vaultHint(isTouch ? '指針進到金色區域時，點一下' : '指針進到金色區域時，按<kbd>空白鍵</kbd>或點一下');
    $('#subtitle').classList.remove('show');
    $('#screen-game').classList.add('vaulting');
    $('#vault-game').hidden = false;
    music.setTension(0.3);
  });
}

function vaultHint(html, tone = '') {
  const p = $('#vault-hint');
  p.className = tone;
  p.innerHTML = html;
}

function pressVault() {
  if (!vault || vault.ending) return;
  const { lock } = vault;
  const r = lock.press();
  const s = lock.state;
  if (r === 'hit' || r === 'open') {
    sfx.tumbler(s.index - 1);
    navigator.vibrate?.(30);
  }
  if (r === 'hit') vaultHint(`解開第 ${s.index} 道鎖，換方向轉`, 'good');
  if (r === 'miss') {
    sfx.miss();
    navigator.vibrate?.([20, 40, 20]);
    vaultHint('沒對準，金色區域變寬了', 'bad');
    const el = $('#vault-game');
    el.classList.remove('shake');
    void el.offsetWidth; // 重新觸發動畫
    el.classList.add('shake');
  }
  if (r === 'open') endVault();
}

function endVault() {
  const v = vault;
  v.ending = true;
  const { lock } = v;
  vaultHint(lock.opened
    ? `金庫解鎖！獎勵 +${lock.bonus} 金幣${lock.perfect ? '・完美' : ''}`
    : `時間到，小偷硬撬開了金庫。獎勵 +${lock.bonus} 金幣`, 'good');
  setTimeout(() => {
    if (vault !== v) return;
    closeVault();
    v.resolve(lock);
  }, 1100);
}

function closeVault() {
  vault = null;
  $('#vault-game').hidden = true;
  $('#screen-game').classList.remove('vaulting');
}

// 轉盤：0 度在正上方、順時針；金色區域是要對準的刻度
function drawDial() {
  const { lock } = vault;
  const s = lock.state;
  const g = dialCtx, W = dialCanvas.width;
  const rad = a => (a - 90) * Math.PI / 180;
  g.clearRect(0, 0, W, W);
  g.save();
  g.translate(W / 2, W / 2);
  g.scale(W / 300, W / 300);
  // 外圈
  g.beginPath(); g.arc(0, 0, 140, 0, Math.PI * 2);
  g.fillStyle = '#0b0e16'; g.fill();
  g.strokeStyle = 'rgba(235,229,214,0.28)'; g.lineWidth = 1.5; g.stroke();
  // 目標區域
  const hot = lock.inZone();
  g.beginPath();
  g.arc(0, 0, 121, rad(s.target - s.width / 2), rad(s.target + s.width / 2));
  g.strokeStyle = hot ? '#f1c46b' : 'rgba(217,164,65,0.55)';
  g.lineWidth = 22;
  g.shadowColor = 'rgba(241,196,107,0.8)';
  g.shadowBlur = hot ? 18 : 0;
  g.stroke();
  g.shadowBlur = 0;
  // 刻度
  for (let i = 0; i < 60; i++) {
    const a = rad(i * 6), long = i % 5 === 0;
    g.beginPath();
    g.moveTo(Math.cos(a) * (long ? 108 : 114), Math.sin(a) * (long ? 108 : 114));
    g.lineTo(Math.cos(a) * 130, Math.sin(a) * 130);
    g.strokeStyle = long ? 'rgba(235,229,214,0.7)' : 'rgba(235,229,214,0.3)';
    g.lineWidth = long ? 2 : 1;
    g.stroke();
  }
  // 中間的旋鈕
  const knob = g.createRadialGradient(-20, -24, 6, 0, 0, 78);
  knob.addColorStop(0, '#3a3f4b');
  knob.addColorStop(1, '#12151d');
  g.beginPath(); g.arc(0, 0, 78, 0, Math.PI * 2);
  g.fillStyle = knob; g.fill();
  g.strokeStyle = 'rgba(235,229,214,0.18)'; g.lineWidth = 1; g.stroke();
  // 已解開的鎖
  for (let i = 0; i < 3; i++) {
    g.beginPath(); g.arc((i - 1) * 22, 34, 6, 0, Math.PI * 2);
    g.fillStyle = i < s.index ? '#d9a441' : 'rgba(235,229,214,0.12)';
    g.fill();
  }
  // 指針
  const a = rad(s.angle);
  g.beginPath();
  g.moveTo(Math.cos(a) * -18, Math.sin(a) * -18);
  g.lineTo(Math.cos(a) * 134, Math.sin(a) * 134);
  g.strokeStyle = hot ? '#fff6dc' : '#ebe5d6';
  g.lineWidth = 3;
  g.lineCap = 'round';
  g.stroke();
  g.beginPath(); g.arc(0, 0, 9, 0, Math.PI * 2);
  g.fillStyle = '#ebe5d6'; g.fill();
  g.restore();
  $('#vault-time').style.transform = `scaleX(${Math.max(0, 1 - s.elapsed / VAULT_TIME)})`;
}

// ── 成就 ──
const toastQueue = [];
function announce(list) {
  if (!list.length) return;
  if (screen === 'result') appendAchievements(list);
  for (const a of list) toastQueue.push(a);
  if (toastQueue.length === list.length) nextToast();
}
function nextToast() {
  const a = toastQueue[0];
  const el = $('#toast');
  if (!a) return el.classList.remove('show');
  sfx.achievement();
  el.innerHTML = `<i class="badge-mark">${a.name[0]}</i><span><small>ACHIEVEMENT</small>${a.name}</span>`;
  el.classList.add('show');
  setTimeout(() => {
    toastQueue.shift();
    el.classList.remove('show');
    setTimeout(nextToast, 400);
  }, 2600);
}
function appendAchievements(list) {
  const box = $('#res-achv');
  for (const a of list) {
    const span = document.createElement('span');
    span.title = a.desc;
    span.innerHTML = `<i class="badge-mark">${a.name[0]}</i>成就解鎖・${a.name}`;
    box.append(span);
  }
}

// ── 檔案室：成就與通緝令圖庫 ──
let archiveTab = 'achievements';
const fmtDate = iso => {
  const d = new Date(iso);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function openArchive(tab = archiveTab) {
  archiveTab = tab;
  $('#qr-panel').classList.remove('open');
  show('archive');
  for (const b of $$('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  for (const el of $$('[data-panel]')) el.hidden = el.dataset.panel !== tab;
  renderAchievements();
  renderLoot();
  listPosters().then(renderPosters);
}

// ── 戰利品：結算顯示、收藏櫃 ──
// 預覽圖共用一個離屏 renderer 畫好再貼上；同形狀的寶物用 CSS 濾鏡換顏色
const lootCanvas = document.createElement('canvas');
lootCanvas.width = lootCanvas.height = 200;
const lootRenderer = createRenderer(lootCanvas);
function drawLootIcon(c, item, colored = true) {
  lootRenderer.trophy(item.kind);
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.drawImage(lootCanvas, 0, 0, c.width, c.height);
  c.style.filter = colored ? item.filter : '';
}

function showLoot(loot) {
  const box = $('#res-loot');
  box.hidden = !loot;
  if (!loot) return;
  const { item, isNew } = loot;
  const rar = RARITY[item.rarity];
  box.style.setProperty('--rar', rar.color);
  $('#res-loot-name').textContent = item.name;
  $('#res-loot-rarity').textContent = `${rar.name}${isNew ? '・新收藏' : ''}`;
  $('#res-loot-desc').textContent = item.desc;
  drawLootIcon($('#res-loot-icon'), item);
}

function renderLoot() {
  const col = loadLoot();
  $('#tab-loot-count').textContent = `${Object.keys(col).length}/${LOOT.length}`;
  const grid = $('#loot-grid');
  grid.innerHTML = '';
  for (const item of LOOT) {
    const got = col[item.id];
    const rar = RARITY[item.rarity];
    const card = document.createElement('div');
    card.className = `loot-card${got ? '' : ' locked'}`;
    card.style.setProperty('--rar', rar.color);
    card.innerHTML = '<canvas width="160" height="160"></canvas><b></b><span class="rar mono"></span><p></p>';
    card.querySelector('b').textContent = got ? item.name : '？？？';
    card.querySelector('.rar').textContent = got ? `${rar.name} · ×${got.count}` : rar.name;
    card.querySelector('p').textContent = got ? item.desc : '還沒偷到';
    drawLootIcon(card.querySelector('canvas'), item, !!got);
    grid.append(card);
  }
}

function renderAchievements() {
  const got = loadAchievements();
  $('#tab-achv-count').textContent = `${Object.keys(got).length}/${ACHIEVEMENTS.length}`;
  $('#achv-grid').innerHTML = ACHIEVEMENTS.map(a => `
    <div class="achv ${got[a.id] ? '' : 'locked'}">
      <i class="badge-mark">${a.name[0]}</i>
      <div><b>${a.name}</b><span>${a.desc}</span>${got[a.id] ? `<time>${fmtDate(got[a.id])}</time>` : ''}</div>
    </div>`).join('');
}

function renderPosters(list) {
  $('#tab-poster-count').textContent = String(list.length);
  $('#poster-empty').hidden = list.length > 0;
  const grid = $('#poster-grid');
  grid.innerHTML = '';
  for (const p of list) {
    const b = document.createElement('button');
    b.className = `poster-card ${p.kind}`;
    b.innerHTML = '<img alt="" loading="lazy" /><b></b><span></span>';
    b.querySelector('img').src = p.image;
    // 代號、主題來自 AI，一律用 textContent
    b.querySelector('b').textContent = `${POSTER_LABEL[p.kind] || '通緝令'}${p.themeName ? `・${p.themeName}` : ''}`;
    b.querySelector('span').textContent = `${fmtDate(p.at)}${p.alias ? ` · ${p.alias}` : ''}`;
    b.addEventListener('click', () => openPosterView(p, true));
    grid.append(b);
  }
}

async function removeViewing() {
  if (!viewing?.id) return;
  await deletePoster(viewing.id);
  $('#poster-view').hidden = true;
  viewing = null;
  renderPosters(await listPosters());
}

// ── 金幣商店：外觀與道具 ──
let shopTab = 'skins';
// 卡片上的外觀預覽：共用一個離屏 renderer 畫好再貼到各卡片的 canvas
const iconCanvas = document.createElement('canvas');
iconCanvas.width = 240;
iconCanvas.height = 260;
const iconRenderer = createRenderer(iconCanvas);
const ITEM_ICONS = {
  lockpick: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><circle cx="9" cy="16" r="5"/><path d="M14 16h14M23 16v4M27 16v3"/></svg>',
  decoy: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><circle cx="16" cy="8" r="4"/><path d="M16 12v10M10 15l6 2 6-2M12 29l4-7 4 7M7 6l2 2M25 6l-2 2"/></svg>',
};
const coinPrice = price => `<span class="coin"></span>${price}`;

function openShop(tab = shopTab) {
  shopTab = tab;
  $('#qr-panel').classList.remove('open');
  show('shop');
  for (const b of $$('[data-shop-tab]')) b.setAttribute('aria-selected', String(b.dataset.shopTab === tab));
  for (const el of $$('[data-shop-panel]')) el.hidden = el.dataset.shopPanel !== tab;
  renderShop();
}

function renderShop() {
  const shop = loadShop();
  const money = balance(loadStats().coins, shop);
  $('#shop-coins').textContent = money.toLocaleString();
  $('#shop-skin-count').textContent = `${SKINS.filter(k => shop.owned.includes(k.id)).length}/${SKINS.length}`;
  $('#shop-map-count').textContent = `${MAPS.filter(m => shop.owned.includes(m.id)).length}/${MAPS.length}`;
  $('#shop-bag-count').textContent = String(Object.values(shop.bag).reduce((a, b) => a + b, 0));

  $('#shop-skins').innerHTML = SKINS.map(k => {
    const owned = shop.owned.includes(k.id), on = shop.equipped === k.id;
    const btn = on ? '<button class="btn" disabled>使用中</button>'
      : owned ? `<button class="btn" data-equip="${k.id}">換上</button>`
      : `<button class="btn" data-buy="${k.id}" ${money < k.price ? 'disabled title="金幣不足"' : ''}>${coinPrice(k.price)}</button>`;
    return `<div class="shop-card ${on ? 'equipped' : ''}"><canvas data-skin="${k.id}"></canvas><b>${k.name}</b><p>${k.desc}</p>${btn}</div>`;
  }).join('');
  for (const c of $$('#shop-skins canvas')) {
    iconRenderer.portrait(skinLook(c.dataset.skin), 1.3, 0.6);
    const d = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(c.clientWidth * d) || 240;
    c.height = Math.round(c.clientHeight * d) || 260;
    c.getContext('2d').drawImage(iconCanvas, 0, 0, c.width, c.height);
  }

  $('#shop-maps').innerHTML = MAPS.map(m => {
    const owned = shop.owned.includes(m.id), on = shop.map === m.id;
    const btn = on ? '<button class="btn" disabled>使用中</button>'
      : owned ? `<button class="btn" data-equip="${m.id}">換上</button>`
      : `<button class="btn" data-buy="${m.id}" ${money < m.price ? 'disabled title="金幣不足"' : ''}>${coinPrice(m.price)}</button>`;
    const src = mapThumbs.get(m.id);
    return `<div class="shop-card ${on ? 'equipped' : ''}"><img class="map-thumb" data-map="${m.id}" alt="" ${src ? `src="${src}"` : ''} /><b>${m.name}</b><p>${m.desc}</p>${btn}</div>`;
  }).join('');
  queueMapThumbs();

  $('#shop-items').innerHTML = ITEMS.map(it => `
    <div class="shop-card"><div class="item-icon">${ITEM_ICONS[it.id] || ''}</div><b>${it.name}</b><p>${it.desc}</p>
      <span class="owned-count">持有 ×${shop.bag[it.id] || 0}</span>
      <button class="btn" data-buy="${it.id}" ${money < it.price ? 'disabled title="金幣不足"' : ''}>${coinPrice(it.price)}</button></div>`).join('');
}

// 地圖卡片的預覽圖：用一個藏在畫面外的 renderer 實際畫一張。商店打開時一張一張在背景產生，之後沿用
const mapThumbs = new Map();
let thumb = null;
function queueMapThumbs() {
  const id = MAPS.map(m => m.id).find(k => !mapThumbs.has(k));
  if (!id) return;
  setTimeout(() => {
    if (screen !== 'shop' || mapThumbs.has(id)) return;
    if (!thumb) {
      const c = document.createElement('canvas');
      c.style.cssText = 'position:fixed;left:-10000px;top:0;width:400px;height:250px;pointer-events:none';
      document.body.append(c);
      thumb = { c, r: createRenderer(c) };
      thumb.r.resize();
    }
    thumb.r.setMap(mapTheme(id));
    thumb.r.reset();
    for (let i = 0; i < 16; i++) thumb.r.frame(0.1, { mode: 'game', progress: 0.06, suspicion: 0, phase: 'sneak', guards: 1 });
    mapThumbs.set(id, thumb.c.toDataURL('image/jpeg', 0.82));
    const img = $(`#shop-maps img[data-map="${id}"]`);
    if (img) img.src = mapThumbs.get(id);
    queueMapThumbs();
  }, 30);
}

function shopBuy(id) {
  const r = buy(loadShop(), loadStats().coins, id);
  if (!r.ok) return;
  saveShop(r.shop);
  sfx.commit();
  renderer.setSkin(skinLook(r.shop.equipped));
  renderer.setMap(mapTheme(r.shop.map));
  renderShop();
  refreshTitleStats();
}

function shopEquip(id) {
  const shop = equip(loadShop(), id);
  saveShop(shop);
  renderer.setSkin(skinLook(shop.equipped));
  renderer.setMap(mapTheme(shop.map));
  renderShop();
}

function showResult(success) {
  const s = engine.state;
  show('result');
  $('#res-code').textContent = success ? 'OPERATION COMPLETE' : 'OPERATION ABORTED';
  const title = $('#res-title');
  title.textContent = success ? '金庫已開啟' : '行動中止';
  title.classList.toggle('success', success);
  $('#res-focus').textContent = fmt(s.focusSec);
  $('#res-caught').textContent = s.caught;
  $('#res-picks').textContent = `${s.lockpicksUsed}/${s.commits + s.bonusLockpicks}`;
  $('#res-coins').textContent = `+${s.coins}`;
  $('#res-streak').textContent = [
    result.lock ? `金庫密碼鎖 +${result.lock.bonus} 金幣${result.lock.perfect ? '（完美）' : ''}` : '',
    s.flowSec >= 1 ? `心流 ${fmt(s.flowSec)}（金幣 +20%）` : '',
    result.streakUp ? `連續專注 ${result.stats.streak} 天` : '',
  ].filter(Boolean).join('　·　');
  showLoot(result.loot);
  $('#res-achv').innerHTML = '';
  if (result.achievements.length) {
    appendAchievements(result.achievements);
    sfx.achievement();
  }
  syncPoster();
  const p = $('#res-report');
  p.innerHTML = '<span class="caret"></span>';
  $('#res-source').textContent = '正在撰寫…';
  const token = ++typing;
  fetchReport(result.payload).then(({ text, source }) => {
    if (token !== typing) return;
    result.report = text;
    $('#res-source').textContent = source === 'ai' ? 'AI 生成' : '離線模板';
    typewrite(p, text, token);
  });
}

async function typewrite(el, text, token) {
  el.textContent = '';
  const caret = document.createElement('span');
  caret.className = 'caret';
  const node = document.createTextNode('');
  el.append(node, caret);
  for (let i = 0; i < text.length; i++) {
    if (token !== typing) return;
    node.data += text[i];
    await wait(/[，。！？\n]/.test(text[i]) ? 140 : 28);
  }
}

function narrate() {
  if (!result?.report || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(result.report);
  const voices = speechSynthesis.getVoices();
  u.voice = voices.find(v => /zh[-_]TW/i.test(v.lang)) || voices.find(v => /^zh/i.test(v.lang)) || null;
  u.lang = u.voice?.lang || 'zh-TW';
  u.rate = 0.95;
  u.pitch = 0.85;
  speechSynthesis.speak(u);
}

function goHome() {
  prepToken++;
  typing++;
  clearInterval(logicTimer);
  stopCommits?.();
  stopSensors();
  if (engine && !engine.state.finished) engine.abort();
  if (vault) {
    const v = vault;
    closeVault();
    v.resolve(null);
  }
  engine = null;
  poster = null;
  $('#poster-view').hidden = true;
  speechSynthesis?.cancel?.();
  music.setTension(0.05);
  music.setFlow(false);
  renderer.reset();
  refreshTitleStats();
  show('title');
}

// 手機掃碼：產生目前網址的 QR Code
function toggleQr() {
  const panel = $('#qr-panel');
  const open = !panel.classList.contains('open');
  panel.classList.toggle('open', open);
  if (!open) return;
  const url = location.origin + location.pathname;
  QRCode.toCanvas($('#qr-canvas'), url, { width: 220, margin: 1, color: { dark: '#05070d', light: '#ebe5d6' } });
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  $('#qr-note').innerHTML = local
    ? '目前是 localhost，手機連不到。請用 <code>npm run dev:https</code> 並改用區網 IP 開啟，或部署到 Vercel。'
    : `<code>${url}</code>`;
}

// ── 按鈕與鍵盤 ──
const actions = {
  briefing: () => { music.start(); $('#qr-panel').classList.remove('open'); syncBriefing(); show('briefing'); },
  archive: () => openArchive(),
  shop: () => openShop(),
  home: goHome,
  start: () => startHeist(),
  abort: () => engine?.abort(),
  lockpick: () => engine?.useLockpick(),
  'fake-commit': () => engine?.addCommits(1),
  again: () => { typing++; speechSynthesis?.cancel?.(); $('#poster-view').hidden = true; syncBriefing(); show('briefing'); },
  narrate,
  poster: openPoster,
  'poster-share': sharePoster,
  'poster-close': () => { $('#poster-view').hidden = true; },
  'poster-delete': removeViewing,
  qr: toggleQr,
  mute: () => {
    prefs.muted = !prefs.muted;
    savePrefs();
    music.setMuted(prefs.muted);
    document.body.classList.toggle('muted', prefs.muted);
  },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-action]');
  if (!b || b.disabled) return;
  if (b.dataset.action !== 'mute') sfx.ui();
  actions[b.dataset.action]?.();
});

$$('[data-tab]').forEach(b => b.addEventListener('click', () => { sfx.ui(); openArchive(b.dataset.tab); }));
$$('[data-shop-tab]').forEach(b => b.addEventListener('click', () => { sfx.ui(); openShop(b.dataset.shopTab); }));
$('#screen-shop').addEventListener('click', e => {
  const b = e.target.closest('[data-buy], [data-equip]');
  if (!b || b.disabled) return;
  if (b.dataset.buy) shopBuy(b.dataset.buy);
  else shopEquip(b.dataset.equip);
});
$('#vault-game').addEventListener('pointerdown', e => { e.preventDefault(); pressVault(); });

// 示範模式：按鈕點一下切換，鍵盤按住生效
$$('.demo-pad [data-signal]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.signal;
  demoSignals[k] = !demoSignals[k];
}));
const KEYMAP = { p: 'phone', a: 'away', n: 'noise', s: 'appSwitch' };
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.repeat) return;
  const k = e.key.toLowerCase();
  if (vault && (k === ' ' || k === 'enter')) {
    e.preventDefault();
    return pressVault();
  }
  if (screen === 'game' && engine) {
    if (KEYMAP[k] && engine.state.mode === 'demo') demoSignals[KEYMAP[k]] = true;
    if (k === 'l') engine.useLockpick();
    if (k === 'c' && engine.state.mode === 'demo') engine.addCommits(1);
  }
  if (k === 'escape' && (screen === 'briefing' || screen === 'archive' || screen === 'shop')) goHome();
  if (k === 'escape' && !$('#poster-view').hidden) $('#poster-view').hidden = true;
});
addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (KEYMAP[k] && engine?.state.mode === 'demo') demoSignals[KEYMAP[k]] = false;
});

// 自動降畫質：連續 2 秒平均掉到約 45 fps 以下，就把畫布解析度降一級（最多兩級）；流暢比清晰重要
const QUALITY = [1, 0.75, 0.5];
let qualityLevel = 0, frameAvg = 16.7, slowSec = 0;
function adaptQuality(ms) {
  if (ms > 250 || document.hidden || qualityLevel >= QUALITY.length - 1) return; // 切分頁、載入模型這類單次空檔不算
  frameAvg = frameAvg * 0.9 + ms * 0.1;
  slowSec = frameAvg > 22 ? slowSec + ms / 1000 : 0;
  if (slowSec >= 2) {
    renderer.setQuality(QUALITY[++qualityLevel]);
    slowSec = 0;
    frameAvg = 16.7;
  }
}

// ── 主迴圈：畫面 ──
let lastFrame = performance.now();
function loop(now) {
  adaptQuality(now - lastFrame);
  const dt = Math.max(0, Math.min(0.05, (now - lastFrame) / 1000));
  lastFrame = now;
  const s = engine?.state;
  const view = screen === 'game' || screen === 'result'
    ? { mode: screen === 'result' || s?.finished ? 'result' : 'game', progress: engine.progress, suspicion: s.suspicion, phase: s.phase, success: s.success, guards: s.guards, flow: s.flow }
    : screen === 'prep' ? { mode: 'game', progress: 0, suspicion: 0, phase: 'sneak' }
    : { mode: 'title', progress: 0, suspicion: 0, phase: 'sneak' };
  if (s?.finished && s.success) view.progress = 1;
  // 玩密碼鎖時小偷停在金庫門前、門還關著
  if (vault) Object.assign(view, { mode: 'game', phase: 'sneak', suspicion: 0 });
  renderer.frame(dt, view);
  if (vault) {
    if (screen !== 'game') {
      const v = vault;
      closeVault();
      v.resolve(null);
    } else {
      vault.lock.update(dt);
      if (vault.lock.state.done && !vault.ending) endVault();
      if (vault) drawDial();
    }
  }
  if (screen === 'game' && engine && !s.finished) {
    updateHud();
    music.setTension(s.phase === 'alarm' ? 1 : s.suspicion / 100);
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ── 初始化 ──
document.body.classList.toggle('muted', prefs.muted);
music.setMuted(prefs.muted);
refreshTitleStats();
syncBriefing();
show('title');
window.__ft = { renderer };
