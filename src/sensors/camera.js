// 鏡頭偵測：MediaPipe 物件辨識（EfficientDet Lite0），全部在瀏覽器本地執行，不錄影、不上傳。
// 輸出訊號：phone（手上有手機）、away（畫面裡沒有人）
// 另外隨機留兩張截圖給通緝令：專注（有人、沒手機、沒抬頭）與抬頭。只存在記憶體，玩家有開通緝令才會送出。
// 效能：辨識在主執行緒上跑，會跟畫面搶時間，所以依實際花費自動調整頻率；不需要截圖時不載入、不跑臉部模型。

const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';
const WASM_PATH = '/mediapipe/wasm';
const MIN_INTERVAL = 180;  // 最快約 5.5 fps
const MAX_INTERVAL = 700;  // 電腦太慢時最慢降到約 1.4 fps
const CPU_SHARE = 0.25;    // 辨識最多佔主執行緒約 1/4 的時間，其餘留給畫面
const WINDOW = 6;          // 看最近幾幀
const PHONE_HITS = 3;      // 最近 WINDOW 幀裡至少幾幀看到手機才算
const PHONE_SCORE = 0.32;
const PERSON_SCORE = 0.4;
const AWAY_MS = 1500;      // 連續多久沒看到人才算離開（引擎另有 6 秒寬限）；用時間算，降頻時才不會變慢
const FACE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const FACE_EVERY = 4;      // 每幾次跑一次臉部關鍵點（只用來判斷抬頭），那一次不跑物件辨識
const FACE_DELAY = 5000;   // 開始偵測幾毫秒後、而且還需要截圖時才載入臉部模型
const UP_DROP = 0.07;      // 鼻子比平常的位置高出多少（臉長比例）算抬頭
const SNAP_GAP = 4000;     // 同一類截圖至少隔幾毫秒才考慮一次
const SNAP_W = 512;

export function createCameraSensor({ snapshots = true } = {}) {
  const video = document.createElement('video');
  video.playsInline = true;
  video.muted = true;
  video.autoplay = true;
  let stream = null, detector = null, face = null, timer = null, fileset = null, FaceLandmarker = null;
  const phoneHist = [];
  const pitchHist = [];
  let frame = 0, lookingUp = false, person = false, lastPerson = 0, startedAt = 0, costAvg = 0, faceLoading = false;
  const seen = { focus: 0, up: 0 }, lastSnap = { focus: 0, up: 0 };
  const out = {
    signals: { phone: false, away: false },
    detections: [],
    snapshots: { focus: null, up: null },
    snapping: snapshots, // 還要不要截圖；通緝令開始做之後 main.js 會關掉
    interval: MIN_INTERVAL, // 目前的辨識間隔（毫秒），除錯用
    video,
    status: 'idle',
    async start(onStatus = () => {}) {
      out.status = 'camera';
      onStatus('正在開啟鏡頭…');
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      video.srcObject = stream;
      await video.play().catch(() => {});
      onStatus('正在載入 AI 辨識模型…');
      const vision = await import('@mediapipe/tasks-vision');
      const { FilesetResolver, ObjectDetector } = vision;
      FaceLandmarker = vision.FaceLandmarker;
      fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
      const opts = delegate => ({
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        scoreThreshold: 0.25,
        maxResults: 6,
      });
      try {
        detector = await ObjectDetector.createFromOptions(fileset, opts('GPU'));
      } catch {
        detector = await ObjectDetector.createFromOptions(fileset, opts('CPU'));
      }
      out.status = 'running';
      onStatus('');
      startedAt = lastPerson = performance.now();
      timer = setTimeout(tick, MIN_INTERVAL);
    },
    stop() {
      clearTimeout(timer);
      timer = null;
      stream?.getTracks().forEach(t => t.stop());
      stream = null;
      video.srcObject = null;
      video.remove();
      detector?.close?.();
      detector = null;
      face?.close?.();
      face = null;
      out.status = 'idle';
    },
  };

  // 每次跑完再排下一次：依實際花的時間調整間隔，慢的電腦自動降頻，不會把畫面卡住
  function tick() {
    if (!timer) return;
    const t0 = performance.now();
    detect();
    const cost = performance.now() - t0;
    costAvg = costAvg ? costAvg * 0.8 + cost * 0.2 : cost;
    const delay = Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, costAvg / CPU_SHARE));
    out.interval = Math.round(delay);
    timer = setTimeout(tick, delay);
  }

  // 臉部模型只用來拍「抬頭」截圖，在背景載入，失敗就只是沒有抬頭截圖
  function loadFace() {
    faceLoading = true;
    FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'CPU' },
      runningMode: 'VIDEO',
      numFaces: 1,
    }).then(f => { if (timer && out.snapping) face = f; else f.close(); }).catch(() => {});
  }

  function detect() {
    if (!detector || video.readyState < 2) return;
    // 臉部關鍵點跟物件辨識輪流跑，不會同一次兩個模型一起卡住畫面
    if (face && out.snapping && ++frame % FACE_EVERY === 0) {
      lookingUp = person && checkLookingUp();
      if (lookingUp) maybeSnap('up');
      return;
    }
    let res;
    try {
      res = detector.detectForVideo(video, performance.now());
    } catch {
      return;
    }
    const dets = res.detections.map(d => ({
      label: d.categories[0]?.categoryName,
      score: d.categories[0]?.score ?? 0,
      box: d.boundingBox,
    }));
    out.detections = dets;
    const phone = dets.some(d => d.label === 'cell phone' && d.score >= PHONE_SCORE);
    person = dets.some(d => d.label === 'person' && d.score >= PERSON_SCORE);
    phoneHist.push(phone);
    if (phoneHist.length > WINDOW) phoneHist.shift();
    const now = performance.now();
    if (person) lastPerson = now;
    out.signals.phone = phoneHist.filter(Boolean).length >= PHONE_HITS;
    out.signals.away = now - lastPerson >= AWAY_MS;

    if (!out.snapping) return;
    if (!face && !faceLoading && FaceLandmarker && now - startedAt > FACE_DELAY) loadFace();
    if (!person) lookingUp = false;
    if (lookingUp) maybeSnap('up');
    else if (person && !phone && !out.signals.phone) maybeSnap('focus');
  }

  // 鼻尖到兩眼連線的距離 ÷ 眼睛到下巴的距離：抬頭時變小。跟自己這場的中位數比，不同鏡頭角度都適用。
  function checkLookingUp() {
    let lm;
    try {
      lm = face.detectForVideo(video, performance.now()).faceLandmarks?.[0];
    } catch {
      return false;
    }
    if (!lm) return false;
    const eyeY = (lm[33].y + lm[263].y) / 2;
    const span = lm[152].y - eyeY;
    if (span <= 0) return false;
    const r = (lm[1].y - eyeY) / span;
    pitchHist.push(r);
    if (pitchHist.length > 60) pitchHist.shift();
    if (pitchHist.length < 8) return false;
    const median = [...pitchHist].sort((a, b) => a - b)[pitchHist.length >> 1];
    return r < median - UP_DROP;
  }

  // 蓄水池抽樣：每次候選以 1/n 機率取代，整場每個時刻被選中的機會一樣
  function maybeSnap(kind) {
    const now = performance.now();
    if (now - lastSnap[kind] < SNAP_GAP) return;
    lastSnap[kind] = now;
    seen[kind] += 1;
    if (Math.random() * seen[kind] >= 1) return;
    const c = document.createElement('canvas');
    c.width = SNAP_W;
    c.height = Math.round(SNAP_W * video.videoHeight / video.videoWidth);
    const ctx = c.getContext('2d');
    ctx.translate(c.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, c.width, c.height);
    out.snapshots[kind] = c.toDataURL('image/jpeg', 0.82);
  }

  return out;
}
