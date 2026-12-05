// 麥克風噪音偵測：先量 3 秒底噪，只有明顯比底噪大、且持續一段時間才算噪音。
// 只即時算音量，不錄音、不上傳。

import { getAudioContext } from '../audio/music.js';

const CALIBRATE_SEC = 3;
const MARGIN_DB = 16;      // 比底噪大多少 dB 才算吵
const MIN_DB = -48;        // 再安靜的環境也至少要超過這個值
const HOLD_SEC = 0.6;      // 持續多久才成立
const RELEASE_SEC = 1.2;   // 安靜多久才解除

export function createMicSensor() {
  let stream = null, src = null, analyser = null, buf = null, raf = 0;
  let floorDb = -60, calib = [], calibUntil = 0, loudFor = 0, quietFor = 0, last = 0;
  const out = {
    signals: { noise: false },
    level: 0,       // 0..1 給 HUD 用
    db: -100,
    threshold: -40,
    calibrating: false,
    async start() {
      const ctx = getAudioContext();
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
      src = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      buf = new Float32Array(analyser.fftSize);
      src.connect(analyser);
      calib = [];
      out.calibrating = true;
      calibUntil = performance.now() + CALIBRATE_SEC * 1000;
      last = performance.now();
      loop();
    },
    stop() {
      cancelAnimationFrame(raf);
      src?.disconnect();
      stream?.getTracks().forEach(t => t.stop());
      stream = null;
      out.signals.noise = false;
    },
  };

  function loop() {
    raf = requestAnimationFrame(loop);
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const db = 10 * Math.log10(sum / buf.length + 1e-12);
    out.db = out.db < -99 ? db : out.db * 0.8 + db * 0.2;
    out.level = Math.max(0, Math.min(1, (out.db + 70) / 60));

    if (out.calibrating) {
      calib.push(db);
      if (now >= calibUntil) {
        calib.sort((a, b) => a - b);
        floorDb = calib[Math.floor(calib.length * 0.6)] ?? -60;
        out.threshold = Math.max(MIN_DB, floorDb + MARGIN_DB);
        out.calibrating = false;
      }
      return;
    }
    if (out.db > out.threshold) { loudFor += dt; quietFor = 0; }
    else { quietFor += dt; loudFor = Math.max(0, loudFor - dt * 0.5); }
    if (!out.signals.noise && loudFor >= HOLD_SEC) out.signals.noise = true;
    if (out.signals.noise && quietFor >= RELEASE_SEC) { out.signals.noise = false; loudFor = 0; }
  }

  return out;
}
