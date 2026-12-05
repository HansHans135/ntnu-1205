// VS Code 擴充套件（vscode-extension/）的測試。
// 純邏輯直接測；extension.js 用一個假的 vscode 模組載入，模擬側邊欄、狀態列、時間，完整跑幾場。
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createEngine } from '../src/game/engine.js';
import { LOOT } from '../src/services/loot.js';
import { build, toCjs } from '../vscode-extension/build.mjs';

const require = createRequire(import.meta.url);
build(); // 產生 out/engine.cjs、out/loot.cjs、media/game/（extension.js 會用到）
const { FocusWatcher } = require('../vscode-extension/lib/watch.js');
const S = require('../vscode-extension/lib/session.js');
const { countNewCommits } = require('../vscode-extension/lib/commits.js');
const { renderHtml } = require('../vscode-extension/lib/html.js');

const T0 = Date.UTC(2026, 11, 5, 12, 0, 0);

test('偵測：離開 VS Code 寬限內不算，超過才算切出去', () => {
  const w = new FocusWatcher({ leaveGraceSec: 90, idleSec: 300, now: T0 });
  w.windowFocus(false, T0);
  assert.equal(w.signals(T0 + 60_000).appSwitch, false);
  assert.match(w.chips(T0 + 60_000)[0].text, /離開 VS Code 60 秒・30 秒內回來不算/);
  assert.equal(w.signals(T0 + 91_000).appSwitch, true);
  assert.deepEqual(w.chips(T0 + 91_000), [{ text: '離開 VS Code', tone: 'hot' }]);
  // 離開期間不算發呆
  assert.equal(w.signals(T0 + 400_000).away, false);
  w.windowFocus(true, T0 + 400_000);
  assert.deepEqual(w.signals(T0 + 400_000), { phone: false, noise: false, appSwitch: false, away: false });
});

test('偵測：在 VS Code 裡太久沒動算發呆，有動就重新計時', () => {
  const w = new FocusWatcher({ leaveGraceSec: 90, idleSec: 300, now: T0 });
  assert.equal(w.signals(T0 + 299_000).away, false);
  assert.match(w.chips(T0 + 280_000)[0].text, /一陣子沒動了/);
  assert.equal(w.signals(T0 + 301_000).away, true);
  w.activity(T0 + 301_000);
  assert.equal(w.signals(T0 + 302_000).away, false);
  // 新的一場重新計時
  w.reset(T0 + 900_000);
  assert.equal(w.signals(T0 + 901_000).away, false);
});

test('偵測：示範模式只看按鈕，不看 VS Code', () => {
  const w = new FocusWatcher({ now: T0 });
  w.windowFocus(false, T0);
  assert.equal(w.signals(T0 + 999_000, 'demo').appSwitch, false);
  w.demo('phone', true);
  assert.equal(w.signals(T0, 'demo').phone, true);
  assert.deepEqual(w.chips(T0, 'demo'), [{ text: '手機', tone: 'hot' }]);
  w.demo('nope', true);
  w.clearDemo();
  assert.equal(w.signals(T0, 'demo').phone, false);
});

test('commit：只算這場開始後的，同一個 hash 只算一次', () => {
  const seen = new Set();
  const commits = [
    { hash: 'a', commitDate: new Date(T0 + 5000) },
    { hash: 'b', authorDate: new Date(T0 + 1000) },
    { hash: 'old', commitDate: new Date(T0 - 60_000) },
    { hash: 'nodate' },
  ];
  assert.equal(countNewCommits(commits, T0, seen), 2);
  assert.equal(countNewCommits(commits, T0, seen), 0);
  assert.equal(countNewCommits([{ hash: 'c', commitDate: new Date(T0 + 9000) }, ...commits], T0, seen), 1);
});

test('快照與狀態列：潛行、躲藏、警報、心流、結算', () => {
  const e = createEngine({ goalSec: 60, mode: 'vscode' });
  e.tick(10, {});
  let snap = S.snapshot(e);
  assert.equal(snap.view.mode, 'game');
  assert.ok(Math.abs(snap.view.progress - 10 / 60) < 1e-9);
  assert.equal(S.statusBar({ screen: 'game', hud: snap.hud }).text, '$(eye) 00:10 / 01:00');
  e.tick(2, { appSwitch: true });
  snap = S.snapshot(e);
  const st = S.statusBar({ screen: 'game', hud: snap.hud });
  assert.equal(st.tone, 'warning');
  assert.match(st.text, /懷疑度/);
  assert.equal(S.statusBar({ screen: 'game', hud: { ...snap.hud, phase: 'alarm' } }).tone, 'error');
  assert.match(S.statusBar({ screen: 'game', hud: { ...snap.hud, phase: 'sneak', flow: true } }).text, /\$\(flame\)/);
  assert.equal(S.statusBar({ screen: 'result', result: { success: true, coins: 42 } }).text, '$(unlock) 金庫已開啟 +42');
  assert.equal(S.statusBar({ screen: 'lobby' }).text, '$(eye-closed) 專注小偷');
  assert.equal(S.statusBar({ screen: 'rest', rest: { leftSec: 299.2, done: false } }).text, '$(coffee) 休息 05:00');
  assert.equal(S.statusBar({ screen: 'rest', rest: { leftSec: 0, done: true } }).text, '$(bell) 休息結束');
  e.abort();
  assert.equal(S.snapshot(e).view.mode, 'result');
});

test('戰績：金幣、成功次數、連續天數、最多 30 場、戰利品', () => {
  const day = d => new Date(2026, 11, d, 20, 0, 0);
  const r = { success: true, focusSec: 1500, caught: 0, coins: 120, commits: 2 };
  let { stats, streakUp, isNewLoot } = S.applyResult(undefined, r, { now: day(4), lootId: 'night-vase' });
  assert.equal(stats.coins, 120);
  assert.equal(stats.heists, 1);
  assert.equal(stats.streak, 1);
  assert.equal(streakUp, true);
  assert.equal(isNewLoot, true);
  ({ stats, isNewLoot } = S.applyResult(stats, r, { now: day(5), lootId: 'night-vase' }));
  assert.equal(stats.streak, 2);
  assert.equal(isNewLoot, false);
  assert.equal(stats.loot['night-vase'].count, 2);
  // 同一天再一場不會再加連續天數；太短（不到 1 分鐘）也不算
  ({ stats, streakUp } = S.applyResult(stats, { ...r, success: false, focusSec: 30, coins: 0 }, { now: day(5) }));
  assert.equal(streakUp, false);
  assert.equal(stats.heists, 2);
  assert.equal(S.currentStreak(stats, day(6)), 2);
  assert.equal(S.currentStreak(stats, day(8)), 0, '斷掉就顯示 0');
  for (let i = 0; i < 40; i++) ({ stats } = S.applyResult(stats, r, { now: day(5) }));
  assert.equal(stats.sessions.length, 30);
  const lobby = S.lobbyStats(stats, 16, day(5));
  assert.equal(lobby.loot, 1);
  assert.equal(lobby.lootTotal, 16);
  assert.equal(lobby.focusMin, Math.floor(stats.totalFocusSec / 60));
});

test('建置：engine 轉成 CommonJS 後跟原本的算出一樣的結果', () => {
  const cjs = require('../vscode-extension/out/engine.cjs');
  const run = mod => {
    const e = mod.createEngine({ goalSec: 120, mode: 'demo', random: () => 0.1 });
    for (let i = 0; i < 400; i++) e.tick(0.1, { phone: i % 50 < 12 });
    e.addCommits(2);
    for (let i = 0; i < 2000 && !e.state.finished; i++) e.tick(0.1, {});
    return { coins: e.state.coins, caught: e.state.caught, guards: e.state.guards, flowSec: Math.round(e.state.flowSec) };
  };
  assert.deepEqual(run(cjs), run({ createEngine }));
  assert.throws(() => toCjs("import x from './y.js';\nexport const a = 1;", 'x.js'), /import/);
  assert.throws(() => toCjs('export default 1;', 'x.js'), /export/);
  // webview 用的檔案跟網頁版原檔一致（只多一行註解）
  const copied = readFileSync(new URL('../vscode-extension/media/game/render.js', import.meta.url), 'utf8');
  assert.ok(copied.endsWith(readFileSync(new URL('../src/game/render.js', import.meta.url), 'utf8')));
});

test('自訂時間：只收範圍內的整數分鐘', () => {
  assert.equal(S.toMinutes(7, S.FOCUS_RANGE), 7);
  assert.equal(S.toMinutes('40', S.FOCUS_RANGE), 40);
  assert.equal(S.toMinutes(180, S.FOCUS_RANGE), 180);
  for (const bad of [0, 181, 2.5, 'abc', '', null, undefined, -3]) assert.equal(S.toMinutes(bad, S.FOCUS_RANGE), null, String(bad));
  assert.equal(S.toMinutes(60, S.REST_RANGE), 60);
  assert.equal(S.toMinutes(61, S.REST_RANGE), null);
});

test('webview HTML：有 CSP、nonce，腳本是 module', () => {
  const html = renderHtml({ cspSource: 'https://res.test', asUri: p => `https://res.test/media/${p}`, nonce: 'N0NCE', kind: 'panel' });
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /script-src 'nonce-N0NCE' https:\/\/res\.test/);
  assert.match(html, /<script type="module" nonce="N0NCE" src="https:\/\/res\.test\/media\/webview\.js">/);
  assert.match(html, /<body class="panel"/);
  assert.doesNotMatch(html, /unsafe-eval/);
});

// ── 假的 vscode：只做 extension.js 用到的部分 ──
function makeEvent() {
  const fns = new Set();
  const event = fn => { fns.add(fn); return { dispose: () => fns.delete(fn) }; };
  event.fire = data => { for (const fn of [...fns]) fn(data); };
  return event;
}

function fakeVscode({ config = {}, git = null } = {}) {
  const ev = {};
  const E = name => (ev[name] ||= makeEvent());
  const status = { text: '', tooltip: '', command: null, backgroundColor: undefined, show() {}, dispose() {} };
  const commands = new Map();
  const created = { panels: [], views: [], info: [], executed: [] };
  const makeWebview = () => {
    const onMsg = makeEvent();
    return {
      options: null, html: '', cspSource: 'https://res.test', sent: [],
      asWebviewUri: uri => ({ toString: () => `https://res.test${uri.path}` }),
      postMessage(m) { this.sent.push(m); return Promise.resolve(true); },
      onDidReceiveMessage: onMsg,
      send: m => onMsg.fire(m),
    };
  };
  const vscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    ViewColumn: { Active: -1 },
    ThemeColor: class { constructor(id) { this.id = id; } },
    Uri: { joinPath: (base, ...parts) => ({ path: [base.path, ...parts].join('/') }) },
    window: {
      state: { focused: true },
      createStatusBarItem: () => status,
      registerWebviewViewProvider(id, provider) { created.provider = provider; created.viewId = id; return { dispose() {} }; },
      createWebviewPanel(id, title) {
        const disposed = makeEvent();
        const panel = { id, title, webview: makeWebview(), onDidDispose: disposed, reveal() { this.revealed = true; }, dispose: () => disposed.fire() };
        created.panels.push(panel);
        return panel;
      },
      showInformationMessage: m => { created.info.push(m); return Promise.resolve(); },
      showQuickPick: items => Promise.resolve(items.find(i => i.minutes === 1)),
      onDidChangeWindowState: E('windowState'),
      onDidChangeTextEditorSelection: E('selection'),
      onDidChangeTextEditorVisibleRanges: E('visible'),
      onDidChangeActiveTextEditor: E('editor'),
      onDidChangeActiveTerminal: E('terminal'),
      onDidOpenTerminal: E('openTerminal'),
    },
    workspace: {
      getConfiguration: () => ({ get: (k, d) => (k in config ? config[k] : d) }),
      onDidChangeConfiguration: E('config'),
      onDidChangeTextDocument: E('text'),
    },
    commands: {
      registerCommand: (id, fn) => { commands.set(id, fn); return { dispose() {} }; },
      executeCommand: (id, ...a) => { created.executed.push(id); return Promise.resolve(commands.get(id)?.(...a)); },
    },
    debug: { onDidStartDebugSession: E('debug'), onDidChangeActiveDebugSession: E('debugActive') },
    extensions: { getExtension: id => (id === 'vscode.git' && git ? { isActive: true, exports: { getAPI: () => git } } : undefined) },
  };
  // 開一個側邊欄 webview
  const openView = () => {
    const disposed = makeEvent();
    const view = { webview: makeWebview(), onDidDispose: disposed, dispose: () => disposed.fire() };
    created.provider.resolveWebviewView(view);
    created.views.push(view);
    return view;
  };
  return { vscode, ev, status, commands, created, openView };
}

function loadExtension(fake) {
  const Module = require('node:module');
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function (request, ...rest) {
    return request === 'vscode' ? 'vscode' : resolve.call(this, request, ...rest);
  };
  require.cache.vscode = { id: 'vscode', filename: 'vscode', loaded: true, exports: fake.vscode };
  const path = require.resolve('../vscode-extension/extension.js');
  delete require.cache[path];
  try {
    return require(path);
  } finally {
    Module._resolveFilename = resolve;
  }
}

function makeContext() {
  const store = {};
  return {
    subscriptions: [],
    extensionUri: { path: '/ext' },
    globalState: { get: (k, d) => (k in store ? store[k] : d), update: (k, v) => { store[k] = v; return Promise.resolve(); } },
    store,
  };
}

const last = (sent, type) => [...sent].reverse().find(m => m.type === type);
// 假時鐘一次跳很多時，Date 會直接跳到終點；一次走 100 毫秒，才跟真的 setInterval 一樣
const advance = (t, ms) => { for (let i = 0; i < ms / 100; i++) t.mock.timers.tick(100); };
const flush = () => new Promise(r => setImmediate(r));

test('擴充主程式：示範模式完整跑一場（側邊欄、狀態列、分心、結算、回大廳）', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: T0 });
  const fake = fakeVscode();
  const ext = loadExtension(fake);
  const ctx = makeContext();
  const ctl = ext.activate(ctx);
  assert.equal(fake.created.viewId, 'focusThief.game');
  assert.equal(fake.status.text, '$(eye-closed) 專注小偷');
  for (const id of ['focusThief.start', 'focusThief.abort', 'focusThief.openPanel', 'focusThief.show']) assert.ok(fake.commands.has(id), id);

  const view = fake.openView();
  const wv = view.webview;
  assert.match(wv.html, /<script type="module"/);
  assert.equal(wv.options.enableScripts, true);
  wv.send({ type: 'ready' });
  const init = last(wv.sent, 'init');
  assert.equal(init.screen, 'lobby');
  assert.equal(init.stats.lootTotal, LOOT.length);
  assert.equal(init.audioOwner, true);

  wv.send({ type: 'start', minutes: 1, mode: 'demo' });
  assert.deepEqual(last(wv.sent, 'start'), { type: 'start', mode: 'demo', minutes: 1, carried: [], used: [] });
  advance(t, 5000);
  assert.match(fake.status.text, /^\$\(eye\) 00:0[45] \/ 01:00/);
  assert.ok(last(wv.sent, 'state').snap.hud.focusSec >= 4.5);

  // 示範按鈕：假裝滑手機 → 懷疑度上升、躲起來、狀態列變黃
  wv.send({ type: 'demo', signal: 'phone', on: true });
  advance(t, 2500);
  assert.ok(wv.sent.some(m => m.type === 'event' && m.name === 'hide'));
  assert.equal(last(wv.sent, 'state').chips[0].text, '手機');
  assert.equal(fake.status.backgroundColor?.id, 'statusBarItem.warningBackground');
  wv.send({ type: 'demo', signal: 'phone', on: false });

  for (let i = 0; i < 120 && ctl.screen === 'game'; i++) advance(t, 1000);
  assert.equal(ctl.screen, 'result');
  const res = last(wv.sent, 'result');
  assert.equal(res.result.success, true);
  assert.ok(res.result.coins > 0);
  assert.ok(res.result.loot?.name);
  assert.equal(res.stats.heists, 1);
  assert.equal(ctx.store['focusThief.stats'].heists, 1);
  assert.match(fake.status.text, /金庫已開啟/);
  assert.match(fake.created.info[0], /金庫已開啟/);
  assert.deepEqual(ctx.store['focusThief.prefs'], { minutes: 1, rest: 5, mode: 'demo', sound: false });

  // 休息：設定 1 分鐘 → 進安全屋 → 狀態列倒數 → 時間到跳通知
  wv.send({ type: 'prefs', prefs: { rest: 1 } });
  wv.send({ type: 'rest' });
  assert.equal(ctl.screen, 'rest');
  const r1 = last(wv.sent, 'rest').rest;
  assert.equal(r1.total, 60);
  assert.equal(r1.done, false);
  assert.equal(fake.status.text, '$(coffee) 休息 01:00');
  advance(t, 30_000);
  assert.equal(fake.status.text, '$(coffee) 休息 00:30');
  advance(t, 31_000);
  assert.equal(last(wv.sent, 'rest').rest.done, true);
  assert.equal(fake.status.text, '$(bell) 休息結束');
  assert.match(fake.created.info.at(-1), /休息結束/);
  // 側邊欄重新載入也知道正在休息
  wv.send({ type: 'ready' });
  assert.equal(last(wv.sent, 'init').screen, 'rest');

  wv.send({ type: 'back' });
  assert.equal(last(wv.sent, 'lobby').stats.heists, 1);
  assert.equal(fake.status.text, '$(eye-closed) 專注小偷');
  for (const d of ctx.subscriptions) d.dispose?.();
});

test('擴充主程式：VS Code 模式離開太久被抓、commit 換鑰匙、大畫面接手出聲、撤退', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: T0 });
  const commits = [];
  const repoChanged = makeEvent();
  const git = { repositories: [{ state: { onDidChange: repoChanged }, log: async () => commits }], onDidOpenRepository: makeEvent() };
  const fake = fakeVscode({ config: { leaveGraceSeconds: 10 }, git });
  const ext = loadExtension(fake);
  const ctx = makeContext();
  const ctl = ext.activate(ctx);
  const side = fake.openView().webview;
  side.send({ type: 'ready' });
  assert.equal(last(side.sent, 'init').settings.leaveGraceSec, 10);

  side.send({ type: 'start', minutes: 25, mode: 'vscode' });
  await flush(); // 等 Git API 接上
  advance(t, 3000);

  // 推了一個 commit：repo 狀態變了 → 讀 log → 換成鑰匙（背景安靜進行）
  commits.unshift({ hash: 'c1', commitDate: new Date(Date.now()) });
  repoChanged.fire();
  advance(t, 900);
  await flush();
  assert.equal(ctl.engine.state.commits, 1);
  assert.equal(ctl.engine.state.keys, 1);

  // 切出 VS Code：寬限 10 秒內不算
  fake.ev.windowState.fire({ focused: false });
  advance(t, 8000);
  assert.equal(ctl.engine.state.suspicion, 0);
  assert.match(last(side.sent, 'state').chips[0].text, /離開 VS Code 8 秒/);
  // 超過寬限：懷疑度飆升，先自動用掉鑰匙，再被抓
  for (let i = 0; i < 80 && !ctl.engine.state.caught; i++) advance(t, 100);
  assert.ok(side.sent.some(m => m.type === 'event' && m.name === 'key-auto'));
  assert.equal(ctl.engine.state.caught, 1);
  assert.equal(fake.status.backgroundColor?.id, 'statusBarItem.errorBackground');
  // 回到 VS Code
  fake.ev.windowState.fire({ focused: true });
  advance(t, 4000);
  assert.equal(ctl.watcher.signals(Date.now()).appSwitch, false);

  // 打開大畫面：大畫面出聲，側邊欄安靜
  await fake.commands.get('focusThief.openPanel')();
  const panel = fake.created.panels[0];
  panel.webview.send({ type: 'ready' });
  assert.equal(last(panel.webview.sent, 'init').screen, 'game');
  assert.equal(last(panel.webview.sent, 'init').audioOwner, true);
  assert.equal(last(side.sent, 'audio').owner, false);
  // 再按一次只會把大畫面叫到前面
  await fake.commands.get('focusThief.openPanel')();
  assert.equal(fake.created.panels.length, 1);
  assert.equal(panel.revealed, true);
  panel.dispose();
  assert.equal(last(side.sent, 'audio').owner, true);

  // 進行中不能再開一場、不能休息；撤退
  assert.equal(ctl.start(5, 'demo'), false);
  assert.equal(ctl.startRest(), false);
  await fake.commands.get('focusThief.abort')();
  assert.equal(ctl.screen, 'result');
  const res = last(side.sent, 'result').result;
  assert.equal(res.success, false);
  assert.equal(res.loot, null);
  assert.equal(res.commits, 1);
  assert.equal(res.keysUsed, 1);
  assert.equal(fake.status.text, '$(circle-slash) 行動中止');
  assert.equal(fake.created.info.length, 0, '撤退不跳通知');
  // 撤退後也能休息；提早結束不跳通知
  side.send({ type: 'rest' });
  assert.equal(ctl.screen, 'rest');
  side.send({ type: 'rest-skip' });
  assert.equal(last(side.sent, 'rest').rest.done, true);
  assert.equal(last(side.sent, 'rest').skipped, true);
  assert.equal(fake.created.info.length, 0, '提早結束休息不跳通知');
  // 休息完直接再開一場（自訂 7 分鐘）
  side.send({ type: 'start', minutes: 7, mode: 'demo' });
  assert.equal(ctl.screen, 'game');
  assert.equal(ctl.engine.state.goalSec, 420);
  assert.equal(ctl.restState, null);
  ctl.abort();
  for (const d of ctx.subscriptions) d.dispose?.();
});

test('擴充主程式：自訂時間不合法就用上次的設定；命令面板可以輸入自訂分鐘', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: T0 });
  const fake = fakeVscode();
  const ext = loadExtension(fake);
  const ctx = makeContext();
  const ctl = ext.activate(ctx);
  ctl.setPrefs({ minutes: 40, rest: 12 });
  assert.deepEqual(ctl.prefs, { minutes: 40, rest: 12, mode: 'vscode', sound: false });
  ctl.setPrefs({ minutes: 999, rest: 0 });
  assert.equal(ctl.prefs.minutes, 40);
  assert.equal(ctl.prefs.rest, 12);
  ctl.start(999, 'demo');
  assert.equal(ctl.engine.state.goalSec, 40 * 60, '不合法的分鐘數改用上次的設定');
  ctl.abort();
  ctl.back();
  // 命令面板：選「自訂…」再輸入 33
  fake.vscode.window.showQuickPick = items => Promise.resolve(items.find(i => i.custom));
  let validate;
  fake.vscode.window.showInputBox = opts => { validate = opts.validateInput; return Promise.resolve('33'); };
  await fake.commands.get('focusThief.start')();
  assert.equal(ctl.engine.state.goalSec, 33 * 60);
  assert.equal(validate('0'), '請輸入 1 到 180 的整數');
  assert.equal(validate('90'), null);
  ctl.abort();
  for (const d of ctx.subscriptions) d.dispose?.();
});

test('擴充主程式：命令面板開始行動、設定改了馬上生效', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: T0 });
  const config = { idleMinutes: 5 };
  const fake = fakeVscode({ config });
  const ext = loadExtension(fake);
  const ctl = ext.activate(makeContext());
  await fake.commands.get('focusThief.start')();
  assert.equal(ctl.screen, 'game');
  assert.equal(ctl.engine.state.goalSec, 60, '假的 QuickPick 選了 1 分鐘');
  assert.ok(fake.created.executed.includes('workbench.view.extension.focusThief'));
  config.idleMinutes = 1;
  fake.ev.config.fire({ affectsConfiguration: s => s === 'focusThief' });
  assert.equal(ctl.watcher.idleSec, 60);
  // 打字算有在動；1 分鐘沒動就算發呆
  advance(t, 30_000);
  fake.ev.text.fire({ contentChanges: [{}], document: { uri: { scheme: 'file' } } });
  advance(t, 59_000);
  assert.equal(ctl.watcher.signals(Date.now()).away, false);
  advance(t, 2000);
  assert.equal(ctl.watcher.signals(Date.now()).away, true);
  ctl.abort();
});

test('VS Code 版的黑市與成就清單：拿掉用不到的，加上 VS Code 才有的', async () => {
  const P = require('../vscode-extension/lib/progress.js');
  const { ACHIEVEMENTS } = await import('../src/services/achievements.js');
  const { SKINS, MAPS, ITEMS } = await import('../src/services/shop.js');
  const ids = P.VS_ACHIEVEMENTS.map(a => a.id);
  for (const id of P.SKIP_ACHIEVEMENTS) assert.ok(!ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length, '成就 id 不能重複');
  assert.equal(ids.length, ACHIEVEMENTS.length - P.SKIP_ACHIEVEMENTS.length + ids.filter(id => id.startsWith('vs-')).length);
  assert.ok(!P.VS_ITEMS.some(i => i.id === 'earplugs'));
  assert.equal(P.VS_ITEMS.length, ITEMS.length - 1);
  // 目錄要能整包 postMessage：不能有函式
  const cat = P.catalog();
  assert.deepEqual(JSON.parse(JSON.stringify(cat)), cat);
  assert.equal(cat.skins.length, SKINS.length);
  assert.equal(cat.maps.length, MAPS.length);
  assert.equal(cat.loot.length, LOOT.length);
  // VS Code 才有的成就
  const shop = { owned: [...SKINS.map(k => k.id), ...MAPS.map(m => m.id)], spent: 0 };
  const got = P.evaluate({ shop, lootCount: LOOT.length, stats: { commitsTotal: 20 } }).map(a => a.id);
  for (const id of ['vs-wardrobe', 'vs-world', 'vs-vault-half', 'vs-vault-full', 'vs-commit-20']) assert.ok(got.includes(id), id);
  const glued = s => P.evaluate({ s: { success: true, mode: 'vscode', goalSec: 1500, caught: 1, guardsAdded: 1, distractSec: { appSwitch: 0, away: 0, ...s } } }).some(a => a.id === 'vs-glued');
  assert.equal(glued({}), true);
  assert.equal(glued({ appSwitch: 3 }), false);
  // 已經解鎖的不會再算一次
  const r = P.unlock({ s: { success: true } }, {});
  assert.deepEqual(r.fresh.map(a => a.id), ['first-heist']);
  assert.deepEqual(P.unlock({ s: { success: true } }, r.unlocked).fresh, []);
});

test('擴充主程式：黑市買外觀、地圖、道具，道具帶上場，結算解鎖成就', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: T0 });
  const fake = fakeVscode();
  const ext = loadExtension(fake);
  const ctx = makeContext();
  ctx.store['focusThief.stats'] = { coins: 1200, heists: 0, totalFocusSec: 0, streak: 0, lastDay: null, sessions: [], loot: {} };
  const ctl = ext.activate(ctx);
  const wv = fake.openView().webview;
  wv.send({ type: 'ready' });
  const init = last(wv.sent, 'init');
  assert.ok(init.catalog.skins.length > 10);
  assert.equal(init.progress.balance, 1200);
  assert.deepEqual(init.progress.shop.owned, ['classic', 'museum']);

  wv.send({ type: 'buy', id: 'ninja' });
  wv.send({ type: 'buy', id: 'nightmarket' });
  wv.send({ type: 'buy', id: 'boba' });
  wv.send({ type: 'buy', id: 'lockpick' });
  wv.send({ type: 'buy', id: 'earplugs' }); // VS Code 沒有麥克風，買不了
  wv.send({ type: 'buy', id: 'gold' });     // 800，錢不夠
  let p = last(wv.sent, 'progress').progress;
  assert.equal(p.shop.equipped, 'ninja');
  assert.equal(p.shop.map, 'nightmarket');
  assert.equal(p.shop.bag.boba, 1);
  assert.equal(p.shop.bag.lockpick, 1);
  assert.equal(p.shop.bag.earplugs, 0);
  assert.ok(!p.shop.owned.includes('gold'));
  assert.equal(p.balance, 1200 - 180 - 250 - 50 - 40);
  wv.send({ type: 'equip', id: 'classic' });
  assert.equal(last(wv.sent, 'progress').progress.shop.equipped, 'classic');
  wv.send({ type: 'equip', id: 'gold' }); // 沒買過不能換
  assert.equal(last(wv.sent, 'progress').progress.shop.equipped, 'classic');

  // 開場：背包裡的道具各帶一個，開鎖器可以按
  wv.send({ type: 'start', minutes: 1, mode: 'demo' });
  const start = last(wv.sent, 'start');
  assert.deepEqual(start.carried, ['lockpick', 'boba']);
  assert.equal(ctx.store['focusThief.shop'].bag.boba, 0);
  advance(t, 1000);
  assert.equal(last(wv.sent, 'state').snap.hud.lockpicks, 1);
  wv.send({ type: 'buy', id: 'scarf' }); // 行動中不能買
  assert.ok(!ctx.store['focusThief.shop'].owned.includes('scarf'));
  wv.send({ type: 'lockpick' });
  assert.ok(wv.sent.some(m => m.type === 'event' && m.name === 'lockpick'));
  advance(t, 200);
  assert.equal(last(wv.sent, 'state').snap.hud.lockpicks, 0);

  for (let i = 0; i < 120 && ctl.screen === 'game'; i++) advance(t, 1000);
  const res = last(wv.sent, 'result').result;
  assert.equal(res.success, true);
  assert.ok(res.achievements.some(a => a.id === 'first-heist'));
  assert.match(res.items, /備用開鎖器（用掉 1 支）/);
  assert.match(res.items, /沒用到：半糖少冰珍奶/);
  assert.ok(ctx.store['focusThief.achievements']['first-heist']);
  assert.match(fake.created.info.at(-1), /解鎖成就「初次得手」/);
  p = last(wv.sent, 'progress').progress;
  assert.ok(p.achievements['first-heist']);
  assert.equal(Object.keys(p.loot).length, 1);
  assert.equal(p.balance, 1200 + res.coins - 520);

  // 散財童子：買下去的當下就解鎖，跳通知
  ctx.store['focusThief.stats'].coins = 5000;
  wv.send({ type: 'back' });
  wv.send({ type: 'buy', id: 'gold' });
  const toast = last(wv.sent, 'achievements');
  assert.ok(toast.list.some(a => a.id === 'spender'));
  for (const d of ctx.subscriptions) d.dispose?.();
});
