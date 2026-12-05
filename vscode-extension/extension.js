// 專注小偷 VS Code 版：擴充主程式。
// 遊戲規則（out/engine.cjs，從網頁版 src/game/engine.js 轉出來）跑在這裡，所以側邊欄收起來也會繼續算；
// 側邊欄與大畫面的 webview（media/webview.js）只負責畫。
// 分心偵測：離開 VS Code 太久、太久沒動編輯器（lib/watch.js）；本機 git commit 換鑰匙（lib/commits.js）。
const vscode = require('vscode');
const { createEngine } = require('./out/engine.cjs');
const { rollLoot, LOOT } = require('./out/loot.cjs');
const { FocusWatcher } = require('./lib/watch.js');
const S = require('./lib/session.js');
const { watchCommits } = require('./lib/commits.js');
const { renderHtml, makeNonce } = require('./lib/html.js');

const PREFS_KEY = 'focusThief.prefs';
const STATS_KEY = 'focusThief.stats';
const MINUTES = [1, 5, 15, 25, 50];
const MODES = ['vscode', 'demo'];
const TICK_MS = 100;

class Controller {
  constructor(context) {
    this.ctx = context;
    this.views = new Set();   // { webview, kind: 'side' | 'panel', ready }
    this.panel = null;
    this.screen = 'lobby';    // lobby | game | result
    this.engine = null;
    this.mode = 'vscode';
    this.result = null;
    this.timer = null;
    this.stopCommits = null;
    this.ticks = 0;
    this.watcher = new FocusWatcher({ focused: vscode.window.state.focused });
    this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    this.status.command = 'focusThief.show';
    this.readConfig();
    this.updateStatus();
    this.status.show();
  }

  // ── 設定與存檔 ──
  readConfig() {
    const c = vscode.workspace.getConfiguration('focusThief');
    const num = (v, def, min) => (Number.isFinite(Number(v)) ? Math.max(min, Number(v)) : def);
    this.config = {
      leaveGraceSec: num(c.get('leaveGraceSeconds', 90), 90, 10),
      idleMin: num(c.get('idleMinutes', 5), 5, 1),
      countCommits: c.get('countCommits', true) !== false,
      map: String(c.get('map', 'museum') || 'museum'),
    };
    this.watcher.setOptions({ leaveGraceSec: this.config.leaveGraceSec, idleSec: this.config.idleMin * 60 });
    this.broadcast({ type: 'settings', settings: this.config });
  }

  get prefs() {
    const p = { minutes: 25, mode: 'vscode', sound: false, ...this.ctx.globalState.get(PREFS_KEY, {}) };
    if (!MINUTES.includes(p.minutes)) p.minutes = 25;
    if (!MODES.includes(p.mode)) p.mode = 'vscode';
    p.sound = !!p.sound;
    return p;
  }

  setPrefs(next = {}) {
    const p = { ...this.prefs };
    if (MINUTES.includes(next.minutes)) p.minutes = next.minutes;
    if (MODES.includes(next.mode)) p.mode = next.mode;
    if (typeof next.sound === 'boolean') p.sound = next.sound;
    return this.ctx.globalState.update(PREFS_KEY, p);
  }

  get stats() {
    return S.normalizeStats(this.ctx.globalState.get(STATS_KEY));
  }

  lobbyStats() {
    return S.lobbyStats(this.stats, LOOT.length);
  }

  // ── webview：側邊欄與大畫面 ──
  attach(webview, kind, onDispose) {
    const media = vscode.Uri.joinPath(this.ctx.extensionUri, 'media');
    webview.options = { enableScripts: true, localResourceRoots: [media] };
    webview.html = renderHtml({
      cspSource: webview.cspSource,
      asUri: p => webview.asWebviewUri(vscode.Uri.joinPath(media, p)).toString(),
      nonce: makeNonce(),
      kind,
    });
    const entry = { webview, kind, ready: false };
    this.views.add(entry);
    const sub = webview.onDidReceiveMessage(m => this.onMessage(m, entry));
    onDispose(() => {
      sub.dispose();
      this.views.delete(entry);
      if (entry.kind === 'panel') this.panel = null;
      this.syncAudio();
    });
    return entry;
  }

  attachView(webviewView) {
    this.attach(webviewView.webview, 'side', fn => webviewView.onDidDispose(fn));
  }

  openPanel() {
    if (this.panel) return this.panel.reveal();
    const media = vscode.Uri.joinPath(this.ctx.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel('focusThief.panel', '專注小偷', vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [media],
    });
    panel.iconPath = vscode.Uri.joinPath(media, 'icon.png');
    this.panel = panel;
    this.attach(panel.webview, 'panel', fn => panel.onDidDispose(fn));
    this.syncAudio();
  }

  reveal() {
    return vscode.commands.executeCommand('workbench.view.extension.focusThief');
  }

  // 大畫面開著時由大畫面出聲，不然兩邊會疊在一起
  audioOwner(entry) {
    const hasPanel = [...this.views].some(v => v.kind === 'panel');
    return hasPanel ? entry.kind === 'panel' : entry.kind === 'side';
  }

  syncAudio() {
    for (const v of this.views) if (v.ready) this.post(v, { type: 'audio', owner: this.audioOwner(v) });
  }

  post(entry, msg) {
    try { entry.webview.postMessage(msg); } catch { /* webview 剛好被關掉 */ }
  }

  broadcast(msg) {
    if (!this.views) return;
    for (const v of this.views) if (v.ready) this.post(v, msg);
  }

  onMessage(m, entry) {
    if (!m || typeof m !== 'object') return;
    this.watcher.activity(Date.now()); // 點側邊欄也算有在動
    switch (m.type) {
      case 'ready':
        entry.ready = true;
        this.post(entry, this.initMessage(entry));
        break;
      case 'start':
        this.start(m.minutes, m.mode);
        break;
      case 'abort':
        this.abort();
        break;
      case 'back':
        this.back();
        break;
      case 'demo':
        if (this.mode === 'demo') this.watcher.demo(m.signal, m.on);
        break;
      case 'prefs':
        this.setPrefs(m.prefs);
        break;
      case 'openPanel':
        this.openPanel();
        break;
    }
  }

  initMessage(entry) {
    const running = this.screen !== 'lobby' && this.engine;
    return {
      type: 'init',
      screen: this.screen,
      mode: this.mode,
      prefs: this.prefs,
      settings: this.config,
      stats: this.lobbyStats(),
      snap: running ? S.snapshot(this.engine) : null,
      chips: running ? this.watcher.chips(Date.now(), this.mode) : [],
      result: this.result,
      audioOwner: this.audioOwner(entry),
    };
  }

  // ── 一場行動 ──
  get running() {
    return !!this.engine && !this.engine.state.finished;
  }

  start(minutes, mode) {
    if (this.running) return false;
    const p = this.prefs;
    minutes = MINUTES.includes(minutes) ? minutes : p.minutes;
    mode = MODES.includes(mode) ? mode : p.mode;
    this.setPrefs({ minutes, mode });
    const now = Date.now();
    this.mode = mode;
    this.result = null;
    this.screen = 'game';
    this.watcher.reset(now);
    this.engine = createEngine({ goalSec: minutes * 60, mode });
    this.engine.on((type, data) => this.onEngineEvent(type, data));
    this.lastTick = now;
    this.ticks = 0;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), TICK_MS);
    if (this.config.countCommits) {
      const engine = this.engine;
      watchCommits(vscode, { sinceMs: now, onNew: n => { if (this.engine === engine) engine.addCommits(n); } })
        .then(stop => { if (this.engine === engine && this.running) this.stopCommits = stop; else stop(); })
        .catch(() => {});
    }
    this.broadcast({ type: 'start', mode, minutes });
    this.pushState();
    this.updateStatus();
    return true;
  }

  tick() {
    if (!this.running) return;
    const now = Date.now();
    const dt = Math.min(1, Math.max(0, (now - this.lastTick) / 1000)); // 電腦睡眠回來不要一次跳一大段
    this.lastTick = now;
    this.engine.tick(dt, this.watcher.signals(now, this.mode));
    if (!this.running) return; // 這一下剛好結束，finish() 已經處理過
    this.pushState();
    if (++this.ticks % 5 === 0) this.updateStatus();
  }

  pushState() {
    if (!this.engine) return;
    this.broadcast({ type: 'state', snap: S.snapshot(this.engine), chips: this.running ? this.watcher.chips(Date.now(), this.mode) : [] });
  }

  onEngineEvent(type, data) {
    if (type === 'finish') return this.finish(data.success);
    this.broadcast({ type: 'event', name: type, data });
    if (type !== 'commit') this.updateStatus();
  }

  finish(success) {
    clearInterval(this.timer);
    this.timer = null;
    this.stopCommits?.();
    this.stopCommits = null;
    this.watcher.clearDemo();
    const s = this.engine.state;
    const r = S.resultOf(s);
    const item = success ? rollLoot({ focusSec: s.focusSec, caught: s.caught }) : null;
    const { stats, streakUp, isNewLoot } = S.applyResult(this.stats, r, { lootId: item?.id });
    this.ctx.globalState.update(STATS_KEY, stats);
    this.result = {
      ...r,
      streakUp,
      streak: S.currentStreak(stats),
      loot: item && { id: item.id, name: item.name, desc: item.desc, kind: item.kind, rarity: item.rarity, filter: item.filter, isNew: isNewLoot },
    };
    this.screen = 'result';
    this.pushState();
    this.broadcast({ type: 'result', result: this.result, stats: this.lobbyStats() });
    this.updateStatus();
    if (success) {
      vscode.window.showInformationMessage(`專注小偷：金庫已開啟！+${r.coins} 金幣${item ? `，抽到「${item.name}」` : ''}`);
    }
  }

  abort() {
    if (this.running) this.engine.abort();
  }

  back() {
    if (this.running) return;
    this.screen = 'lobby';
    this.engine = null;
    this.result = null;
    this.broadcast({ type: 'lobby', stats: this.lobbyStats() });
    this.updateStatus();
  }

  async pickAndStart() {
    if (this.running) {
      vscode.window.showInformationMessage('專注小偷：這場還在進行中。');
      return this.reveal();
    }
    const p = this.prefs;
    const items = MINUTES.map(m => ({ label: `${m} 分鐘`, description: m === p.minutes ? '上次選的' : '', minutes: m }));
    const pick = await vscode.window.showQuickPick(items, { placeHolder: `這場要專注多久？（偵測方式：${p.mode === 'demo' ? '示範' : 'VS Code'}）` });
    if (!pick) return;
    this.start(pick.minutes, p.mode);
    this.reveal();
  }

  updateStatus() {
    if (!this.status) return;
    const st = S.statusBar({
      screen: this.screen,
      hud: this.engine && this.running ? S.snapshot(this.engine).hud : null,
      result: this.result,
    });
    this.status.text = st.text;
    this.status.tooltip = st.tooltip;
    this.status.backgroundColor = st.tone ? new vscode.ThemeColor(`statusBarItem.${st.tone}Background`) : undefined;
  }

  dispose() {
    clearInterval(this.timer);
    this.stopCommits?.();
    this.status?.dispose();
    this.panel?.dispose();
  }
}

function activate(context) {
  const ctl = new Controller(context);
  const bump = () => ctl.watcher.activity(Date.now());
  const on = (event, fn) => (typeof event === 'function' ? context.subscriptions.push(event(fn)) : 0);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('focusThief.game', { resolveWebviewView: v => ctl.attachView(v) }, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('focusThief.start', () => ctl.pickAndStart()),
    vscode.commands.registerCommand('focusThief.abort', () => ctl.abort()),
    vscode.commands.registerCommand('focusThief.openPanel', () => ctl.openPanel()),
    vscode.commands.registerCommand('focusThief.show', () => ctl.reveal()),
    vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('focusThief')) ctl.readConfig(); }),
    vscode.window.onDidChangeWindowState(e => ctl.watcher.windowFocus(e.focused, Date.now())),
    vscode.workspace.onDidChangeTextDocument(e => {
      if (e.contentChanges.length && ['file', 'untitled', 'vscode-notebook-cell'].includes(e.document.uri.scheme)) bump();
    }),
    { dispose: () => ctl.dispose() },
  );
  // 在 VS Code 裡有在動的跡象：移動游標、捲動、換檔案、用終端機、除錯
  on(vscode.window.onDidChangeTextEditorSelection, bump);
  on(vscode.window.onDidChangeTextEditorVisibleRanges, bump);
  on(vscode.window.onDidChangeActiveTextEditor, bump);
  on(vscode.window.onDidChangeActiveTerminal, bump);
  on(vscode.window.onDidOpenTerminal, bump);
  on(vscode.window.onDidStartTerminalShellExecution, bump); // 1.93 以後才有
  on(vscode.window.onDidChangeTerminalState, bump);
  on(vscode.debug.onDidStartDebugSession, bump);
  on(vscode.debug.onDidChangeActiveDebugSession, bump);
  return ctl; // 測試用
}

function deactivate() {}

module.exports = { activate, deactivate, Controller };
