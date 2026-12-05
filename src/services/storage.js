// 戰績紀錄：存在 localStorage，只留在這台裝置。

const KEY = 'focus-thief:v1';
const MIN_FOCUS_FOR_STREAK = 60; // 至少專注 1 分鐘才算當天有打卡

const empty = () => ({ coins: 0, streak: 0, lastDay: null, heists: 0, totalFocusSec: 0, knockedTotal: 0, sessions: [] });

export function dayKey(d = new Date()) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function loadStats() {
  try {
    return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return empty();
  }
}

function save(stats) {
  try { localStorage.setItem(KEY, JSON.stringify(stats)); } catch { /* 無痕模式等情況存不了就算了 */ }
}

// 回傳更新後的戰績，以及這場是否讓連續天數 +1
export function recordSession(result, now = new Date()) {
  const stats = loadStats();
  stats.coins += result.coins;
  stats.totalFocusSec += Math.round(result.focusSec);
  if (result.success) stats.heists += 1;
  stats.knockedTotal += result.guardsKnocked || 0;
  let streakUp = false;
  const today = dayKey(now);
  if (result.focusSec >= MIN_FOCUS_FOR_STREAK && stats.lastDay !== today) {
    const y = new Date(now); y.setDate(y.getDate() - 1);
    stats.streak = stats.lastDay === dayKey(y) ? stats.streak + 1 : 1;
    stats.lastDay = today;
    streakUp = true;
  }
  stats.sessions.unshift({
    at: now.toISOString(), mode: result.mode, goalSec: result.goalSec,
    focusSec: Math.round(result.focusSec), success: result.success, caught: result.caught, coins: result.coins,
  });
  stats.sessions = stats.sessions.slice(0, 30);
  save(stats);
  return { stats, streakUp };
}

// 今天之前斷掉的連續天數要歸零顯示
export function currentStreak(stats, now = new Date()) {
  if (!stats.lastDay) return 0;
  const y = new Date(now); y.setDate(y.getDate() - 1);
  return stats.lastDay === dayKey(now) || stats.lastDay === dayKey(y) ? stats.streak : 0;
}
