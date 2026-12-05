// 新手教學：用真的遊戲畫面（render.js）一步一步演給玩家看。
// 這裡只放資料與純函式（每一步的台詞、腳本化的畫面狀態、模擬分心），畫面與按鈕在 main.js。
import { HIDE_AT, UNHIDE_AT } from './engine.js';

export const TUTORIAL_KEY = 'focus-thief:tutorial';

// 每一步：文字、提示；loop 秒數到了就重播；cues 是在某個時間點觸發的特效（main.js 對應到畫面與音效）
export const TUTORIAL = [
  {
    id: 'focus',
    eyebrow: '基本規則',
    title: '你越專心，他越接近金庫',
    text: '開始一場行動後，就去做你的事：讀書、寫程式、趕報告。你專心的每一秒，小偷都會往金庫前進一步。',
    tip: '行動中不用一直盯著畫面，開在旁邊就好。',
  },
  {
    id: 'distract',
    eyebrow: '分心',
    title: '一分心，警衛就起疑',
    text: '拿起手機、切到別的 App、離開座位、製造噪音，懷疑度都會上升；超過 50 小偷會停下來躲。每次開始分心，還會多一位警衛來巡邏。',
    tip: '試試看：按住下面的按鈕假裝滑手機（電腦也可以按住 P 鍵），放開就恢復專心。',
    hold: true,
  },
  {
    id: 'alarm',
    eyebrow: '被抓',
    title: '懷疑度滿了，警報大響',
    text: '懷疑度到 100 就被發現：警報響起，小偷被追回去，進度倒退 10%（最多 1 分鐘）。重新專心，懷疑度就會慢慢降下來。',
    tip: '每被抓一次，這場的金幣少 5 枚。',
    loop: 8,
    cues: [{ at: 1.5, fx: 'caught' }],
  },
  {
    id: 'flow',
    eyebrow: '心流',
    title: '一直專心，進入心流',
    text: '連續專心一段時間會進入心流：小偷全身發光、配樂多一層旋律，這段時間的金幣多 20%。一分心，心流就斷了。',
    tip: '門檻是目標時間的 1/4，最少 20 秒、最多 5 分鐘。',
    cues: [{ at: 0.8, fx: 'flow' }],
  },
  {
    id: 'key',
    eyebrow: '秘密武器',
    title: '寫程式的人有 commit 鑰匙',
    text: '在行動簡報填上 GitHub repo，專注時推的 commit 會在背景安靜地換成鑰匙。懷疑度到 90 時自動用掉一把，替你引開警衛。',
    tip: '商店也買得到開鎖器，行動中按 L 使用。',
    loop: 8,
    cues: [{ at: 3, fx: 'key' }],
  },
  {
    id: 'vault',
    eyebrow: '得手',
    title: '打開金庫，帶走戰利品',
    text: '專注時間到，轉開金庫的三道密碼鎖，就能拿到金幣和一件戰利品，然後去安全屋休息一下。金幣可以在商店換造型和地圖。',
    tip: '第一次玩，建議在簡報選「示範」模式，用按鈕或鍵盤模擬分心，熟悉了再開鏡頭或手機模式。',
    cues: [{ at: 2.6, fx: 'vault' }],
  },
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const phaseOf = susp => (susp >= HIDE_AT ? 'hide' : 'sneak');

// 可以互動的那一步用的模擬：按住＝分心，放開＝專心（跟 engine.js 的方向一樣，只是數字調快讓教學看得到）
export const newSim = () => ({ susp: 0, prog: 0.08, guards: 1, phase: 'sneak', held: false, calm: 3, touched: false, t: 0 });

export function stepSim(sim, dt, held) {
  const s = { ...sim, t: sim.t + dt };
  // 玩家還沒按過：自己示範「分心一下、再專心」
  const distracted = s.touched || held ? held : (s.t % 6) < 2.4;
  if (distracted && !s.held && s.calm >= 2) s.guards = Math.min(3, s.guards + 1);
  s.held = distracted;
  if (distracted) {
    s.susp = Math.min(95, s.susp + 38 * dt);
    s.calm = 0;
  } else {
    s.susp = Math.max(0, s.susp - 16 * dt);
    s.calm += dt;
    s.prog = Math.min(0.5, s.prog + 0.012 * dt);
  }
  if (s.phase === 'sneak' && s.susp >= HIDE_AT) s.phase = 'hide';
  else if (s.phase === 'hide' && s.susp < UNHIDE_AT) s.phase = 'sneak';
  return s;
}

// 每一步在時間 t 的畫面狀態（傳給 renderer.frame）；t 已經照 loop 取餘數
export function tutorialScene(id, t, sim = newSim()) {
  const base = { mode: 'game', progress: 0.06, suspicion: 0, phase: 'sneak', guards: 1, flow: false, success: false };
  switch (id) {
    case 'focus':
      return { ...base, progress: 0.04 + Math.min(t, 30) * 0.012 };
    case 'distract':
      return { ...base, progress: sim.prog, suspicion: sim.susp, phase: sim.phase, guards: sim.guards };
    case 'alarm': {
      // 0–1.5 秒懷疑度衝上去 → 1.5–4.5 警報、被追回去 → 之後慢慢冷靜
      if (t < 1.5) { const susp = 40 + t * 40; return { ...base, progress: 0.2, suspicion: susp, phase: phaseOf(susp), guards: 2 }; }
      if (t < 4.5) return { ...base, progress: 0.12, suspicion: 100, phase: 'alarm', guards: 2 };
      const susp = clamp(100 - (t - 4.5) * 22, 0, 100);
      return { ...base, progress: 0.12 + (t - 4.5) * 0.01, suspicion: susp, phase: susp >= UNHIDE_AT ? 'hide' : 'sneak', guards: 2 };
    }
    case 'flow':
      return { ...base, progress: 0.08 + Math.min(t, 30) * 0.014, flow: t >= 0.8 };
    case 'key': {
      // 懷疑度一路升到 90 → 鑰匙自動用掉（−40）→ 慢慢降回來
      if (t < 3) { const susp = 20 + t * (70 / 3); return { ...base, progress: 0.15, suspicion: susp, phase: phaseOf(susp), guards: 2 }; }
      const susp = clamp(50 - (t - 3) * 17, 0, 100);
      return { ...base, progress: 0.15 + Math.max(0, t - 4) * 0.012, suspicion: susp, phase: susp >= UNHIDE_AT ? 'hide' : 'sneak', guards: 2 };
    }
    case 'vault':
      return { ...base, mode: 'result', progress: 1, success: true, guards: 2 };
    default:
      return base;
  }
}

// 這一幀有沒有經過某個 cue（loop 重播時也會再觸發）
export function crossedCues(step, prevT, t) {
  if (!step.cues) return [];
  return step.cues.filter(c => (t >= prevT ? prevT < c.at && t >= c.at : prevT < c.at || t >= c.at)).map(c => c.fx);
}

// 看過教學、或已經玩過（有任何一場紀錄）就不再自動跳出
export const shouldShowTutorial = ({ seen = false, sessions = 0 } = {}) => !seen && sessions === 0;

export function tutorialSeen() {
  try { return !!localStorage.getItem(TUTORIAL_KEY); } catch { return false; }
}

export function markTutorialSeen(now = new Date()) {
  try { localStorage.setItem(TUTORIAL_KEY, JSON.stringify({ at: now.toISOString() })); } catch { /* 無痕模式存不了就算了 */ }
}
