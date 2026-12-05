// 遊戲規則：懷疑度、進度、被抓懲罰、金幣。純邏輯，不碰 DOM，方便測試。
// 數值依企劃書 4.2。

export const RATES = {
  phone: 24,      // 看手機（鏡頭）／拿起手機（手機模式）
  appSwitch: 30,  // 切到別的 App
  away: 10,       // 離開座位超過 AWAY_GRACE 秒
  noise: 8,       // 製造噪音
  focus: -6,      // 專心時
};

export const AWAY_GRACE = 6;
export const HIDE_AT = 50;
export const UNHIDE_AT = 40;
export const CAUGHT_AT = 100;
export const LOCKPICK_RELIEF = 40;
export const ALARM_SECONDS = 3;

export const SIGNAL_LABELS = {
  phone: '手機',
  appSwitch: '切換 App',
  away: '離開座位',
  noise: '噪音',
};

export function createEngine({ goalSec, mode = 'demo', now = Date.now() }) {
  const s = {
    mode,
    goalSec,
    startedAt: now,
    focusSec: 0,
    elapsedSec: 0,
    suspicion: 0,
    caught: 0,
    lockpicks: 0,
    lockpicksUsed: 0,
    commits: 0,
    awaySec: 0,
    alarmLeft: 0,
    phase: 'sneak', // sneak | hide | alarm | done
    distracted: false,
    active: [],      // 目前生效中的分心訊號
    distractSec: { phone: 0, appSwitch: 0, away: 0, noise: 0 },
    maxSuspicion: 0,
    longestStreak: 0,
    streak: 0,
    finished: false,
    success: false,
  };
  const listeners = new Set();
  const emit = (type, data) => listeners.forEach(fn => fn(type, data));

  function tick(dt, signals = {}) {
    if (s.finished) return s;
    s.elapsedSec += dt;

    if (signals.away) s.awaySec += dt;
    else s.awaySec = 0;

    const active = [];
    if (signals.phone) active.push('phone');
    if (signals.appSwitch) active.push('appSwitch');
    if (s.awaySec > AWAY_GRACE) active.push('away');
    if (signals.noise) active.push('noise');
    for (const k of active) s.distractSec[k] += dt;

    // 離開座位的寬限期內不算專心，也還不加懷疑度
    const graceAway = signals.away && s.awaySec <= AWAY_GRACE;
    s.active = active;
    s.distracted = active.length > 0 || graceAway;

    if (s.phase === 'alarm') {
      s.alarmLeft -= dt;
      if (s.alarmLeft <= 0) {
        s.phase = 'hide';
        emit('alarm-end');
      }
      return s;
    }

    if (!s.distracted) {
      s.focusSec = Math.min(s.goalSec, s.focusSec + dt);
      s.streak += dt;
      s.longestStreak = Math.max(s.longestStreak, s.streak);
      s.suspicion = Math.max(0, s.suspicion + RATES.focus * dt);
    } else {
      s.streak = 0;
      let rate = 0;
      for (const k of active) rate += RATES[k];
      s.suspicion = Math.min(CAUGHT_AT, s.suspicion + rate * dt);
    }
    s.maxSuspicion = Math.max(s.maxSuspicion, s.suspicion);

    if (s.suspicion >= CAUGHT_AT) {
      catchThief();
    } else if (s.phase === 'sneak' && s.suspicion >= HIDE_AT) {
      s.phase = 'hide';
      emit('hide');
    } else if (s.phase === 'hide' && s.suspicion < UNHIDE_AT) {
      s.phase = 'sneak';
      emit('sneak');
    }

    if (s.focusSec >= s.goalSec) finish(true);
    return s;
  }

  function catchThief() {
    const penalty = Math.min(s.goalSec * 0.1, 60);
    const lost = Math.min(s.focusSec, penalty);
    s.focusSec -= lost;
    s.caught += 1;
    s.suspicion = 60;
    s.phase = 'alarm';
    s.alarmLeft = ALARM_SECONDS;
    emit('caught', { lost });
  }

  function useLockpick() {
    if (s.finished || s.lockpicks <= 0 || s.phase === 'alarm') return false;
    s.lockpicks -= 1;
    s.lockpicksUsed += 1;
    s.suspicion = Math.max(0, s.suspicion - LOCKPICK_RELIEF);
    if (s.phase === 'hide' && s.suspicion < UNHIDE_AT) s.phase = 'sneak';
    emit('lockpick');
    return true;
  }

  function addCommits(n = 1) {
    if (s.finished || n <= 0) return;
    s.commits += n;
    s.lockpicks += n;
    emit('commit', { n });
  }

  function finish(success) {
    if (s.finished) return;
    s.finished = true;
    s.success = success;
    s.phase = 'done';
    s.coins = computeCoins(s);
    emit('finish', { success });
  }

  return {
    state: s,
    tick,
    useLockpick,
    addCommits,
    abort: () => finish(false),
    on: fn => (listeners.add(fn), () => listeners.delete(fn)),
    get progress() { return s.goalSec > 0 ? s.focusSec / s.goalSec : 0; },
  };
}

// 金幣：每專注 1 分鐘 10 枚，成功 ×1.5，每 commit +15，每被抓一次 −5，最少 0。
export function computeCoins({ focusSec, success, commits, caught }) {
  let coins = Math.floor(focusSec / 60 * 10);
  if (success) coins = Math.floor(coins * 1.5);
  coins += commits * 15 - caught * 5;
  return Math.max(0, coins);
}
