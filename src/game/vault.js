// 金庫密碼鎖小遊戲：專注達標後，指針繞著轉盤轉，進到金色刻度區時按下就解開一道鎖。
// 純邏輯，不碰 DOM，方便測試。角度用「度」，0 在正上方、順時針為正。

export const TUMBLERS = [
  { speed: 0.5, width: 36 },  // speed：圈／秒；width：金色區域寬度（度）
  { speed: 0.7, width: 28 },
  { speed: 0.9, width: 22 },
];
export const TIME_LIMIT = 20;     // 秒；時間到金庫還是會開，只是拿不到剩下的獎勵
export const MISS_WIDEN = 6;      // 每失手一次金色區域變寬，卡關的人也能過
export const MAX_WIDTH = 64;
export const HIT_BONUS = 10;      // 每道鎖一次就解開 +10 金幣
export const PERFECT_BONUS = 20;  // 三道鎖都沒失手再 +20

const wrap = a => ((a % 360) + 360) % 360;
// 兩個角度之間最短的差距（0～180）
export const angleGap = (a, b) => { const d = Math.abs(wrap(a) - wrap(b)); return Math.min(d, 360 - d); };

export function createVaultLock({ random = Math.random } = {}) {
  const s = {
    index: 0,        // 目前在解第幾道鎖
    angle: 0,
    dir: 1,          // 每解開一道鎖反轉方向，跟真的密碼鎖一樣
    target: 0,
    width: TUMBLERS[0].width,
    misses: 0,
    missesNow: 0,    // 這道鎖失手幾次
    firstTry: 0,     // 一次就解開的鎖數
    elapsed: 0,
    done: false,
    timedOut: false,
  };

  // 目標放在指針前方 120°～300°，玩家要等一下，不會一開始就在區域裡
  function place() {
    s.target = wrap(s.angle + s.dir * (120 + random() * 180));
    s.width = TUMBLERS[s.index].width;
  }
  place();

  function update(dt) {
    if (s.done) return s;
    s.elapsed += dt;
    s.angle = wrap(s.angle + s.dir * TUMBLERS[s.index].speed * 360 * dt);
    if (s.elapsed >= TIME_LIMIT) {
      s.done = true;
      s.timedOut = true;
    }
    return s;
  }

  const inZone = () => !s.done && angleGap(s.angle, s.target) <= s.width / 2;

  // 回傳 'hit'（解開一道）、'open'（全部解開）、'miss'、'done'（已結束）
  function press() {
    if (s.done) return 'done';
    if (inZone()) {
      if (s.missesNow === 0) s.firstTry += 1;
      s.index += 1;
      s.missesNow = 0;
      if (s.index >= TUMBLERS.length) {
        s.done = true;
        return 'open';
      }
      s.dir *= -1;
      place();
      return 'hit';
    }
    s.misses += 1;
    s.missesNow += 1;
    s.width = Math.min(MAX_WIDTH, s.width + MISS_WIDEN);
    return 'miss';
  }

  return {
    state: s,
    update,
    press,
    inZone,
    get opened() { return s.done && !s.timedOut; },
    get perfect() { return s.done && !s.timedOut && s.misses === 0; },
    get bonus() { return s.firstTry * HIT_BONUS + (this.perfect ? PERFECT_BONUS : 0); },
  };
}
