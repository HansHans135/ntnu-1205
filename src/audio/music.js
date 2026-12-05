// 程序化配樂與音效：全部用 Web Audio 即時合成，沒有音檔。
// 緊張度（= 懷疑度 / 100）決定速度、和聲與配器。

const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);

// 平靜：Am9 → Fmaj7 → Dm9 → E7(b9)；緊張：半音堆疊、減和弦
const CALM = [
  { root: 45, tones: [57, 60, 64, 67, 71] },
  { root: 41, tones: [57, 60, 64, 65, 69] },
  { root: 38, tones: [57, 60, 62, 65, 69] },
  { root: 40, tones: [56, 59, 62, 65, 68] },
];
const TENSE = [
  { root: 45, tones: [57, 58, 63, 64, 70] },
  { root: 45, tones: [57, 60, 63, 66, 69] },
  { root: 46, tones: [58, 61, 64, 67, 70] },
  { root: 44, tones: [56, 59, 62, 65, 68] },
];

let ctx = null, master = null, musicBus = null, sfxBus = null, reverb = null;
let tension = 0, targetTension = 0;
let flow = 0, targetFlow = 0; // 心流：多一層明亮的高音琶音
let step = 0, nextTime = 0, timer = null, playing = false, muted = false;
let padVoices = [];
let lastBar = -1;

export function getAudioContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.2;
    master.connect(comp).connect(ctx.destination);
    musicBus = ctx.createGain(); musicBus.gain.value = 0.55; musicBus.connect(master);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.8; sfxBus.connect(master);
    reverb = ctx.createConvolver();
    reverb.buffer = impulse(3.2, 2.6);
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    reverb.connect(wet).connect(master);
  }
  return ctx;
}

function impulse(sec, decay) {
  const len = Math.floor(ctx.sampleRate * sec);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

let noiseBuf = null;
function noise() {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  return src;
}

function env(g, t, a, peak, d, sustain = 0) {
  g.gain.cancelScheduledValues(t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
  g.gain.exponentialRampToValueAtTime(Math.max(sustain, 0.0001), t + a + d);
}

function send(node, amount) {
  const s = ctx.createGain();
  s.gain.value = amount;
  node.connect(s).connect(reverb);
}

// ── 樂器 ──
function bass(t, n, len) {
  const o = ctx.createOscillator(), o2 = ctx.createOscillator();
  o.type = 'triangle'; o2.type = 'sine';
  o.frequency.value = NOTE(n); o2.frequency.value = NOTE(n - 12);
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass'; f.Q.value = 6;
  f.frequency.setValueAtTime(300 + tension * 900, t);
  f.frequency.exponentialRampToValueAtTime(120, t + len);
  const g = ctx.createGain();
  env(g, t, 0.006, 0.42, len);
  o.connect(f); o2.connect(f); f.connect(g).connect(musicBus);
  o.start(t); o2.start(t); o.stop(t + len + 0.05); o2.stop(t + len + 0.05);
}

function pluck(t, n, vel = 0.18) {
  const o = ctx.createOscillator(), o2 = ctx.createOscillator();
  o.type = 'sine'; o2.type = 'triangle';
  o.frequency.value = NOTE(n); o2.frequency.value = NOTE(n) * 4.01;
  const g = ctx.createGain(), g2 = ctx.createGain();
  env(g, t, 0.003, vel, 0.6);
  env(g2, t, 0.001, vel * 0.25, 0.08);
  const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
  if (pan.pan) pan.pan.value = (Math.random() - 0.5) * 0.8;
  o.connect(g).connect(pan); o2.connect(g2).connect(pan);
  pan.connect(musicBus); send(pan, 0.5);
  o.start(t); o2.start(t); o.stop(t + 0.8); o2.stop(t + 0.2);
}

function hat(t, vel = 0.05, open = false) {
  const src = noise();
  const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
  const g = ctx.createGain();
  env(g, t, 0.001, vel, open ? 0.18 : 0.04);
  src.connect(f).connect(g).connect(musicBus);
  src.start(t, Math.random()); src.stop(t + 0.25);
}

function heart(t, vel = 0.5) {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(90, t);
  o.frequency.exponentialRampToValueAtTime(38, t + 0.18);
  const g = ctx.createGain();
  env(g, t, 0.004, vel, 0.22);
  o.connect(g).connect(musicBus);
  o.start(t); o.stop(t + 0.3);
}

function setPad(chord, t) {
  for (const v of padVoices) {
    v.g.gain.cancelScheduledValues(t);
    v.g.gain.setTargetAtTime(0.0001, t, 0.4);
    v.o.stop(t + 2);
  }
  padVoices = [];
  for (const n of chord.tones.slice(0, 4)) {
    for (const det of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = NOTE(n - 12);
      o.detune.value = det;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.Q.value = 0.7;
      f.frequency.value = 380 + tension * 1600;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.setTargetAtTime(0.022, t, 0.6);
      o.connect(f).connect(g).connect(musicBus);
      send(g, 0.8);
      o.start(t);
      padVoices.push({ o, g, f });
    }
  }
}

function schedule() {
  const spb = 60 / (74 + tension * 60) / 4; // 一個十六分音符
  while (nextTime < ctx.currentTime + 0.15) {
    tension += (targetTension - tension) * 0.06;
    flow += (targetFlow - flow) * 0.08;
    const t = nextTime;
    const s = step % 16;
    const bar = Math.floor(step / 16) % 4;
    const tense = tension > 0.5;
    const chord = (tense ? TENSE : CALM)[bar];
    if (bar !== lastBar || s === 0) {
      if (bar !== lastBar) setPad(chord, t);
      lastBar = bar;
    }
    for (const v of padVoices) v.f.frequency.setTargetAtTime(380 + tension * 1600, t, 0.3);

    // 低音：跳躍的間諜片頑固音型
    if ([0, 3, 6, 10, 12].includes(s) || (tense && [8, 14].includes(s))) {
      const n = chord.root + (s === 6 || s === 14 ? 12 : 0) + (s === 10 ? 7 : 0);
      bass(t, n, spb * 2.2);
    }
    // 撥弦琶音
    if (!tense) {
      if (s % 4 === 2 || (s === 15 && Math.random() < 0.5)) pluck(t, chord.tones[(step * 3 + s) % chord.tones.length] + 12, 0.08 + Math.random() * 0.06);
    } else if (s % 2 === 0) {
      pluck(t, chord.tones[(s / 2) % 2] + 12, 0.1);
    }
    // 心流：反拍的高八度琶音和輕鈸，節奏變得更明快
    if (flow > 0.5 && !tense && s % 2 === 1) {
      pluck(t, chord.tones[(step * 5 + s) % chord.tones.length] + 24, 0.05 * flow);
      if (s % 4 === 3) hat(t, 0.014 * flow);
    }
    // 鈸
    if (tension > 0.15 ? s % 2 === 0 : s % 4 === 2) hat(t, 0.025 + tension * 0.04, s === 14);
    if (tension > 0.7) hat(t + spb / 2, 0.02);
    // 心跳
    if (tension > 0.55 && (s === 0 || s === 3 || s === 8 || s === 11)) heart(t, 0.25 + tension * 0.4);

    nextTime += spb;
    step++;
  }
}

export const music = {
  start() {
    const c = getAudioContext();
    if (c.state === 'suspended') c.resume();
    if (playing) return;
    playing = true;
    nextTime = c.currentTime + 0.1;
    step = 0; lastBar = -1;
    timer = setInterval(schedule, 25);
  },
  stop() {
    playing = false;
    clearInterval(timer);
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const v of padVoices) { v.g.gain.setTargetAtTime(0.0001, t, 0.3); v.o.stop(t + 1.5); }
    padVoices = [];
  },
  setTension(v) { targetTension = Math.max(0, Math.min(1, v)); },
  setFlow(on) { targetFlow = on ? 1 : 0; },
  setMuted(m) {
    muted = m;
    if (master) master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.05);
  },
  get muted() { return muted; },
};

// ── 音效 ──
export const sfx = {
  ui() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 1800;
    const g = ctx.createGain(); env(g, t, 0.001, 0.05, 0.05);
    o.connect(g).connect(sfxBus); o.start(t); o.stop(t + 0.08);
  },
  hide() {
    if (!ctx) return;
    const t = ctx.currentTime;
    // 不協和的弦樂刺點
    for (const n of [57, 58, 63]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = NOTE(n);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(2400, t + 0.8);
      const g = ctx.createGain(); env(g, t, 0.3, 0.05, 1.2);
      o.connect(f).connect(g).connect(sfxBus); send(g, 0.8);
      o.start(t); o.stop(t + 1.6);
    }
  },
  alarm() {
    if (!ctx) return;
    const t = ctx.currentTime;
    // 撞擊
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.6);
    const g = ctx.createGain(); env(g, t, 0.002, 0.9, 0.7);
    o.connect(g).connect(sfxBus); o.start(t); o.stop(t + 0.8);
    const n = noise(); const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 900;
    const ng = ctx.createGain(); env(ng, t, 0.002, 0.4, 0.5);
    n.connect(nf).connect(ng).connect(sfxBus); send(ng, 0.6); n.start(t); n.stop(t + 0.6);
    // 警報器：兩音交替
    const s = ctx.createOscillator(); s.type = 'square';
    for (let i = 0; i < 6; i++) {
      s.frequency.setValueAtTime(i % 2 ? 660 : 880, t + 0.1 + i * 0.45);
    }
    const sf = ctx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1200; sf.Q.value = 1.5;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.linearRampToValueAtTime(0.09, t + 0.15);
    sg.gain.setValueAtTime(0.09, t + 2.6);
    sg.gain.linearRampToValueAtTime(0.0001, t + 2.9);
    s.connect(sf).connect(sg).connect(sfxBus); send(sg, 0.4);
    s.start(t + 0.1); s.stop(t + 3);
  },
  // 67 被抓包的過場：揍一拳（悶響）
  punch() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const g = ctx.createGain(); env(g, t, 0.001, 0.7, 0.15);
    o.connect(g).connect(sfxBus); o.start(t); o.stop(t + 0.2);
    const n = noise(); const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 1400;
    const ng = ctx.createGain(); env(ng, t, 0.001, 0.35, 0.08);
    n.connect(nf).connect(ng).connect(sfxBus); n.start(t); n.stop(t + 0.12);
  },
  // 67 被抓包的過場：鞭子（尖銳的啪）
  whip() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const n = noise(); const nf = ctx.createBiquadFilter(); nf.type = 'highpass';
    nf.frequency.setValueAtTime(1200, t); nf.frequency.exponentialRampToValueAtTime(5000, t + 0.04);
    const ng = ctx.createGain(); env(ng, t, 0.001, 0.8, 0.07);
    n.connect(nf).connect(ng).connect(sfxBus); send(ng, 0.5); n.start(t); n.stop(t + 0.12);
  },
  lockpick() {
    if (!ctx) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 5; i++) {
      const tt = t + i * 0.07 + Math.random() * 0.02;
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 2400 + Math.random() * 1600;
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2000;
      const g = ctx.createGain(); env(g, tt, 0.001, 0.06, 0.03);
      o.connect(f).connect(g).connect(sfxBus); o.start(tt); o.stop(tt + 0.05);
    }
    const tt = t + 0.42;
    for (const n of [84, 91]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = NOTE(n);
      const g = ctx.createGain(); env(g, tt, 0.002, 0.12, 0.9);
      o.connect(g).connect(sfxBus); send(g, 0.6); o.start(tt); o.stop(tt + 1);
    }
  },
  commit() {
    if (!ctx) return;
    const t = ctx.currentTime;
    [72, 76, 79, 84].forEach((n, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = NOTE(n);
      const g = ctx.createGain(); env(g, t + i * 0.08, 0.004, 0.12, 0.6);
      o.connect(g).connect(sfxBus); send(g, 0.5); o.start(t + i * 0.08); o.stop(t + i * 0.08 + 0.7);
    });
  },
  vault() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(28, t + 1.4);
    const g = ctx.createGain(); env(g, t, 0.01, 0.9, 1.6);
    o.connect(g).connect(sfxBus); o.start(t); o.stop(t + 1.8);
    [57, 64, 69, 72, 76, 81].forEach((n, i) => {
      const tt = t + 0.4 + i * 0.12;
      const v = ctx.createOscillator(); v.type = i % 2 ? 'triangle' : 'sine'; v.frequency.value = NOTE(n);
      const vg = ctx.createGain(); env(vg, tt, 0.02, 0.1, 2.5);
      v.connect(vg).connect(sfxBus); send(vg, 0.9); v.start(tt); v.stop(tt + 2.8);
    });
  },
  // 密碼鎖：解開一道鎖的「喀」，越後面音越高
  tumbler(i = 0) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const n = noise(); const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3200; f.Q.value = 4;
    const g = ctx.createGain(); env(g, t, 0.001, 0.5, 0.05);
    n.connect(f).connect(g).connect(sfxBus); n.start(t); n.stop(t + 0.08);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = NOTE(76 + i * 4);
    const og = ctx.createGain(); env(og, t + 0.03, 0.002, 0.14, 0.4);
    o.connect(og).connect(sfxBus); send(og, 0.5); o.start(t + 0.03); o.stop(t + 0.5);
  },
  // 密碼鎖：沒對準，悶悶的金屬聲
  miss() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.15);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    const g = ctx.createGain(); env(g, t, 0.002, 0.18, 0.18);
    o.connect(f).connect(g).connect(sfxBus); o.start(t); o.stop(t + 0.22);
  },
  achievement() {
    if (!ctx) return;
    const t = ctx.currentTime;
    [79, 84, 88, 91].forEach((n, i) => {
      const tt = t + i * 0.06;
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = NOTE(n);
      const g = ctx.createGain(); env(g, tt, 0.003, 0.1, 1.1);
      o.connect(g).connect(sfxBus); send(g, 0.8); o.start(tt); o.stop(tt + 1.2);
    });
  },
  thunder() {
    if (!ctx || !playing) return;
    const t = ctx.currentTime + 0.4;
    const n = noise(); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3);
    n.connect(f).connect(g).connect(sfxBus); send(g, 0.5); n.start(t); n.stop(t + 3.1);
  },
};

// ── 休息時間的輕音樂 ──
// 跟潛行配樂完全分開：慢速 lo-fi，全部即時生成。和弦用馬可夫鏈在 F 大調裡隨機走，
// 旋律在五聲音階上隨機漫步，再加一層雨聲／黑膠底噪。每次休息聽到的都不一樣。
const REST_CHORDS = {
  // 名字: { root, tones（電鋼琴的配置）, next: 可能的下一個和弦 }
  Fmaj9: { root: 41, tones: [57, 60, 64, 67], next: ['Dm9', 'Bbmaj7', 'Am7', 'Gm9'] },
  Dm9: { root: 38, tones: [57, 60, 64, 65], next: ['Gm9', 'Bbmaj7', 'C69'] },
  Gm9: { root: 43, tones: [58, 62, 65, 69], next: ['C69', 'Fmaj9', 'Am7'] },
  C69: { root: 36, tones: [55, 60, 62, 64], next: ['Fmaj9', 'Am7', 'Dm9'] },
  Am7: { root: 45, tones: [55, 60, 64, 67], next: ['Dm9', 'Bbmaj7', 'Gm9'] },
  Bbmaj7: { root: 46, tones: [57, 62, 65, 69], next: ['C69', 'Am7', 'Fmaj9', 'Gm9'] },
};
const REST_SCALE = [65, 67, 69, 72, 74, 77, 79, 81, 84]; // F 大調五聲音階

let rest = null; // { bus, timer, nextTime, step, chord, noiseSrc, melodyIdx }

function restVoice(t, n, vel, len, bus) {
  // 電鋼琴：正弦波＋一點兩倍頻泛音，柔和起音、慢慢衰減，加輕微顫音
  const o = ctx.createOscillator(), o2 = ctx.createOscillator();
  o.type = 'sine'; o2.type = 'sine';
  o.frequency.value = NOTE(n); o2.frequency.value = NOTE(n) * 2.002;
  const trem = ctx.createOscillator(), tg = ctx.createGain();
  trem.frequency.value = 4.2; tg.gain.value = 1.6;
  trem.connect(tg).connect(o.detune);
  const g = ctx.createGain(), g2 = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vel, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  g2.gain.setValueAtTime(0.0001, t);
  g2.gain.exponentialRampToValueAtTime(vel * 0.18, t + 0.01);
  g2.gain.exponentialRampToValueAtTime(0.0001, t + len * 0.4);
  o.connect(g).connect(bus); o2.connect(g2).connect(bus);
  send(g, 0.6);
  for (const x of [o, o2, trem]) { x.start(t); x.stop(t + len + 0.1); }
}

function restBell(t, n, vel, bus) {
  const o = ctx.createOscillator(), o2 = ctx.createOscillator();
  o.type = 'sine'; o2.type = 'sine';
  o.frequency.value = NOTE(n); o2.frequency.value = NOTE(n) * 3.01;
  const g = ctx.createGain(), g2 = ctx.createGain();
  env(g, t, 0.008, vel, 2.4);
  env(g2, t, 0.004, vel * 0.12, 0.6);
  const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
  if (pan.pan) pan.pan.value = (Math.random() - 0.5) * 0.9;
  o.connect(g).connect(pan); o2.connect(g2).connect(pan);
  pan.connect(bus); send(pan, 1.1);
  o.start(t); o2.start(t); o.stop(t + 2.6); o2.stop(t + 0.7);
}

function restPad(t, chord, len, bus) {
  for (const n of [chord.tones[0] - 12, chord.tones[2] - 12, chord.tones[3]]) {
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = NOTE(n);
      o.detune.value = det;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.012, t + len * 0.4);
      g.gain.linearRampToValueAtTime(0.0001, t + len + 0.6);
      o.connect(g).connect(bus); send(g, 0.9);
      o.start(t); o.stop(t + len + 0.7);
    }
  }
}

function restKick(t, bus) {
  const o = ctx.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
  const g = ctx.createGain(); env(g, t, 0.004, 0.22, 0.3);
  o.connect(g).connect(bus); o.start(t); o.stop(t + 0.4);
}

function restBrush(t, vel, bus) {
  const src = noise();
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 5200; f.Q.value = 0.6;
  const g = ctx.createGain(); env(g, t, 0.01, vel, 0.12);
  src.connect(f).connect(g).connect(bus);
  src.start(t, Math.random()); src.stop(t + 0.2);
}

function restSchedule() {
  const r = rest;
  const spb = 60 / 68 / 2; // 八分音符，68 BPM
  while (r.nextTime < ctx.currentTime + 0.2) {
    const s = r.step % 8;          // 一小節 8 個八分音符
    // lo-fi 搖擺：反拍晚一點點
    const t = r.nextTime + (s % 2 ? spb * 0.12 : 0);
    if (s === 0) {
      // 每小節換和弦（偶爾停留兩小節）
      if (r.step > 0 && Math.random() < 0.8) {
        const opts = REST_CHORDS[r.chord].next;
        r.chord = opts[Math.floor(Math.random() * opts.length)];
      }
      const c = REST_CHORDS[r.chord];
      restPad(t, c, spb * 8, r.bus);
      // 電鋼琴輕輕刷和弦，從低到高錯開一點
      c.tones.forEach((n, i) => restVoice(t + i * 0.035, n, 0.05, spb * 6, r.bus));
      restVoice(t, c.root, 0.09, spb * 7, r.bus); // 低音
    }
    const c = REST_CHORDS[r.chord];
    if (s === 5 && Math.random() < 0.5) c.tones.slice(1).forEach((n, i) => restVoice(t + i * 0.03, n, 0.03, spb * 2.5, r.bus));
    if (s === 4) restVoice(t, c.root + 7, 0.05, spb * 3, r.bus);
    // 旋律：五聲音階上隨機漫步，一半的時間休息，聽起來不會太滿
    if (Math.random() < (s % 2 ? 0.22 : 0.42)) {
      r.melodyIdx = Math.max(0, Math.min(REST_SCALE.length - 1, r.melodyIdx + [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)]));
      restBell(t, REST_SCALE[r.melodyIdx], 0.04 + Math.random() * 0.025, r.bus);
    }
    // 很輕的鼓：1、3 拍大鼓，反拍刷子
    if (s === 0 || (s === 5 && Math.random() < 0.6)) restKick(t, r.bus);
    if (s % 2 === 1) restBrush(t, 0.012 + Math.random() * 0.01, r.bus);
    // 黑膠的劈啪聲
    if (Math.random() < 0.3) restBrush(t + Math.random() * spb, 0.006, r.bus);
    r.nextTime += spb;
    r.step++;
  }
}

export const restMusic = {
  start() {
    const c = getAudioContext();
    if (c.state === 'suspended') c.resume();
    if (rest) return;
    const t = c.currentTime;
    // 整體再過一道低通，聲音比較暖、比較遠
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; lp.Q.value = 0.4;
    const bus = c.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.linearRampToValueAtTime(1, t + 3);
    bus.connect(lp).connect(master);
    // 雨聲：粉紅一點的雜訊，慢慢起伏
    const rain = noise();
    const rf = c.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 1400;
    const rg = c.createGain(); rg.gain.value = 0.018;
    const lfo = c.createOscillator(), lg = c.createGain();
    lfo.frequency.value = 0.07; lg.gain.value = 0.008;
    lfo.connect(lg).connect(rg.gain);
    rain.connect(rf).connect(rg).connect(bus);
    rain.start(t); lfo.start(t);
    const first = Object.keys(REST_CHORDS);
    rest = { bus, lp, rain, lfo, nextTime: t + 0.2, step: 0, chord: first[Math.floor(Math.random() * 2) ? 0 : 1], melodyIdx: 4 };
    rest.timer = setInterval(restSchedule, 40);
  },
  stop() {
    if (!rest) return;
    const r = rest;
    rest = null;
    clearInterval(r.timer);
    const t = ctx.currentTime;
    r.bus.gain.cancelScheduledValues(t);
    r.bus.gain.setValueAtTime(r.bus.gain.value, t);
    r.bus.gain.linearRampToValueAtTime(0.0001, t + 1.5);
    r.rain.stop(t + 1.6); r.lfo.stop(t + 1.6);
    setTimeout(() => r.lp.disconnect(), 2000);
  },
  get playing() { return !!rest; },
};

// 休息結束的提示：兩聲柔和的鐘
sfx.chime = function chime() {
  if (!ctx) return;
  const t = ctx.currentTime;
  [[72, 0], [79, 0.35], [84, 0.7]].forEach(([n, d]) => {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = NOTE(n);
    const g = ctx.createGain(); env(g, t + d, 0.01, 0.14, 2.2);
    o.connect(g).connect(sfxBus); send(g, 1); o.start(t + d); o.stop(t + d + 2.4);
  });
};
