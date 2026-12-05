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
// commit 鑰匙（背景偵測、不打斷專注）：懷疑度衝到這裡時自動用掉一把，替你擋下被抓
export const KEY_AUTO_AT = 90;
export const ALARM_SECONDS = 3;

// 警衛人數：每次開始分心就多一位（懷疑度同時跳一下），人越多懷疑度漲越快；commit 有機率打暈一位
export const MAX_GUARDS = 5;     // 含原本巡邏的那一位
export const GUARD_ALERT = 10;   // 多一位警衛時懷疑度立刻 +10
export const GUARD_RATE = 0.25;  // 每多一位警衛，分心時懷疑度上升速度 +25%
export const GUARD_GAP = 3;      // 至少專心 3 秒後再分心才算新的一次，避免噪音、偵測閃爍一直加人
export const KO_CHANCE = 0.5;

// 心流：連續專心夠久，小偷全身發光，這段時間的專注金幣 +20%；一分心就斷掉
export const FLOW_SEC = 300;     // 連續專心 5 分鐘進入心流
export const FLOW_BONUS = 0.2;   // 心流期間每分鐘專注多拿 20% 金幣
// 目標很短（例如 1 分鐘的 Demo）時，改成目標的 1/4，至少 20 秒，才看得到心流
export const flowThreshold = goalSec => Math.max(20, Math.min(FLOW_SEC, goalSec / 4));    // 每個 commit 有 50% 機率打暈一位多出來的警衛（原本那位不會被打暈）

export const SIGNAL_LABELS = {
  phone: '手機',
  appSwitch: '切換 App',
  away: '離開座位',
  noise: '噪音',
};

// perks：商店道具帶進這場的加成，{ lockpicks: 開局開鎖器數, decoys: 替身玩偶數 }
export function createEngine({ goalSec, mode = 'demo', now = Date.now(), random = Math.random, perks = {} }) {
  const s = {
    mode,
    goalSec,
    startedAt: now,
    focusSec: 0,
    elapsedSec: 0,
    suspicion: 0,
    caught: 0,
    lockpicks: perks.lockpicks || 0,
    lockpicksUsed: 0,
    bonusLockpicks: perks.lockpicks || 0, // 商店帶進來的開鎖器（結算顯示用）
    decoys: perks.decoys || 0,            // 替身玩偶：被抓時代替小偷，不退進度、不算被抓
    decoysUsed: 0,
    commits: 0,
    keys: 0,         // commit 換來的鑰匙：不顯示、不用按，快被抓時自動用掉（休息時才揭曉）
    keysUsed: 0,
    guards: 1,
    maxGuards: 1,
    guardsAdded: 0,
    guardsKnocked: 0,
    awaySec: 0,
    alarmLeft: 0,
    phase: 'sneak', // sneak | hide | alarm | done
    distracted: false,
    active: [],      // 目前生效中的分心訊號
    distractSec: { phone: 0, appSwitch: 0, away: 0, noise: 0 },
    maxSuspicion: 0,
    longestStreak: 0,
    flow: false,                     // 現在是不是心流狀態
    flowAt: flowThreshold(goalSec),  // 連續專心幾秒進入心流
    flowSec: 0,                      // 這場在心流中專注了幾秒
    flowCount: 0,                    // 這場進入心流幾次
    streak: 0,
    finished: false,
    success: false,
    busted: false,   // 被 67 手勢抓包，這場直接結束
  };
  const listeners = new Set();
  const emit = (type, data) => listeners.forEach(fn => fn(type, data));
  let calmSec = Infinity; // 距離上一次分心過了幾秒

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

    // 開始分心：多一位警衛、懷疑度跳一下
    if (active.length) {
      if (calmSec >= GUARD_GAP) addGuard();
      calmSec = 0;
    } else {
      calmSec += dt;
    }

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
      if (s.flow) s.flowSec += dt;
      else if (s.streak >= s.flowAt) {
        s.flow = true;
        s.flowCount += 1;
        emit('flow', { at: s.flowAt });
      }
    } else {
      if (s.flow) {
        s.flow = false;
        emit('flow-end', { flowSec: s.flowSec });
      }
      s.streak = 0;
      let rate = 0;
      for (const k of active) rate += RATES[k];
      rate *= 1 + GUARD_RATE * (s.guards - 1);
      s.suspicion = Math.min(CAUGHT_AT, s.suspicion + rate * dt);
    }
    s.maxSuspicion = Math.max(s.maxSuspicion, s.suspicion);

    // commit 鑰匙：快被抓時自動引開警衛。這時玩家本來就在分心，所以不會打斷專注
    if (s.suspicion >= KEY_AUTO_AT && s.keys > 0) {
      s.keys -= 1;
      s.keysUsed += 1;
      s.suspicion = Math.max(0, s.suspicion - LOCKPICK_RELIEF);
      emit('key-auto', { left: s.keys });
    }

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

  function addGuard() {
    const added = s.guards < MAX_GUARDS;
    if (added) {
      s.guards += 1;
      s.guardsAdded += 1;
      s.maxGuards = Math.max(s.maxGuards, s.guards);
    }
    s.suspicion = Math.min(CAUGHT_AT, s.suspicion + GUARD_ALERT);
    emit('guard', { guards: s.guards, added });
  }

  function catchThief() {
    if (s.decoys > 0) {
      // 警衛抓到的是替身玩偶：警報照響，但進度不退、不算被抓
      s.decoys -= 1;
      s.decoysUsed += 1;
      s.suspicion = 60;
      s.phase = 'alarm';
      s.alarmLeft = ALARM_SECONDS;
      emit('caught', { lost: 0, decoy: true });
      return;
    }
    const penalty = Math.min(s.goalSec * 0.1, 60);
    const lost = Math.min(s.focusSec, penalty);
    s.focusSec -= lost;
    s.caught += 1;
    s.suspicion = 60;
    s.phase = 'alarm';
    s.alarmLeft = ALARM_SECONDS;
    emit('caught', { lost });
  }

  // 67 手勢：警衛直接把小偷押走，這場專注到此結束。替身玩偶、commit 鑰匙都擋不住
  function bust() {
    if (s.finished) return false;
    s.busted = true;
    s.caught += 1;
    emit('busted');
    finish(false);
    return true;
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

  // commit：背景安靜地換成鑰匙（自動使用），不再發開鎖器、不跳字幕，獎勵留到休息時揭曉
  function addCommits(n = 1) {
    if (s.finished || n <= 0) return;
    s.commits += n;
    s.keys += n;
    // 每個 commit 各擲一次，打暈多出來的警衛
    let knocked = 0;
    for (let i = 0; i < n && s.guards > 1; i++) {
      if (random() < KO_CHANCE) {
        s.guards -= 1;
        s.guardsKnocked += 1;
        knocked += 1;
      }
    }
    emit('commit', { n, knocked, guards: s.guards });
  }

  function finish(success) {
    if (s.finished) return;
    s.finished = true;
    s.success = success;
    s.phase = 'done';
    s.coins = computeCoins(s);
    s.vaultBonus = 0;
    emit('finish', { success });
  }

  // 金庫密碼鎖小遊戲的獎勵：成功開金庫之後才有，直接加進這場的金幣
  function addVaultBonus(n, perfect = false) {
    if (!s.finished || !s.success) return;
    s.vaultBonus = n;
    s.vaultPerfect = perfect;
    s.coins += n;
  }

  return {
    state: s,
    tick,
    useLockpick,
    addCommits,
    addVaultBonus,
    bust,
    abort: () => finish(false),
    on: fn => (listeners.add(fn), () => listeners.delete(fn)),
    get progress() { return s.goalSec > 0 ? s.focusSec / s.goalSec : 0; },
  };
}

// 金幣：每專注 1 分鐘 10 枚（心流中的那幾分鐘多 20%），成功 ×1.5，每 commit +15，每被抓一次 −5，最少 0。金庫密碼鎖的獎勵另外加（addVaultBonus）。
export function computeCoins({ focusSec, success, commits, caught, flowSec = 0 }) {
  let coins = Math.floor((focusSec + flowSec * FLOW_BONUS) / 60 * 10);
  if (success) coins = Math.floor(coins * 1.5);
  coins += commits * 15 - caught * 5;
  return Math.max(0, coins);
}
