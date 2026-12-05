// 專注小偷 VS Code 版：擴充主程式。
// 遊戲規則（out/engine.cjs，從網頁版 src/game/engine.js 轉出來）跑在這裡，所以側邊欄收起來也會繼續算；
// 側邊欄與大畫面的 webview（media/webview.js）只負責畫。
// 分心偵測：離開 VS Code 太久、太久沒動編輯器（lib/watch.js）；本機 git commit 換鑰匙（lib/commits.js）。
// 黑市、成就、寶物庫：規則用網頁版的 shop／achievements／loot（out/*.cjs），VS Code 版的差異在 lib/progress.js；
// 存檔都在 globalState，跟網頁版的 localStorage 分開。
const vscode = require('vscode');
const { createEngine } = require('./out/engine.cjs');
const { rollLoot, LOOT } = require('./out/loot.cjs');
const { FocusWatcher } = require('./lib/watch.js');
const S = require('./lib/session.js');
const { watchCommits } = require('./lib/commits.js');
const { renderHtml, makeNonce } = require('./lib/html.js');
const shopLib = require('./out/shop.cjs');
const P = require('./lib/progress.js');

const PREFS_KEY = 'focusThief.prefs';
const STATS_KEY = 'focusThief.stats';
const SHOP_KEY = 'focusThief.shop';
const ACHV_KEY = 'focusThief.achievements';
const PRESETS = [1, 5, 15, 25, 50]; // 命令面板的選項；側邊欄還可以自己輸入 1～180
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
    this.restState = null;    // 休息中：{ total, endsAt, done }
    this.restTimer = null;
    this.carried = [];        // 這場帶上場的道具 id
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
    };
    this.watcher.setOptions({ leaveGraceSec: this.config.leaveGraceSec, idleSec: this.config.idleMin * 60 });
    this.broadcast({ type: 'settings', settings: this.config });
  }

  get prefs() {
    const p = { minutes: 25, rest: 5, mode: 'vscode', sound: false, ...this.ctx.globalState.get(PREFS_KEY, {}) };
    p.minutes = S.toMinutes(p.minutes, S.FOCUS_RANGE) ?? 25;
    p.rest = S.toMinutes(p.rest, S.REST_RANGE) ?? 5;
    if (!MODES.includes(p.mode)) p.mode = 'vscode';
    p.sound = !!p.sound;
    return p;
  }

  setPrefs(next = {}) {
    const p = { ...this.prefs };
    const minutes = S.toMinutes(next.minutes, S.FOCUS_RANGE);
    const rest = S.toMinutes(next.rest, S.REST_RANGE);
    if (minutes != null) p.minutes = minutes;
    if (rest != null) p.rest = rest;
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

  get shop() {
    return shopLib.normalize(this.ctx.globalState.get(SHOP_KEY));
  }

  get unlocked() {
    const u = this.ctx.globalState.get(ACHV_KEY, {});
    return u && typeof u === 'object' ? u : {};
  }

  // 給 webview 的黑市／收藏狀態：可用金幣、擁有的東西、背包、寶物庫、成就
  progress() {
    const shop = this.shop;
    const stats = this.stats;
    return {
      shop: { owned: shop.owned, equipped: shop.equipped, map: shop.map, bag: shop.bag, spent: shop.spent },
      balance: shopLib.balance(stats.coins, shop),
      loot: stats.loot,
      achievements: this.unlocked,
    };
  }

  pushProgress() {
    this.broadcast({ type: 'progress', progress: this.progress() });
  }

  // 檢查成就並存檔，回傳這次新解鎖的
  checkAchievements(ctx) {
    const stats = this.stats;
    const r = P.unlock({ stats, shop: this.shop, lootCount: Object.keys(stats.loot).length, ...ctx }, this.unlocked);
    if (r.fresh.length) this.ctx.globalState.update(ACHV_KEY, r.unlocked);
    return r.fresh;
  }

  announce(fresh) {
    if (!fresh.length) return;
    this.broadcast({ type: 'achievements', list: fresh });
  }

  buy(id) {
    if (P.SKIP_ITEMS.includes(id)) return false;
    const r = shopLib.buy(this.shop, this.stats.coins, id);
    if (!r.ok) return false;
    this.ctx.globalState.update(SHOP_KEY, r.shop);
    this.pushProgress();
    this.announce(this.checkAchievements({ shop: r.shop }));
    return true;
  }

  equip(id) {
    const shop = shopLib.equip(this.shop, id);
    this.ctx.globalState.update(SHOP_KEY, shop);
    this.pushProgress();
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
      case 'rest':
        this.startRest();
        break;
      case 'rest-skip':
        this.finishRest(true);
        break;
      case 'buy':
        if (!this.running) this.buy(m.id);
        break;
      case 'equip':
        if (!this.running) this.equip(m.id);
        break;
      case 'lockpick':
        if (this.running) this.engine.useLockpick();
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
      rest: this.restInfo(),
      audioOwner: this.audioOwner(entry),
      catalog: P.catalog(),
      progress: this.progress(),
      carried: running ? this.carried : [],
    };
  }

  // ── 一場行動 ──
  get running() {
    return !!this.engine && !this.engine.state.finished;
  }

  start(minutes, mode) {
    if (this.running) return false;
    const p = this.prefs;
    minutes = S.toMinutes(minutes, S.FOCUS_RANGE) ?? p.minutes;
    mode = MODES.includes(mode) ? mode : p.mode;
    this.stopRest();
    this.setPrefs({ minutes, mode });
    const now = Date.now();
    this.mode = mode;
    this.result = null;
    this.screen = 'game';
    this.watcher.reset(now);
    // 背包裡每種道具各帶一個上場（跟網頁版一樣）
    const loadout = shopLib.takeLoadout(this.shop);
    this.ctx.globalState.update(SHOP_KEY, loadout.shop);
    this.carried = loadout.ids;
    this.engine = createEngine({ goalSec: minutes * 60, mode, perks: loadout.perks });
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
    this.broadcast({ type: 'start', mode, minutes, carried: loadout.ids, used: loadout.used });
    this.pushProgress();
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
    const now = new Date();
    const achievements = this.checkAchievements({ s, stats, hour: now.getHours(), day: now.getDay(), carried: this.carried, lootCount: Object.keys(stats.loot).length });
    this.result = {
      ...r,
      achievements,
      items: this.carried.length ? shopLib.itemSummary(this.carried, s) : '',
      streakUp,
      streak: S.currentStreak(stats),
      loot: item && { id: item.id, name: item.name, desc: item.desc, kind: item.kind, rarity: item.rarity, filter: item.filter, isNew: isNewLoot },
    };
    this.screen = 'result';
    this.pushState();
    this.broadcast({ type: 'result', result: this.result, stats: this.lobbyStats() });
    this.pushProgress();
    this.updateStatus();
    const achv = achievements.length ? `，解鎖成就${achievements.map(a => `「${a.name}」`).join('')}` : '';
    if (success) {
      vscode.window.showInformationMessage(`專注小偷：金庫已開啟！+${r.coins} 金幣${item ? `，抽到「${item.name}」` : ''}${achv}`);
    } // 失敗／撤退不跳通知，解鎖的成就在結算畫面上看得到
  }

  abort() {
    if (this.running) this.engine.abort();
  }

  back() {
    if (this.running) return;
    this.stopRest();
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
    const minutes = [...new Set([...PRESETS, p.minutes])].sort((a, b) => a - b);
    const items = [
      ...minutes.map(m => ({ label: `${m} 分鐘`, description: m === p.minutes ? '上次選的' : '', minutes: m })),
      { label: '自訂…', description: '自己輸入 1～180 分鐘', custom: true },
    ];
    const pick = await vscode.window.showQuickPick(items, { placeHolder: `這場要專注多久？（偵測方式：${p.mode === 'demo' ? '示範' : 'VS Code'}）` });
    if (!pick) return;
    let chosen = pick.minutes;
    if (pick.custom) {
      const text = await vscode.window.showInputBox({
        prompt: '這場要專注幾分鐘？（1～180）',
        value: String(p.minutes),
        validateInput: v => (S.toMinutes(v.trim(), S.FOCUS_RANGE) == null ? '請輸入 1 到 180 的整數' : null),
      });
      chosen = S.toMinutes(text?.trim(), S.FOCUS_RANGE);
      if (chosen == null) return;
    }
    this.start(chosen, p.mode);
    this.reveal();
  }

  // ── 休息：開完金庫（或撤退）後進安全屋，時間由主程式算，側邊欄收起來也會倒數 ──
  restInfo(now = Date.now()) {
    const r = this.restState;
    return r && { total: r.total, endsAt: r.endsAt, leftSec: Math.max(0, (r.endsAt - now) / 1000), done: r.done };
  }

  startRest() {
    if (this.running || this.screen !== 'result') return false;
    const total = this.prefs.rest * 60;
    this.restState = { total, endsAt: Date.now() + total * 1000, done: false };
    this.screen = 'rest';
    clearInterval(this.restTimer);
    this.restTimer = setInterval(() => this.restTick(), 500);
    this.broadcast({ type: 'rest', rest: this.restInfo() });
    this.updateStatus();
    return true;
  }

  restTick() {
    const r = this.restState;
    if (!r || r.done) return;
    if (Date.now() >= r.endsAt) this.finishRest(false);
    else this.updateStatus();
  }

  // skipped：玩家按了「提早結束休息」，就不跳通知
  finishRest(skipped) {
    const r = this.restState;
    if (!r || r.done) return;
    r.done = true;
    r.endsAt = Math.min(r.endsAt, Date.now());
    clearInterval(this.restTimer);
    this.restTimer = null;
    this.broadcast({ type: 'rest', rest: this.restInfo(), skipped });
    this.updateStatus();
    if (!skipped) {
      Promise.resolve(vscode.window.showInformationMessage('專注小偷：休息結束，天亮了。準備好再潛入一次了嗎？', '開始行動'))
        .then(pick => {
          if (pick !== '開始行動' || this.running) return;
          const p = this.prefs;
          this.start(p.minutes, p.mode);
          this.reveal();
        })
        .catch(() => {});
    }
  }

  stopRest() {
    clearInterval(this.restTimer);
    this.restTimer = null;
    this.restState = null;
  }

  updateStatus() {
    if (!this.status) return;
    const st = S.statusBar({
      screen: this.screen,
      hud: this.engine && this.running ? S.snapshot(this.engine).hud : null,
      result: this.result,
      rest: this.restInfo(),
    });
    this.status.text = st.text;
    this.status.tooltip = st.tooltip;
    this.status.backgroundColor = st.tone ? new vscode.ThemeColor(`statusBarItem.${st.tone}Background`) : undefined;
  }

  dispose() {
    clearInterval(this.timer);
    clearInterval(this.restTimer);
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
