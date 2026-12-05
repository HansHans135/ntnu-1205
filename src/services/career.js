// 犯罪生涯：等級（經驗值）＋關卡路線。存在 localStorage，只留在這台裝置。
// 每場結算算一次：經驗值讓等級往上爬，這場如果達成「目前關卡」的條件就過關、拿過關獎勵。
// 純邏輯（除了 load/save），方便測試。

const KEY = 'focus-thief:career';

// ── 等級 ──
// 升到下一級需要的經驗：120、170、220…（每級多 50），前期升得快、後期要累積
export const xpToNext = level => 120 + (level - 1) * 50;

export const RANKS = [
  { from: 1, name: '見習扒手' },
  { from: 3, name: '巷弄夜貓' },
  { from: 5, name: '開鎖學徒' },
  { from: 8, name: '怪盜新星' },
  { from: 12, name: '金庫獵人' },
  { from: 16, name: '影子大盜' },
  { from: 20, name: '傳說怪盜' },
];
export const rankOf = level => [...RANKS].reverse().find(r => level >= r.from).name;

// 總經驗 → { level, into: 這一級已累積, need: 這一級需要 }
export function levelInfo(xp) {
  let level = 1, left = Math.max(0, Math.floor(xp));
  while (left >= xpToNext(level)) { left -= xpToNext(level); level += 1; }
  return { level, into: left, need: xpToNext(level), rank: rankOf(level) };
}

// 一場的經驗：專注每分鐘 10、心流每分鐘多 5、成功 +30、零被抓再 +20、每個 commit +10
export function sessionXp(s) {
  const parts = [
    { label: '專注', xp: Math.floor((s.focusSec || 0) / 60 * 10) },
    { label: '心流', xp: Math.floor((s.flowSec || 0) / 60 * 5) },
    { label: '打開金庫', xp: s.success ? 30 : 0 },
    { label: '全身而退', xp: s.success && !s.caught ? 20 : 0 },
    { label: 'commit', xp: (s.commits || 0) * 10 },
  ].filter(p => p.xp > 0);
  return { total: parts.reduce((a, p) => a + p.xp, 0), parts };
}

// ── 關卡路線 ──
// 每一關是一個目標地點，要在「一場」裡同時達成所有條件才算過關。照順序一關一關打。
// min：這場的專注目標（分鐘）至少多少；caught：被抓最多幾次；flow：心流至少幾分鐘；noBackup：不能引來增援
export const STAGES = [
  { id: 'corner', name: '街角便利商店', desc: '第一次出手，先摸清門路。', req: {}, reward: 20 },
  { id: 'books', name: '二手書店', desc: '老闆在打瞌睡，五分鐘就夠。', req: { min: 5 }, reward: 30 },
  { id: 'jewel', name: '珠寶店', desc: '櫥窗後面有感應器，別慌。', req: { min: 15, caught: 1 }, reward: 40 },
  { id: 'museum', name: '午夜美術館', desc: '一顆完整的番茄，換一幅名畫。', req: { min: 25 }, reward: 60 },
  { id: 'auction', name: '地下拍賣會', desc: '滿場都是眼睛，一次都不能被看到。', req: { min: 25, caught: 0 }, reward: 80 },
  { id: 'bank', name: '黃金銀行', desc: '進入心流，才跟得上保全的節奏。', req: { min: 25, flow: 5 }, reward: 100 },
  { id: 'casino', name: '霓虹賭場', desc: '別引來任何增援，安安靜靜地走。', req: { min: 25, caught: 0, noBackup: true }, reward: 120 },
  { id: 'palace', name: '紫禁古宮', desc: '五十分鐘的長征。', req: { min: 50 }, reward: 150 },
  { id: 'lab', name: '霓虹實驗室', desc: '長時間保持心流，雷射網才會為你讓路。', req: { min: 50, flow: 15 }, reward: 200 },
  { id: 'vault', name: '中央金庫', desc: '最後一關：五十分鐘、零被抓、心流二十分鐘。', req: { min: 50, caught: 0, flow: 20 }, reward: 300 },
];

// 章節：路線地圖上的分段標題，每章最後有一個寶箱（整章打完就打開）
export const CHAPTERS = [
  { name: '街頭新手', sub: '先從小地方練手', from: 0, to: 2 },
  { name: '名門豪宅', sub: '保全越來越嚴', from: 3, to: 6 },
  { name: '傳說之地', sub: '只有真正專注的人才進得去', from: 7, to: 9 },
];
export const chapterOf = i => CHAPTERS.findIndex(c => i >= c.from && i <= c.to);

// 條件逐條列出，給簡報和結算畫面用；demo 模式不看時間條件（Demo 只能玩 1～5 分鐘）
export function stageChecks(stage, s = null, { demo = false } = {}) {
  const r = stage.req;
  const out = [{ label: '打開金庫', ok: s ? !!s.success : null }];
  if (r.min) out.push({ label: `專注目標 ${r.min} 分鐘以上`, ok: s ? (demo || s.goalSec >= r.min * 60) : null, waived: demo });
  if (r.caught === 0) out.push({ label: '一次都沒被發現', ok: s ? s.caught === 0 : null });
  else if (r.caught != null) out.push({ label: `被發現不超過 ${r.caught} 次`, ok: s ? s.caught <= r.caught : null });
  if (r.flow) {
    const need = demo ? Math.min(r.flow * 60, 10) : r.flow * 60;
    out.push({ label: `心流累積 ${r.flow} 分鐘`, ok: s ? s.flowSec >= need : null, waived: demo });
  }
  if (r.noBackup) out.push({ label: '沒有引來增援警衛', ok: s ? s.guardsAdded === 0 : null });
  return out;
}

export const currentStage = career => STAGES[Math.min(career.cleared, STAGES.length - 1)];
export const allCleared = career => career.cleared >= STAGES.length;

export function loadCareer() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { xp: Math.max(0, Number(c.xp) || 0), cleared: Math.max(0, Math.min(STAGES.length, Number(c.cleared) || 0)) };
  } catch {
    return { xp: 0, cleared: 0 };
  }
}

export function saveCareer(c) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* 存不了就算了 */ }
}

// 純函式：一場打完之後的生涯變化。回傳新的 career 與要給玩家看的內容
export function applySession(career, s, { demo = s.mode === 'demo' } = {}) {
  const before = levelInfo(career.xp);
  const xp = sessionXp(s);
  let stage = null;
  let cleared = career.cleared;
  if (!allCleared(career)) {
    const st = currentStage(career);
    const checks = stageChecks(st, s, { demo });
    const passed = checks.every(c => c.ok);
    stage = { ...st, index: career.cleared, checks, passed };
    if (passed) cleared += 1;
  }
  const next = { xp: career.xp + xp.total, cleared };
  const after = levelInfo(next.xp);
  return {
    career: next,
    xp,
    before,
    after,
    levelUp: after.level > before.level,
    stage,
    stageReward: stage?.passed ? stage.reward : 0,
  };
}
