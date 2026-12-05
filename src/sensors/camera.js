// 鏡頭偵測：MediaPipe 物件辨識（EfficientDet Lite0），全部在瀏覽器本地執行，不錄影、不上傳。
// 輸出訊號：phone（手上有手機）、away（畫面裡沒有人）

const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';
const WASM_PATH = '/mediapipe/wasm';
const INTERVAL = 180;      // 約 5.5 fps
const WINDOW = 6;          // 看最近幾幀
const PHONE_HITS = 3;      // 最近 WINDOW 幀裡至少幾幀看到手機才算
const PHONE_SCORE = 0.32;
const PERSON_SCORE = 0.4;
const AWAY_FRAMES = 8;     // 連續幾幀沒看到人才算離開（引擎另有 6 秒寬限）

export function createCameraSensor() {
  const video = document.createElement('video');
  video.playsInline = true;
  video.muted = true;
  video.autoplay = true;
  let stream = null, detector = null, timer = null;
  const phoneHist = [];
  let noPerson = 0;
  const out = {
    signals: { phone: false, away: false },
    detections: [],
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
      const { FilesetResolver, ObjectDetector } = await import('@mediapipe/tasks-vision');
      const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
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
      timer = setInterval(detect, INTERVAL);
    },
    stop() {
      clearInterval(timer);
      timer = null;
      stream?.getTracks().forEach(t => t.stop());
      stream = null;
      detector?.close?.();
      detector = null;
      out.status = 'idle';
    },
  };

  function detect() {
    if (!detector || video.readyState < 2) return;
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
    const person = dets.some(d => d.label === 'person' && d.score >= PERSON_SCORE);
    phoneHist.push(phone);
    if (phoneHist.length > WINDOW) phoneHist.shift();
    noPerson = person ? 0 : noPerson + 1;
    out.signals.phone = phoneHist.filter(Boolean).length >= PHONE_HITS;
    out.signals.away = noPerson >= AWAY_FRAMES;
  }

  return out;
}
