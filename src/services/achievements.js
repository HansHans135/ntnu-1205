// 成就：每場結算（和通緝令存進圖庫時）檢查一次，解鎖紀錄存在 localStorage，只留在這台裝置。
// test(ctx) 只看 ctx 裡有的欄位；ctx = { s: 這場的 engine state, stats: 累積戰績, posters: 圖庫張數, hour }

import { MAX_GUARDS } from '../game/engine.js';

const KEY = 'focus-thief:achievements';

const won = c => c.s?.success === true;

export const ACHIEVEMENTS = [
  { id: 'first-heist', name: '初次得手', desc: '第一次成功打開金庫', test: won },
  { id: 'clean', name: '全身而退', desc: '一次都沒被發現就打開金庫', test: c => won(c) && c.s.caught === 0 },
  { id: 'ghost', name: '來無影去無蹤', desc: '整場沒有引來任何一位增援警衛', test: c => won(c) && c.s.guardsAdded === 0 && c.s.caught === 0 },
  { id: 'tomato', name: '一顆番茄', desc: '完成一場 25 分鐘以上的行動', test: c => won(c) && c.s.goalSec >= 1500 },
  { id: 'marathon', name: '馬拉松', desc: '完成一場 50 分鐘的行動', test: c => won(c) && c.s.goalSec >= 3000 },
  { id: 'comeback', name: '浴火重生', desc: '被發現 3 次以上，最後還是打開金庫', test: c => won(c) && c.s.caught >= 3 },
  { id: 'full-house', name: '全員出動', desc: `同時被 ${MAX_GUARDS} 位警衛盯上，還是打開金庫`, test: c => won(c) && c.s.maxGuards >= MAX_GUARDS },
  { id: 'facedown', name: '手機絕緣體', desc: '手機蓋下模式一次都沒被發現', test: c => won(c) && c.s.mode === 'phone' && c.s.caught === 0 },
  { id: 'coder', name: '程式盜賊', desc: '行動中推了一個 commit', test: c => c.s?.commits >= 1 },
  { id: 'knockout', name: '拳擊手', desc: '累積用 commit 打暈 5 位警衛', test: c => c.stats?.knockedTotal >= 5 },
  { id: 'safecracker', name: '開鎖大師', desc: '金庫密碼鎖三道都一次解開', test: c => c.s?.vaultPerfect === true },
  { id: 'night-owl', name: '夜貓子', desc: '凌晨 0～5 點打開金庫', test: c => won(c) && c.hour >= 0 && c.hour < 5 },
  { id: 'early-bird', name: '早起的鳥兒', desc: '早上 5～8 點打開金庫', test: c => won(c) && c.hour >= 5 && c.hour < 8 },
  { id: 'streak-3', name: '三日不輟', desc: '連續 3 天專注', test: c => c.stats?.streak >= 3 },
  { id: 'streak-7', name: '一週不斷', desc: '連續 7 天專注', test: c => c.stats?.streak >= 7 },
  { id: 'heists-10', name: '慣犯', desc: '累積成功潛入 10 次', test: c => c.stats?.heists >= 10 },
  { id: 'coins-1000', name: '小富翁', desc: '累積 1,000 枚金幣', test: c => c.stats?.coins >= 1000 },
  { id: 'hours-10', name: '十年磨一劍', desc: '累積專注 10 小時', test: c => c.stats?.totalFocusSec >= 36000 },
  { id: 'poster-1', name: '榜上有名', desc: '收藏第一張通緝令', test: c => c.posters >= 1 },
  { id: 'poster-10', name: '惡名昭彰', desc: '收藏 10 張通緝令', test: c => c.posters >= 10 },
];

export function loadAchievements() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

// 純函式：回傳這次新達成的成就
export function evaluate(ctx, unlocked = {}) {
  return ACHIEVEMENTS.filter(a => !unlocked[a.id] && a.test(ctx));
}

// 檢查並存檔，回傳新解鎖的成就
export function unlockAchievements(ctx, now = new Date()) {
  const unlocked = loadAchievements();
  const fresh = evaluate(ctx, unlocked);
  if (!fresh.length) return [];
  for (const a of fresh) unlocked[a.id] = now.toISOString();
  try { localStorage.setItem(KEY, JSON.stringify(unlocked)); } catch { /* 存不了就算了 */ }
  return fresh;
}
