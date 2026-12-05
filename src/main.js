import { createEngine, SIGNAL_LABELS, computeCoins } from './game/engine.js';
import { createRenderer, BUST } from './game/render.js';
import { createVaultLock, TIME_LIMIT as VAULT_TIME } from './game/vault.js';
import { music, sfx, restMusic } from './audio/music.js';
import { createRestScene } from './game/rest.js';
import { TUTORIAL, newSim, stepSim, tutorialScene, crossedCues, shouldShowTutorial, tutorialSeen, markTutorialSeen } from './game/tutorial.js';
import { loadCareer, saveCareer, applySession, levelInfo, currentStage, stageChecks, allCleared, STAGES, CHAPTERS, chapterOf } from './services/career.js';
import { createCameraSensor, SIX7_SWAPS } from './sensors/camera.js';
import { createMicSensor } from './sensors/mic.js';
import { createPhoneSensor } from './sensors/phone.js';
import { createRemoteHost, startRemoteController } from './sensors/remote.js';
import { loadStats, recordSession, currentStreak, dayKey } from './services/storage.js';
import { SKINS, ITEMS, loadShop, saveShop, balance, buy, equip, takeLoadout, skinLook } from './services/shop.js';
import { MAPS, mapTheme } from './game/maps.js';
import { LOOT, RARITY, rollLoot, addLoot, loadLoot, saveLoot } from './services/loot.js';
import { reportPayload, fetchReport } from './services/report.js';
import { startCommitWatcher } from './services/github.js';
import { fetchWanted, posterContext, stampArrest } from './services/wanted.js';
import { savePoster, listPosters, deletePoster, countPosters } from './services/gallery.js';
import { RELIC_MIN_FOCUS, prepPhoto, claimRelic, listRelics, deleteRelic, reidentifyRelic } from './services/relics.js';
import { ACHIEVEMENTS, loadAchievements, unlockAchievements } from './services/achievements.js';
import QRCode from 'qrcode';

const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];
const params = new URLSearchParams(location.search);
const SPEED = Math.max(1, Number(params.get('speed')) || 1); // 測試用：?speed=20 快轉
const PREFS_KEY = 'focus-thief:prefs';
// 專注／休息時間可以自訂（分鐘，整數）
const FOCUS_RANGE = [1, 180];
const REST_RANGE = [1, 60];
const inRange = (v, [lo, hi]) => Number.isInteger(v) && v >= lo && v <= hi;

// ── 狀態 ──
const isTouch = matchMedia('(pointer: coarse)').matches;
const prefs = loadPrefs();
let screen = 'title';
let engine = null;
let carried = []; // 這場帶進來的商店道具 id（結算顯示用）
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
let rest = null;    // 休息時間：{ total, left, done, timers }
let relic = null;   // 這場的現實戰利品：{ status: 'ask' | 'busy' | 'done', style, stream? }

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
  const def = { mode: isTouch ? 'phone' : 'camera', minutes: 25, repo: '', mic: true, remote: false, wanted: true, muted: false, rest: 5 };
  let p;
  try { p = { ...def, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { p = { ...def }; }
  if (!inRange(p.minutes, FOCUS_RANGE)) p.minutes = def.minutes;
  if (!inRange(p.rest, REST_RANGE)) p.rest = def.rest;
  return p;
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
  renderCareerChip();
}

// ── 犯罪生涯：等級與關卡 ──
function renderCareerChip() {
  const c = loadCareer();
  const lv = levelInfo(c.xp);
  $('#career-lv').textContent = `Lv.${lv.level}`;
  $('#career-rank').textContent = lv.rank;
  $('#career-xp').style.width = `${(lv.into / lv.need * 100).toFixed(1)}%`;
  $('#career-next').textContent = allCleared(c)
    ? `十個目標全部得手 · ${lv.into}/${lv.need} XP`
    : `第 ${c.cleared + 1} 關 ${currentStage(c).name} · ${lv.into}/${lv.need} XP`;
}

function renderMission() {
  const c = loadCareer();
  const box = $('#mission');
  if (allCleared(c)) {
    box.innerHTML = '<span class="mono dim">MISSION</span><b>全部目標都偷過了</b><p>你已經是傳說。繼續潛入累積經驗，衝更高的等級。</p>';
    return;
  }
  const st = currentStage(c);
  const demo = prefs.mode === 'demo';
  const checks = stageChecks(st, null, { demo });
  box.innerHTML = `<span class="mono dim">MISSION ${String(c.cleared + 1).padStart(2, '0')} / ${STAGES.length}</span>
    <b>${st.name}<em class="mono">過關 +${st.reward} 金幣</em></b><p>${st.desc}</p>
    <ul>${checks.map(k => `<li class="${k.waived ? 'waived' : ''}">${k.label}${k.waived ? '<small>（示範模式不計）</small>' : ''}</li>`).join('')}</ul>
    <button class="mission-route" data-action="route">查看行動路線<span class="arrow"></span></button>`;
}

// ── 簡報設定 ──
function syncBriefing() {
  for (const b of $$('.mode')) b.setAttribute('aria-checked', String(b.dataset.mode === prefs.mode));
  for (const b of $$('[data-min]')) b.setAttribute('aria-pressed', String(Number(b.dataset.min) === prefs.minutes));
  for (const b of $$('[data-rest]')) b.setAttribute('aria-pressed', String(Number(b.dataset.rest) === prefs.rest));
  syncCustom('#custom-min', prefs.minutes, '[data-min]', 'min');
  syncCustom('#custom-rest', prefs.rest, '[data-rest]', 'rest');
  $('#repo').value = prefs.repo;
  $('#use-mic').checked = prefs.mic;
  $('#mic-toggle').hidden = prefs.mode !== 'camera';
  $('#use-remote').checked = prefs.remote;
  $('#remote-toggle').hidden = prefs.mode !== 'camera';
  $('#use-wanted').checked = prefs.wanted;
  $('#wanted-toggle').hidden = prefs.mode !== 'camera';
  renderMission();
}
$$('.mode').forEach(b => b.addEventListener('click', () => {
  prefs.mode = b.dataset.mode;
  if (prefs.mode === 'demo' && prefs.minutes > 5) prefs.minutes = 1;
  savePrefs(); syncBriefing(); sfx.ui();
}));
$$('[data-min]').forEach(b => b.addEventListener('click', () => {
  prefs.minutes = Number(b.dataset.min); savePrefs(); syncBriefing(); sfx.ui();
}));
// 休息時間：玩家自己選，結算後的「休息」就照這個長度
$$('[data-rest]').forEach(b => b.addEventListener('click', () => {
  prefs.rest = Number(b.dataset.rest); savePrefs(); syncBriefing(); sfx.ui();
}));
// 自訂時間：數字不是按鈕上的那幾個，就顯示在輸入框裡、輸入框亮起來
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
    if (!inRange(v, range)) return; // 還沒打完或超出範圍：先不改，離開輸入框時再整理
    prefs[key] = v;
    savePrefs();
    syncBriefing();
  });
  el.addEventListener('change', () => {
    const v = Math.round(Number(el.value));
    if (el.value !== '' && Number.isFinite(v)) {
      prefs[key] = Math.min(range[1], Math.max(range[0], v));
      savePrefs();
    }
    el.blur();
    syncBriefing();
  });
  el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); });
}
bindCustom('#custom-min', 'minutes', FOCUS_RANGE);
bindCustom('#custom-rest', 'rest', REST_RANGE);
$('#repo').addEventListener('change', e => { prefs.repo = e.target.value.trim(); savePrefs(); });
$('#use-mic').addEventListener('change', e => { prefs.mic = e.target.checked; savePrefs(); });
$('#use-remote').addEventListener('change', e => { prefs.remote = e.target.checked; savePrefs(); });
$('#use-wanted').addEventListener('change', e => { prefs.wanted = e.target.checked; savePrefs(); });

// ── 準備畫面 ──
function prep({ title, text = '', visual = 'spinner', actions = [] }) {
  show('prep');
  $('#prep-title').textContent = title;
  $('#prep-text').innerHTML = text;
  $('#prep-visual').classList.toggle('qr', visual === 'qr');
  $('#prep-visual').innerHTML = visual === 'spinner' ? '<div class="spinner"></div>'
    : visual === 'phone' ? '<div class="phone-flip"></div>'
    : visual === 'qr' ? '<canvas></canvas>'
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
      cam.onSixSeven = sixSeven;
      prep({ title: '啟動監視系統', text: '請允許使用鏡頭。畫面只在這台裝置上分析。' });
      await cam.start(msg => { if (msg && token === prepToken) $('#prep-text').textContent = msg; });
      sensors.camera = cam;
      if (prefs.mic) await startMic(token);
      if (prefs.remote && !(await pairPhone(token))) return;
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

// 手機當感測器：電腦顯示 QR Code，手機掃碼連線後蓋下就開始。配對失敗或不想用都可以直接開始
async function pairPhone(token) {
  const host = createRemoteHost();
  prep({ title: '配對手機', text: '連線配對伺服器中…' });
  try {
    await host.open();
  } catch (e) {
    if (token !== prepToken) return false;
    return new Promise(resolve => prep({
      title: '手機配對失敗',
      text: `${e?.message || e}<br>可以只用鏡頭繼續。`,
      visual: '',
      actions: [
        { label: '只用鏡頭開始', primary: true, onClick: () => resolve(true) },
        { label: '返回簡報', onClick: () => { resolve(false); stopSensors(); show('briefing'); } },
      ],
    }));
  }
  if (token !== prepToken) { host.stop(); return false; }
  sensors.remote = host;
  return new Promise(resolve => {
    let downFor = 0, done = false;
    const finish = ok => { if (done) return; done = true; clearInterval(iv); resolve(ok); };
    const skip = { label: '不用手機，直接開始', onClick: () => { host.stop(); delete sensors.remote; finish(true); } };
    const back = { label: '返回簡報', onClick: () => { finish(false); stopSensors(); show('briefing'); } };
    const url = host.url();
    prep({
      title: '用手機掃描',
      text: `配對代碼 <b class="mono">${host.code}</b><br><span id="pair-status">等待手機連線…</span>`,
      visual: 'qr',
      actions: [skip, back],
    });
    QRCode.toCanvas($('#prep-visual canvas'), url, { width: 196, margin: 1, color: { dark: '#05070d', light: '#ebe5d6' } });
    const iv = setInterval(() => {
      if (token !== prepToken) return finish(false);
      const st = $('#pair-status');
      if (!host.connected) { downFor = 0; return; }
      // 手機沒有方向感測器時，連上就開始（只偵測切換 App）
      if (!host.hasOrientation) downFor += 0.1;
      else downFor = host.faceDown ? downFor + 0.1 : 0;
      if (st) st.innerHTML = host.hasOrientation
        ? '<span class="ok">手機已連線</span>，把手機螢幕朝下放在桌上'
        : '<span class="ok">手機已連線</span>（這支手機沒有方向感測，只偵測切換 App）';
      if (downFor >= 1.2) finish(true);
    }, 100);
  });
}

// 手機端：網址帶 ?pair=代碼 時，這支手機只當感測器，畫面與鏡頭都在電腦上
function runRemoteController(code) {
  show('remote');
  $('#remote-code').textContent = `PAIR · ${code}`;
  const title = $('#remote-title'), text = $('#remote-text'), btn = $('#remote-start');
  const flip = $('#screen-remote .phone-flip');
  const STATUS = {
    signaling: ['連線中', '正在找配對伺服器…'],
    connecting: ['連線中', '正在連到電腦…'],
    'no-host': ['找不到電腦', '請確認電腦上停在「用手機掃描」的畫面，會自動重試。'],
    lost: ['連線中斷', '重新連線中…'],
    connected: ['已連線', '把手機螢幕朝下放在桌上，行動就會開始。<br>拿起來或切到別的 App，警衛就會發現你。'],
  };
  const ctl = startRemoteController(code, {
    onStatus: st => {
      const [t, x] = STATUS[st] || ['', ''];
      title.textContent = t;
      text.innerHTML = x;
    },
    onEnd: () => {
      title.textContent = '行動結束';
      text.innerHTML = '可以拿起手機了，結果在電腦上。';
      flip.classList.remove('down');
    },
  });
  btn.addEventListener('click', async () => {
    btn.hidden = true;
    try {
      await ctl.start();
    } catch (e) {
      btn.hidden = false;
      title.textContent = '連線失敗';
      text.innerHTML = friendlyError(e);
      return;
    }
    setInterval(() => flip.classList.toggle('down', ctl.sensor.faceDown), 200);
  });
}

// ── 開始行動 ──
function begin(mode) {
  // 商店道具：背包裡每種自動帶一個進這場
  const loadout = takeLoadout(loadShop());
  saveShop(loadout.shop);
  carried = loadout.ids;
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
  window.__ft = { engine, renderer, demoSignals, get poster() { return poster; }, get vault() { return vault?.lock; }, get rest() { return rest; } };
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
  $('#poster-view').classList.toggle('square', !!entry.relic);
  const reid = $('#relic-reid');
  reid.hidden = !entry.relic;
  reid.disabled = false;
  reid.textContent = '重新鑑定';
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
      if (engine.state.perks.box) subtitle('警衛起疑了', '小偷躲進瓦楞紙箱裡。回到工作上，懷疑度會降得比平常快一倍。', 'warn');
      else subtitle('警衛起疑了', '小偷躲進陰影裡。回到工作上，讓他冷靜下來。', 'warn');
      break;
    case 'caught':
      sfx.alarm();
      renderer.caught();
      navigator.vibrate?.([200, 80, 200]);
      if (data.decoy) subtitle('替身玩偶擋下了', '警衛抓到的是玩偶，進度沒有退回。', 'warn');
      else if (data.badge) subtitle('被發現了', `岩壁徽章擋下一半，進度只退回 ${fmt(Math.round(data.lost))}`, 'danger');
      else subtitle('被發現了', `警報響起，進度退回 ${fmt(Math.round(data.lost))}`, 'danger');
      break;
    case 'item':
      onItem(data);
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
      subtitle('進入心流', `連續專心 ${fmt(data.at)}，小偷全身發光。接下來的專注，金幣多 ${Math.round(engine.state.flowBonus * 100)}%。`);
      break;
    case 'flow-end':
      music.setFlow(false);
      subtitle('心流中斷', '分心了。再連續專心一段時間，就能回到心流。', 'warn');
      break;
    case 'commit':
      // commit 在背景安靜地換成鑰匙：不出聲、不跳字幕、HUD 也不變，免得打斷正在寫程式的人。休息時才揭曉
      break;
    case 'key-auto':
      // 快被抓時自動用掉一把 commit 鑰匙。這時玩家本來就分心了，提示一下不會打斷專注
      sfx.lockpick();
      renderer.lockpick();
      subtitle('有人替你引開了警衛', '一把神秘的鑰匙派上用場。它是哪來的？休息時揭曉。', 'warn');
      break;
    case 'finish':
      if (engine.state.busted) playBust();
      else endHeist(data.success);
      break;
  }
}

// 偵測到 67 手勢（鏡頭，或示範模式按 7）：警衛直接結束這場
function sixSeven() {
  if (screen !== 'game' || !engine || engine.state.finished || vault) return;
  engine.bust();
}

// 67 被抓包：警衛把小偷押在地上打、綁上十字架抽鞭子，演完才進結算（這場算失敗）
async function playBust() {
  const e = engine;
  clearInterval(logicTimer);
  stopSensors();
  sfx.alarm();
  music.setTension(1);
  navigator.vibrate?.([300, 100, 300]);
  subtitle('67 被抓包了', '偵測到 67 手勢。警衛決定好好教訓這個小偷，這次專注到此結束。', 'danger');
  renderer.busted(kind => (kind === 'whip' ? sfx.whip() : sfx.punch()));
  await wait(BUST.cross * 1000);
  if (engine !== e || screen !== 'game') return;
  subtitle('押赴刑場', '綁上十字架，專心的時候別比 67。', 'danger');
  await wait((BUST.end - BUST.cross) * 1000);
  if (engine !== e || screen !== 'game') return;
  endHeist(false);
}

// 商店道具在場上發動：字幕＋音效。EX咖哩棒另外掃一道金色光束（CSS 疊在場景上，不動 render.js）
function onItem({ id, knocked, grace }) {
  if (id === 'curry') {
    sfx.vault();
    const beam = $('#fx-beam');
    beam.classList.remove('go');
    void beam.offsetWidth; // 重新觸發動畫
    beam.classList.add('go');
    navigator.vibrate?.([60, 40, 160]);
    subtitle('EX咖哩棒！', `一道咖哩色的光束掃過走廊，${knocked} 位增援警衛全倒，懷疑度歸零。`);
  } else if (id === 'boba') {
    sfx.commit();
    subtitle('珍奶救了你', '要來支援的警衛先去排隊買半糖少冰了，懷疑度沒有跳。', 'warn');
  } else if (id === 'jacket') {
    subtitle('佔位外套', `椅背上的外套讓警衛以為你還在，${grace} 秒內回來就沒事。`, 'warn');
  }
}

// 結算：這場帶了哪些道具、各自派上什麼用場
function itemSummary(ids, s) {
  const did = {
    lockpick: () => s.lockpicksUsed > 0 && `用掉 ${s.lockpicksUsed} 支`,
    decoy: () => s.decoysUsed > 0 && `擋下 ${s.decoysUsed} 次`,
    curry: () => s.curryUsed > 0 && `打暈 ${s.curryKnocked} 位警衛`,
    boba: () => s.bobaUsed > 0 && '擋下 1 位增援',
    badge: () => s.badgeSaved >= 1 && `少退 ${fmt(s.badgeSaved)}`,
    energy: () => s.flowCount > 0 && `${fmt(s.flowAt)} 就進入心流`,
    jacket: () => s.jacketUsed > 0 && `替你佔位 ${s.jacketUsed} 次`,
    earplugs: () => s.distractSec.noise > 0 && '噪音懷疑度減半',
    box: () => s.boxSec >= 1 && `在紙箱裡冷靜 ${fmt(s.boxSec)}`,
    snack: () => s.maxGuards > 1 && '增援警衛變乖了',
    glowstick: () => s.flowSec >= 1 && `心流金幣 +${Math.round(s.flowBonus * 100)}%`,
    luckycat: () => s.coins > 0 && `金幣 +${Math.round(s.coinBoost * 100)}%`,
  };
  const name = id => ITEMS.find(i => i.id === id)?.name ?? id;
  const used = [], idle = [];
  for (const id of ids) {
    const r = did[id]?.();
    if (r) used.push(`${name(id)}（${r}）`);
    else idle.push(name(id));
  }
  return [used.length ? `派上用場：${used.join('、')}` : '', idle.length ? `沒用到：${idle.join('、')}` : ''].filter(Boolean).join('\n'); // 兩種各一行（CSS pre-line）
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
  put('#hud-flow', 'text', s.flow ? `心流中 · 金幣 +${Math.round(s.flowBonus * 100)}%` : s.streak >= 5 ? `連續專心 ${fmt(s.streak)} / ${fmt(s.flowAt)}` : '');
  put('#hud-flow', 'class', s.flow ? 'flow-badge mono on' : 'flow-badge mono');
  put('[data-action=lockpick]', 'disabled', s.lockpicks <= 0 || s.phase === 'alarm');
  put('#hud-coins', 'text', String(computeCoins({ focusSec: s.focusSec, success: false, commits: 0, caught: s.caught, flowSec: s.flowSec, flowBonus: s.flowBonus, coinBoost: s.coinBoost }))); // commit 的金幣休息時才揭曉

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
  if (sensors.remote) put('#feed-text', 'text', `${snaps ? 'LOCAL · 通緝令截圖' : 'LOCAL · 不上傳'} · ${sensors.remote.connected ? '手機連線中' : '手機斷線'}`);
}

// 監視器畫面：影像直接用 <video> 顯示（鏡像、灰階交給 CSS 由 GPU 處理），
// canvas 只疊偵測框與掃描線，而且只在辨識結果更新時重畫（一秒幾次，不是每幀）
const feedCtx = $('#feed-canvas').getContext('2d');
let feedDets = null, feedHands = null;
const HAND_BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
function drawFeed() {
  const cam = sensors.camera;
  const v = cam.video;
  if (!v.isConnected) $('#feed').prepend(v);
  if (v.readyState < 2 || (cam.detections === feedDets && cam.hands === feedHands)) return;
  feedDets = cam.detections;
  feedHands = cam.hands;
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
  // 手部骨架（67 手勢）：兩隻手都看到時，掌心連一條線，哪邊比較高變色
  const hands = feedHands?.landmarks || [];
  const two = hands.length >= 2;
  for (const lm of hands) {
    feedCtx.strokeStyle = two ? 'rgba(255,190,90,0.95)' : 'rgba(120,230,160,0.9)';
    feedCtx.lineWidth = 1.5;
    feedCtx.beginPath();
    for (const [a, b] of HAND_BONES) {
      feedCtx.moveTo(lm[a].x * c.width, lm[a].y * c.height);
      feedCtx.lineTo(lm[b].x * c.width, lm[b].y * c.height);
    }
    feedCtx.stroke();
  }
  if (two) {
    const palm = lm => [0, 5, 9, 13, 17].reduce((p, i) => ({ x: p.x + lm[i].x / 5, y: p.y + lm[i].y / 5 }), { x: 0, y: 0 });
    const [a, b] = hands.slice(0, 2).map(palm);
    feedCtx.strokeStyle = feedHands.side ? '#e5384a' : 'rgba(255,255,255,0.6)';
    feedCtx.lineWidth = 2;
    feedCtx.beginPath();
    feedCtx.moveTo(a.x * c.width, a.y * c.height);
    feedCtx.lineTo(b.x * c.width, b.y * c.height);
    feedCtx.stroke();
  }
  feedCtx.restore();
  // 67 偵測狀態：手數、兩手高度差（手掌長度的倍數，超過 SIX7_AMP 才算一上一下）、最近幾秒內交換幾次（滿 SIX7_SWAPS 觸發）
  feedCtx.fillStyle = 'rgba(0,0,0,0.65)';
  feedCtx.fillRect(0, c.height - 30, c.width, 30);
  feedCtx.font = '600 17px "JetBrains Mono", monospace';
  feedCtx.fillStyle = feedHands?.side ? '#ff6b7a' : 'rgba(255,190,90,0.95)';
  feedCtx.fillText(feedHands ? `手${hands.length} ${feedHands.fps}fps Δ${feedHands.d.toFixed(2)} 67:${feedHands.swaps}/${SIX7_SWAPS}` : '手部模型載入中…', 8, c.height - 9);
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
  // 犯罪生涯：算經驗值、檢查這場有沒有打下目前的關卡；過關獎勵算進這場金幣
  const career = applySession(loadCareer(), s);
  saveCareer(career.career);
  s.stageBonus = career.stageReward;
  s.coins += career.stageReward;
  const { streakUp, stats } = recordSession({ ...s });
  const when = new Date();
  const unlocked = unlockAchievements({
    s: { ...s }, stats, posters: await countPosters(), hour: when.getHours(), day: when.getDay(), carried, shop: loadShop(),
  });
  // 跟 commit 有關的成就也留到休息時才揭曉
  const LATER = ['coder', 'commit-5', 'knockout'];
  const achievements = unlocked.filter(a => !LATER.includes(a.id));
  stashReveal({
    commits: s.commits, keysUsed: s.keysUsed, knocked: s.guardsKnocked, commitCoins: s.commits * 15,
    xp: career.xp, before: career.before, after: career.after, levelUp: career.levelUp,
    achievements: unlocked.filter(a => LATER.includes(a.id)).map(a => ({ id: a.id, name: a.name, desc: a.desc })),
  });
  // 打開金庫就抽一件戰利品，收進檔案室的收藏櫃
  let loot = null;
  if (success) {
    const item = rollLoot({ focusSec: s.focusSec, caught: s.caught });
    const r = addLoot(loadLoot(), item.id);
    saveLoot(r.col);
    loot = { item, isNew: r.isNew };
  }
  result = { payload: reportPayload(s), streakUp, stats, achievements, lock, loot, career, relicStats: { focusSec: s.focusSec, caught: s.caught } };
  closeRelicCam();
  // 打開金庫或至少專心一段時間，才能帶走一件現實戰利品
  relic = success || s.focusSec >= RELIC_MIN_FOCUS ? { status: 'ask', style: relic?.style || 'art' } : null;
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
  listRelics().then(renderRelics);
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

// ── 現實戰利品：結算時拍照／上傳，收藏櫃裡跟金庫寶物放一起 ──
const RELIC_STAGE = { identify: 'AI 鑑定中…', draw: '新寶物！正在繪製收藏圖…' };
function showRelic() {
  const box = $('#res-relic');
  box.hidden = !relic;
  if (!relic) return;
  $('#relic-ask').hidden = relic.status !== 'ask';
  $('#relic-busy').hidden = relic.status !== 'busy';
  $('#relic-done').hidden = relic.status !== 'done';
  for (const b of $$('[data-relic-style]')) b.setAttribute('aria-checked', String(b.dataset.relicStyle === relic.style));
}

async function takeRelic(src) {
  if (relic?.status !== 'ask') return;
  const r = relic;
  let photo;
  try {
    photo = await prepPhoto(src);
  } catch {
    $('#relic-ask p').textContent = '這張照片讀不出來，換一張試試。';
    return;
  }
  r.status = 'busy';
  $('#relic-photo').src = photo.image;
  $('#relic-stage').textContent = '比對收藏櫃…';
  showRelic();
  const { relic: item, isNew, via } = await claimRelic({
    photo, style: r.style, stats: result.relicStats,
    onStage: st => { if (relic === r) $('#relic-stage').textContent = RELIC_STAGE[st]; },
  });
  if (relic !== r) return;
  r.status = 'done';
  const rar = RARITY[item.rarity] || RARITY.common;
  $('#res-relic').style.setProperty('--rar', rar.color);
  $('#relic-img').src = item.image;
  $('#relic-name').textContent = item.name;
  $('#relic-tag').textContent = isNew ? '現實戰利品・新收藏' : via === 'photo' ? '現實戰利品・同一張照片' : '現實戰利品・AI 認出同類';
  $('#relic-rarity').textContent = isNew ? `${rar.name}${via === 'offline' ? '・離線鑑定' : ''}` : `收藏 ×${item.count}`;
  $('#relic-desc').textContent = item.desc;
  showRelic();
  if (isNew) sfx.achievement();
}

// 手機直接開相機；電腦開一個鏡頭預覽視窗
async function openRelicCam() {
  if (isTouch || !navigator.mediaDevices?.getUserMedia) return $('#relic-capture').click();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
    relic.stream = stream;
    const v = $('#relic-video');
    v.srcObject = stream;
    await v.play();
    $('#relic-cam').hidden = false;
  } catch {
    $('#relic-file').click(); // 沒有鏡頭或被拒絕就改成選檔案
  }
}

function closeRelicCam() {
  relic?.stream?.getTracks().forEach(t => t.stop());
  if (relic) relic.stream = null;
  $('#relic-video').srcObject = null;
  $('#relic-cam').hidden = true;
}

function snapRelic() {
  const v = $('#relic-video');
  if (!v.videoWidth) return;
  const c = document.createElement('canvas');
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  closeRelicCam();
  takeRelic(c);
}

function renderRelics(list) {
  $('#relic-count').textContent = list.length ? String(list.length) : '';
  $('#relic-empty').hidden = list.length > 0;
  const grid = $('#relic-grid');
  grid.innerHTML = '';
  for (const r of list) {
    const rar = RARITY[r.rarity] || RARITY.common;
    const card = document.createElement('button');
    card.className = 'loot-card relic-card';
    card.style.setProperty('--rar', rar.color);
    card.innerHTML = '<img alt="" loading="lazy" /><b></b><span class="rar mono"></span><p></p>';
    // 名字、說明來自 AI，一律用 textContent
    card.querySelector('img').src = r.image;
    card.querySelector('b').textContent = r.name;
    card.querySelector('.rar').textContent = `${rar.name} · ×${r.count}`;
    card.querySelector('p').textContent = r.desc;
    card.addEventListener('click', () => openPosterView({ id: r.id, kind: 'relic', image: r.image, relic: r }, true));
    grid.append(card);
  }
}

// 檔案室裡重新鑑定正在看的那件收藏
async function reidentifyViewing() {
  const r = viewing?.relic;
  const btn = $('#relic-reid');
  if (!r || btn.disabled) return;
  btn.disabled = true;
  btn.textContent = '鑑定中…';
  const out = await reidentifyRelic(r, st => { btn.textContent = st === 'draw' ? '繪製中…' : '鑑定中…'; });
  btn.disabled = false;
  btn.textContent = out.ok ? (out.merged ? `原來是「${out.relic.name}」，已合併 ×${out.relic.count}` : `鑑定完成：${out.relic.name}`) : '鑑定失敗，稍後再試';
  if (out.ok && viewing?.relic === r) {
    viewing = { ...viewing, id: out.relic.id, image: out.relic.image, relic: out.relic };
    $('#poster-view-img').src = $('#poster-download').href = out.relic.image;
  }
  renderRelics(await listRelics());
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
  const wasRelic = viewing.relic;
  await (wasRelic ? deleteRelic(viewing.id) : deletePoster(viewing.id));
  $('#poster-view').hidden = true;
  viewing = null;
  if (wasRelic) renderRelics(await listRelics());
  else renderPosters(await listPosters());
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
  earplugs: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M7 12a3 3 0 0 1 6 0v8a3 3 0 0 1-6 0zM16 15a3 3 0 0 1 6 0v8a3 3 0 0 1-6 0zM7 16h6M16 19h6M23 4h5l-5 5h5"/></svg>',
  jacket: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M21 4v25M21 17h7M28 17v12M7 6h10l2 5-2 10H7L5 11zM10 6l2 4 2-4M12 10v11"/></svg>',
  badge: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M16 3l11 6.5v13L16 29 5 22.5v-13zM16 9l6 3.5v7L16 23l-6-3.5v-7zM14 12l2.5 3.5L15 19"/></svg>',
  boba: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M8 9h16M9.5 9l2 19h9l2-19M17 9l4-7M12 14h8"/><circle cx="14" cy="24" r="1.3"/><circle cx="18" cy="24" r="1.3"/><circle cx="16" cy="21" r="1.3"/><circle cx="13.5" cy="18.5" r="1.3"/><circle cx="18.5" cy="18.5" r="1.3"/></svg>',
  energy: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M12 8a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v17a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2zM13 9h6M17 11l-3 6h4l-3 6M12 14c-3-2-7-1-9 2 3 0 6 0 9 1M20 14c3-2 7-1 9 2-3 0-6 0-9 1"/></svg>',
  snack: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M9 7l1.75-2 1.75 2 1.75-2 1.75 2 1.75-2 1.75 2 1.75-2 1.75 2M9 7l1 21h12l1-21M12.5 21c2 2 5 2 7 0"/><circle cx="13" cy="15" r="1"/><circle cx="19" cy="15" r="1"/></svg>',
  glowstick: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M7.5 22.5l11-11a2.1 2.1 0 0 1 3 3l-11 11a2.1 2.1 0 0 1-3-3zM10 20l3 3M24 5l1.5-2.5M27.5 9l2.5-1M27 14h3M19.5 5.5L19 3"/></svg>',
  box: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M5 13h22v15H5zM5 13l4-6h14l4 6M16 7v6M10 19h12"/><circle cx="13" cy="21.5" r="0.9"/><circle cx="19" cy="21.5" r="0.9"/></svg>',
  luckycat: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M9 9l1-5 4 3h4l4-3 1 5M8.5 12a7.5 7 0 0 0 15 0 7.5 7 0 0 0-15 0M12 11.5c.6.6 1.4.6 2 0M18 11.5c.6.6 1.4.6 2 0M15 15l1 1 1-1M10 18v10h12V18M22 19c3-1 4-5 4-9"/><circle cx="26" cy="8" r="2"/><circle cx="16" cy="23" r="2.5"/></svg>',
  curry: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M16 2l2.5 4v14h-5V6zM9 20h14M16 20v6M6 8l3 1.5M26 8l-3 1.5M6 14h3M26 14h-3M18.5 11c1.2.4 1.2 2 0 2.4"/><circle cx="16" cy="28" r="1.6"/></svg>',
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
  announce(unlockAchievements({ shop: r.shop })); // 散財童子：買下去的當下就解鎖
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
  $('#res-code').textContent = success ? 'OPERATION COMPLETE' : s.busted ? 'OPERATION BUSTED' : 'OPERATION ABORTED';
  const title = $('#res-title');
  title.textContent = success ? '金庫已開啟' : s.busted ? '67 被抓包' : '行動中止';
  title.classList.toggle('success', success);
  $('#res-focus').textContent = fmt(s.focusSec);
  $('#res-caught').textContent = s.caught;
  $('#res-picks').textContent = `${s.lockpicksUsed}/${s.bonusLockpicks}`;
  $('#res-coins').textContent = `+${s.coins - s.commits * 15}`; // commit 的金幣休息時才揭曉
  $('#res-streak').textContent = [
    result.lock ? `金庫密碼鎖 +${result.lock.bonus} 金幣${result.lock.perfect ? '（完美）' : ''}` : '',
    s.flowSec >= 1 ? `心流 ${fmt(s.flowSec)}（金幣 +${Math.round(s.flowBonus * 100)}%）` : '',
    result.streakUp ? `連續專注 ${result.stats.streak} 天` : '',
    s.commits ? '背包裡好像多了一個沉甸甸的袋子，休息時打開看看' : '',
  ].filter(Boolean).join('　·　');
  const items = $('#res-items');
  items.textContent = carried.length ? itemSummary(carried, s) : '';
  items.hidden = !carried.length;
  showStage(result.career.stage, s);
  $('#res-rest').innerHTML = `休息 ${breakLength() / 60} 分鐘<span class="arrow"></span>`;
  showLoot(result.loot);
  showRelic();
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
  // commit 的獎勵休息時才揭曉，戰報先不提
  fetchReport({ ...result.payload, commits: 0, coins: s.coins - s.commits * 15 }).then(({ text, source }) => {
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
  closeRelicCam();
  prepToken++;
  typing++;
  stopRest();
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

// ── 行動路線：作案路線圖 ──
// 跟檔案室同一種偵探檔案風格：中間一條作案路線，關卡是一張張案件卡左右交錯釘在線上。
// 打過的蓋「得手」章、目前這關是「目標」並可以直接潛入、後面的是塗黑的機密檔案；每章結尾是一座章節金庫
const ROUTE_ICONS = {
  vault: '<svg viewBox="0 0 32 32"><rect x="4" y="5" width="24" height="22"/><circle cx="16" cy="16" r="6"/><path d="M16 10v2M16 20v2M10 16h2M20 16h2M7 27v2M25 27v2"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="6" y="11" width="12" height="9"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg>',
};
const STAMP = { done: '得手', current: '目標', locked: '機密' };

function openRoute() {
  $('#qr-panel').classList.remove('open');
  show('route');
  renderRoute();
  const cur = $('#route-map .case.current') || [...$$('#route-map .case')].pop();
  const sc = $('#route-scroll');
  if (cur) sc.scrollTop = Math.max(0, cur.offsetTop - sc.clientHeight / 3);
  syncRouteBanner();
}

function renderRoute() {
  const c = loadCareer();
  const lv = levelInfo(c.xp);
  $('#route-lv').textContent = `Lv.${lv.level}`;
  $('#route-rank').textContent = lv.rank;
  $('#route-total').textContent = `${Math.min(c.cleared, STAGES.length)}/${STAGES.length}`;
  const demo = prefs.mode === 'demo';
  let html = '<div class="route-line"><i id="route-walked"></i></div>';
  STAGES.forEach((st, i) => {
    const chi = chapterOf(i);
    const ch = CHAPTERS[chi];
    if (ch.from === i) {
      const got = Math.max(0, Math.min(c.cleared, ch.to + 1) - ch.from);
      html += `<div class="route-chapter" data-ch="${chi}"><span class="mono">FILE ${'ABC'[chi]} · CHAPTER ${chi + 1}</span><b>${ch.name}</b><small>${ch.sub}</small><em class="mono">${got}/${ch.to - ch.from + 1}</em></div>`;
    }
    const state = i < c.cleared ? 'done' : i === c.cleared ? 'current' : 'locked';
    const checks = stageChecks(st, null, { demo });
    const secret = state === 'locked';
    html += `<article class="case ${state} ${i % 2 ? 'right' : 'left'}" data-stage="${i}">
      <i class="pin"></i>
      <div class="case-card">
        <header><span class="mono">CASE ${String(i + 1).padStart(2, '0')}</span><span class="stamp">${STAMP[state]}</span></header>
        <b>${st.name}</b>
        <p>${secret ? '<span class="redact">████████</span> <span class="redact">██████</span>' : st.desc}</p>
        <ul>${checks.map(k => `<li class="${k.waived ? 'waived' : ''}">${k.label}${k.waived ? '<small>（示範不計）</small>' : ''}</li>`).join('')}</ul>
        <footer><span class="mono">過關 +${st.reward} 金幣</span>${state === 'current' ? '<button class="btn primary" data-action="briefing">潛入這關<span class="arrow"></span></button>' : secret ? `<span class="locked-tag">${ROUTE_ICONS.lock}先打下前一關</span>` : ''}</footer>
        ${state === 'current' ? '<canvas class="route-thief"></canvas>' : ''}
      </div>
    </article>`;
    if (ch.to === i) {
      const open = c.cleared > ch.to;
      html += `<div class="route-vault${open ? ' open' : ''}"><i class="pin vault">${ROUTE_ICONS.vault}</i><span><b>${ch.name}・章節金庫</b><small>${open ? '整章得手，金庫已打開' : '打完這一章的所有案件就能打開'}</small></span></div>`;
    }
  });
  const map = $('#route-map');
  map.innerHTML = html;
  // 走過的路：從頂端畫到目前這關的圖釘
  const pin = map.querySelector('.case.current .pin') || (c.cleared ? [...map.querySelectorAll('.pin')].pop() : null);
  const walked = $('#route-walked');
  walked.style.height = pin ? `${pin.getBoundingClientRect().top - map.getBoundingClientRect().top + 7}px` : '0';
  // 小偷：跟商店預覽一樣，用離屏 renderer 畫好再貼上
  const tc = map.querySelector('.route-thief');
  if (tc) {
    iconRenderer.portrait(skinLook(loadShop().equipped), 1.3, 0);
    const d = Math.min(window.devicePixelRatio || 1, 2);
    tc.width = Math.round(tc.clientWidth * d) || 120;
    tc.height = Math.round(tc.clientHeight * d) || 130;
    tc.getContext('2d').drawImage(iconCanvas, 0, 0, tc.width, tc.height);
  }
}

// 標題下方顯示目前捲到哪一章
function syncRouteBanner() {
  const sc = $('#route-scroll');
  let chi = 0;
  for (const el of $$('#route-map .route-chapter')) if (el.offsetTop <= sc.scrollTop + sc.clientHeight * 0.35) chi = Number(el.dataset.ch);
  $('#route-chapter-now').textContent = `CHAPTER ${chi + 1} · ${CHAPTERS[chi].name}`;
}
$('#route-scroll').addEventListener('scroll', syncRouteBanner, { passive: true });
addEventListener('resize', () => { if (screen === 'route') renderRoute(); });

// ── 關卡結果 ──
function showStage(stage, s) {
  const box = $('#res-stage');
  box.hidden = !stage;
  if (!stage) return;
  box.classList.toggle('passed', stage.passed);
  box.innerHTML = `<span class="mono dim">MISSION ${String(stage.index + 1).padStart(2, '0')}</span>
    <b>${stage.passed ? `過關！${stage.name}` : `${stage.name}・還差一點`}</b>
    ${stage.passed ? `<em class="mono">+${stage.reward} 金幣${stage.index + 1 < STAGES.length ? `・下一關：${STAGES[stage.index + 1].name}` : '・全部目標得手'}</em>` : ''}
    <ul>${stage.checks.map(k => `<li class="${k.ok ? 'ok' : 'no'}">${k.label}</li>`).join('')}</ul>`;
  if (stage.passed) sfx.achievement();
}

// ── 休息時間 ──
// 番茄鐘的休息：一般 5 分鐘，今天每完成第 4 場就長休息 15 分鐘；Demo 用的短行動只休息 1 分鐘
const REVEAL_KEY = 'focus-thief:stash';
const REST_TIPS = [
  '站起來伸展一下肩膀和脖子。',
  '喝口水，看看窗外遠方 20 秒。',
  '跟著圓圈呼吸：吸氣四秒，吐氣六秒。',
  '這段時間別滑手機，讓大腦真的休息。',
  '起來走一走，讓血液流回腿上。',
  '閉上眼睛，聽一下音樂就好。',
];
const BREATH_IN = 4, BREATH_OUT = 6;
const restCanvas = $('#rest-scene');
const restScene = createRestScene(restCanvas);

// 休息長度由玩家在行動簡報自己選（prefs.rest，分鐘）
function breakLength() {
  const min = Number(prefs.rest);
  return (min > 0 && min <= 60 ? min : 5) * 60;
}

// 結算時把 commit 的獎勵和經驗值先收起來，休息時才打開；沒休息就留到下次休息一起揭曉
function loadReveal() {
  try { const v = JSON.parse(localStorage.getItem(REVEAL_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function stashReveal(entry) {
  try { localStorage.setItem(REVEAL_KEY, JSON.stringify([...loadReveal(), entry].slice(-10))); } catch { /* 存不了就算了 */ }
}

function startRest() {
  typing++;
  speechSynthesis?.cancel?.();
  const total = breakLength();
  rest = { total, left: total, done: false, timers: [], tip: 0, tipAt: 0 };
  music.stop();
  restMusic.start();
  show('rest');
  restScene.resize();
  $('#rest-title').textContent = total >= 900 ? '長休息：好好放鬆一下' : '回安全屋喘口氣';
  $('#rest-tip').textContent = REST_TIPS[0];
  $('#rest-skip').hidden = false;
  $('#rest-again').hidden = true;
  $('#rest-home').hidden = true;
  $('#screen-rest').classList.remove('done');
  buildReveal(loadReveal());
  try { localStorage.removeItem(REVEAL_KEY); } catch { /* 忽略 */ }
}

function restFrame(dt) {
  const r = rest;
  if (!r.done) {
    r.left -= dt * SPEED;
    if (r.left <= 0) finishRest(false);
  }
  const elapsed = r.total - Math.max(0, r.left);
  // 呼吸引導：吸 4 秒、吐 6 秒
  const cyc = (performance.now() / 1000) % (BREATH_IN + BREATH_OUT);
  const inhale = cyc < BREATH_IN;
  const breath = inhale ? ease(cyc / BREATH_IN) : 1 - ease((cyc - BREATH_IN) / BREATH_OUT);
  restScene.frame(dt, { progress: elapsed / r.total, breath });
  put('#rest-time', 'text', fmt(Math.ceil(Math.max(0, r.left))));
  put('#breath', '--b', breath.toFixed(3));
  put('#breath-text', 'text', inhale ? '吸氣' : '吐氣');
  r.tipAt += dt;
  if (r.tipAt > 20 && !r.done) {
    r.tipAt = 0;
    r.tip = (r.tip + 1) % REST_TIPS.length;
    $('#rest-tip').textContent = REST_TIPS[r.tip];
  }
}
const ease = t => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));

// skipped：玩家按了「提早結束」
function finishRest(skipped) {
  if (!rest || rest.done) return;
  rest.done = true;
  rest.left = 0;
  if (!skipped) {
    sfx.chime();
    navigator.vibrate?.([80, 120, 80]);
  }
  $('#screen-rest').classList.add('done');
  $('#rest-title').textContent = skipped ? '休息結束' : '天亮了，休息結束';
  $('#rest-tip').textContent = '準備好了就再潛入一次。';
  $('#rest-skip').hidden = true;
  $('#rest-again').hidden = false;
  $('#rest-home').hidden = false;
}

function stopRest() {
  if (!rest) return;
  for (const t of rest.timers) clearTimeout(t);
  rest = null;
  restMusic.stop();
}

// 贓物袋揭曉：卡片一張一張慢慢翻出來，配合休息的節奏，不急
function buildReveal(entries) {
  const box = $('#reveal');
  box.innerHTML = '';
  const sum = k => entries.reduce((a, e) => a + (e[k] || 0), 0);
  const commits = sum('commits'), keysUsed = sum('keysUsed'), knocked = sum('knocked'), coins = sum('commitCoins');
  const cards = [];

  const bag = document.createElement('div');
  bag.className = 'reveal-card bag';
  if (commits) {
    bag.innerHTML = `<span class="label">贓物袋</span>
      <b class="big"><svg viewBox="0 0 32 32"><circle cx="9" cy="16" r="5"/><path d="M14 16h14M23 16v4M27 16v3"/></svg>+${commits} 把鑰匙</b>
      <p>你專心時推了 ${commits} 個 commit，它們在背景安靜地換成了鑰匙。</p>
      <ul>
        ${keysUsed ? `<li>自動替你引開警衛 ${keysUsed} 次</li>` : '<li>這次沒用上，警衛一直沒逼近</li>'}
        ${knocked ? `<li>順手打暈 ${knocked} 位警衛</li>` : ''}
        <li class="gold">金幣 +${coins}</li>
      </ul>`;
  } else {
    bag.innerHTML = `<span class="label">贓物袋</span><b>空空的</b>
      <p>${prefs.repo ? '這次沒有偵測到新的 commit。下次專注時推一個，鑰匙會自己出現在袋子裡。' : '在行動簡報填上 GitHub repo，專注時推的 commit 會在背景換成鑰匙，休息時在這裡揭曉。'}</p>`;
  }
  cards.push({ el: bag, sound: commits ? 'commit' : null });

  const withXp = entries.filter(e => e.xp);
  if (withXp.length) {
    const first = withXp[0].before, last = withXp[withXp.length - 1].after;
    const total = withXp.reduce((a, e) => a + e.xp.total, 0);
    const parts = {};
    for (const e of withXp) for (const p of e.xp.parts) parts[p.label] = (parts[p.label] || 0) + p.xp;
    const up = last.level > first.level;
    const xp = document.createElement('div');
    xp.className = `reveal-card xp${up ? ' up' : ''}`;
    xp.innerHTML = `<span class="label">犯罪生涯</span>
      <b class="big">經驗 +${total}</b>
      <p class="parts mono">${Object.entries(parts).map(([k, v]) => `${k} +${v}`).join('　')}</p>
      <div class="lv-row"><span class="mono">Lv.<em>${first.level}</em></span><span class="xp-bar"><i style="width:${(first.into / first.need * 100).toFixed(1)}%"></i></span></div>
      <p class="lv-up">${up ? `升級！Lv.${last.level}「${last.rank}」` : `再 ${last.need - last.into} XP 升到 Lv.${last.level + 1}`}</p>`;
    cards.push({ el: xp, sound: up ? 'achievement' : null, after: () => {
      const bar = xp.querySelector('.xp-bar i');
      if (up) {
        bar.style.width = '100%';
        rest?.timers.push(setTimeout(() => {
          bar.style.transition = 'none'; bar.style.width = '0%';
          xp.querySelector('.lv-row em').textContent = last.level;
          requestAnimationFrame(() => { bar.style.transition = ''; bar.style.width = `${(last.into / last.need * 100).toFixed(1)}%`; });
        }, 1300));
      } else {
        bar.style.width = `${(last.into / last.need * 100).toFixed(1)}%`;
      }
    } });
  }

  const achv = entries.flatMap(e => e.achievements || []);
  if (achv.length) {
    const el = document.createElement('div');
    el.className = 'reveal-card achv-card';
    el.innerHTML = `<span class="label">藏起來的成就</span>${achv.map(a => `<p><i class="badge-mark">${a.name[0]}</i><b>${a.name}</b><small>${a.desc}</small></p>`).join('')}`;
    cards.push({ el, sound: 'achievement' });
  }

  cards.forEach((c, i) => {
    box.append(c.el);
    rest.timers.push(setTimeout(() => {
      c.el.classList.add('show');
      if (c.sound) sfx[c.sound]();
      if (c.after) setTimeout(c.after, 400);
    }, 2200 + i * 1800));
  });
}

// ── 新手教學：背景用真的遊戲畫面照腳本演（腳本在 src/game/tutorial.js）──
// 第一次按「開始行動」會先跳出來；看過（存在 localStorage）或已經玩過一場就直接進簡報。首頁「新手教學」可以重看。
let tut = null;           // { i, t, prevT, sim, held, then, lastPhase, lit, played }
let tutorialDone = false; // 存不進 localStorage（無痕）時，至少這次開著的期間不再跳
const needsTutorial = () => shouldShowTutorial({ seen: tutorialDone || tutorialSeen(), sessions: loadStats().sessions.length });
$('#tut-dots').innerHTML = TUTORIAL.map((_, i) => `<button data-step="${i}" aria-label="第 ${i + 1} 步"></button>`).join('');
$('#tut-meter').innerHTML = '<i></i>'.repeat(20);

function openTutorial(then = 'title') {
  music.start();
  $('#qr-panel').classList.remove('open');
  tut = { i: 0, then };
  show('tutorial');
  goTutorial(0);
}

function goTutorial(i) {
  const step = TUTORIAL[i];
  Object.assign(tut, { i, t: 0, prevT: -1, sim: newSim(), held: false, lastPhase: 'sneak', lit: -1, played: new Set() });
  renderer.reset();
  music.setFlow(false);
  const card = $('#tut-card');
  card.classList.remove('swap');
  void card.offsetWidth; // 重新觸發換頁動畫
  card.classList.add('swap');
  const pad = n => String(n).padStart(2, '0');
  $('#tut-count').textContent = `${pad(i + 1)} / ${pad(TUTORIAL.length)}`;
  $('#tut-eyebrow').textContent = step.eyebrow;
  $('#tut-title').textContent = step.title;
  $('#tut-text').textContent = step.text;
  $('#tut-tip').textContent = step.tip;
  $('#tut-hold').hidden = !step.hold;
  $('#tut-prev').disabled = i === 0;
  const last = i === TUTORIAL.length - 1;
  $('#tut-next').innerHTML = `${last ? (tut.then === 'briefing' ? '開始第一次行動' : '開始行動') : '下一步'}<span class="arrow"></span>`;
  $$('#tut-dots button').forEach((b, k) => { b.className = k === i ? 'on' : k < i ? 'done' : ''; });
}

function setTutorialHeld(v) {
  if (!tut) return;
  if (v) tut.sim = { ...tut.sim, touched: true };
  tut.held = v;
}

function tutorialFx(fx) {
  const first = !tut.played.has(fx);
  tut.played.add(fx);
  if (fx === 'caught') { renderer.caught(); if (first) sfx.alarm(); }
  else if (fx === 'flow') { sfx.achievement(); music.setFlow(true); }
  else if (fx === 'key') { renderer.lockpick(); sfx.lockpick(); }
  else if (fx === 'vault') { renderer.vaultOpened(); sfx.vault(); }
}

// 每一幀：推進腳本、觸發特效、更新卡片下方的小 HUD，回傳給 renderer 的畫面狀態
function tutorialFrame(dt) {
  const step = TUTORIAL[tut.i];
  tut.t += dt;
  const t = step.loop ? tut.t % step.loop : tut.t;
  if (step.hold) tut.sim = stepSim(tut.sim, dt, tut.held);
  for (const fx of crossedCues(step, tut.prevT, t)) tutorialFx(fx);
  tut.prevT = t;
  const view = tutorialScene(step.id, t, tut.sim);
  const alarm = view.phase === 'alarm', hide = view.phase === 'hide';
  if (hide && tut.lastPhase === 'sneak') sfx.hide();
  tut.lastPhase = view.phase;
  put('#tut-route', 'width', `${(view.progress * 100).toFixed(1)}%`);
  put('#tut-susp', 'text', String(Math.round(view.suspicion)));
  const lit = Math.round(view.suspicion / 5);
  if (tut.lit !== lit) {
    tut.lit = lit;
    $$('#tut-meter i').forEach((el, k) => { el.className = k < lit ? `on ${k >= 13 ? 'hot' : k >= 8 ? 'warn' : ''}` : ''; });
  }
  const tone = alarm ? 'hot' : hide ? 'warn' : view.flow ? 'flow' : '';
  put('#tut-alert', 'class', `tut-alert ${tone}`);
  put('#tut-status', 'class', `status ${tone}`);
  put('#tut-status', 'text', view.mode === 'result' ? '金庫已開啟' : alarm ? '警報' : hide ? '躲藏中' : view.flow ? '心流中 · 金幣 +20%' : '潛行中');
  if (step.hold) put('#tut-hold', 'class', `tut-hold${tut.sim.held ? ' on' : ''}`);
  music.setTension(alarm ? 1 : view.suspicion / 100);
  return view;
}

function closeTutorial(next) {
  if (!tut) return;
  tutorialDone = true;
  markTutorialSeen();
  tut = null;
  music.setFlow(false);
  music.setTension(0.05);
  renderer.reset();
  if (next === 'briefing') { syncBriefing(); show('briefing'); }
  else { refreshTitleStats(); show('title'); }
}

// ── 按鈕與鍵盤 ──
const actions = {
  briefing: () => {
    if (needsTutorial()) return openTutorial('briefing');
    music.start(); $('#qr-panel').classList.remove('open'); syncBriefing(); show('briefing');
  },
  tutorial: () => openTutorial('title'),
  'tutorial-next': () => { if (tut) tut.i < TUTORIAL.length - 1 ? goTutorial(tut.i + 1) : closeTutorial('briefing'); },
  'tutorial-prev': () => { if (tut && tut.i > 0) goTutorial(tut.i - 1); },
  'tutorial-skip': () => closeTutorial(tut?.then),
  archive: () => openArchive(),
  shop: () => openShop(),
  home: goHome,
  start: () => startHeist(),
  abort: () => engine?.abort(),
  'six-seven': () => sixSeven(),
  lockpick: () => engine?.useLockpick(),
  'fake-commit': () => engine?.addCommits(1),
  again: () => { stopRest(); music.start(); typing++; speechSynthesis?.cancel?.(); $('#poster-view').hidden = true; syncBriefing(); show('briefing'); },
  rest: () => startRest(),
  route: () => openRoute(),
  'rest-skip': () => finishRest(true),
  narrate,
  poster: openPoster,
  'poster-share': sharePoster,
  'poster-close': () => { $('#poster-view').hidden = true; },
  'poster-delete': removeViewing,
  'relic-camera': () => openRelicCam(),
  'relic-reidentify': reidentifyViewing,
  'relic-snap': snapRelic,
  'relic-cam-close': closeRelicCam,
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

$$('[data-relic-style]').forEach(b => b.addEventListener('click', () => {
  if (!relic) return;
  sfx.ui();
  relic.style = b.dataset.relicStyle;
  showRelic();
}));
for (const sel of ['#relic-file', '#relic-capture']) {
  $(sel).addEventListener('change', e => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) takeRelic(f);
  });
}
$$('[data-tab]').forEach(b => b.addEventListener('click', () => { sfx.ui(); openArchive(b.dataset.tab); }));
$$('[data-shop-tab]').forEach(b => b.addEventListener('click', () => { sfx.ui(); openShop(b.dataset.shopTab); }));
$('#screen-shop').addEventListener('click', e => {
  const b = e.target.closest('[data-buy], [data-equip]');
  if (!b || b.disabled) return;
  if (b.dataset.buy) shopBuy(b.dataset.buy);
  else shopEquip(b.dataset.equip);
});
$('#vault-game').addEventListener('pointerdown', e => { e.preventDefault(); pressVault(); });
$('#tut-dots').addEventListener('click', e => {
  const b = e.target.closest('[data-step]');
  if (b && tut) { sfx.ui(); goTutorial(Number(b.dataset.step)); }
});
// 教學「按住假裝滑手機」：按住＝分心，放開＝專心
const tutHold = $('#tut-hold');
tutHold.addEventListener('pointerdown', e => { e.preventDefault(); tutHold.setPointerCapture?.(e.pointerId); setTutorialHeld(true); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) tutHold.addEventListener(ev, () => setTutorialHeld(false));
tutHold.addEventListener('contextmenu', e => e.preventDefault());

// 示範模式：按鈕點一下切換，鍵盤按住生效
$$('.demo-pad [data-signal]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.signal;
  demoSignals[k] = !demoSignals[k];
}));
const KEYMAP = { p: 'phone', a: 'away', n: 'noise', s: 'appSwitch' };
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.repeat) return;
  const k = e.key.toLowerCase();
  if (screen === 'tutorial' && tut) {
    if (k === 'escape') actions['tutorial-skip']();
    else if (k === 'arrowright' || (k === 'enter' && !e.target.closest?.('button'))) { e.preventDefault(); actions['tutorial-next'](); }
    else if (k === 'arrowleft') actions['tutorial-prev']();
    else if (k === 'p' && TUTORIAL[tut.i].hold) setTutorialHeld(true);
    return;
  }
  if (vault && (k === ' ' || k === 'enter')) {
    e.preventDefault();
    return pressVault();
  }
  if (screen === 'game' && engine) {
    if (KEYMAP[k] && engine.state.mode === 'demo') demoSignals[KEYMAP[k]] = true;
    if (k === 'l') engine.useLockpick();
    if (k === 'c' && engine.state.mode === 'demo') engine.addCommits(1);
    if (k === '7' && engine.state.mode === 'demo') sixSeven();
  }
  if (k === 'escape' && (screen === 'briefing' || screen === 'archive' || screen === 'shop' || screen === 'route')) goHome();
  if (k === 'escape' && !$('#poster-view').hidden) $('#poster-view').hidden = true;
  if (k === 'escape' && !$('#relic-cam').hidden) closeRelicCam();
});
addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (k === 'p' && tut) setTutorialHeld(false);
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
  // 休息時只畫安全屋，潛行場景先停著省電
  if (screen === 'rest' && rest) {
    restFrame(dt);
    return requestAnimationFrame(loop);
  }
  const s = engine?.state;
  const view = screen === 'tutorial' && tut ? tutorialFrame(dt)
    : screen === 'game' || screen === 'result'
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
window.__ft = { renderer };
const pairCode = params.get('pair');
if (pairCode && /^[A-Z0-9]{4}$/i.test(pairCode)) runRemoteController(pairCode);
else show('title');
