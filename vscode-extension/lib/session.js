// 一場行動的資料整理：給側邊欄畫面的快照、狀態列的文字、結算後更新戰績。
// 全部是純函式（engine 由 extension.js 建立後傳進來），方便在 Node 裡測試。

const MIN_FOCUS_FOR_STREAK = 60; // 跟網頁版一樣：至少專注 1 分鐘才算當天有打卡
const MAX_SESSIONS = 30;
// 專注／休息時間可以自訂（分鐘，整數），範圍跟網頁版一樣
const FOCUS_RANGE = [1, 180];
const REST_RANGE = [1, 60];

// 合法就回傳整數分鐘，不合法回傳 null（呼叫的人自己決定要用哪個預設）
function toMinutes(v, [lo, hi]) {
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
}

const fmt = sec => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

// 給 webview 的畫面狀態：view 直接餵 renderer.frame()，hud 給上方的計時與懷疑度
function snapshot(engine) {
  const s = engine.state;
  return {
    view: {
      mode: s.finished ? 'result' : 'game',
      progress: s.finished && s.success ? 1 : engine.progress,
      suspicion: s.suspicion,
      phase: s.phase,
      success: s.success,
      guards: s.guards,
      flow: s.flow,
    },
    hud: {
      focusSec: s.focusSec,
      goalSec: s.goalSec,
      suspicion: s.suspicion,
      phase: s.phase,
      guards: s.guards,
      flow: s.flow,
      flowAt: s.flowAt,
      streak: s.streak,
      distracted: s.distracted,
      caught: s.caught,
      lockpicks: s.lockpicks || 0,     // 黑市買的開鎖器（側邊欄有按鈕可以用）
      box: !!s.perks?.box,             // 帶了瓦楞紙箱：躲藏字幕不一樣
      flowBonus: s.flowBonus ?? 0.2,   // 演唱會螢光棒會把心流加成提高
    },
  };
}

// 結算要顯示、要存的數字
function resultOf(s) {
  return {
    success: s.success,
    mode: s.mode,
    goalSec: s.goalSec,
    focusSec: Math.round(s.focusSec),
    caught: s.caught,
    coins: s.coins || 0,
    commits: s.commits,
    keysUsed: s.keysUsed,
    guardsKnocked: s.guardsKnocked,
    flowSec: Math.round(s.flowSec),
    distractSec: Object.fromEntries(Object.entries(s.distractSec).map(([k, v]) => [k, Math.round(v)])),
  };
}

// 狀態列：tone 對應 extension.js 的背景色（warning / error）
function statusBar({ screen, hud, result, rest }) {
  if (screen === 'rest' && rest) {
    return rest.done
      ? { text: '$(bell) 休息結束', tone: '', tooltip: '點一下準備下一場潛入' }
      : { text: `$(coffee) 休息 ${fmt(Math.ceil(rest.leftSec))}`, tone: '', tooltip: '安全屋休息中：站起來走走、喝口水，別滑手機' };
  }
  if (screen === 'game' && hud) {
    const time = `${fmt(hud.focusSec)} / ${fmt(hud.goalSec)}`;
    if (hud.phase === 'alarm') return { text: `$(error) 警報！${time}`, tone: 'error', tooltip: '被發現了，進度退回一段。回到工作上。' };
    if (hud.phase === 'hide') return { text: `$(warning) ${time} · 懷疑度 ${Math.round(hud.suspicion)}`, tone: 'warning', tooltip: '警衛起疑了。回到程式碼上，讓他冷靜下來。' };
    if (hud.flow) return { text: `$(flame) ${time} · 心流`, tone: '', tooltip: '心流中：這段時間的金幣多 20%' };
    const susp = hud.suspicion >= 1 ? ` · 懷疑度 ${Math.round(hud.suspicion)}` : '';
    return { text: `$(eye) ${time}${susp}`, tone: '', tooltip: '專注小偷潛入中：專心寫程式，他就往金庫前進' };
  }
  if (screen === 'result' && result) {
    return result.success
      ? { text: `$(unlock) 金庫已開啟 +${result.coins}`, tone: '', tooltip: '點一下看結算' }
      : { text: '$(circle-slash) 行動中止', tone: '', tooltip: '點一下回到專注小偷' };
  }
  return { text: '$(eye-closed) 專注小偷', tone: '', tooltip: '開始一場專注行動' };
}

function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// knockedTotal、commitsTotal：成就用（累積打暈的警衛、累積 commit）
const emptyStats = () => ({ coins: 0, heists: 0, totalFocusSec: 0, streak: 0, lastDay: null, sessions: [], loot: {}, knockedTotal: 0, commitsTotal: 0 });

function normalizeStats(raw) {
  const s = { ...emptyStats(), ...(raw && typeof raw === 'object' ? raw : {}) };
  s.sessions = Array.isArray(s.sessions) ? s.sessions : [];
  s.loot = s.loot && typeof s.loot === 'object' ? s.loot : {};
  return s;
}

// 結算後的戰績（存在 VS Code 的 globalState，跟網頁版的 localStorage 分開）
function applyResult(prev, r, { now = new Date(), lootId = null } = {}) {
  const stats = normalizeStats(prev);
  const next = { ...stats, sessions: [...stats.sessions], loot: { ...stats.loot } };
  next.coins += r.coins;
  next.totalFocusSec += Math.round(r.focusSec);
  next.knockedTotal = (Number(next.knockedTotal) || 0) + (r.guardsKnocked || 0);
  next.commitsTotal = (Number(next.commitsTotal) || 0) + (r.commits || 0);
  if (r.success) next.heists += 1;
  let streakUp = false;
  const today = dayKey(now);
  if (r.focusSec >= MIN_FOCUS_FOR_STREAK && next.lastDay !== today) {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    next.streak = next.lastDay === dayKey(y) ? next.streak + 1 : 1;
    next.lastDay = today;
    streakUp = true;
  }
  next.sessions.unshift({ at: now.toISOString(), ...r });
  next.sessions = next.sessions.slice(0, MAX_SESSIONS);
  let isNewLoot = false;
  if (lootId) {
    const had = next.loot[lootId];
    isNewLoot = !had;
    next.loot[lootId] = { count: (had?.count || 0) + 1, first: had?.first || now.toISOString() };
  }
  return { stats: next, streakUp, isNewLoot };
}

// 今天之前斷掉的連續天數顯示 0
function currentStreak(stats, now = new Date()) {
  if (!stats.lastDay) return 0;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  return stats.lastDay === dayKey(now) || stats.lastDay === dayKey(y) ? stats.streak : 0;
}

// 首頁（大廳）要顯示的數字
function lobbyStats(raw, lootTotal, now = new Date()) {
  const s = normalizeStats(raw);
  return {
    coins: s.coins,
    heists: s.heists,
    focusMin: Math.floor(s.totalFocusSec / 60),
    streak: currentStreak(s, now),
    loot: Object.keys(s.loot).length,
    lootTotal,
  };
}

module.exports = { fmt, snapshot, resultOf, statusBar, applyResult, currentStreak, lobbyStats, normalizeStats, dayKey, toMinutes, FOCUS_RANGE, REST_RANGE, MIN_FOCUS_FOR_STREAK };
