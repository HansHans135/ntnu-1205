// 手機蓋下模式：螢幕朝下放桌上。拿起來（方向感測器）或切到別的 App（頁面可見度）就算分心。
// iOS 需要在使用者點擊時呼叫 requestPermission，所以 requestPermission() 要在 click 事件裡呼叫。

const FACE_DOWN_BETA = 140;   // |beta| 大於這個值視為朝下
const PICKUP_HOLD = 0.5;      // 離開朝下狀態多久才算拿起

export function createPhoneSensor() {
  let wakeLock = null, last = 0, notDownFor = 0, raf = 0;
  const out = {
    signals: { phone: false, appSwitch: false },
    faceDown: false,
    hasOrientation: false,
    beta: null,
    async requestPermission() {
      const DOE = window.DeviceOrientationEvent;
      if (DOE && typeof DOE.requestPermission === 'function') {
        try {
          const r = await DOE.requestPermission();
          return r === 'granted';
        } catch {
          return false;
        }
      }
      return 'DeviceOrientationEvent' in window;
    },
    async start() {
      window.addEventListener('deviceorientation', onOrient);
      document.addEventListener('visibilitychange', onVis);
      await lockWake();
      last = performance.now();
      loop();
    },
    stop() {
      window.removeEventListener('deviceorientation', onOrient);
      document.removeEventListener('visibilitychange', onVis);
      cancelAnimationFrame(raf);
      wakeLock?.release?.().catch(() => {});
      wakeLock = null;
    },
  };

  function onOrient(e) {
    if (e.beta == null) return;
    out.hasOrientation = true;
    out.beta = e.beta;
    out.faceDown = Math.abs(e.beta) > FACE_DOWN_BETA && Math.abs(e.gamma ?? 0) < 40;
  }

  function onVis() {
    // 切到別的 App 時 JS 可能整個被暫停；main.js 會把暫停期間的時間差補算成分心
    out.signals.appSwitch = document.visibilityState === 'hidden';
    if (document.visibilityState === 'visible') lockWake();
  }

  async function lockWake() {
    try {
      if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    } catch { /* 有些瀏覽器不支援，忽略 */ }
  }

  function loop() {
    raf = requestAnimationFrame(loop);
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    if (!out.hasOrientation) { out.signals.phone = false; return; }
    notDownFor = out.faceDown ? 0 : notDownFor + dt;
    out.signals.phone = notDownFor >= PICKUP_HOLD;
  }

  return out;
}
