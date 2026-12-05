import { createEngine, SIGNAL_LABELS, computeCoins } from './game/engine.js';
import { createRenderer } from './game/render.js';
import { music, sfx } from './audio/music.js';
import { createCameraSensor } from './sensors/camera.js';
import { createMicSensor } from './sensors/mic.js';
import { createPhoneSensor } from './sensors/phone.js';
import { loadStats, recordSession, currentStreak } from './services/storage.js';
import { reportPayload, fetchReport } from './services/report.js';
import { startCommitWatcher } from './services/github.js';
import { fetchWanted, posterContext, stampArrest } from './services/wanted.js';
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
let poster = null;  // 通緝令／逮捕通知單：{ kind, status, result }

const canvas = $('#scene');
const renderer = createRenderer(canvas);
renderer.resize();
addEventListener('resize', () => renderer.resize());
renderer.onLightning(() => sfx.thunder());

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
  $('[data-stat=coins]').textContent = s.coins.toLocaleString();
  $('[data-stat=streak]').textContent = `${currentStreak(s)} 天`;
  $('[data-stat=heists]').textContent = s.heists;
  $('[data-stat=focus]').textContent = `${Math.floor(s.totalFocusSec / 60)} 分`;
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
  engine = createEngine({ goalSec: prefs.minutes * 60, mode });
  renderer.reset();
  result = null;
  poster = null;
  snaps = mode === 'camera' && prefs.wanted ? sensors.camera?.snapshots : null;
  engine.on(onEngineEvent);
  show('game');
  setupHud(mode);
  subtitle('行動開始', '保持專注，小偷就會前進。');
  if (prefs.repo || mode !== 'demo') {
    stopCommits = startCommitWatcher({
      repo: prefs.repo,
      since: new Date(),
      onNew: n => engine?.addCommits(n),
    });
  }
  lastLogic = performance.now();
  logicTimer = setInterval(logicTick, 100);
  window.__ft = { engine, renderer, demoSignals, get poster() { return poster; } };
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
  const p = { kind, status: 'pending', result: null };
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
  const { image } = poster.result;
  $('#poster-view-img').src = image;
  const a = $('#poster-download');
  a.href = image;
  a.download = `focus-thief-${poster.kind}.${image.startsWith('data:image/png') ? 'png' : 'jpg'}`;
  $('#poster-share').hidden = !navigator.canShare;
  $('#poster-view').hidden = false;
}

// 手機上用系統分享，可以直接丟到 IG 限時動態
async function sharePoster() {
  const { image } = poster?.result || {};
  if (!image) return;
  try {
    const blob = await (await fetch(image)).blob();
    const file = new File([blob], `focus-thief-${poster.kind}.${blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: blob.type });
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
      subtitle('被發現了', `警報響起，進度退回 ${fmt(Math.round(data.lost))}`, 'danger');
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
  put('[data-action=lockpick]', 'disabled', s.lockpicks <= 0 || s.phase === 'alarm');
  put('#hud-coins', 'text', String(computeCoins({ focusSec: s.focusSec, success: false, commits: s.commits, caught: s.caught })));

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
  const { streakUp, stats } = recordSession({ ...s });
  result = { payload: reportPayload(s), streakUp, stats };
  music.setTension(0);
  if (success) {
    renderer.vaultOpened();
    sfx.vault();
  }
  await wait(success ? 2400 : 600);
  if (screen !== 'game') return;
  showResult(success);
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
  $('#res-picks').textContent = `${s.lockpicksUsed}/${s.commits}`;
  $('#res-coins').textContent = `+${s.coins}`;
  $('#res-streak').textContent = result.streakUp ? `連續專注 ${result.stats.streak} 天` : '';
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
  engine = null;
  poster = null;
  $('#poster-view').hidden = true;
  speechSynthesis?.cancel?.();
  music.setTension(0.05);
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

// 示範模式：按鈕點一下切換，鍵盤按住生效
$$('.demo-pad [data-signal]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.signal;
  demoSignals[k] = !demoSignals[k];
}));
const KEYMAP = { p: 'phone', a: 'away', n: 'noise', s: 'appSwitch' };
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.repeat) return;
  const k = e.key.toLowerCase();
  if (screen === 'game' && engine) {
    if (KEYMAP[k] && engine.state.mode === 'demo') demoSignals[KEYMAP[k]] = true;
    if (k === 'l') engine.useLockpick();
    if (k === 'c' && engine.state.mode === 'demo') engine.addCommits(1);
  }
  if (k === 'escape' && screen === 'briefing') goHome();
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
    ? { mode: screen === 'result' || s?.finished ? 'result' : 'game', progress: engine.progress, suspicion: s.suspicion, phase: s.phase, success: s.success, guards: s.guards }
    : screen === 'prep' ? { mode: 'game', progress: 0, suspicion: 0, phase: 'sneak' }
    : { mode: 'title', progress: 0, suspicion: 0, phase: 'sneak' };
  if (s?.finished && s.success) view.progress = 1;
  renderer.frame(dt, view);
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
