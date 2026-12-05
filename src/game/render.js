// Canvas 潛行畫面：全程式繪圖，無圖片素材。
// 座標系：虛擬高度 720 單位，地板在 y = FLOOR。x 為世界座標，鏡頭跟著小偷走。

import { MAPS } from './maps.js';
import { pickLine, pickGuard } from './chatter.js';

const V_H = 720;
const FLOOR = 540;
const CEIL = 64;
const START_X = 220;
const VAULT_X = 4700;          // 金庫牆左緣
const END_X = VAULT_X - 150;   // 進度 100% 時小偷站的位置
const DOOR_X = VAULT_X - 40;   // 警衛最遠只走到金庫門口
const WALL_PARALLAX = 0.82;
const SKY_PARALLAX = 0.12;
const FG_PARALLAX = 1.45;

const C = {
  void: '#05070d',
  wall: '#0d121d',
  wallLit: '#151c2b',
  trim: '#1d2638',
  floorTop: '#121826',
  floorBot: '#06080e',
  moon: '200,222,255',
  warm: '255,206,140',
  gold: '255,190,90',
  red: '255,38,58',
  rimCold: 'rgba(150,200,255,0.85)',
  rimWarm: 'rgba(255,190,120,0.95)',
  body: '#06080c',
};

// 文物的光暈顏色（展示台與戰利品預覽共用）
const ART_HUE = {
  vase: '120,200,255', gem: '120,255,210', crown: C.gold, mask: '255,150,110', egg: '255,120,200', gold: C.gold, jade: '120,230,160', chip: '90,240,255',
  scroll: '235,215,170', watch: C.gold, cabbage: '140,240,160', meat: '255,170,110', trophy: C.gold,
};

// 可重現的亂數，讓場景每次長得一樣
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const lerp = (a, b, t) => a + (b - a) * t;
// 67 手勢被抓包的過場時間軸（秒）：警衛衝過來 → 押在地上打 → 黑場 → 綁上十字架抽鞭子
export const BUST = { pin: 0.8, black: 3.4, cross: 4.2, end: 8.6, punch: 0.3, whip: 0.95 };
const BUST_POPS = ['砰！', 'POW!', '咚！', '揍！', 'BAM!'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = t => t * t * (3 - 2 * t);

// ── 關卡配置 ──
const WINDOWS = [];
for (let x = 120; x < VAULT_X * WALL_PARALLAX + 900; x += 560) WINDOWS.push({ x, w: 180, top: 120, bottom: 420 });

const EXHIBITS = [
  { x: 760, kind: 'vase' },
  { x: 1580, kind: 'gem' },
  { x: 2440, kind: 'crown' },
  { x: 3260, kind: 'mask' },
  { x: 4020, kind: 'egg' },
];
const STATUES = [420, 1180, 1980, 2850, 3640];
const LASERS = [1340, 3010];
// 可以躲的掩體：展示台與雕像底座。hw = 半寬
const COVERS = [
  ...EXHIBITS.map(e => ({ x: e.x, hw: 54 })),
  ...STATUES.map(x => ({ x, hw: 42 })),
].sort((a, b) => a.x - b.x);
const coverSpot = c => c.x - c.hw - 14; // 小偷蹲在掩體左側（背對警衛那一側）

// 找最近的掩體；往回躲比往前衝更自然，所以往前的距離加權
function pickCover(x) {
  let best = null, bestCost = Infinity;
  for (const c of COVERS) {
    const d = coverSpot(c) - x;
    if (d < -480 || d > 260) continue;
    const cost = d > 0 ? d * 1.6 : -d;
    if (cost < bestCost) { bestCost = cost; best = c; }
  }
  return best;
}
const BEACONS = [500, 1400, 2300, 3200, 4100];
const FG_PILLARS = [];
for (let x = 900; x < VAULT_X * FG_PARALLAX + 1600; x += 1350) FG_PILLARS.push(x);

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let theme = MAPS[0].theme; // 目前地圖（src/game/maps.js），setMap() 切換
  let W = 0, H = 0, dpr = 1, scale = 1, viewW = 0, offY = 0, quality = 1;
  let sky = null, grain = [], vignette = null;

  const st = {
    t: 0,
    thiefX: START_X,
    camX: 0,
    walkPhase: 0,
    crouch: 0.35,
    hide: 0,
    alarm: 0,
    alarmT: 0,
    shake: 0,
    flash: 0,
    flashColor: '255,255,255',
    guardX: START_X + 560,
    guardDir: 1,
    guardWait: 0,
    guardWalk: 0,
    guardFacing: 1,
    thiefWalk: 0,
    thiefFacing: 1,
    cover: null,     // 目前要躲的掩體
    inCover: 0,      // 0..1，已經躲進掩體的程度
    breath: 0,
    guardPhase: 0,
    guardAim: 0,
    guardAlpha: 1,
    extras: [],      // 分心時多出來的警衛
    look: {},        // 小偷外觀（商店）
    vaultOpen: 0,
    lightning: 0,
    nextLightning: 6,
    letterbox: 1,
    fade: 1,
    lastProgress: 0,
    knockback: 0,
    talk: null,      // 警衛的對話泡泡 { target: 'primary' | 增援警衛, text, kind, t, life }
    nextTalk: 6,     // 幾秒後隨機自言自語
    wasAlert: false,
    wasAlarm: false,
    recentLines: [],
    guardInfo: pickGuard(), // 主警衛的名字與個性（每場隨機）
    flow: 0,         // 心流光暈 0..1
    flowSpark: 0,
    bust: null,      // 67 被抓包的過場 { t, x, gx, hits, onHit, pops }
  };
  let onLightning = null;

  const dust = Array.from({ length: 90 }, (_, i) => {
    const r = rng(i * 97 + 3);
    return { x: r() * 5200, y: CEIL + r() * (FLOOR - CEIL), s: 0.6 + r() * 1.8, v: 0.2 + r() * 0.8, p: r() * 6.28 };
  });
  const rain = Array.from({ length: 160 }, (_, i) => {
    const r = rng(i * 131 + 7);
    return { x: r(), y: r(), l: 18 + r() * 30, v: 0.9 + r() * 0.6 };
  });
  // 粒子天氣（theme.weather 窗外、theme.ambient 室內）：vy 每秒走過的高度比例（負的往上飄）、vx 橫向漂移、
  // sway 左右擺幅、n 窗外用幾顆、room 室內用幾顆、glow 用疊加發光
  const PARTICLES = {
    sakura: { vy: 0.05, vx: 18, sway: 10, n: 70, room: 46 },
    leaves: { vy: 0.07, vx: 14, sway: 14, n: 60, room: 36 },
    embers: { vy: -0.09, vx: 6, sway: 6, n: 90, room: 60, glow: true },
    bubbles: { vy: -0.07, vx: 0, sway: 5, n: 70, room: 40 },
    fireflies: { vy: 0.004, vx: 0, sway: 22, n: 40, room: 34, glow: true },
    lanterns: { vy: -0.018, vx: 4, sway: 4, n: 22, room: 0, glow: true },
  };
  const LEAF_COLORS = ['232,142,62', '204,96,44', '238,190,84'];
  // 室內飄浮物：跟灰塵一樣用世界座標（0～5200 循環），鏡頭移動時有一點視差
  const motes = Array.from({ length: 70 }, (_, i) => {
    const r = rng(i * 53 + 11);
    return { x: r() * 5200, y: r(), s: r(), v: 0.5 + r() * 0.8, p: r() * 6.28 };
  });
  const sparks = [];

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2) * quality; // quality < 1：電腦跑不動時降解析度
    const rect = canvas.getBoundingClientRect();
    W = Math.max(1, Math.round(rect.width * dpr));
    H = Math.max(1, Math.round(rect.height * dpr));
    canvas.width = W;
    canvas.height = H;
    // 直式螢幕：寬至少看得到 420 單位，上下多出來的空間用天花板與地板補
    scale = Math.min(H / V_H, W / 420);
    viewW = W / scale;
    offY = (H / scale - V_H) / 2;
    buildSky();
    buildGrain();
    vignette = null;
  }

  // ── 預先繪製：窗外夜景 ──
  function buildSky() {
    const k = 0.5; // 夜景解析度減半，本來就只從窗戶看得到
    const T = theme;
    const wUnits = viewW + SKY_PARALLAX * 6000 + 200;
    const cw = Math.ceil(wUnits * scale * k), ch = Math.ceil(V_H * scale * k);
    sky = document.createElement('canvas');
    sky.width = cw; sky.height = ch;
    const g = sky.getContext('2d');
    g.scale(scale * k, scale * k);
    const grad = g.createLinearGradient(0, 0, 0, V_H);
    grad.addColorStop(0, T.sky[0]);
    grad.addColorStop(0.55, T.sky[1]);
    grad.addColorStop(1, T.sky[2]);
    g.fillStyle = grad;
    g.fillRect(0, 0, wUnits, V_H);
    // 星星
    if (T.stars) {
      const r = rng(7);
      for (let i = 0; i < T.stars; i++) {
        g.fillStyle = `rgba(230,240,255,${0.25 + r() * 0.6})`;
        const z = r() < 0.1 ? 2.2 : 1.2;
        g.fillRect(r() * wUnits, r() * 470, z, z);
      }
    }
    // 極光：幾條上下起伏的綠色光帶
    if (T.aurora) {
      for (let i = 0; i < 3; i++) {
        const yb = 140 + i * 45;
        const ag = g.createLinearGradient(0, yb - 90, 0, yb + 90);
        const col = i === 1 ? '120,200,255' : '80,255,170';
        ag.addColorStop(0, `rgba(${col},0)`);
        ag.addColorStop(0.5, `rgba(${col},0.17)`);
        ag.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = ag;
        g.beginPath();
        g.moveTo(0, yb);
        for (let x = 0; x <= wUnits; x += 40) g.lineTo(x, yb + Math.sin(x / 260 + i * 1.7) * 45 - 70);
        for (let x = wUnits; x >= 0; x -= 40) g.lineTo(x, yb + Math.sin(x / 260 + i * 1.7) * 45 + 60);
        g.closePath(); g.fill();
      }
    }
    // 天上的主角
    if (T.orb === 'moon') {
      const mx = 260, my = 170;
      const mg = g.createRadialGradient(mx, my, 10, mx, my, 220);
      mg.addColorStop(0, `rgba(${T.light},0.35)`);
      mg.addColorStop(1, `rgba(${T.light},0)`);
      g.fillStyle = mg;
      g.fillRect(0, 0, 700, 500);
      g.fillStyle = '#dfe9ff';
      g.beginPath(); g.arc(mx, my, 34, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(160,180,215,0.35)';
      g.beginPath(); g.arc(mx - 9, my - 6, 8, 0, 7); g.arc(mx + 12, my + 10, 5, 0, 7); g.fill();
    } else if (T.orb === 'sun') {
      const mx = 340, my = 430;
      const sg = g.createRadialGradient(mx, my, 20, mx, my, 380);
      sg.addColorStop(0, 'rgba(255,170,90,0.55)');
      sg.addColorStop(1, 'rgba(255,120,70,0)');
      g.fillStyle = sg;
      g.fillRect(0, 0, 900, V_H);
      g.fillStyle = '#ffc27a';
      g.beginPath(); g.arc(mx, my, 62, 0, 7); g.fill();
    } else if (T.orb === 'earth') {
      // 地球放大、放在天空中段，整段關卡從舷窗都看得到
      const ex = wUnits * 0.45, ey = 640, er = 470;
      const atm = g.createRadialGradient(ex, ey, er * 0.95, ex, ey, er * 1.15);
      atm.addColorStop(0, 'rgba(110,180,255,0.45)');
      atm.addColorStop(1, 'rgba(110,180,255,0)');
      g.fillStyle = atm;
      g.beginPath(); g.arc(ex, ey, er * 1.15, 0, 7); g.fill();
      g.save();
      g.beginPath(); g.arc(ex, ey, er, 0, 7); g.clip();
      const oc = g.createRadialGradient(ex - er * 0.4, ey - er * 0.5, 10, ex, ey, er);
      oc.addColorStop(0, '#3f8fe0'); oc.addColorStop(0.6, '#174a8f'); oc.addColorStop(1, '#061630');
      g.fillStyle = oc;
      g.fillRect(ex - er, ey - er, er * 2, er * 2);
      const r = rng(42);
      g.fillStyle = 'rgba(70,140,80,0.55)';
      for (let i = 0; i < 14; i++) { g.beginPath(); g.ellipse(ex - er + r() * er * 2, ey - er + r() * er * 1.2, 20 + r() * 60, 10 + r() * 30, r() * 3, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(255,255,255,0.22)';
      for (let i = 0; i < 10; i++) { g.beginPath(); g.ellipse(ex - er + r() * er * 2, ey - er + r() * er * 1.2, 30 + r() * 70, 4 + r() * 8, r() * 0.6 - 0.3, 0, 7); g.fill(); }
      const shade = g.createLinearGradient(ex - er, 0, ex + er, 0);
      shade.addColorStop(0, 'rgba(0,0,8,0)'); shade.addColorStop(0.55, 'rgba(0,0,8,0.1)'); shade.addColorStop(1, 'rgba(0,0,8,0.75)');
      g.fillStyle = shade;
      g.fillRect(ex - er, ey - er, er * 2, er * 2);
      g.restore();
    }
    // 遠景
    if (T.skyline === 'city') {
      const [l1, l2] = T.cityLights;
      for (const layer of [{ seed: 11, base: 470, col: '#0a1120', hmin: 60, hmax: 220, lit: 0.05 }, { seed: 29, base: 520, col: '#070c17', hmin: 40, hmax: 300, lit: 0.09 }]) {
        const r = rng(layer.seed);
        let x = -20;
        while (x < wUnits) {
          const bw = 40 + r() * 90, bh = layer.hmin + r() * (layer.hmax - layer.hmin);
          g.fillStyle = layer.col;
          g.fillRect(x, layer.base - bh, bw, bh + 300);
          if (r() < 0.25) g.fillRect(x + bw * 0.45, layer.base - bh - 30, 2, 30); // 天線
          for (let wy = layer.base - bh + 10; wy < layer.base; wy += 12) {
            for (let wx = x + 6; wx < x + bw - 6; wx += 10) {
              if (r() < layer.lit) {
                g.fillStyle = r() < 0.7 ? `rgba(${l1},0.55)` : `rgba(${l2},0.5)`;
                g.fillRect(wx, wy, 4, 5);
              }
            }
          }
          x += bw + r() * 8;
        }
      }
    } else if (T.skyline === 'mountains') {
      for (const layer of [{ seed: 5, base: 470, col: '#0c1424', h: [90, 230] }, { seed: 9, base: 540, col: '#070b15', h: [70, 280] }]) {
        const r = rng(layer.seed);
        const peaks = [];
        g.fillStyle = layer.col;
        g.beginPath();
        g.moveTo(-20, V_H);
        let x = -20;
        g.lineTo(x, layer.base);
        while (x < wUnits + 200) {
          const w = 140 + r() * 240, h = layer.h[0] + r() * (layer.h[1] - layer.h[0]);
          peaks.push({ x: x + w / 2, y: layer.base - h, w, h });
          g.lineTo(x + w / 2, layer.base - h);
          g.lineTo(x + w, layer.base - r() * 30);
          x += w;
        }
        g.lineTo(x, V_H);
        g.closePath(); g.fill();
        if (T.weather === 'snow') {
          // 山頂積雪
          g.fillStyle = 'rgba(220,235,255,0.32)';
          for (const pk of peaks) {
            g.beginPath();
            g.moveTo(pk.x, pk.y);
            g.lineTo(pk.x - pk.w * 0.13, pk.y + pk.h * 0.26);
            g.lineTo(pk.x, pk.y + pk.h * 0.2);
            g.lineTo(pk.x + pk.w * 0.13, pk.y + pk.h * 0.26);
            g.closePath(); g.fill();
          }
        }
      }
    } else if (T.skyline === 'sea') {
      // 海底：從水面斜射下來的光束、幾群小魚、遠處的珊瑚礁和海草
      g.save();
      g.globalCompositeOperation = 'lighter';
      const rr = rng(23);
      for (let i = 0; i < 14; i++) {
        const x0 = rr() * wUnits, w0 = 30 + rr() * 60;
        const lg = g.createLinearGradient(0, 0, 0, 460);
        lg.addColorStop(0, `rgba(${T.light},0.16)`);
        lg.addColorStop(1, `rgba(${T.light},0)`);
        g.fillStyle = lg;
        g.beginPath(); g.moveTo(x0, 0); g.lineTo(x0 + w0, 0); g.lineTo(x0 + w0 * 2.5 + 120, 460); g.lineTo(x0 + 120, 460); g.closePath(); g.fill();
      }
      g.restore();
      const rf = rng(31);
      g.fillStyle = 'rgba(6,34,52,0.6)';
      for (let i = 0; i < 60; i++) {
        const fx = rf() * wUnits, fy = 170 + rf() * 190, fz = 5 + rf() * 7, dir = rf() < 0.5 ? -1 : 1;
        g.beginPath(); g.ellipse(fx, fy, fz, fz * 0.42, 0, 0, 7); g.fill();
        g.beginPath(); g.moveTo(fx - dir * fz * 0.8, fy); g.lineTo(fx - dir * fz * 1.6, fy - fz * 0.45); g.lineTo(fx - dir * fz * 1.6, fy + fz * 0.45); g.closePath(); g.fill();
      }
      // 窗戶只看得到 y 120～420，珊瑚礁和海草要長到這個高度
      for (const layer of [{ seed: 13, base: 400, col: '#0a3446' }, { seed: 17, base: 450, col: '#052030' }]) {
        const r = rng(layer.seed);
        g.fillStyle = layer.col;
        g.beginPath(); g.moveTo(-20, V_H); g.lineTo(-20, layer.base);
        for (let x = -20; x < wUnits + 60; x += 30) g.lineTo(x, layer.base - r() * 40 - (r() < 0.18 ? 50 + r() * 40 : 0));
        g.lineTo(wUnits + 60, V_H); g.closePath(); g.fill();
        g.strokeStyle = layer.col; g.lineWidth = 5;
        for (let i = 0; i < wUnits / 90; i++) {
          const kx = r() * wUnits, hh = 70 + r() * 130;
          g.beginPath(); g.moveTo(kx, layer.base);
          for (let k = 1; k <= 6; k++) g.lineTo(kx + Math.sin(k * 1.3 + kx) * 8, layer.base - (hh * k) / 6);
          g.stroke();
        }
      }
    } else if (T.skyline === 'forest') {
      // 森林：兩層樹影，圓樹冠和尖尖的杉樹混在一起
      for (const layer of [{ seed: 41, base: 480, col: '#0d1712', h: [90, 200] }, { seed: 43, base: 540, col: '#070e0b', h: [120, 260] }]) {
        const r = rng(layer.seed);
        g.fillStyle = layer.col;
        g.fillRect(-20, layer.base, wUnits + 40, V_H - layer.base);
        let x = -20;
        while (x < wUnits + 40) {
          const h = layer.h[0] + r() * (layer.h[1] - layer.h[0]), w = 40 + r() * 50;
          if (r() < 0.5) {
            g.beginPath(); g.moveTo(x, layer.base); g.lineTo(x + w / 2, layer.base - h); g.lineTo(x + w, layer.base); g.closePath(); g.fill();
          } else {
            g.fillRect(x + w / 2 - 3, layer.base - h * 0.5, 6, h * 0.5);
            g.beginPath(); g.ellipse(x + w / 2, layer.base - h * 0.62, w * 0.62, h * 0.38, 0, 0, 7); g.fill();
          }
          x += w * (0.55 + r() * 0.4);
        }
      }
    } else if (T.skyline === 'volcano') {
      // 火山：冒著紅光和濃煙的火口，山坡上有熔岩流，前面一層矮山
      // 每隔約 620 一座，高度輪流變，每扇窗看出去都有火山
      for (let k = 0, vx = 260; vx < wUnits + 300; k++, vx += 620) {
        const vh = [290, 220, 260][k % 3], vw = [480, 380, 430][k % 3];
        const vb = 500;
        const rs = rng(Math.round(vx) + 61);
        g.fillStyle = 'rgba(34,20,24,0.6)';
        for (let i = 0; i < 9; i++) { g.beginPath(); g.ellipse(vx + (rs() - 0.3) * 120 + i * 18, vb - vh - 40 - i * 32, 50 + i * 12, 24 + i * 6, 0, 0, 7); g.fill(); }
        const cg = g.createRadialGradient(vx, vb - vh, 10, vx, vb - vh, 260);
        cg.addColorStop(0, 'rgba(255,120,40,0.55)');
        cg.addColorStop(1, 'rgba(255,60,20,0)');
        g.fillStyle = cg;
        g.fillRect(vx - 300, vb - vh - 300, 600, 600);
        g.fillStyle = '#170a09';
        g.beginPath(); g.moveTo(vx - vw, vb + 40); g.lineTo(vx - 40, vb - vh); g.lineTo(vx + 40, vb - vh); g.lineTo(vx + vw, vb + 40); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(255,120,50,0.9)'; g.lineWidth = 3.5;
        for (let i = 0; i < 5; i++) {
          let lx = vx - 30 + rs() * 60, ly = vb - vh + 2;
          g.beginPath(); g.moveTo(lx, ly);
          while (ly < vb) { lx += (rs() - 0.5) * 30 + (i - 2) * 7; ly += 20 + rs() * 20; g.lineTo(lx, ly); }
          g.stroke();
        }
        g.fillStyle = 'rgba(255,170,80,0.9)';
        g.fillRect(vx - 38, vb - vh - 2, 76, 4);
      }
      const r = rng(71);
      g.fillStyle = '#0a0505';
      g.beginPath(); g.moveTo(-20, V_H); g.lineTo(-20, 530);
      for (let x = -20; x < wUnits + 100; x += 80) g.lineTo(x, 520 - r() * 50);
      g.lineTo(wUnits + 100, V_H); g.closePath(); g.fill();
    }
    // 地平線霧
    if (T.fog) {
      const fog = g.createLinearGradient(0, 380, 0, 560);
      fog.addColorStop(0, `rgba(${T.fog},0)`);
      fog.addColorStop(1, `rgba(${T.fog},0.35)`);
      g.fillStyle = fog;
      g.fillRect(0, 380, wUnits, 200);
    }
  }

  function buildGrain() {
    grain = [];
    for (let i = 0; i < 4; i++) {
      const c = document.createElement('canvas');
      c.width = c.height = 160;
      const g = c.getContext('2d');
      const img = g.createImageData(160, 160);
      for (let p = 0; p < img.data.length; p += 4) {
        const v = Math.random() * 255;
        img.data[p] = img.data[p + 1] = img.data[p + 2] = v;
        img.data[p + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      grain.push(c);
    }
  }

  // 世界座標 → 螢幕（單位）
  const sx = (x, par = 1) => x - st.camX * par;

  // ── 角色骨架 ──
  // 腳用兩段式 IK：先決定腳掌落點（支撐期貼地往後滑、擺盪期抬起往前），再反推膝蓋。
  function drawFigure(x, y, o) {
    const { facing = 1, phase = 0, crouch = 0, kind = 'thief', rim = C.rimCold, rimDir = -1, alpha = 1, aimArm = null, breath = 0 } = o;
    const look = o.look || {}; // 小偷外觀（商店）：hat、scarf、tail、cape、phones、halo、horns、accent（見 src/services/shop.js）
    const guard = kind === 'guard';
    const S = guard ? 1.1 : 0.94;
    const thigh = 36 * S, shin = 37 * S, torso = (guard ? 50 : 44) * S, upper = 25 * S, lower = 24 * S;
    const walkAmp = o.walkAmp ?? 1;
    const stride = (guard ? 24 : 30) * S * walkAmp;
    const liftH = (guard ? 9 : 16) * S * walkAmp;

    const bob = guard ? Math.abs(Math.cos(phase)) * 1.5 * walkAmp : Math.abs(Math.cos(phase)) * 3.5 * walkAmp;
    const hipH = (thigh + shin) * (0.97 - crouch * 0.3) - bob + Math.sin(breath) * 1.2 * (1 - walkAmp);
    const hip = { x: 0, y: -hipH };

    const legs = [0, Math.PI].map(off => {
      const p = ((phase + off) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      let fx, fy;
      if (p < Math.PI) {             // 支撐期
        fx = stride * (0.5 - p / Math.PI) * 2 * 0.5 + 4;
        fy = 0;
      } else {                       // 擺盪期
        const k = (p - Math.PI) / Math.PI;
        fx = stride * (k - 0.5) + 4;
        fy = -Math.sin(k * Math.PI) * liftH;
      }
      if (!guard) fx += crouch * 6;
      const dx = fx - hip.x, dy = fy - hip.y;
      const d = Math.min(Math.hypot(dx, dy), thigh + shin - 0.01);
      const a = Math.atan2(dy, dx);
      const bend = Math.acos(Math.max(-1, Math.min(1, (thigh * thigh + d * d - shin * shin) / (2 * thigh * d))));
      const knee = { x: hip.x + Math.cos(a - bend) * thigh, y: hip.y + Math.sin(a - bend) * thigh };
      const foot = { x: hip.x + Math.cos(a) * d, y: hip.y + Math.sin(a) * d };
      const toe = { x: foot.x + 9 * S, y: foot.y + (fy < 0 ? 2 : 0) };
      return { knee, foot, toe };
    });

    const lean = o.lean ?? (guard ? 0.05 : 0.32 + crouch * 0.45);
    const sh = { x: hip.x + Math.sin(lean) * torso, y: hip.y - Math.cos(lean) * torso };
    const headLean = guard ? 0.05 : lean * 0.55;
    const head = { x: sh.x + Math.sin(headLean) * 14 * S + (guard ? 0 : 3), y: sh.y - Math.cos(headLean) * 14 * S };

    const arms = [0, Math.PI].map((off, i) => {
      const p = phase + off;
      let a1, a2;
      if (guard) {
        a1 = Math.sin(p + Math.PI) * 0.45 * walkAmp + 0.05;
        a2 = a1 + 0.35;
        if (aimArm !== null && i === 0) { a1 = aimArm; a2 = aimArm + 0.08; }
      } else {
        // 躡手躡腳：手肘往前、前臂抬起
        a1 = 0.55 + Math.sin(p + Math.PI) * 0.28 * walkAmp + crouch * 0.25 + (i ? -0.15 : 0);
        a2 = a1 + 1.25 + Math.sin(p) * 0.15 * walkAmp;
      }
      if (o.arms) [a1, a2] = o.arms[i]; // 指定姿勢（67 被抓包的過場：綁在十字架上）
      const elbow = { x: sh.x + Math.sin(a1) * upper, y: sh.y + Math.cos(a1) * upper };
      const hand = { x: elbow.x + Math.sin(a2) * lower, y: elbow.y + Math.cos(a2) * lower };
      return { elbow, hand };
    });

    const paint = (col, dx, dy) => {
      ctx.save();
      ctx.translate(x + dx, y + dy);
      ctx.scale(facing, 1);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const limb = (a, b, c, w1, w2) => {
        ctx.lineWidth = w1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.lineWidth = w2;
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.stroke();
      };
      const leg = (l, w) => {
        limb(hip, l.knee, l.foot, w, w * 0.8);
        ctx.lineWidth = w * 0.65;
        ctx.beginPath(); ctx.moveTo(l.foot.x - 2, l.foot.y); ctx.lineTo(l.toe.x, l.toe.y); ctx.stroke();
      };
      // 後側手腳
      ctx.strokeStyle = ctx.fillStyle = col.back;
      if (!guard && look.tail) {
        // 貓尾巴（tail: true）／惡魔尾巴（tail: 'devil'，細一點、末端一個箭頭）：從腰後翹起來，跟著時間擺動
        const w = Math.sin((o.t || 0) * 3) * 6 * S;
        const devil = look.tail === 'devil';
        ctx.lineWidth = (devil ? 2.4 : 4) * S;
        ctx.beginPath();
        ctx.moveTo(hip.x - 6 * S, hip.y - 4 * S);
        ctx.bezierCurveTo(hip.x - 26 * S, hip.y + 4 * S, hip.x - 34 * S, hip.y - 26 * S + w, hip.x - 22 * S, hip.y - 36 * S + w);
        ctx.stroke();
        if (devil) {
          const tx = hip.x - 22 * S, ty = hip.y - 36 * S + w;
          ctx.fillStyle = col.accent || col.back;
          ctx.beginPath();
          ctx.moveTo(tx - 1 * S, ty + 1 * S); ctx.lineTo(tx - 6 * S, ty - 5 * S); ctx.lineTo(tx + 1 * S, ty - 10 * S); ctx.lineTo(tx + 5 * S, ty - 3 * S);
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = col.back;
        }
      }
      if (!guard && look.cape) {
        // 斗篷：從肩膀垂到膝蓋，下擺跟著時間飄（accent 色）
        const w = Math.sin((o.t || 0) * 4 + phase) * 4 * S;
        ctx.fillStyle = col.accent || col.back;
        ctx.beginPath();
        ctx.moveTo(sh.x + 4 * S, sh.y - 2 * S);
        ctx.quadraticCurveTo(sh.x - 20 * S, sh.y + 8 * S, hip.x - 27 * S + w, hip.y + 30 * S);
        ctx.lineTo(hip.x - 6 * S + w * 0.5, hip.y + 27 * S);
        ctx.quadraticCurveTo(hip.x - 2 * S, hip.y, sh.x - 2 * S, sh.y + 2 * S);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = col.back;
      }
      leg(legs[1], 12 * S);
      limb(sh, arms[1].elbow, arms[1].hand, 8 * S, 7 * S);
      ctx.strokeStyle = ctx.fillStyle = col.main;
      // 身體：上寬下窄的梯形（帽T／制服）
      const nx = Math.cos(lean), ny = Math.sin(lean);
      const wH = (guard ? 12 : 9) * S, wS = (guard ? 15 : 12) * S;
      ctx.beginPath();
      ctx.moveTo(hip.x - nx * wH, hip.y - ny * wH);
      ctx.lineTo(hip.x + nx * wH, hip.y + ny * wH);
      ctx.lineTo(sh.x + nx * wS, sh.y + ny * wS);
      ctx.quadraticCurveTo(sh.x, sh.y - 6 * S, sh.x - nx * wS, sh.y - ny * wS);
      ctx.closePath();
      ctx.fill();
      if (!guard) {
        // 背包
        ctx.save();
        ctx.translate((hip.x + sh.x) / 2 - nx * 12 * S, (hip.y + sh.y) / 2 - ny * 12 * S);
        ctx.rotate(lean);
        roundRect(-9 * S, -17 * S, 13 * S, 30 * S, 5 * S);
        ctx.fill();
        ctx.restore();
      } else {
        // 腰間警棍
        ctx.lineWidth = 4 * S;
        ctx.beginPath(); ctx.moveTo(hip.x - 10 * S, hip.y - 2); ctx.lineTo(hip.x - 15 * S, hip.y + 24 * S); ctx.stroke();
      }
      // 脖子與頭
      ctx.lineWidth = 8 * S;
      ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.lineTo(head.x, head.y); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(head.x, head.y, 10.5 * S, 11.5 * S, 0, 0, Math.PI * 2); ctx.fill();
      if (guard) {
        // 警帽
        ctx.beginPath();
        ctx.moveTo(head.x - 11 * S, head.y - 4 * S);
        ctx.lineTo(head.x + 19 * S, head.y - 3 * S);
        ctx.lineTo(head.x + 11 * S, head.y - 8 * S);
        ctx.lineTo(head.x + 10 * S, head.y - 17 * S);
        ctx.lineTo(head.x - 11 * S, head.y - 15 * S);
        ctx.closePath(); ctx.fill();
      } else if (look.hat === 'tophat') {
        // 高禮帽
        ctx.fillRect(head.x - 15 * S, head.y - 10 * S, 30 * S, 4 * S);
        roundRect(head.x - 9 * S, head.y - 31 * S, 18 * S, 23 * S, 2 * S);
        ctx.fill();
      } else if (look.hat === 'cat') {
        // 貓耳
        for (const ex of [-7, 5]) {
          ctx.beginPath();
          ctx.moveTo(head.x + (ex - 5) * S, head.y - 6 * S);
          ctx.lineTo(head.x + ex * S, head.y - 21 * S);
          ctx.lineTo(head.x + (ex + 6) * S, head.y - 8 * S);
          ctx.closePath(); ctx.fill();
        }
      } else if (look.hat === 'crown') {
        // 皇冠（主體那一層用 accent 色）
        ctx.fillStyle = col.accent || col.main;
        const cy = head.y - 8 * S;
        ctx.beginPath();
        ctx.moveTo(head.x - 10 * S, cy);
        ctx.lineTo(head.x - 11 * S, cy - 11 * S);
        ctx.lineTo(head.x - 5 * S, cy - 5 * S);
        ctx.lineTo(head.x, cy - 13 * S);
        ctx.lineTo(head.x + 5 * S, cy - 5 * S);
        ctx.lineTo(head.x + 11 * S, cy - 11 * S);
        ctx.lineTo(head.x + 10 * S, cy);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = col.main;
      } else if (look.hat === 'helmet') {
        // 機車安全帽：半罩殼用 accent 色，前面一片帽簷，一條下巴帶
        ctx.fillStyle = col.accent || col.main;
        ctx.beginPath();
        ctx.ellipse(head.x, head.y - 2 * S, 13 * S, 12.5 * S, 0, Math.PI * 1.02, Math.PI * 1.98);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = col.light || col.main; ctx.lineWidth = 1.4 * S;
        ctx.beginPath(); ctx.ellipse(head.x, head.y - 2 * S, 9 * S, 9.5 * S, 0, Math.PI * 1.25, Math.PI * 1.75); ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle = col.main;
        ctx.beginPath(); ctx.moveTo(head.x + 6 * S, head.y - 3 * S); ctx.lineTo(head.x + 17 * S, head.y - 1 * S); ctx.lineTo(head.x + 12 * S, head.y - 7 * S); ctx.closePath(); ctx.fill();
        ctx.lineWidth = 1.5 * S;
        ctx.beginPath(); ctx.moveTo(head.x - 7 * S, head.y - 1 * S); ctx.lineTo(head.x + 2 * S, head.y + 10 * S); ctx.stroke();
      } else if (look.hat === 'santa') {
        // 聖誕帽：帽身往後垂、跟著時間晃，白色毛邊和毛球
        const sw = Math.sin((o.t || 0) * 4 + phase) * 2 * S;
        ctx.fillStyle = col.accent || col.main;
        ctx.beginPath();
        ctx.moveTo(head.x + 11 * S, head.y - 6 * S);
        ctx.quadraticCurveTo(head.x + 4 * S, head.y - 27 * S, head.x - 20 * S, head.y - 19 * S + sw);
        ctx.quadraticCurveTo(head.x - 13 * S, head.y - 11 * S, head.x - 11 * S, head.y - 6 * S);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = col.light || col.main;
        roundRect(head.x - 12 * S, head.y - 9 * S, 24 * S, 5 * S, 2.5 * S); ctx.fill();
        ctx.beginPath(); ctx.arc(head.x - 21 * S, head.y - 19 * S + sw, 3.5 * S, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = col.main;
      } else if (look.hat === 'cowboy') {
        // 牛仔帽：兩端上翹的寬帽簷，帽頂中間凹一道，一圈 accent 色帽帶
        ctx.beginPath(); ctx.ellipse(head.x, head.y - 7 * S, 20 * S, 3.2 * S, 0, 0, Math.PI * 2); ctx.fill();
        for (const sx of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(head.x + sx * 19 * S, head.y - 6 * S);
          ctx.quadraticCurveTo(head.x + sx * 25 * S, head.y - 9 * S, head.x + sx * 23 * S, head.y - 14 * S);
          ctx.lineTo(head.x + sx * 15 * S, head.y - 8 * S);
          ctx.closePath(); ctx.fill();
        }
        ctx.beginPath();
        ctx.moveTo(head.x - 9 * S, head.y - 8 * S); ctx.lineTo(head.x - 8 * S, head.y - 21 * S);
        ctx.quadraticCurveTo(head.x, head.y - 16 * S, head.x + 8 * S, head.y - 21 * S); ctx.lineTo(head.x + 9 * S, head.y - 8 * S);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = col.accent || col.main;
        ctx.fillRect(head.x - 9 * S, head.y - 12 * S, 18 * S, 2.6 * S);
        ctx.fillStyle = col.main;
      } else if (look.hat === 'chef') {
        // 廚師帽：白色高帽，上面鼓三團
        ctx.fillStyle = col.light || col.main;
        roundRect(head.x - 9 * S, head.y - 20 * S, 18 * S, 13 * S, 2 * S); ctx.fill();
        for (const [dx, r] of [[-6, 6], [0, 7.5], [6, 6]]) { ctx.beginPath(); ctx.arc(head.x + dx * S, head.y - 22 * S, r * S, 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = col.main;
      } else if (look.hat === 'ninja') {
        // 忍者頭帶：額頭綁一圈 accent 色的帶子，兩條帶尾往後飄
        ctx.fillStyle = ctx.strokeStyle = col.accent || col.main;
        ctx.save(); ctx.translate(head.x, head.y - 5 * S); ctx.rotate(-0.12); ctx.fillRect(-11 * S, -2.5 * S, 22 * S, 5 * S); ctx.restore();
        const w = Math.sin((o.t || 0) * 7 + phase) * 3 * S;
        ctx.lineWidth = 2.5 * S;
        ctx.beginPath(); ctx.moveTo(head.x - 10 * S, head.y - 4 * S); ctx.quadraticCurveTo(head.x - 20 * S, head.y - 2 * S + w, head.x - 28 * S, head.y - 7 * S + w * 1.5); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(head.x - 10 * S, head.y - 3 * S); ctx.quadraticCurveTo(head.x - 19 * S, head.y + 3 * S - w, head.x - 26 * S, head.y + 1 * S - w * 1.2); ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle = col.main;
      } else if (look.hat === 'detective') {
        // 獵鹿帽：圓帽頂，前後各一片帽簷，頂上一個結
        ctx.beginPath(); ctx.ellipse(head.x, head.y - 5 * S, 12 * S, 10 * S, 0, Math.PI, Math.PI * 2); ctx.fill();
        for (const sx of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(head.x + sx * 8 * S, head.y - 6 * S); ctx.lineTo(head.x + sx * 18 * S, head.y - 3 * S); ctx.lineTo(head.x + sx * 10 * S, head.y - 10 * S); ctx.closePath(); ctx.fill();
        }
        ctx.beginPath(); ctx.arc(head.x, head.y - 15.5 * S, 2.2 * S, 0, Math.PI * 2); ctx.fill();
      } else if (look.hat === 'none') {
        // 不戴帽子（天使、小惡魔）
      } else {
        // 毛帽與帽尾
        ctx.beginPath();
        ctx.ellipse(head.x - 1 * S, head.y - 4 * S, 11.5 * S, 10 * S, -0.25, Math.PI * 0.95, Math.PI * 2.05);
        ctx.fill();
        ctx.beginPath(); ctx.arc(head.x - 6 * S, head.y - 14 * S, 3.5 * S, 0, Math.PI * 2); ctx.fill();
      }
      if (!guard && look.phones) {
        // 降噪耳機：貼著頭頂的頭帶，側面一個 accent 色耳罩
        ctx.lineWidth = 2.6 * S;
        ctx.beginPath(); ctx.arc(head.x - 1 * S, head.y - 1 * S, 13 * S, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
        ctx.fillStyle = col.accent || col.main;
        roundRect(head.x - 9 * S, head.y - 5 * S, 8 * S, 11 * S, 3 * S); ctx.fill();
        ctx.fillStyle = col.main;
      }
      if (!guard && look.halo) {
        // 天使光環：浮在頭上、輕輕上下飄
        const hy = head.y - 21 * S + Math.sin((o.t || 0) * 2) * 1.5 * S;
        ctx.strokeStyle = col.accent || col.main; ctx.lineWidth = 2.2 * S;
        ctx.beginPath(); ctx.ellipse(head.x - 1 * S, hy, 9 * S, 2.6 * S, -0.1, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = col.main;
      }
      if (!guard && look.horns) {
        // 惡魔角：頭頂兩隻往前彎的小角（accent 色）
        ctx.fillStyle = col.accent || col.main;
        for (const ex of [-6, 5]) {
          ctx.beginPath();
          ctx.moveTo(head.x + (ex - 3) * S, head.y - 8 * S);
          ctx.quadraticCurveTo(head.x + (ex - 1) * S, head.y - 18 * S, head.x + (ex + 5) * S, head.y - 20 * S);
          ctx.quadraticCurveTo(head.x + (ex + 2) * S, head.y - 14 * S, head.x + (ex + 4) * S, head.y - 9 * S);
          ctx.closePath(); ctx.fill();
        }
        ctx.fillStyle = col.main;
      }
      if (!guard && look.scarf) {
        // 圍巾：繞脖子一圈，尾端往後飄
        ctx.strokeStyle = col.accent || col.main;
        ctx.lineWidth = 7 * S;
        ctx.beginPath(); ctx.moveTo(sh.x - 7 * S, sh.y - 1 * S); ctx.lineTo(sh.x + 8 * S, sh.y - 4 * S); ctx.stroke();
        const w = Math.sin((o.t || 0) * 6 + phase) * 4 * S;
        ctx.lineWidth = 5 * S;
        ctx.beginPath();
        ctx.moveTo(sh.x - 6 * S, sh.y - 1 * S);
        ctx.quadraticCurveTo(sh.x - 20 * S, sh.y + w, sh.x - 34 * S, sh.y - 5 * S + w * 1.6);
        ctx.stroke();
        ctx.strokeStyle = col.main;
      }
      // 前側手腳
      leg(legs[0], 13 * S);
      limb(sh, arms[0].elbow, arms[0].hand, 9 * S, 7.5 * S);
      ctx.beginPath(); ctx.arc(arms[0].hand.x, arms[0].hand.y, 4.5 * S, 0, Math.PI * 2); ctx.fill();
      if (guard) {
        // 手電筒
        ctx.lineWidth = 6 * S;
        const h = arms[0].hand;
        const ang = aimArm !== null ? Math.PI / 2 - aimArm : 0;
        ctx.beginPath(); ctx.moveTo(h.x - 3, h.y); ctx.lineTo(h.x + Math.cos(ang) * 13 * S, h.y + Math.sin(ang) * 13 * S); ctx.stroke();
      }
      ctx.restore();
    };

    ctx.save();
    ctx.globalAlpha = alpha;
    // 邊緣光：先畫一層亮色偏移，再蓋上本體
    paint({ main: rim, back: rim, accent: rim, light: rim }, rimDir * 1.6, -1.4);
    paint({ main: o.bodyColor || C.body, back: o.backColor || '#020305', accent: look.accent, light: '#ece6da' }, 0, 0);
    if (!guard) {
      // 眼罩縫裡的反光
      ctx.fillStyle = 'rgba(235,245,255,0.85)';
      ctx.fillRect(x + facing * (head.x + 5 * S) - 1.6, y + head.y - 2.5, 3.2, 1.6);
    }
    ctx.restore();

    const toWorld = p => ({ x: x + facing * p.x, y: y + p.y });
    return { head: toWorld(head), hand: toWorld(arms[0].hand), sh: toWorld(sh) };
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // 窗戶外形依地圖：拱窗、長窗、圓窗
  function windowPath(x, w, top, bottom) {
    if (theme.window === 'rect') {
      ctx.moveTo(x, bottom); ctx.lineTo(x, top + 20); ctx.lineTo(x + w, top + 20); ctx.lineTo(x + w, bottom);
      ctx.closePath();
      return;
    }
    if (theme.window === 'round') {
      const r = w / 2, cy = (top + bottom) / 2 - 10;
      ctx.moveTo(x + w, cy); ctx.arc(x + r, cy, r, 0, Math.PI * 2);
      ctx.closePath();
      return;
    }
    if (theme.window === 'hex') {
      // 六角窗：大小和位置跟圓窗一樣
      const r = w / 2, cx = x + r, cy = (top + bottom) / 2 - 10;
      ctx.moveTo(cx + r, cy);
      for (let i = 1; i < 6; i++) ctx.lineTo(cx + r * Math.cos((i * Math.PI) / 3), cy + r * Math.sin((i * Math.PI) / 3));
      ctx.closePath();
      return;
    }
    if (theme.window === 'gothic') {
      // 哥德式尖拱：兩條弧線在頂端交成一個尖
      ctx.moveTo(x, bottom);
      ctx.lineTo(x, top + w * 0.55);
      ctx.bezierCurveTo(x, top + w * 0.2, x + w * 0.42, top + 6, x + w / 2, top - 22);
      ctx.bezierCurveTo(x + w * 0.58, top + 6, x + w, top + w * 0.2, x + w, top + w * 0.55);
      ctx.lineTo(x + w, bottom);
      ctx.closePath();
      return;
    }
    const r = w / 2;
    ctx.moveTo(x, bottom);
    ctx.lineTo(x, top + r);
    ctx.arc(x + r, top + r, r, Math.PI, 0);
    ctx.lineTo(x + w, bottom);
    ctx.closePath();
  }

  // 牆面裝飾（theme.decor），畫在兩扇窗之間的壁柱上；px 是壁柱的畫面座標，i 是第幾根（決定顏色、字、亂數）
  function drawDecor(px, i) {
    const cols = theme.decorColors?.length ? theme.decorColors : ['220,60,50'];
    const col = cols[((i % cols.length) + cols.length) % cols.length];
    if (theme.decor === 'lanterns') {
      // 兩顆燈籠從天花板垂下來，輕輕晃、會發光
      for (const [dx, len] of [[-95, 70], [95, 105]]) {
        const sw = Math.sin(st.t * 1.3 + i + dx) * 0.06;
        const ax = px + dx, ay = CEIL + 10;
        const lx = ax + Math.sin(sw) * len, ly = ay + Math.cos(sw) * len;
        ctx.strokeStyle = 'rgba(20,14,10,0.9)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(lx, ly); ctx.stroke();
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const gl = ctx.createRadialGradient(lx, ly + 20, 4, lx, ly + 20, 70);
        gl.addColorStop(0, `rgba(${col},0.3)`);
        gl.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = gl; ctx.fillRect(lx - 70, ly - 50, 140, 140);
        ctx.restore();
        ctx.fillStyle = `rgb(${col})`;
        ctx.beginPath(); ctx.ellipse(lx, ly + 20, 17, 20, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(lx, ly + 20, 8, 20, 0, 0, Math.PI * 2); ctx.moveTo(lx, ly); ctx.lineTo(lx, ly + 40); ctx.stroke();
        ctx.fillStyle = '#d9a441';
        ctx.fillRect(lx - 9, ly - 1, 18, 4); ctx.fillRect(lx - 9, ly + 38, 18, 4);
        ctx.strokeStyle = '#d9a441';
        ctx.beginPath(); ctx.moveTo(lx, ly + 42); ctx.lineTo(lx, ly + 56); ctx.stroke();
      }
    } else if (theme.decor === 'banners') {
      // 掛在壁柱上的長旗：下緣剪成燕尾，中間一個金色紋章，下擺輕輕飄
      const bx = px - 24, by = CEIL + 30, bw = 48, bh = 220;
      const sway = Math.sin(st.t * 0.9 + i) * 3;
      ctx.fillStyle = `rgb(${col})`;
      ctx.beginPath();
      ctx.moveTo(bx, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw + sway, by + bh); ctx.lineTo(bx + bw / 2 + sway, by + bh - 26); ctx.lineTo(bx + sway, by + bh);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(bx + bw - 8, by, 8, bh - 12);
      ctx.fillStyle = '#c9a050'; ctx.fillRect(bx - 6, by - 4, bw + 12, 6);
      const ex = px + sway * 0.4, ey = by + 80;
      ctx.strokeStyle = '#d9b36a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(ex, ey, 13, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ex, ey - 11); ctx.lineTo(ex, ey + 11); ctx.moveTo(ex - 11, ey); ctx.lineTo(ex + 11, ey); ctx.stroke();
    } else if (theme.decor === 'shelves') {
      // 書架：蓋住壁柱，一層一層塞滿書，偶爾一本斜靠著
      const bx = px - 78, bw = 156, top = CEIL + 40, bot = FLOOR - 72;
      ctx.fillStyle = '#1a1009'; ctx.fillRect(bx - 6, top - 10, bw + 12, bot - top + 10);
      const r = rng(i * 7 + 101);
      for (let y = top + 8; y < bot - 20; y += 52) {
        ctx.fillStyle = '#2a1a0e'; ctx.fillRect(bx, y + 44, bw, 6);
        let x = bx + 4;
        while (x < bx + bw - 14) {
          const bwid = 6 + r() * 9, bh = 28 + r() * 14;
          ctx.fillStyle = `rgba(${cols[Math.floor(r() * cols.length)]},${0.55 + r() * 0.3})`;
          if (r() < 0.12) {
            ctx.save(); ctx.translate(x, y + 44); ctx.rotate(-0.18); ctx.fillRect(0, -bh, bwid, bh); ctx.restore();
            x += bwid + 7;
          } else {
            ctx.fillRect(x, y + 44 - bh, bwid, bh);
            x += bwid + 1.5;
          }
        }
      }
    } else if (theme.decor === 'neon') {
      // 霓虹招牌：牆上發光的字，偶爾閃一下
      const words = theme.signs?.length ? theme.signs : ['OPEN'];
      const word = words[((i % words.length) + words.length) % words.length];
      const flick = Math.sin(st.t * 23 + i * 7) > 0.97 || Math.sin(st.t * 0.7 + i) > 0.985 ? 0.35 : 1;
      ctx.save();
      ctx.font = `bold ${word.length > 3 ? 26 : 38}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const nx = px + (i % 2 ? 105 : -105), ny = CEIL + 120 + (((i % 3) + 3) % 3) * 24;
      ctx.shadowColor = `rgba(${col},${0.9 * flick})`; ctx.shadowBlur = 18;
      ctx.strokeStyle = `rgba(${col},${0.95 * flick})`; ctx.lineWidth = 2;
      ctx.strokeText(word, nx, ny);
      ctx.fillStyle = `rgba(255,255,255,${0.55 * flick})`;
      ctx.fillText(word, nx, ny);
      ctx.restore();
    }
  }

  // ── 背景：天空、牆、窗、雨、月光 ──
  function drawBackground(vTop, vBot) {
    const skyOff = st.camX * SKY_PARALLAX * scale * 0.5;
    const visible = WINDOWS.filter(w => sx(w.x, WALL_PARALLAX) > -300 && sx(w.x, WALL_PARALLAX) < viewW + 100);

    // 天空（之後被牆蓋住，只剩窗戶）
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(sky, skyOff, 0, Math.min(sky.width - skyOff, W * 0.5), sky.height, 0, offY * scale, Math.min(sky.width - skyOff, W * 0.5) * 2, sky.height * 2);
    ctx.restore();
    if (st.lightning > 0) {
      ctx.fillStyle = `rgba(200,215,255,${st.lightning * 0.6})`;
      ctx.fillRect(0, vTop, viewW, vBot - vTop);
    }

    // 雨／雪（只在窗內）
    ctx.save();
    ctx.beginPath();
    for (const w of visible) windowPath(sx(w.x, WALL_PARALLAX), w.w, w.top, w.bottom);
    ctx.clip();
    if (theme.weather === 'rain') {
      ctx.strokeStyle = `rgba(${theme.glass},0.22)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const d of rain) {
        const yy = ((d.y + st.t * d.v * 1.4) % 1) * 420 + 80;
        const xx = (d.x * viewW + st.t * 40 * d.v) % viewW;
        ctx.moveTo(xx, yy); ctx.lineTo(xx - 5, yy + d.l);
      }
      ctx.stroke();
    } else if (theme.weather === 'snow') {
      ctx.fillStyle = 'rgba(235,242,255,0.6)';
      for (const d of rain) {
        const yy = ((d.y + st.t * d.v * 0.12) % 1) * 420 + 80;
        const xx = (d.x * viewW + Math.sin(st.t * d.v + d.l) * 14 + st.t * 6) % viewW;
        const z = 1.2 + (d.l % 3) * 0.6;
        ctx.fillRect(xx, yy, z, z);
      }
    } else if (PARTICLES[theme.weather]) {
      // 櫻花、落葉、火星、氣泡、螢火蟲、天燈
      const m = PARTICLES[theme.weather];
      ctx.save();
      if (m.glow) ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < m.n; i++) {
        const d = rain[i];
        const prog = (((d.y + st.t * d.v * m.vy) % 1) + 1) % 1;
        const xx = ((((d.x * viewW + st.t * m.vx * d.v + Math.sin(st.t * d.v + d.l) * m.sway) % viewW) + viewW) % viewW);
        particle(theme.weather, xx, prog * 420 + 80, (d.l - 18) / 30, d.l * 0.7, d.v);
      }
      ctx.restore();
    }
    // 玻璃上的冷光
    for (const w of visible) {
      const x = sx(w.x, WALL_PARALLAX);
      const g = ctx.createLinearGradient(x, w.top, x + w.w, w.bottom);
      g.addColorStop(0, `rgba(${theme.glass},0.10)`);
      g.addColorStop(0.5, `rgba(${theme.glass},0.02)`);
      g.addColorStop(1, `rgba(${theme.glass},0.08)`);
      ctx.fillStyle = g;
      ctx.fillRect(x, w.top, w.w, w.bottom - w.top);
    }
    ctx.restore();

    // 牆（挖掉窗戶）
    ctx.beginPath();
    ctx.rect(-10, vTop - 10, viewW + 20, FLOOR - vTop + 10);
    for (const w of visible) windowPath(sx(w.x, WALL_PARALLAX), w.w, w.top, w.bottom);
    const wg = ctx.createLinearGradient(0, CEIL, 0, FLOOR);
    wg.addColorStop(0, theme.wall[0]);
    wg.addColorStop(0.6, theme.wall[1]);
    wg.addColorStop(1, theme.wall[2]);
    ctx.fillStyle = wg;
    ctx.fill('evenodd');

    // 牆面裝飾：壁柱、護牆板、畫框
    const span = 560;
    const first = Math.floor((st.camX * WALL_PARALLAX - 400) / span);
    for (let i = first; i < first + Math.ceil(viewW / span) + 3; i++) {
      const px = sx(i * span + 120 + 180 + 190, WALL_PARALLAX);
      // 壁柱
      ctx.fillStyle = theme.pilaster;
      ctx.fillRect(px - 26, CEIL, 52, FLOOR - CEIL);
      ctx.fillStyle = 'rgba(140,170,220,0.05)';
      ctx.fillRect(px - 26, CEIL, 3, FLOOR - CEIL);
      ctx.fillStyle = theme.trim;
      ctx.fillRect(px - 34, CEIL + 8, 68, 14);
      ctx.fillRect(px - 34, FLOOR - 30, 68, 30);
      // 畫框（畫在壁柱之間的下半部太擠，改放在窗戶之間的上方）
      if (theme.decor) drawDecor(px, i);
    }
    // 窗框與窗櫺
    for (const w of visible) {
      const x = sx(w.x, WALL_PARALLAX);
      ctx.strokeStyle = theme.frame;
      ctx.lineWidth = 10;
      ctx.beginPath(); windowPath(x, w.w, w.top, w.bottom); ctx.stroke();
      ctx.lineWidth = 4;
      ctx.beginPath();
      let sill = w.bottom;
      if (theme.window === 'round' || theme.window === 'hex') {
        // 圓窗、六角窗：十字窗櫺（六角窗上下是平邊，高度只有 r × 0.866）
        const r = w.w / 2, cy = (w.top + w.bottom) / 2 - 10, ry = theme.window === 'hex' ? r * 0.866 : r;
        ctx.moveTo(x + r, cy - ry); ctx.lineTo(x + r, cy + ry);
        ctx.moveTo(x, cy); ctx.lineTo(x + w.w, cy);
        sill = cy + ry;
      } else {
        ctx.moveTo(x + w.w / 2, w.top + (theme.window === 'rect' ? 20 : 0)); ctx.lineTo(x + w.w / 2, w.bottom);
        for (let yy = w.top + 130; yy < w.bottom; yy += 75) { ctx.moveTo(x, yy); ctx.lineTo(x + w.w, yy); }
      }
      ctx.stroke();
      // 窗台
      ctx.fillStyle = theme.frame;
      ctx.fillRect(x - 16, sill, w.w + 32, 10);
      ctx.fillStyle = `rgba(${theme.light},0.12)`;
      ctx.fillRect(x - 16, sill, w.w + 32, 1.5);
    }
    // 護牆板
    ctx.fillStyle = theme.wainscot;
    ctx.fillRect(0, FLOOR - 70, viewW, 70);
    ctx.fillStyle = 'rgba(150,180,230,0.07)';
    ctx.fillRect(0, FLOOR - 70, viewW, 1.5);
    ctx.fillStyle = '#05070c';
    ctx.fillRect(0, FLOOR - 6, viewW, 6);
    // 天花板：直式螢幕會露出比較多，加上格狀天花板
    const cg = ctx.createLinearGradient(0, vTop, 0, CEIL);
    cg.addColorStop(0, '#020306');
    cg.addColorStop(1, '#080b12');
    ctx.fillStyle = cg;
    ctx.fillRect(0, vTop - 10, viewW, CEIL - vTop + 10);
    if (vTop < CEIL - 30) {
      const beam = 240;
      const off = (st.camX * 0.9) % beam;
      for (let bx = -off - beam; bx < viewW + beam; bx += beam) {
        ctx.fillStyle = '#0b0f18';
        ctx.fillRect(bx, vTop, 26, CEIL - vTop);
        ctx.fillStyle = 'rgba(140,170,220,0.05)';
        ctx.fillRect(bx + 25, vTop, 1, CEIL - vTop);
      }
      for (let yy = CEIL - 60; yy > vTop; yy -= 70) {
        ctx.fillStyle = 'rgba(11,15,24,0.9)';
        ctx.fillRect(0, yy, viewW, 8);
      }
    }
    ctx.fillStyle = '#0c111b';
    ctx.fillRect(0, CEIL, viewW, 10);
  }

  // 畫一顆粒子（種類見 PARTICLES）：s 是 0～1 的大小、p 相位、v 速度、a 透明度
  function particle(kind, x, y, s, p, v, a = 1) {
    const t = st.t;
    if (kind === 'sakura' || kind === 'leaves') {
      ctx.fillStyle = kind === 'sakura' ? `rgba(255,192,214,${0.75 * a})` : `rgba(${LEAF_COLORS[Math.floor(p * 10) % 3]},${0.8 * a})`;
      ctx.beginPath();
      ctx.ellipse(x, y, (kind === 'sakura' ? 2.6 : 3.6) + s * 1.4, 1.4 + s * 0.6, t * (0.8 + v) + p, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'embers') {
      const f = 0.55 + 0.45 * Math.sin(t * 9 + p * 5);
      ctx.fillStyle = `rgba(255,${140 + Math.floor(s * 80)},60,${0.85 * f * a})`;
      const z = 1.2 + s * 1.6;
      ctx.fillRect(x, y, z, z);
    } else if (kind === 'bubbles') {
      ctx.strokeStyle = `rgba(200,240,255,${0.45 * a})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, 1.5 + s * 3, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = `rgba(255,255,255,${0.35 * a})`;
      ctx.fillRect(x - 1, y - 1.5, 1.2, 1.2);
    } else if (kind === 'fireflies') {
      const blink = Math.max(0, Math.sin(t * (1.2 + v) + p * 3));
      if (blink < 0.02) return;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 7);
      g.addColorStop(0, `rgba(220,255,120,${0.9 * blink * a})`);
      g.addColorStop(1, 'rgba(220,255,120,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 7, y - 7, 14, 14);
    } else if (kind === 'lanterns') {
      // 天燈：上寬下窄的暖色紙燈，底下透出火光
      const z = 0.7 + s * 0.8;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 16 * z);
      g.addColorStop(0, `rgba(255,190,90,${0.45 * a})`);
      g.addColorStop(1, 'rgba(255,150,60,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 16 * z, y - 16 * z, 32 * z, 32 * z);
      ctx.fillStyle = `rgba(255,214,140,${0.9 * a})`;
      ctx.beginPath();
      ctx.moveTo(x - 5 * z, y - 7 * z); ctx.lineTo(x + 5 * z, y - 7 * z); ctx.lineTo(x + 3.5 * z, y + 6 * z); ctx.lineTo(x - 3.5 * z, y + 6 * z);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = `rgba(255,120,40,${0.9 * a})`;
      ctx.fillRect(x - 1.5 * z, y + 3 * z, 3 * z, 2.5 * z);
    }
  }

  // 室內飄浮物（theme.ambient）：櫻花、落葉、火星、氣泡、螢火蟲在整個展廳裡飄，畫在角色後面
  function drawAmbient() {
    const m = PARTICLES[theme.ambient];
    if (!m || !m.room) return;
    ctx.save();
    if (m.glow) ctx.globalCompositeOperation = 'lighter';
    const top = CEIL + 30, h = FLOOR - CEIL - 40;
    for (let i = 0; i < m.room; i++) {
      const d = motes[i];
      const prog = (((d.y + st.t * d.v * m.vy * 0.8) % 1) + 1) % 1;
      const wx = ((((d.x + st.t * m.vx * d.v * 0.6) % 5200) + 5200) % 5200) + Math.sin(st.t * d.v + d.p) * m.sway * 1.5;
      const xx = sx(wx, 0.95);
      if (xx < -20 || xx > viewW + 20) continue;
      particle(theme.ambient, xx, top + prog * h, d.s, d.p, d.v, 0.75);
    }
    ctx.restore();
  }

  function drawMoonShafts() {
    const k = 0.62; // 光往右下斜
    const boost = 1 + st.lightning * 3;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const w of WINDOWS) {
      const x = sx(w.x, WALL_PARALLAX);
      if (x < -900 || x > viewW + 100) continue;
      const fl = FLOOR + 40;
      const g = ctx.createLinearGradient(0, w.top, 0, fl);
      g.addColorStop(0, `rgba(${theme.light},${0.075 * boost})`);
      g.addColorStop(1, `rgba(${theme.light},${0.015 * boost})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x + 10, w.top + 40);
      ctx.lineTo(x + w.w - 10, w.top + 40);
      ctx.lineTo(x + w.w + (fl - w.top) * k, fl);
      ctx.lineTo(x + (fl - w.bottom) * k, fl);
      ctx.closePath();
      ctx.fill();
      // 地上的窗形光斑
      ctx.save();
      ctx.translate(x + (FLOOR - w.top) * k * 0.98, FLOOR + 12);
      ctx.transform(1, 0, 0.9, 0.16, 0, 0);
      ctx.fillStyle = `rgba(${theme.light},${0.07 * boost})`;
      ctx.beginPath(); windowPath(0, w.w, -(w.bottom - w.top) - 40, 0); ctx.fill();
      ctx.restore();
    }
    // 光中的灰塵
    for (const d of dust) {
      const xx = sx(d.x + Math.sin(st.t * 0.3 + d.p) * 20, 0.95);
      if (xx < -10 || xx > viewW + 10) continue;
      const yy = d.y + Math.sin(st.t * d.v + d.p) * 12;
      const a = 0.12 + 0.12 * Math.sin(st.t * 1.3 + d.p);
      ctx.fillStyle = `rgba(${theme.light},${a})`;
      ctx.fillRect(xx, yy, d.s, d.s);
    }
    ctx.restore();
  }

  // ── 中景：展示台、雷射、金庫 ──
  function drawExhibit(e, i) {
    const kind = theme.artifacts?.[i] || e.kind;
    const x = sx(e.x);
    if (x < -200 || x > viewW + 200) return;
    // 天花板投射燈光錐
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const cg = ctx.createLinearGradient(0, CEIL, 0, FLOOR);
    cg.addColorStop(0, `rgba(${theme.warm},0.16)`);
    cg.addColorStop(0.7, `rgba(${theme.warm},0.05)`);
    cg.addColorStop(1, `rgba(${theme.warm},0.0)`);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(x - 10, CEIL + 10); ctx.lineTo(x + 10, CEIL + 10);
    ctx.lineTo(x + 95, FLOOR + 10); ctx.lineTo(x - 95, FLOOR + 10);
    ctx.closePath(); ctx.fill();
    const pg = ctx.createRadialGradient(x, FLOOR + 16, 4, x, FLOOR + 16, 120);
    pg.addColorStop(0, `rgba(${theme.warm},0.22)`);
    pg.addColorStop(1, `rgba(${theme.warm},0)`);
    ctx.fillStyle = pg;
    ctx.save(); ctx.translate(x, FLOOR + 16); ctx.scale(1, 0.18); ctx.beginPath(); ctx.arc(0, 0, 120, 0, 7); ctx.restore(); ctx.fill();
    ctx.restore();
    // 燈具
    ctx.fillStyle = '#1b2232';
    ctx.fillRect(x - 12, CEIL + 4, 24, 10);
    ctx.fillStyle = `rgba(${theme.warm},0.9)`;
    ctx.fillRect(x - 8, CEIL + 13, 16, 2);

    // 展示台
    const top = FLOOR - 150;
    const pg2 = ctx.createLinearGradient(x - 48, 0, x + 48, 0);
    pg2.addColorStop(0, '#0c1019');
    pg2.addColorStop(0.5, '#1a2130');
    pg2.addColorStop(1, '#0a0d15');
    ctx.fillStyle = pg2;
    ctx.fillRect(x - 46, top, 92, 150);
    ctx.fillStyle = '#20293a';
    ctx.fillRect(x - 54, top - 8, 108, 10);
    ctx.fillRect(x - 54, FLOOR - 10, 108, 10);
    ctx.fillStyle = `rgba(${theme.warm},0.25)`;
    ctx.fillRect(x - 54, top - 8, 108, 1.5);
    // 說明牌
    ctx.fillStyle = '#2b3446';
    ctx.fillRect(x - 18, top + 40, 36, 14);
    ctx.fillStyle = 'rgba(255,230,190,0.25)';
    ctx.fillRect(x - 13, top + 44, 20, 1.5); ctx.fillRect(x - 13, top + 48, 14, 1.5);

    // 文物
    const ay = top - 8;
    ctx.save();
    const glow = ctx.createRadialGradient(x, ay - 40, 2, x, ay - 40, 70);
    const hue = ART_HUE[kind] || C.gold;
    glow.addColorStop(0, `rgba(${hue},0.35)`);
    glow.addColorStop(1, `rgba(${hue},0)`);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = glow;
    ctx.fillRect(x - 80, ay - 110, 160, 120);
    ctx.restore();
    drawArtifact(kind, x, ay, hue);

    // 玻璃罩
    ctx.strokeStyle = 'rgba(190,215,255,0.28)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x - 42, ay - 96, 84, 96);
    ctx.fillStyle = 'rgba(160,190,240,0.04)';
    ctx.fillRect(x - 42, ay - 96, 84, 96);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.moveTo(x - 36, ay - 92); ctx.lineTo(x - 28, ay - 92); ctx.lineTo(x - 40, ay - 50); ctx.lineTo(x - 40, ay - 66);
    ctx.closePath(); ctx.fill();
  }

  function drawArtifact(kind, x, y, hue) {
    ctx.save();
    ctx.translate(x, y);
    const shine = `rgba(${hue},0.9)`;
    const t = st.t;
    if (kind === 'vase') {
      const g = ctx.createLinearGradient(-20, 0, 20, 0);
      g.addColorStop(0, '#1d3550'); g.addColorStop(0.45, '#6a9cc9'); g.addColorStop(1, '#14263b');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-8, 0); ctx.bezierCurveTo(-30, -20, -26, -48, -8, -58);
      ctx.lineTo(-7, -72); ctx.lineTo(7, -72); ctx.lineTo(8, -58);
      ctx.bezierCurveTo(26, -48, 30, -20, 8, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(230,240,255,0.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-18, -30); ctx.bezierCurveTo(-6, -24, 6, -36, 18, -30); ctx.stroke();
    } else if (kind === 'gem') {
      ctx.fillStyle = '#1b3a35'; ctx.fillRect(-14, -12, 28, 12);
      ctx.translate(0, -42 + Math.sin(t * 1.2) * 2);
      ctx.rotate(Math.sin(t * 0.7) * 0.15);
      const g = ctx.createLinearGradient(-20, -20, 20, 20);
      g.addColorStop(0, '#b6fff0'); g.addColorStop(0.5, '#2bb59a'); g.addColorStop(1, '#0d4b44');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(18, -6); ctx.lineTo(0, 24); ctx.lineTo(-18, -6); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(-18, -6); ctx.lineTo(18, -6); ctx.moveTo(0, -24); ctx.lineTo(-6, -6); ctx.lineTo(0, 24); ctx.moveTo(0, -24); ctx.lineTo(6, -6); ctx.lineTo(0, 24); ctx.stroke();
    } else if (kind === 'crown') {
      ctx.fillStyle = '#3a0f14'; ctx.fillRect(-24, -10, 48, 10);
      const g = ctx.createLinearGradient(0, -50, 0, -10);
      g.addColorStop(0, '#ffe39a'); g.addColorStop(1, '#a8701e');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-22, -12); ctx.lineTo(-24, -42); ctx.lineTo(-12, -28); ctx.lineTo(0, -50); ctx.lineTo(12, -28); ctx.lineTo(24, -42); ctx.lineTo(22, -12);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ff3d55'; ctx.beginPath(); ctx.arc(0, -22, 3.5, 0, 7); ctx.fill();
      ctx.fillStyle = '#58d5ff'; ctx.beginPath(); ctx.arc(-12, -19, 2.5, 0, 7); ctx.arc(12, -19, 2.5, 0, 7); ctx.fill();
    } else if (kind === 'mask') {
      ctx.fillStyle = '#2a1a12'; ctx.fillRect(-4, -20, 8, 20);
      const g = ctx.createLinearGradient(-22, -70, 22, -20);
      g.addColorStop(0, '#ffd08a'); g.addColorStop(1, '#8a4a1c');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(0, -48, 20, 28, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#120a06';
      ctx.beginPath(); ctx.ellipse(-8, -54, 5, 3, 0.2, 0, 7); ctx.ellipse(8, -54, 5, 3, -0.2, 0, 7); ctx.fill();
      ctx.fillRect(-6, -36, 12, 2);
    } else if (kind === 'gold') {
      // 金條堆
      const bar = (bx, by) => {
        const g = ctx.createLinearGradient(0, by - 12, 0, by);
        g.addColorStop(0, '#ffe39a'); g.addColorStop(1, '#a8701e');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(bx - 15, by); ctx.lineTo(bx - 11, by - 12); ctx.lineTo(bx + 11, by - 12); ctx.lineTo(bx + 15, by); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,250,220,0.55)';
        ctx.fillRect(bx - 10, by - 11, 20, 1.2);
      };
      bar(-16, 0); bar(16, 0); bar(0, -13); bar(-8, -26); bar(8, -26);
    } else if (kind === 'jade') {
      // 玉璧
      ctx.fillStyle = '#16301f'; ctx.fillRect(-10, -8, 20, 8);
      ctx.translate(0, -40);
      const g = ctx.createRadialGradient(-6, -6, 2, 0, 0, 26);
      g.addColorStop(0, '#d6ffe2'); g.addColorStop(0.5, '#4fbf7d'); g.addColorStop(1, '#14502f');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, 24, 0, 7); ctx.arc(0, 0, 8, 0, 7, true); ctx.fill('evenodd');
      ctx.strokeStyle = 'rgba(230,255,235,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, 16, 0, 7); ctx.stroke();
      ctx.translate(0, 40);
    } else if (kind === 'chip') {
      // 發光晶片
      ctx.fillStyle = '#0d1a22'; ctx.fillRect(-16, -8, 32, 8);
      const fy = -42 + Math.sin(t * 1.5) * 2;
      ctx.translate(0, fy);
      ctx.strokeStyle = 'rgba(90,240,255,0.7)'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        ctx.moveTo(i * 6, -16); ctx.lineTo(i * 6, -22); ctx.moveTo(i * 6, 16); ctx.lineTo(i * 6, 22);
        ctx.moveTo(-16, i * 6); ctx.lineTo(-22, i * 6); ctx.moveTo(16, i * 6); ctx.lineTo(22, i * 6);
      }
      ctx.stroke();
      const g = ctx.createLinearGradient(-16, -16, 16, 16);
      g.addColorStop(0, '#2a4a5a'); g.addColorStop(1, '#0a1820');
      ctx.fillStyle = g; ctx.fillRect(-16, -16, 32, 32);
      ctx.fillStyle = `rgba(90,240,255,${0.6 + 0.3 * Math.sin(t * 3)})`; ctx.fillRect(-7, -7, 14, 14);
      ctx.translate(0, -fy);
    } else if (kind === 'scroll') {
      // 古畫掛軸：遠山、題字、紅色印章
      ctx.fillStyle = '#2a1f14'; ctx.fillRect(-12, -6, 24, 6);
      ctx.fillStyle = '#4a3220'; ctx.fillRect(-1, -14, 2, 8);
      const g = ctx.createLinearGradient(0, -72, 0, -18);
      g.addColorStop(0, '#f1e6c8'); g.addColorStop(1, '#cdb88c');
      ctx.fillStyle = g; ctx.fillRect(-16, -72, 32, 56);
      ctx.fillStyle = '#3c5a4a'; ctx.fillRect(-16, -72, 32, 3); ctx.fillRect(-16, -19, 32, 3);
      ctx.fillStyle = 'rgba(36,48,58,0.3)';
      ctx.beginPath(); ctx.moveTo(-14, -28); ctx.lineTo(-4, -40); ctx.lineTo(4, -31); ctx.lineTo(14, -40); ctx.lineTo(14, -24); ctx.lineTo(-14, -24); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(36,48,58,0.6)';
      ctx.beginPath(); ctx.moveTo(-14, -24); ctx.lineTo(-7, -42); ctx.lineTo(-2, -34); ctx.lineTo(5, -50); ctx.lineTo(14, -30); ctx.lineTo(14, -24); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(36,48,58,0.65)'; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(9, -66); ctx.lineTo(9, -56); ctx.moveTo(12, -66); ctx.lineTo(12, -59); ctx.stroke();
      ctx.fillStyle = '#b3202a'; ctx.fillRect(8.5, -54, 4, 4);
      ctx.fillStyle = '#5a3a1e'; ctx.fillRect(-20, -76, 40, 4); ctx.fillRect(-20, -16, 40, 4);
      ctx.fillStyle = '#c8a050';
      ctx.beginPath(); ctx.arc(-21, -14, 2.5, 0, 7); ctx.moveTo(23.5, -14); ctx.arc(21, -14, 2.5, 0, 7); ctx.fill();
    } else if (kind === 'watch') {
      // 懷錶：指針會走、整支輕輕擺動
      ctx.fillStyle = '#2a2414'; ctx.fillRect(-12, -6, 24, 6);
      ctx.save();
      ctx.translate(0, -40);
      ctx.rotate(Math.sin(t * 1.1) * 0.1);
      ctx.strokeStyle = '#d9b36a'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(0, -29, 4.5, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(4, -31); ctx.bezierCurveTo(14, -40, 24, -30, 19, -16); ctx.stroke();
      const g = ctx.createRadialGradient(-7, -7, 2, 0, 0, 24);
      g.addColorStop(0, '#fff0b8'); g.addColorStop(0.6, '#c9952f'); g.addColorStop(1, '#6e4a12');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 22, 0, 7); ctx.fill();
      ctx.fillStyle = '#d9b36a'; ctx.fillRect(-3, -26, 6, 5);
      ctx.fillStyle = '#f6efe0'; ctx.beginPath(); ctx.arc(0, 0, 17, 0, 7); ctx.fill();
      ctx.strokeStyle = '#3a2e1a'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2, r0 = i % 3 ? 14.5 : 12.5;
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * 16, Math.sin(a) * 16);
      }
      ctx.stroke();
      ctx.lineCap = 'round';
      ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.sin(t * 0.25) * 8, -Math.cos(t * 0.25) * 8); ctx.stroke();
      ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.sin(t * 1.5) * 12.5, -Math.cos(t * 1.5) * 12.5); ctx.stroke();
      ctx.fillStyle = '#b3202a'; ctx.beginPath(); ctx.arc(0, 0, 1.6, 0, 7); ctx.fill();
      ctx.restore();
    } else if (kind === 'cabbage') {
      // 翠玉白菜：白色菜梗、綠色菜葉，葉尖停著一隻小蟲
      ctx.fillStyle = '#3a2a1a'; ctx.fillRect(-14, -6, 28, 6);
      const s = ctx.createLinearGradient(0, -6, 0, -74);
      s.addColorStop(0, '#f4f8ef'); s.addColorStop(0.5, '#d6ecd0'); s.addColorStop(1, '#78cf84');
      ctx.fillStyle = s;
      ctx.beginPath(); ctx.moveTo(-10, -6); ctx.bezierCurveTo(-16, -30, -15, -54, -7, -74); ctx.lineTo(7, -74); ctx.bezierCurveTo(15, -54, 16, -30, 10, -6); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(-3, -10); ctx.bezierCurveTo(-6, -30, -5, -50, -2, -68); ctx.moveTo(3, -10); ctx.bezierCurveTo(6, -30, 5, -50, 2, -66); ctx.stroke();
      const l = ctx.createLinearGradient(-20, -84, 20, -30);
      l.addColorStop(0, '#8fe89a'); l.addColorStop(1, '#1d6b34');
      ctx.fillStyle = l;
      ctx.beginPath(); ctx.moveTo(-7, -30); ctx.bezierCurveTo(-26, -40, -24, -70, -11, -82); ctx.bezierCurveTo(-5, -66, -4, -48, -7, -30); ctx.fill();
      ctx.beginPath(); ctx.moveTo(7, -36); ctx.bezierCurveTo(26, -46, 22, -74, 6, -84); ctx.bezierCurveTo(4, -68, 4, -52, 7, -36); ctx.fill();
      ctx.strokeStyle = 'rgba(220,255,225,0.5)';
      ctx.beginPath(); ctx.moveTo(-8, -34); ctx.quadraticCurveTo(-16, -56, -11, -78); ctx.moveTo(8, -40); ctx.quadraticCurveTo(15, -62, 7, -80); ctx.stroke();
      ctx.fillStyle = '#2f6b2a';
      ctx.beginPath(); ctx.ellipse(11, -70, 3.6, 1.6, -1, 0, 7); ctx.fill();
      ctx.strokeStyle = '#2f6b2a'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(12.5, -73); ctx.lineTo(16, -80); ctx.moveTo(13.5, -72); ctx.lineTo(18, -77); ctx.stroke();
    } else if (kind === 'meat') {
      // 肉形石：金色台座上一塊層次分明的東坡肉
      const base = ctx.createLinearGradient(0, -10, 0, 0);
      base.addColorStop(0, '#ffe39a'); base.addColorStop(1, '#8a5a14');
      ctx.fillStyle = base;
      ctx.beginPath(); ctx.moveTo(-22, 0); ctx.lineTo(-18, -9); ctx.lineTo(18, -9); ctx.lineTo(22, 0); ctx.closePath(); ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-24, -9);
      ctx.bezierCurveTo(-29, -22, -25, -40, -11, -45);
      ctx.bezierCurveTo(-3, -48, 8, -47, 15, -44);
      ctx.bezierCurveTo(27, -38, 29, -22, 24, -9);
      ctx.closePath();
      ctx.clip();
      // 從最上面的豬皮往下畫：每一層都從底部填到自己的上緣（波浪線），下一層蓋上去，露出來的就是一條一條的肥瘦肉
      const bands = [['#5a240c', -50], ['#e9cf9f', -38], ['#9a4422', -35], ['#f0d8ac', -29], ['#8c3b1c', -26], ['#ecd09e', -20], ['#a04a24', -16]];
      bands.forEach(([c, top], i) => {
        ctx.fillStyle = c;
        ctx.beginPath(); ctx.moveTo(-32, 0);
        for (let x = -32; x <= 32; x += 2) ctx.lineTo(x, top + Math.sin(x * 0.21 + i * 1.7) * 1.5);
        ctx.lineTo(32, 0); ctx.closePath(); ctx.fill();
      });
      // 豬皮的毛孔、油亮的反光，兩側暗一點做出立體感
      ctx.fillStyle = 'rgba(25,8,2,0.6)';
      for (let i = 0; i < 18; i++) { ctx.beginPath(); ctx.arc(-17 + ((i * 7.7) % 34), -44 + ((i * 3.3) % 5), 0.75, 0, 7); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,215,170,0.3)';
      ctx.beginPath(); ctx.ellipse(-7, -43.5, 9, 2.2, -0.2, 0, 7); ctx.fill();
      const shade = ctx.createLinearGradient(-26, 0, 26, 0);
      shade.addColorStop(0, 'rgba(0,0,0,0.35)'); shade.addColorStop(0.3, 'rgba(0,0,0,0)'); shade.addColorStop(0.75, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,0.4)');
      ctx.fillStyle = shade; ctx.fillRect(-30, -52, 60, 44);
      ctx.restore();
    } else if (kind === 'trophy') {
      // 獎盃：杯身、兩邊把手、中間一顆星
      ctx.fillStyle = '#20293a'; ctx.fillRect(-15, -8, 30, 8);
      ctx.fillStyle = '#2e3a52'; ctx.fillRect(-10, -14, 20, 6);
      const g = ctx.createLinearGradient(-20, 0, 20, 0);
      g.addColorStop(0, '#a8701e'); g.addColorStop(0.42, '#ffe39a'); g.addColorStop(1, '#8a5a14');
      ctx.fillStyle = g;
      ctx.fillRect(-3, -29, 6, 15);
      ctx.beginPath(); ctx.ellipse(0, -29, 8, 2.5, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-18, -68); ctx.lineTo(18, -68); ctx.bezierCurveTo(18, -44, 9, -32, 0, -30); ctx.bezierCurveTo(-9, -32, -18, -44, -18, -68); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = g; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(-18, -56, 7, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();
      ctx.beginPath(); ctx.arc(18, -56, 7, -Math.PI * 0.5, Math.PI * 0.5); ctx.stroke();
      ctx.fillStyle = 'rgba(255,250,225,0.55)'; ctx.fillRect(-12, -65, 2.5, 18);
      ctx.fillStyle = '#fff6d0';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 2.6 : 6;
        ctx.lineTo(Math.cos(a) * r, -52 + Math.sin(a) * r);
      }
      ctx.closePath(); ctx.fill();
    } else {
      ctx.fillStyle = '#2a1424'; ctx.fillRect(-14, -10, 28, 10);
      const g = ctx.createRadialGradient(-6, -50, 2, 0, -40, 26);
      g.addColorStop(0, '#ffd6f0'); g.addColorStop(0.5, '#c2408f'); g.addColorStop(1, '#4b0f36');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(0, -36, 17, 24, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = `rgba(${C.gold},0.8)`; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(0, -36, 17, 6, 0, 0, 7); ctx.stroke();
    }
    ctx.fillStyle = shine;
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 2 + x);
    ctx.fillRect(-1, -60, 2, 2);
    ctx.restore();
  }

  function drawStatue(wx) {
    const x = sx(wx);
    if (x < -120 || x > viewW + 120) return;
    const top = FLOOR - 128;
    // 底座
    const g = ctx.createLinearGradient(x - 40, 0, x + 40, 0);
    g.addColorStop(0, '#1c2231');
    g.addColorStop(0.35, '#232a3b');
    g.addColorStop(1, '#0b0e16');
    ctx.fillStyle = g;
    ctx.fillRect(x - 38, top, 76, 128);
    ctx.fillStyle = '#262e40';
    ctx.fillRect(x - 46, top - 9, 92, 10);
    ctx.fillRect(x - 46, FLOOR - 9, 92, 9);
    ctx.fillStyle = 'rgba(170,200,255,0.16)';
    ctx.fillRect(x - 46, top - 9, 92, 1.2);
    ctx.fillRect(x - 38, top, 1.2, 128);
    // 大理石胸像
    const mg = ctx.createLinearGradient(x - 30, top - 100, x + 30, top);
    mg.addColorStop(0, '#8f98ab');
    mg.addColorStop(0.45, '#4d5568');
    mg.addColorStop(1, '#1c2130');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.moveTo(x - 30, top - 9);
    ctx.quadraticCurveTo(x - 30, top - 42, x - 10, top - 50);
    ctx.lineTo(x - 7, top - 60);
    ctx.lineTo(x + 7, top - 60);
    ctx.lineTo(x + 10, top - 50);
    ctx.quadraticCurveTo(x + 30, top - 42, x + 30, top - 9);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath(); ctx.ellipse(x, top - 76, 14, 18, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x + 12, top - 80); ctx.lineTo(x + 17, top - 72); ctx.lineTo(x + 12, top - 70); ctx.fill();
    ctx.strokeStyle = 'rgba(210,225,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, top - 76, 15, Math.PI * 0.9, Math.PI * 1.5); ctx.stroke();
  }

  function drawLaser(wx) {
    const x = sx(wx);
    if (x < -100 || x > viewW + 100) return;
    const x2 = x + 120;
    for (const px of [x, x2]) {
      ctx.fillStyle = '#121826';
      ctx.fillRect(px - 5, FLOOR - 190, 10, 190);
      ctx.fillStyle = '#1e2638';
      ctx.fillRect(px - 8, FLOOR - 196, 16, 8);
    }
    const on = st.alarm > 0 ? 1 : 0.75 + 0.25 * Math.sin(st.t * 30 + wx);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const yy = FLOOR - 172 + i * 28 + Math.sin(st.t * 0.8 + i) * 2;
      ctx.strokeStyle = `rgba(${C.red},${0.18 * on})`;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x2, yy); ctx.stroke();
      ctx.strokeStyle = `rgba(255,120,130,${0.85 * on})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x2, yy); ctx.stroke();
      ctx.fillStyle = `rgba(${C.red},0.9)`;
      ctx.fillRect(x - 2, yy - 2, 4, 4); ctx.fillRect(x2 - 2, yy - 2, 4, 4);
    }
    ctx.restore();
  }

  function drawVault(vTop) {
    const x = sx(VAULT_X);
    if (x > viewW + 50) return;
    const open = smooth(st.vaultOpen);
    const cx = x + 210, cy = 330, R = 165;
    // 鋼牆
    const g = ctx.createLinearGradient(x, 0, x + 600, 0);
    g.addColorStop(0, '#1a2130'); g.addColorStop(0.05, '#2a3345'); g.addColorStop(0.12, '#161c29'); g.addColorStop(1, '#0d111a');
    ctx.fillStyle = g;
    ctx.fillRect(x, vTop - 10, 2000, FLOOR - vTop + 10);
    ctx.strokeStyle = 'rgba(160,190,230,0.08)';
    ctx.lineWidth = 1;
    for (let yy = CEIL + 40; yy < FLOOR; yy += 60) { ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + 2000, yy); ctx.stroke(); }
    // 金庫內部（開門後露出）
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R - 8, 0, 7); ctx.clip();
    const ig = ctx.createRadialGradient(cx, cy + 40, 10, cx, cy, R);
    ig.addColorStop(0, `rgba(${C.gold},${0.25 + open * 0.75})`);
    ig.addColorStop(1, '#1a1206');
    ctx.fillStyle = ig;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    // 金條堆
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 6 - row; i++) {
        const bx = cx - 90 + row * 15 + i * 30, by = cy + 100 - row * 16;
        ctx.fillStyle = row % 2 ? '#e0a63c' : '#c98d2a';
        ctx.fillRect(bx, by, 26, 13);
        ctx.fillStyle = 'rgba(255,240,190,0.7)';
        ctx.fillRect(bx, by, 26, 2);
      }
    }
    ctx.restore();
    // 門框
    ctx.strokeStyle = '#3a4458';
    ctx.lineWidth = 16;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(200,220,255,0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, R + 8, Math.PI * 1.05, Math.PI * 1.6); ctx.stroke();
    // 門板：開門時往左轉開（橫向壓縮）
    ctx.save();
    ctx.translate(cx - R * open * 1.05, cy);
    ctx.scale(1 - open * 0.82, 1);
    const dg = ctx.createRadialGradient(-40, -50, 10, 0, 0, R);
    dg.addColorStop(0, '#4a556b'); dg.addColorStop(0.6, '#262e3e'); dg.addColorStop(1, '#151a25');
    ctx.fillStyle = dg;
    ctx.beginPath(); ctx.arc(0, 0, R - 10, 0, 7); ctx.fill();
    ctx.strokeStyle = '#11151e'; ctx.lineWidth = 3;
    for (const r of [R - 30, R - 70]) { ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.stroke(); }
    // 螺栓
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2;
      ctx.fillStyle = '#5b667c';
      ctx.beginPath(); ctx.arc(Math.cos(a) * (R - 20), Math.sin(a) * (R - 20), 4, 0, 7); ctx.fill();
    }
    // 轉盤
    const rot = st.t * 0.2 + open * 6;
    ctx.save();
    ctx.rotate(rot);
    ctx.strokeStyle = '#8c97ad'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 62, Math.sin(a) * 62); ctx.stroke();
      ctx.fillStyle = '#a4afc4';
      ctx.beginPath(); ctx.arc(Math.cos(a) * 62, Math.sin(a) * 62, 7, 0, 7); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#9aa5bb'; ctx.beginPath(); ctx.arc(0, 0, 18, 0, 7); ctx.fill();
    ctx.fillStyle = '#2a3242'; ctx.beginPath(); ctx.arc(0, 0, 9, 0, 7); ctx.fill();
    ctx.restore();
    // 門框指示燈
    const lamp = open > 0.01 ? '90,255,160' : (st.alarm > 0 ? C.red : '255,180,80');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const lg = ctx.createRadialGradient(cx, cy - R - 26, 1, cx, cy - R - 26, 26);
    lg.addColorStop(0, `rgba(${lamp},0.9)`); lg.addColorStop(1, `rgba(${lamp},0)`);
    ctx.fillStyle = lg;
    ctx.fillRect(cx - 30, cy - R - 56, 60, 60);
    if (open > 0) {
      // 金光爆出
      ctx.translate(cx, cy);
      for (let i = 0; i < 14; i++) {
        const a = i / 14 * Math.PI * 2 + st.t * 0.15;
        const rg = ctx.createLinearGradient(0, 0, Math.cos(a) * 700, Math.sin(a) * 700);
        rg.addColorStop(0, `rgba(${C.gold},${0.22 * open})`);
        rg.addColorStop(1, `rgba(${C.gold},0)`);
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a - 0.06) * 700, Math.sin(a - 0.06) * 700);
        ctx.lineTo(Math.cos(a + 0.06) * 700, Math.sin(a + 0.06) * 700);
        ctx.closePath(); ctx.fill();
      }
      const bg = ctx.createRadialGradient(0, 0, 10, 0, 0, 420);
      bg.addColorStop(0, `rgba(${C.gold},${0.45 * open})`);
      bg.addColorStop(1, `rgba(${C.gold},0)`);
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.arc(0, 0, 420, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  function drawBeacons() {
    for (const bx of BEACONS) {
      const x = sx(bx);
      if (x < -300 || x > viewW + 300) continue;
      ctx.fillStyle = '#1a1f2c';
      ctx.fillRect(x - 10, CEIL + 4, 20, 8);
      const on = st.alarm > 0;
      ctx.fillStyle = on ? `rgba(${C.red},${0.6 + 0.4 * Math.sin(st.alarmT * 20)})` : '#3a1016';
      ctx.beginPath(); ctx.arc(x, CEIL + 16, 6, Math.PI, 0); ctx.fill();
      if (on) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const a = st.alarmT * 5 + bx;
        const dir = Math.cos(a);
        const g = ctx.createLinearGradient(x, CEIL, x + dir * 300, FLOOR);
        g.addColorStop(0, `rgba(${C.red},${0.35 * st.alarm})`);
        g.addColorStop(1, `rgba(${C.red},0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(x, CEIL + 16);
        ctx.lineTo(x + dir * 340 - 70, FLOOR); ctx.lineTo(x + dir * 340 + 70, FLOOR);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
  }

  // ── 警衛與手電筒 ──
  function guardWorldX() { return st.guardX; }
  // 主警衛和多出來的警衛共用同一套畫法
  const primaryGuard = () => ({ x: guardWorldX(), facing: st.guardFacing, phase: st.guardPhase, walk: st.guardWalk, alpha: st.guardAlpha, ko: 0 });

  function drawGuard(susp, gd = primaryGuard()) {
    if (gd.alpha <= 0.01) return null;
    const x = sx(gd.x);
    const opts = {
      kind: 'guard', facing: gd.facing, phase: gd.phase,
      walkAmp: gd.walk, alpha: gd.alpha,
      aimArm: 1.25 - st.guardAim * 0.35,
      rim: st.alarm > 0 ? 'rgba(255,80,90,0.9)' : C.rimCold, rimDir: -gd.facing,
    };
    if (gd.ko) {
      drawKnockedGuard(x, gd, opts);
      return null;
    }
    const fig = drawFigure(x, FLOOR, opts);
    // 頭上的符號
    if (susp >= 50 || st.alarm > 0) {
      const mark = st.alarm > 0 ? '!' : '?';
      const pulse = 1 + Math.sin(st.t * 10) * 0.08;
      ctx.save();
      ctx.translate(fig.head.x, fig.head.y - 44);
      ctx.scale(pulse, pulse);
      ctx.font = '700 34px "Oswald", "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = st.alarm > 0 ? `rgb(${C.red})` : `rgb(${C.gold})`;
      ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 14;
      ctx.fillText(mark, 0, 0);
      ctx.restore();
    }
    return fig;
  }

  // 被 commit 打暈：往後倒在地上、頭上星星轉圈，之後淡出
  function drawKnockedGuard(x, gd, opts) {
    const k = 1 - Math.pow(1 - gd.ko, 3);
    const a = -gd.facing * k * 1.45;
    ctx.save();
    ctx.translate(x, FLOOR);
    ctx.rotate(a);
    ctx.translate(-x, -FLOOR);
    const fig = drawFigure(x, FLOOR, { ...opts, walkAmp: 0, aimArm: null });
    ctx.restore();
    const dx = fig.head.x - x, dy = fig.head.y - FLOOR;
    const hx = x + dx * Math.cos(a) - dy * Math.sin(a), hy = FLOOR + dx * Math.sin(a) + dy * Math.cos(a);
    ctx.save();
    ctx.globalAlpha = gd.alpha * clamp(gd.ko * 2, 0, 1);
    ctx.fillStyle = `rgb(${C.gold})`;
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 10;
    for (let i = 0; i < 3; i++) {
      const t = st.t * 5 + i * (Math.PI * 2 / 3);
      ctx.beginPath();
      ctx.arc(hx + Math.cos(t) * 20, hy - 18 + Math.sin(t) * 6, 3.2, 0, 7);
      ctx.fill();
    }
    ctx.restore();
  }

  // ── 警衛自言自語（台詞在 src/game/chatter.js，各地圖專屬台詞在 theme.lines）──
  function say(target, kind) {
    if (!target) return;
    const info = target === 'primary' ? st.guardInfo : target.info;
    const text = pickLine(kind, { guard: info, extra: theme.lines || [], recent: st.recentLines });
    st.talk = { target, text, kind, name: info?.name || '', t: 0, life: 3.2 + text.length * 0.09 };
  }

  function guardList() {
    return [
      { ref: 'primary', x: st.guardX, alpha: st.guardAlpha },
      ...st.extras.filter(e => !e.ko).map(e => ({ ref: e, x: e.x, alpha: e.alpha })),
    ];
  }

  function updateChatter(dt, alert, mode, g) {
    if (mode === 'result' || g.success) { st.talk = null; return; }
    const tk = st.talk;
    if (tk) {
      tk.t += dt;
      if (tk.t > tk.life || (tk.target !== 'primary' && !st.extras.includes(tk.target))) st.talk = null;
    }
    const list = guardList();
    const nearest = () => list.reduce((b, c) => (!b || Math.abs(c.x - st.thiefX) < Math.abs(b.x - st.thiefX) ? c : b), null)?.ref;
    const alarm = g.phase === 'alarm';
    if (mode === 'game') {
      if (alarm && !st.wasAlarm) say(nearest(), 'alarm');
      else if (alert && !st.wasAlert && !alarm) say(nearest(), 'suspicious');
      else if (!alert && st.wasAlert) say(nearest(), 'calm');
    }
    st.wasAlarm = alarm;
    st.wasAlert = alert;
    // 平常每 9～19 秒隨機挑一位看得到的警衛講一句；守在金庫門口時講門口的台詞
    st.nextTalk -= dt;
    if (st.nextTalk <= 0) {
      st.nextTalk = 9 + Math.random() * 10;
      if (!st.talk && !alert) {
        const vis = list.filter(c => c.alpha > 0.5 && sx(c.x) > 60 && sx(c.x) < viewW - 60);
        const pick = vis[Math.floor(Math.random() * vis.length)];
        if (pick) say(pick.ref, pick.x >= DOOR_X - 60 ? 'door' : 'idle');
      }
    }
  }

  // 對話泡泡：畫在最上層（調色之後），警衛在畫面外時泡泡貼著畫面邊緣、不畫尾巴
  function drawTalk(figs) {
    const tk = st.talk;
    if (!tk) return;
    let fig = null, gx;
    if (tk.target === 'primary') {
      fig = figs[0]?.[0];
      gx = st.guardX;
    } else {
      const i = st.extras.indexOf(tk.target);
      if (i < 0) return;
      fig = figs[i + 1]?.[0];
      gx = tk.target.x;
    }
    const ax = fig ? fig.head.x : sx(gx);
    const ay = fig ? fig.head.y - 64 : FLOOR - 70;
    const a = Math.min(1, tk.t * 6, (tk.life - tk.t) * 3);
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = '500 15px "Noto Sans TC", "PingFang TC", sans-serif';
    const maxW = Math.min(210, viewW - 40);
    const lines = [];
    let cur = '';
    for (const ch of tk.text) {
      // 標點不放在行首，寧可讓這一行稍微超出
      if (cur && ctx.measureText(cur + ch).width > maxW && !'，。！？、…）」'.includes(ch)) { lines.push(cur); cur = ch; } else cur += ch;
    }
    if (cur) lines.push(cur);
    const lh = 20, padX = 12, padY = 9, nameH = tk.name ? 18 : 0;
    const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + padX * 2;
    const h = lines.length * lh + padY * 2 + nameH;
    const bx = clamp(ax - w / 2, 8, viewW - w - 8);
    const by = ay - h;
    const loud = tk.kind === 'alarm' || tk.kind === 'suspicious';
    ctx.fillStyle = loud ? 'rgba(255,238,218,0.96)' : 'rgba(235,229,214,0.93)';
    roundRect(bx, by, w, h, 8);
    ctx.fill();
    if (loud) {
      ctx.strokeStyle = tk.kind === 'alarm' ? `rgb(${C.red})` : `rgb(${C.gold})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (ax > bx + 10 && ax < bx + w - 10) {
      ctx.beginPath();
      ctx.moveTo(ax - 7, by + h - 1); ctx.lineTo(ax + 7, by + h - 1); ctx.lineTo(ax + 1, by + h + 10);
      ctx.closePath(); ctx.fill();
    }
    ctx.textBaseline = 'top';
    if (tk.name) {
      // 誰在講話：名字放在泡泡左上
      ctx.fillStyle = '#7a4e0e';
      ctx.font = '700 13px "Noto Sans TC", "PingFang TC", sans-serif';
      ctx.fillText(tk.name, bx + padX, by + padY - 1);
      ctx.font = '500 15px "Noto Sans TC", "PingFang TC", sans-serif';
    }
    ctx.fillStyle = '#0b0e16';
    lines.forEach((l, i) => ctx.fillText(l, bx + padX, by + padY + nameH + i * lh + 1));
    ctx.restore();
  }

  // 多出來的警衛跟著遊戲狀態的人數：多了就從畫面右邊走進來，少了（被 commit 打暈）就讓最後來的那位倒下
  const EXTRA_SLOTS = [-80, 110, 30, 190]; // 各自巡邏中心相對主警衛的偏移，避免疊在一起
  function syncExtras(n) {
    const alive = st.extras.filter(e => !e.ko);
    while (alive.length < n) {
      const used = new Set(alive.map(e => e.slot));
      let slot = 0;
      while (used.has(slot)) slot++;
      const e = {
        x: st.camX + viewW + 60 + alive.length * 50, dir: -1, wait: 0, walk: 1, facing: -1,
        phase: Math.random() * 6, alpha: 0, ko: 0, koT: 0, slot, beam: 0.6,
        info: pickGuard([st.guardInfo.id, ...alive.map(x => x.info.id)]),
      };
      alive.push(e);
      st.extras.push(e);
      say(e, 'arrive');
    }
    while (alive.length > n) {
      const e = alive.pop();
      e.ko = 0.001;
      say(e, 'ko');
      spawnSparks(e.x, FLOOR - 100, 24, C.gold);
      st.flash = Math.max(st.flash, 0.35);
      st.flashColor = C.gold;
    }
  }

  function drawFlashlight(fig, thiefScreenX, gd = primaryGuard()) {
    if (!fig || gd.alpha <= 0.01) return;
    const ox = fig.hand.x + gd.facing * 12, oy = fig.hand.y + 2;
    // 手電筒落點：平常照前方地板，懷疑度高時掃向小偷；小偷躲在掩體後面時只照得到掩體
    const idleTarget = ox + gd.facing * (260 + Math.sin(st.t * 0.9) * 70);
    const blocked = st.cover && st.inCover > 0.5 && st.alarm <= 0;
    const aimAt = blocked ? sx(st.cover.x + st.cover.hw) + 18 + Math.sin(st.t * 1.7) * 14 : thiefScreenX + 10;
    let target = lerp(idleTarget, aimAt, st.guardAim);
    if (blocked) target = gd.facing < 0 ? Math.max(target, aimAt) : Math.min(target, aimAt);
    const ty = FLOOR + 8;
    const ang = Math.atan2(ty - oy, target - ox);
    const len = Math.hypot(target - ox, ty - oy) * 1.25;
    const spread = 0.16 - st.guardAim * 0.04;
    ctx.save();
    if (blocked && gd.facing < 0) {
      // 掩體擋住光線：掩體左側（小偷那一側）照不到
      ctx.beginPath();
      ctx.rect(sx(st.cover.x - st.cover.hw), -1000, viewW + 2000, 3000);
      ctx.rect(-1000, -1000, sx(st.cover.x - st.cover.hw) + 1000, FLOOR - 190 + 1000);
      ctx.clip();
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = gd.alpha * (gd.beam ?? 1);
    const col = st.alarm > 0 ? '255,220,200' : '255,236,200';
    const g = ctx.createRadialGradient(ox, oy, 4, ox, oy, len);
    g.addColorStop(0, `rgba(${col},${0.42 + st.guardAim * 0.2})`);
    g.addColorStop(0.6, `rgba(${col},0.12)`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + Math.cos(ang - spread) * len, oy + Math.sin(ang - spread) * len);
    ctx.lineTo(ox + Math.cos(ang + spread) * len, oy + Math.sin(ang + spread) * len);
    ctx.closePath(); ctx.fill();
    // 地上光斑
    const pg = ctx.createRadialGradient(target, ty, 2, target, ty, 90);
    pg.addColorStop(0, `rgba(${col},${0.35 + st.guardAim * 0.25})`);
    pg.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = pg;
    ctx.save(); ctx.translate(target, ty); ctx.scale(1, 0.25); ctx.beginPath(); ctx.arc(0, 0, 90, 0, 7); ctx.restore(); ctx.fill();
    // 鏡頭眩光
    const fg = ctx.createRadialGradient(ox, oy, 0, ox, oy, 26);
    fg.addColorStop(0, 'rgba(255,250,235,0.95)');
    fg.addColorStop(1, 'rgba(255,240,210,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.arc(ox, oy, 26, 0, 7); ctx.fill();
    ctx.restore();
  }

  // ── 前景 ──
  function drawForeground(vTop, vBot) {
    // 67 被抓包的過場：前景的柱子、紅龍柱淡出，不擋住警衛打小偷
    const fgAlpha = st.bust ? clamp(1 - st.bust.t * 2, 0, 1) : 1;
    if (fgAlpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = fgAlpha;
    for (const px of FG_PILLARS) {
      const x = sx(px, FG_PARALLAX);
      if (x < -200 || x > viewW + 200) continue;
      const g = ctx.createLinearGradient(x - 70, 0, x + 70, 0);
      g.addColorStop(0, 'rgba(2,3,6,0)');
      g.addColorStop(0.25, 'rgba(2,3,6,0.97)');
      g.addColorStop(0.75, 'rgba(2,3,6,0.97)');
      g.addColorStop(1, 'rgba(2,3,6,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 70, vTop - 10, 140, vBot - vTop + 20);
      ctx.fillStyle = 'rgba(120,160,220,0.06)';
      ctx.fillRect(x + 34, vTop, 2, vBot - vTop);
    }
    // 前景紅龍柱
    for (let i = 0; i < 40; i++) {
      const wx = 400 + i * 460;
      const x = sx(wx, 1.2);
      if (x < -60 || x > viewW + 60) continue;
      ctx.fillStyle = '#030408';
      ctx.fillRect(x - 3, FLOOR + 40, 6, 120);
      ctx.beginPath(); ctx.arc(x, FLOOR + 38, 7, 0, 7); ctx.fill();
      ctx.fillRect(x - 16, FLOOR + 156, 32, 8);
      if (i % 2 === 0) {
        const x2 = sx(wx + 460, 1.2);
        ctx.strokeStyle = '#2a0b10';
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(x, FLOOR + 46); ctx.quadraticCurveTo((x + x2) / 2, FLOOR + 90, x2, FLOOR + 46); ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawFloor(vBot) {
    const g = ctx.createLinearGradient(0, FLOOR, 0, vBot);
    g.addColorStop(0, `rgba(${theme.floor[0]},0.55)`);
    g.addColorStop(0.35, `rgba(${theme.floor[1]},0.85)`);
    g.addColorStop(1, 'rgba(3,4,7,1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, FLOOR, viewW, vBot - FLOOR);
    // 地板花紋（theme.floorStyle）：預設是磁磚接縫，tiles 棋盤格、planks 木地板、grid 發光格線；都有透視
    const style = theme.floorStyle || '';
    const vpX = viewW / 2;
    const persp = y => 1 + (1.2 * (y - FLOOR)) / Math.max(1, vBot - FLOOR); // 越靠近畫面下緣放越大
    const atX = (wx, y) => vpX + (wx - vpX) * persp(y);
    if (style === 'tiles') {
      // 棋盤格：相鄰的格子一深一淺，用世界座標決定深淺，鏡頭移動時不會閃
      const rows = [FLOOR, FLOOR + 18, FLOOR + 50, FLOOR + 100, FLOOR + 170, vBot];
      const base = Math.floor(st.camX / 140);
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      ctx.beginPath();
      for (let ri = 0; ri < rows.length - 1; ri++) {
        const y0 = rows[ri], y1 = Math.min(rows[ri + 1], vBot);
        if (y0 >= vBot) break;
        for (let i = -20; i < 40; i++) {
          if ((((i + base + ri) % 2) + 2) % 2) continue;
          const a = i * 140 - (st.camX % 140), b = a + 140;
          ctx.moveTo(atX(a, y0), y0); ctx.lineTo(atX(b, y0), y0); ctx.lineTo(atX(b, y1), y1); ctx.lineTo(atX(a, y1), y1); ctx.closePath();
        }
      }
      ctx.fill();
    }
    ctx.save();
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (style === 'planks') {
      // 木地板：越近的木條越寬，每一排的接縫錯開
      ctx.strokeStyle = 'rgba(255,205,160,0.06)';
      const rows = [];
      for (let k = 0, y = FLOOR + 6; y < vBot; k++, y += 8 + k * 5) rows.push(y);
      for (const y of rows) { ctx.moveTo(0, y); ctx.lineTo(viewW, y); }
      const seg = 300;
      for (let ri = 0; ri < rows.length - 1; ri++) {
        const y0 = rows[ri], y1 = rows[ri + 1], f = persp(y0), stagger = (ri * 137) % seg;
        const lo = Math.floor((st.camX + vpX - vpX / f - stagger) / seg) - 1;
        const hi = Math.ceil((st.camX + vpX + (viewW - vpX) / f - stagger) / seg) + 1;
        for (let n = lo; n <= hi; n++) {
          const x = vpX + (n * seg + stagger - st.camX - vpX) * f;
          ctx.moveTo(x, y0); ctx.lineTo(x, y1);
        }
      }
    } else {
      // 磁磚接縫；grid 用窗外光的顏色發亮、橫線更密
      if (style === 'grid') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(${theme.light},0.09)`;
      } else {
        ctx.strokeStyle = 'rgba(150,180,230,0.05)';
      }
      for (let i = -20; i < 40; i++) {
        const wx = i * 140 - (st.camX % 140);
        ctx.moveTo(wx, FLOOR);
        ctx.lineTo(vpX + (wx - vpX) * 2.2, vBot);
      }
      const rows = style === 'grid' ? [FLOOR + 10, FLOOR + 24, FLOOR + 44, FLOOR + 72, FLOOR + 110, FLOOR + 160, FLOOR + 220] : [FLOOR + 18, FLOOR + 50, FLOOR + 100, FLOOR + 170];
      for (const yy of rows) { ctx.moveTo(0, yy); ctx.lineTo(viewW, yy); }
    }
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(170,200,255,0.10)';
    ctx.fillRect(0, FLOOR, viewW, 1);
  }

  function spawnSparks(x, y, n, col) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 260;
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, life: 1 + Math.random(), col });
    }
  }

  function updateSparks(dt) {
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      if (!p.float) p.vy += 380 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
      if (p.y > FLOOR + 10) { p.y = FLOOR + 10; p.vy *= -0.35; p.vx *= 0.7; }
      if (p.life <= 0) sparks.splice(i, 1);
    }
  }

  function drawSparks() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of sparks) {
      ctx.fillStyle = `rgba(${p.col},${Math.min(1, p.life)})`;
      ctx.fillRect(sx(p.x) - 1.5, p.y - 1.5, 3, 3);
    }
    ctx.restore();
  }

  // ── 67 被抓包的過場 ──
  function updateBust(dt) {
    const b = st.bust;
    b.t += dt;
    const t = b.t;
    st.thiefX = b.x;
    st.cover = null;
    st.inCover = 0;
    st.hide = 0;
    st.alarm = 1;
    st.alarmT += dt;
    st.talk = null;
    // 主警衛：衝過來壓在小偷身上，黑場後換到十字架右邊拿鞭子
    if (t < BUST.pin) st.guardX = lerp(b.gx, b.x + 24, 1 - Math.pow(1 - t / BUST.pin, 2));
    else st.guardX = t < BUST.cross ? b.x + 24 : b.x + 140;
    st.guardFacing = -1;
    st.extras.forEach((e, i) => {
      e.x = lerp(e.x, b.x + 150 + i * 46, 1 - Math.exp(-dt * 3));
      e.facing = -1;
      e.walk = 0;
    });
    // 黑場轉場
    if (t > BUST.black - 0.4 && t < BUST.cross + 0.4) st.fade = clamp(1 - Math.abs(t - (BUST.black + BUST.cross) / 2) / 0.8, 0, 1);
    // 每一拳／每一鞭打中的瞬間：震動、閃光、跳字、叫 main.js 放音效
    let kind = null, n = 0;
    if (t >= BUST.pin + 0.2 && t < BUST.black - 0.3) { kind = 'punch'; n = Math.floor((t - BUST.pin - 0.2) / BUST.punch) + 1; }
    else if (t >= BUST.cross + 0.6 && t < BUST.end - 0.5) { kind = 'whip'; n = Math.floor((t - BUST.cross - 0.6 - BUST.whip * 0.66) / BUST.whip) + 1; }
    if (kind && n > (b.hits[kind] || 0)) {
      b.hits[kind] = n;
      const whip = kind === 'whip';
      const hx = whip ? b.x + 6 : b.x - 40, hy = whip ? FLOOR - 120 : FLOOR - 26;
      st.shake = whip ? 0.5 : 0.35;
      st.flash = whip ? 0.45 : 0.25;
      st.flashColor = whip ? '255,255,255' : C.red;
      spawnSparks(hx, hy, whip ? 14 : 8, whip ? C.gold : '255,255,255');
      b.pops.push({ x: hx + (Math.random() - 0.5) * 60, y: hy - 30 - Math.random() * 40, text: whip ? '啪！' : BUST_POPS[n % BUST_POPS.length], t: 0, rot: (Math.random() - 0.5) * 0.5 });
      b.onHit?.(kind);
    }
    for (const p of b.pops) p.t += dt;
    b.pops = b.pops.filter(p => p.t < 0.7);
  }

  function drawBust() {
    const b = st.bust, t = b.t;
    const tx = sx(b.x), gx = sx(st.guardX);
    const figs = [];
    for (const e of st.extras) figs.push([drawGuard(100, e), e]);
    const thiefOpts = { kind: 'thief', look: st.look, t: st.t, rim: C.rimWarm, rimDir: 1, walkAmp: 0 };
    if (t < BUST.pin) {
      // 小偷嚇到僵住，警衛衝過來
      drawFigure(tx, FLOOR, { ...thiefOpts, facing: 1, crouch: 0.1, arms: [[2.6, 2.9], [2.4, 2.8]] });
      drawFigure(gx, FLOOR, { kind: 'guard', facing: -1, phase: t * 16, walkAmp: 1, aimArm: 1.7, rim: 'rgba(255,80,90,0.9)', rimDir: 1 });
    } else if (t < BUST.cross) {
      // 押在地上打：小偷往後倒平，警衛跪在旁邊一拳一拳揍下去，捲起一團打架的煙
      const k = clamp((t - BUST.pin) / 0.25, 0, 1);
      ctx.save();
      ctx.translate(tx, FLOOR);
      ctx.rotate(-1.5 * k + Math.sin(t * 40) * 0.03 * k);
      drawFigure(0, 0, { ...thiefOpts, facing: 1, crouch: 0, arms: [[2.4, 3], [2.6, 3.1]] });
      ctx.restore();
      const p = ((t - BUST.pin) % BUST.punch) / BUST.punch;
      const arm = p < 0.5 ? lerp(2.6, 0.5, p * 2) : lerp(0.5, 2.6, (p - 0.5) * 2);
      ctx.save();
      ctx.translate(gx, FLOOR);
      ctx.rotate(-0.55 * k);
      drawFigure(0, 0, { kind: 'guard', facing: -1, crouch: k, walkAmp: 0, aimArm: arm, rim: 'rgba(255,80,90,0.9)', rimDir: 1 });
      ctx.restore();
      if (k > 0.5) drawBrawlCloud(tx - 30, FLOOR - 30, t);
    } else {
      // 綁在十字架上，警衛在右邊甩鞭子
      drawCross(tx, FLOOR);
      const flinch = (b.hits.whip || 0) && (t - BUST.cross - 0.6 - BUST.whip * 0.66) % BUST.whip < 0.2 ? 3 : 0;
      drawFigure(tx + flinch, FLOOR - 28, { ...thiefOpts, facing: -1, crouch: 0, lean: 0.08, breath: st.t * 6, arms: [[2.25, 2.25], [-2.25, -2.25]] });
      drawRopes(tx, FLOOR);
      const p = t < BUST.cross + 0.6 ? 0 : ((t - BUST.cross - 0.6) % BUST.whip) / BUST.whip;
      const arm = p < 0.55 ? lerp(1.2, -2.4, p / 0.55) : p < 0.7 ? lerp(-2.4, 1.4, (p - 0.55) / 0.15) : lerp(1.4, 1.2, (p - 0.7) / 0.3);
      const g = drawFigure(gx, FLOOR, { kind: 'guard', facing: -1, walkAmp: 0, aimArm: arm, rim: 'rgba(255,80,90,0.9)', rimDir: 1 });
      drawWhip(g.hand, tx + 10, p);
    }
    for (const p of b.pops) {
      ctx.save();
      ctx.translate(sx(p.x), p.y - p.t * 40);
      ctx.rotate(p.rot);
      const s = 0.6 + Math.min(1, p.t * 8) * 0.6;
      ctx.scale(s, s);
      ctx.globalAlpha = clamp(1 - (p.t - 0.4) / 0.3, 0, 1);
      ctx.font = '700 34px "Oswald", "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#1a0508';
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = `rgb(${C.gold})`;
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }
    return figs;
  }

  // 刑場：血紅的天、城牆與瞭望塔、柵欄後面圍觀的人群、火把、泥地，十字架立在正中間
  function drawYard(vTop, vBot) {
    const cx = sx(st.bust.x);
    const sky = ctx.createLinearGradient(0, vTop, 0, FLOOR);
    sky.addColorStop(0, '#12060a');
    sky.addColorStop(0.65, '#3a1014');
    sky.addColorStop(1, '#6a2418');
    ctx.fillStyle = sky;
    ctx.fillRect(0, vTop, viewW, FLOOR - vTop);
    // 月亮
    const mx = cx + 300, my = 150;
    const mg = ctx.createRadialGradient(mx, my, 20, mx, my, 160);
    mg.addColorStop(0, 'rgba(255,170,140,0.35)');
    mg.addColorStop(1, 'rgba(255,170,140,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(mx - 160, my - 160, 320, 320);
    ctx.fillStyle = '#f0b8a0';
    ctx.beginPath(); ctx.arc(mx, my, 42, 0, 7); ctx.fill();
    // 雲
    ctx.fillStyle = 'rgba(18,6,10,0.75)';
    for (let i = 0; i < 6; i++) {
      const x = ((i * 233 + st.t * 6) % (viewW + 400)) - 200;
      ctx.beginPath(); ctx.ellipse(x, 110 + (i % 3) * 50, 140, 12, 0, 0, 7); ctx.fill();
    }
    // 城牆與垛口
    const wallTop = FLOOR - 150;
    ctx.fillStyle = '#160b0d';
    ctx.fillRect(0, wallTop, viewW, FLOOR - wallTop);
    for (let x = -((cx % 44) + 44); x < viewW + 44; x += 44) ctx.fillRect(x, wallTop - 18, 24, 18);
    ctx.fillStyle = 'rgba(255,120,80,0.08)';
    for (let y = wallTop + 14; y < FLOOR; y += 22) ctx.fillRect(0, y, viewW, 1);
    // 瞭望塔
    for (const tx of [cx - 420, cx + 480]) {
      ctx.fillStyle = '#100709';
      ctx.fillRect(tx - 34, wallTop - 120, 68, 120);
      ctx.beginPath(); ctx.moveTo(tx - 50, wallTop - 118); ctx.lineTo(tx, wallTop - 170); ctx.lineTo(tx + 50, wallTop - 118); ctx.fill();
      ctx.fillStyle = `rgba(255,170,80,${0.55 + 0.2 * Math.sin(st.t * 7 + tx)})`;
      ctx.fillRect(tx - 7, wallTop - 90, 14, 20);
    }
    // 圍觀的人群：在柵欄後面一直晃，偶爾舉起拳頭
    ctx.fillStyle = '#0a0507';
    const r = rng(67);
    for (let i = 0; i < 46; i++) {
      const x = r() * (viewW + 40) - 20, row = r() < 0.5 ? 0 : 1;
      if (Math.abs(x - cx) < 90) continue; // 十字架前面空出來
      const bob = Math.abs(Math.sin(st.t * (3 + r() * 2) + i)) * 4;
      const y = FLOOR - 42 - row * 14 - bob;
      const sz = row ? 0.85 : 1;
      ctx.beginPath(); ctx.arc(x, y - 30 * sz, 8 * sz, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x, y, 15 * sz, 22 * sz, 0, Math.PI, 0); ctx.fill();
      if (i % 5 === 0 && Math.sin(st.t * 5 + i) > 0.2) {
        ctx.fillRect(x + 8 * sz, y - 44 * sz, 4, 26 * sz);
        ctx.beginPath(); ctx.arc(x + 10 * sz, y - 46 * sz, 5, 0, 7); ctx.fill();
      }
    }
    // 柵欄
    ctx.fillStyle = '#2b1a10';
    ctx.fillRect(0, FLOOR - 46, viewW, 5);
    ctx.fillRect(0, FLOOR - 24, viewW, 5);
    for (let x = -((cx % 52) + 52); x < viewW + 52; x += 52) ctx.fillRect(x, FLOOR - 56, 7, 56);
    // 泥地
    const gr = ctx.createLinearGradient(0, FLOOR, 0, vBot);
    gr.addColorStop(0, '#3a2316');
    gr.addColorStop(1, '#110905');
    ctx.fillStyle = gr;
    ctx.fillRect(0, FLOOR, viewW, vBot - FLOOR);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(cx + 40, FLOOR + 10, 190, 18, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(120,80,50,0.35)';
    const rs = rng(1205);
    for (let i = 0; i < 40; i++) {
      const x = rs() * viewW, y = FLOOR + 6 + rs() * (vBot - FLOOR - 10);
      ctx.beginPath(); ctx.ellipse(x, y, 2 + rs() * 5, 1 + rs() * 2, 0, 0, 7); ctx.fill();
    }
    // 告示牌「刑場」
    const px = cx - 280;
    ctx.fillStyle = '#24160c';
    ctx.fillRect(px - 4, FLOOR - 150, 8, 150);
    ctx.fillStyle = '#4a3020';
    ctx.fillRect(px - 26, FLOOR - 196, 52, 96);
    ctx.strokeStyle = '#1a0f08';
    ctx.lineWidth = 3;
    ctx.strokeRect(px - 26, FLOOR - 196, 52, 96);
    ctx.font = '700 34px "Noto Serif TC", "Noto Sans TC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#d8402e';
    ctx.fillText('刑', px, FLOOR - 170);
    ctx.fillText('場', px, FLOOR - 128);
    // 火把
    for (const tx of [cx - 150, cx + 250]) {
      ctx.fillStyle = '#1e120a';
      ctx.fillRect(tx - 3, FLOOR - 150, 6, 150);
      const f = 1 + Math.sin(st.t * 17 + tx) * 0.12 + Math.sin(st.t * 29) * 0.06;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const tg = ctx.createRadialGradient(tx, FLOOR - 162, 4, tx, FLOOR - 162, 170 * f);
      tg.addColorStop(0, 'rgba(255,170,70,0.45)');
      tg.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = tg;
      ctx.fillRect(tx - 180, FLOOR - 340, 360, 360);
      ctx.fillStyle = 'rgba(255,140,40,0.9)';
      ctx.beginPath(); ctx.ellipse(tx, FLOOR - 164, 9 * f, 18 * f, 0, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,230,140,0.95)';
      ctx.beginPath(); ctx.ellipse(tx, FLOOR - 160, 4, 9 * f, 0, 0, 7); ctx.fill();
      ctx.restore();
    }
  }

  // 卡通打架煙：一團灰色的雲在原地抖，偶爾冒出拳頭和星星
  function drawBrawlCloud(x, y, t) {
    ctx.save();
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2 + t * 3;
      const r = 26 + Math.sin(t * 13 + i * 2.1) * 5;
      ctx.fillStyle = i % 2 ? 'rgba(170,175,190,0.55)' : 'rgba(120,126,140,0.5)';
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * 44, y + Math.sin(a) * 18, r, 0, 7);
      ctx.fill();
    }
    ctx.fillStyle = `rgb(${C.gold})`;
    for (let i = 0; i < 4; i++) {
      const a = t * 7 + i * 1.7;
      drawStar(x + Math.cos(a) * 60, y - 10 + Math.sin(a * 1.3) * 28, 6 + (i % 2) * 3);
    }
    ctx.restore();
  }

  function drawStar(x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.fill();
  }

  function drawCross(x, floor) {
    ctx.save();
    ctx.fillStyle = '#3b2616';
    ctx.fillRect(x - 8, floor - 205, 16, 205);
    ctx.fillRect(x - 70, floor - 172, 140, 15);
    ctx.fillStyle = 'rgba(255,190,120,0.18)';
    ctx.fillRect(x + 4, floor - 205, 4, 205);
    ctx.fillRect(x - 70, floor - 172, 140, 3);
    ctx.fillStyle = '#24170d';
    ctx.fillRect(x - 26, floor - 8, 52, 8);
    ctx.restore();
  }

  function drawRopes(x, floor) {
    ctx.save();
    ctx.strokeStyle = '#c9a46a';
    ctx.lineWidth = 3;
    for (const [rx, ry] of [[-41, floor - 166], [41, floor - 166], [0, floor - 92], [0, floor - 40]]) {
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.ellipse(x + rx, ry + i * 5 - 2, rx ? 7 : 13, 3, 0, 0, 7);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 鞭子：從警衛手上甩出去，p 是這一鞭的進度（0.55～0.7 甩出、打中）
  function drawWhip(hand, tipX, p) {
    const back = { x: hand.x + 80, y: hand.y - 70 };
    const hit = { x: tipX, y: FLOOR - 118 };
    const rest = { x: hand.x - 30, y: FLOOR - 4 };
    let tip;
    if (p < 0.55) tip = { x: lerp(rest.x, back.x, p / 0.55), y: lerp(rest.y, back.y, p / 0.55) };
    else if (p < 0.7) { const k = (p - 0.55) / 0.15; tip = { x: lerp(back.x, hit.x, k), y: lerp(back.y, hit.y, k) }; }
    else { const k = (p - 0.7) / 0.3; tip = { x: lerp(hit.x, rest.x, k), y: lerp(hit.y, rest.y, k) }; }
    const mx = (hand.x + tip.x) / 2, my = Math.max(hand.y, tip.y) + 30 + Math.sin(st.t * 18) * 6;
    ctx.save();
    ctx.strokeStyle = '#2a1a10';
    ctx.lineCap = 'round';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(hand.x, hand.y);
    ctx.quadraticCurveTo(mx, my, tip.x, tip.y);
    ctx.stroke();
    if (p > 0.62 && p < 0.74) {
      ctx.strokeStyle = 'rgba(255,240,200,0.8)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(hit.x + Math.cos(a) * 8, hit.y + Math.sin(a) * 8);
        ctx.lineTo(hit.x + Math.cos(a) * 20, hit.y + Math.sin(a) * 20);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ── 主更新與繪製 ──
  function frame(dt, g) {
    // g: { mode: 'title'|'game'|'result', progress, suspicion, phase, success }
    st.t += dt;
    const mode = g.mode;
    const susp = g.suspicion || 0;

    // 小偷位置：進度切成一段一段的路點，小偷走到下一個路點後停下來觀察，
    // 25 分鐘的長行動也不會變成幾乎不動的慢速滑行。被抓時跑回去。
    const STEPS = 48;
    const prog = clamp(g.progress || 0, 0, 1);
    const stepped = prog >= 1 ? 1 : Math.floor(prog * STEPS) / STEPS;
    let target = START_X + stepped * (END_X - START_X);
    if (mode === 'title') target = START_X + 840;
    if (mode === 'result' && g.success) target = VAULT_X + 60;
    const alarm = g.phase === 'alarm';
    const hiding = g.phase === 'hide' || alarm;
    st.hide = lerp(st.hide, hiding ? 1 : 0, 1 - Math.exp(-dt * 6));
    // 起疑時找掩體躲；被抓時被手電筒照出來、往回逃
    if (g.phase === 'hide' && mode === 'game') {
      if (!st.cover) st.cover = pickCover(st.thiefX);
    } else {
      st.cover = null;
    }
    if (st.cover) target = coverSpot(st.cover);
    let diff = target - st.thiefX;
    // 平常不往回走（躲完掩體可能站在路點前面，等進度追上就好）
    if (!alarm && !st.cover && diff < 0 && mode === 'game') diff = 0;
    const fleeing = alarm && diff < -1;
    const speed = fleeing ? 260
      : st.cover ? 170
      : hiding ? 22
      : 78 + Math.max(0, diff - 120) * 0.6 - (susp > 30 ? 30 : 0);
    const move = clamp(diff, -speed * dt, speed * dt);
    st.thiefX += move;
    const moving = Math.abs(move) > 0.01;
    const settled = st.cover && Math.abs(coverSpot(st.cover) - st.thiefX) < 4;
    st.inCover = lerp(st.inCover, settled ? 1 : 0, 1 - Math.exp(-dt * (settled ? 8 : 14)));
    st.thiefWalk = lerp(st.thiefWalk, moving ? 1 : 0, 1 - Math.exp(-dt * 8));
    if (moving) st.thiefFacing = move > 0 ? 1 : -1;
    else if (!alarm) st.thiefFacing = 1;
    st.walkPhase += Math.abs(move) * (fleeing || st.cover ? 0.075 : 0.111);
    st.breath += dt * (hiding ? 4 : 2.2);
    st.crouch = lerp(st.crouch, (moving ? 0.45 : 0.62) + st.hide * 0.35 + st.inCover * 0.2 - (fleeing ? 0.3 : 0), 1 - Math.exp(-dt * 5));

    // 警衛：在小偷前方來回巡邏，兩端停下來張望；起疑時轉身朝小偷走近
    const guardSusp = mode === 'title' ? 0 : susp;
    const aimTarget = st.alarm > 0 ? 1 : clamp((guardSusp - 25) / 75, 0, 1);
    st.guardAim = lerp(st.guardAim, aimTarget, 1 - Math.exp(-dt * 3));
    const alert = guardSusp >= 50 || g.phase === 'alarm';
    // 保持距離：窄螢幕時警衛有一部分時間在畫面外，只看得到手電筒照進來
    const minGap = 220;
    const anchor = st.thiefX + Math.max(minGap + 170, Math.min(560, viewW * 0.72));
    const coverEdge = st.cover ? st.cover.x + st.cover.hw : st.thiefX;
    const alertX = Math.max(coverEdge + 150, st.thiefX + Math.max(260, Math.min(340, viewW * 0.5)));
    let gTarget;
    if (alert) {
      gTarget = alertX;
    } else {
      if (st.guardWait > 0) st.guardWait -= dt;
      gTarget = Math.min(anchor + st.guardDir * 170, DOOR_X);
      if (Math.abs(gTarget - st.guardX) < 2 && st.guardWait <= 0) { st.guardDir *= -1; st.guardWait = 1.6 + Math.random() * 1.4; }
      if (st.guardWait > 0) gTarget = st.guardX;
    }
    gTarget = Math.min(gTarget, DOOR_X);
    const gDiff = gTarget - st.guardX;
    const gMove = clamp(gDiff, -(alert ? 70 : 42) * dt, (alert ? 70 : 42) * dt);
    st.guardX += gMove;
    // 跟得太遠（例如小偷剛走完一大段）就直接拉回巡邏範圍；快到金庫時最遠只到門口，不會走進牆裡
    if (st.guardX < st.thiefX + minGap - 20) st.guardX = st.thiefX + minGap - 20;
    st.guardX = Math.min(st.guardX, DOOR_X);
    st.guardWalk = lerp(st.guardWalk, Math.abs(gMove) > 0.01 ? 1 : 0, 1 - Math.exp(-dt * 6));
    st.guardPhase += Math.abs(gMove) * 0.119;
    if (alert) st.guardFacing = -1;
    else if (Math.abs(gMove) > 0.01) st.guardFacing = gMove > 0 ? 1 : -1;
    // 警衛一路守到最後：只有成功開金庫（專注達標）之後才退場
    const endFade = (mode === 'game' || mode === 'result') && g.success ? 1 : 0;
    st.guardAlpha = lerp(st.guardAlpha, 1 - endFade, 1 - Math.exp(-dt * 3));

    // 多出來的警衛：在主警衛附近錯開巡邏，起疑時一起圍過來；被打暈的倒地後淡出
    if (g.guards == null) st.extras = [];
    else syncExtras(Math.max(0, g.guards - 1));
    for (const e of st.extras) {
      if (e.ko) {
        e.ko = Math.min(1, e.ko + dt * 1.8);
        e.koT += dt;
        e.alpha = Math.min(e.alpha, clamp(1 - (e.koT - 1.6) / 0.8, 0, 1));
        continue;
      }
      const doorE = DOOR_X - 26 * (e.slot + 1);
      let t;
      if (alert) {
        t = Math.min(alertX + 70 + e.slot * 60, doorE);
      } else {
        if (e.wait > 0) e.wait -= dt;
        t = Math.min(anchor + EXTRA_SLOTS[e.slot % EXTRA_SLOTS.length] + e.dir * 110, doorE);
        if (Math.abs(t - e.x) < 2 && e.wait <= 0) { e.dir *= -1; e.wait = 1.2 + Math.random() * 2; }
        if (e.wait > 0) t = e.x;
      }
      const d = t - e.x;
      const v = Math.abs(d) > 160 ? 140 : alert ? 70 : 46;
      const m = clamp(d, -v * dt, v * dt);
      e.x += m;
      if (e.x < st.thiefX + minGap - 20) e.x = st.thiefX + minGap - 20;
      e.x = Math.min(e.x, doorE); // 在金庫門口排開，不疊在主警衛身上
      e.walk = lerp(e.walk, Math.abs(m) > 0.01 ? 1 : 0, 1 - Math.exp(-dt * 6));
      e.phase += Math.abs(m) * 0.119;
      if (alert) e.facing = -1;
      else if (Math.abs(m) > 0.01) e.facing = m > 0 ? 1 : -1;
      e.alpha = lerp(e.alpha, 1 - endFade, 1 - Math.exp(-dt * 3));
    }
    st.extras = st.extras.filter(e => !e.ko || e.koT < 2.4);
    updateChatter(dt, alert, mode, g);

    // 心流：小偷全身發光、身邊飄出金色光點；分心就淡掉
    st.flow = lerp(st.flow, g.flow && mode === 'game' ? 1 : 0, 1 - Math.exp(-dt * (g.flow ? 2 : 5)));
    if (st.flow > 0.5) {
      st.flowSpark -= dt;
      if (st.flowSpark <= 0) {
        st.flowSpark = 0.12;
        sparks.push({ x: st.thiefX - 20 + Math.random() * 40, y: FLOOR - 40 - Math.random() * 70, vx: (Math.random() - 0.5) * 30, vy: -40 - Math.random() * 40, life: 0.9, col: Math.random() < 0.7 ? C.gold : '150,230,255', float: true });
      }
    }

    // 警報與特效
    if (g.phase === 'alarm') { st.alarm = Math.min(1, st.alarm + dt * 4); st.alarmT += dt; }
    else st.alarm = Math.max(0, st.alarm - dt * 1.5);
    st.shake = Math.max(0, st.shake - dt * 2.5);
    st.flash = Math.max(0, st.flash - dt * 2.2);
    st.lightning = Math.max(0, st.lightning - dt * 5);
    if (st.bust) updateBust(dt);
    st.nextLightning -= dt;
    if (st.nextLightning <= 0 && theme.lightning) {
      st.lightning = 1;
      st.nextLightning = 9 + Math.random() * 16;
      setTimeout(() => { st.lightning = 0.7; }, 160);
      onLightning && onLightning();
    }
    st.letterbox = lerp(st.letterbox, mode === 'title' ? 1 : 0, 1 - Math.exp(-dt * 3));
    st.fade = Math.max(0, st.fade - dt * 0.8);
    if (mode === 'result' && g.success) st.vaultOpen = Math.min(1, st.vaultOpen + dt * 0.35);
    else if (mode !== 'result') st.vaultOpen = Math.max(0, st.vaultOpen - dt);
    updateSparks(dt);

    // 鏡頭
    let camTarget;
    if (mode === 'title') camTarget = 200 + Math.sin(st.t * 0.05) * 160;
    else camTarget = st.thiefX - viewW * (viewW < 640 ? 0.24 : 0.34);
    if (mode === 'result' && g.success) camTarget = VAULT_X + 210 - viewW * 0.5;
    camTarget = clamp(camTarget, -40, VAULT_X + 700 - viewW);
    st.camX = lerp(st.camX, camTarget, 1 - Math.exp(-dt * (mode === 'title' ? 0.8 : 2.5)));

    draw(g);
  }

  function draw(g) {
    const vTop = -offY, vBot = V_H + offY;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = C.void;
    ctx.fillRect(0, 0, W, H);
    const shx = (Math.random() - 0.5) * st.shake * 14, shy = (Math.random() - 0.5) * st.shake * 10;
    ctx.setTransform(scale, 0, 0, scale, shx * scale, (offY + shy) * scale);

    // 67 過場：黑場之後整個換到刑場，不畫博物館
    if (st.bust && st.bust.t >= (BUST.black + BUST.cross) / 2) {
      drawYard(vTop, vBot);
      drawBust();
      drawSparks();
      post(vTop, vBot, g);
      return;
    }

    drawBackground(vTop, vBot);
    drawMoonShafts();
    drawAmbient();
    drawBeacons();

    // 中景與角色先畫一次，再畫地板倒影
    const thiefSX = sx(st.thiefX);
    const lit = st.alarm > 0 ? st.alarm : st.guardAim * 0.5 * (1 - st.inCover);
    const behindCover = st.inCover > 0.3;
    const thief = () => {
      if (st.flow > 0.02) {
        // 心流光暈：畫在小偷身後
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const pulse = 0.85 + 0.15 * Math.sin(st.t * 3);
        const rg = ctx.createRadialGradient(thiefSX, FLOOR - 70, 6, thiefSX, FLOOR - 70, 120);
        rg.addColorStop(0, `rgba(${C.gold},${0.34 * st.flow * pulse})`);
        rg.addColorStop(0.5, `rgba(${C.gold},${0.12 * st.flow * pulse})`);
        rg.addColorStop(1, `rgba(${C.gold},0)`);
        ctx.fillStyle = rg;
        ctx.fillRect(thiefSX - 130, FLOOR - 200, 260, 220);
        ctx.restore();
      }
      return drawFigure(thiefSX, FLOOR, {
        kind: 'thief', facing: st.thiefFacing, phase: st.walkPhase, breath: st.breath,
        crouch: st.crouch, walkAmp: st.thiefWalk,
        rim: lit > 0.4 ? C.rimWarm : st.flow > 0.5 ? 'rgba(255,214,120,0.95)' : st.look.rim || C.rimCold,
        rimDir: lit > 0.4 ? 1 : -1, look: st.look, t: st.t,
      });
    };
    // 躲進掩體時小偷畫在展示台／雕像後面
    const mid = () => {
      if (behindCover) thief();
      for (const x of STATUES) drawStatue(x);
      EXHIBITS.forEach((e, i) => drawExhibit(e, i));
      for (const l of LASERS) drawLaser(l);
      drawVault(vTop);
    };
    const actors = () => {
      if (st.bust) return drawBust();
      const figs = [[drawGuard(g.suspicion || 0), primaryGuard()]];
      for (const e of st.extras) figs.push([drawGuard(g.suspicion || 0, e), e]);
      if (!behindCover) thief();
      return figs;
    };
    mid();

    // 倒影
    ctx.save();
    ctx.beginPath(); ctx.rect(0, FLOOR, viewW, vBot - FLOOR); ctx.clip();
    ctx.translate(0, FLOOR * 2);
    ctx.scale(1, -1);
    ctx.globalAlpha = 0.22;
    mid();
    actors();
    ctx.restore();
    drawFloor(vBot);

    const figs = actors();
    for (const [fig, gd] of figs) drawFlashlight(fig, thiefSX, gd);
    drawSparks();

    // 躲藏時周圍壓暗
    if (st.hide > 0.01) {
      const r = ctx.createRadialGradient(thiefSX, FLOOR - 60, 30, thiefSX, FLOOR - 60, 420);
      r.addColorStop(0, `rgba(0,0,0,${0.0})`);
      r.addColorStop(1, `rgba(0,0,0,${0.35 * st.hide})`);
      ctx.fillStyle = r;
      ctx.fillRect(0, vTop, viewW, vBot - vTop);
    }

    drawForeground(vTop, vBot);
    post(vTop, vBot, g);
    ctx.setTransform(scale, 0, 0, scale, 0, offY * scale);
    drawTalk(figs);
  }

  function post(vTop, vBot, g) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // 調色：暗部偏青、亮部偏暖
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = theme.grade;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';

    // 懷疑度造成的紅色壓迫感
    const danger = clamp(((g.suspicion || 0) - 40) / 60, 0, 1);
    if (danger > 0 || st.alarm > 0) {
      const a = Math.max(danger * 0.35, st.alarm * (0.35 + 0.25 * Math.sin(st.alarmT * 14)));
      const rg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
      rg.addColorStop(0, `rgba(${C.red},0)`);
      rg.addColorStop(1, `rgba(${C.red},${a})`);
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
    }

    // 暗角
    if (!vignette) {
      vignette = ctx.createRadialGradient(W / 2, H * 0.48, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(0,0,0,0.75)');
    }
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);

    if (st.flash > 0) {
      ctx.fillStyle = `rgba(${st.flashColor},${st.flash * 0.6})`;
      ctx.fillRect(0, 0, W, H);
    }

    // 底片顆粒
    if (grain.length) {
      const gc = grain[Math.floor(st.t * 24) % grain.length];
      ctx.globalAlpha = 0.07;
      ctx.globalCompositeOperation = 'overlay';
      const pat = ctx.createPattern(gc, 'repeat');
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    // 電影黑邊
    if (st.letterbox > 0.01) {
      const bh = H * 0.09 * st.letterbox;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, bh);
      ctx.fillRect(0, H - bh, W, bh);
    }
    if (st.fade > 0) {
      ctx.fillStyle = `rgba(0,0,0,${st.fade})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  return {
    resize,
    frame,
    // 換地圖（theme 見 src/game/maps.js）：重畫窗外的天空
    setMap(t) {
      if (!t || t === theme) return;
      theme = t;
      st.lightning = 0;
      if (W > 1) buildSky();
    },
    // 戰利品預覽：只在這個 renderer 自己的 canvas 上畫一件文物（kind 見 src/services/loot.js）
    trophy(kind) {
      const w = canvas.width, h = canvas.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const k = h / 120;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      const cx = w / k / 2, base = 100;
      const hue = ART_HUE[kind] || C.gold;
      const glow = ctx.createRadialGradient(cx, base - 40, 2, cx, base - 40, 60);
      glow.addColorStop(0, `rgba(${hue},0.4)`);
      glow.addColorStop(1, `rgba(${hue},0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(cx - 70, base - 110, 140, 130);
      ctx.fillStyle = '#20293a';
      ctx.fillRect(cx - 32, base, 64, 6);
      drawArtifact(kind, cx, base, hue);
    },
    // 換上商店買的外觀（look 見 src/services/shop.js）
    setSkin(look) { st.look = look || {}; },
    // 商店預覽：只在這個 renderer 自己的 canvas 上畫一個小偷（另外 createRenderer(預覽 canvas) 一個就好）
    portrait(look = {}, t = 0, walk = 0) {
      const w = canvas.clientWidth || canvas.width, h = canvas.clientHeight || canvas.height;
      const d = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.clientWidth && canvas.width !== Math.round(w * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const k = canvas.height / 170;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      const cx = canvas.width / k / 2, floor = 150;
      const glow = ctx.createRadialGradient(cx, floor, 4, cx, floor, 70);
      glow.addColorStop(0, 'rgba(150,200,255,0.18)');
      glow.addColorStop(1, 'rgba(150,200,255,0)');
      ctx.fillStyle = glow;
      ctx.save(); ctx.translate(cx, floor); ctx.scale(1, 0.25); ctx.beginPath(); ctx.arc(0, 0, 70, 0, 7); ctx.restore(); ctx.fill();
      drawFigure(cx, floor, { kind: 'thief', facing: 1, phase: t * 5 * walk + 0.6, breath: t * 2.2, crouch: 0.4, walkAmp: walk, rim: look.rim || C.rimCold, rimDir: -1, look, t });
    },
    // main.js 偵測到掉幀時呼叫，1 = 原始解析度
    setQuality(q) {
      if (q === quality) return;
      quality = q;
      resize();
    },
    caught() {
      st.shake = 1;
      st.flash = 1;
      st.flashColor = C.red;
      spawnSparks(st.thiefX, FLOOR - 70, 18, C.red);
    },
    lockpick() {
      st.flash = 0.5;
      st.flashColor = '120,220,255';
      spawnSparks(st.thiefX + 10, FLOOR - 80, 26, '120,220,255');
    },
    // 67 手勢被抓包：播一段約 BUST.end 秒的過場；onHit('punch' | 'whip') 在每次打中時呼叫（放音效用）
    busted(onHit) {
      st.bust = { t: 0, x: st.thiefX, gx: st.guardX, hits: {}, onHit, pops: [] };
      st.shake = 1;
      st.flash = 1;
      st.flashColor = C.red;
    },
    vaultOpened() {
      st.flash = 0.8;
      st.flashColor = C.gold;
      st.shake = 0.4;
      spawnSparks(VAULT_X + 210, 330, 80, C.gold);
    },
    reset() {
      st.thiefX = START_X;
      st.guardX = START_X + 560;
      st.cover = null;
      st.inCover = 0;
      st.vaultOpen = 0;
      st.guardAlpha = 1;
      st.extras = [];
      st.talk = null;
      st.nextTalk = 6;
      st.guardInfo = pickGuard();
      st.flow = 0;
      st.wasAlert = st.wasAlarm = false;
      st.alarm = 0;
      st.hide = 0;
      st.bust = null;
    },
    onLightning(fn) { onLightning = fn; },
    // 給 e2e 檢查角色位置用
    debug: () => ({ thiefX: st.thiefX, guardX: st.guardX, coverX: st.cover?.x ?? null, inCover: st.inCover, viewW, guards: 1 + st.extras.filter(e => !e.ko).length, guardName: st.guardInfo.name, talk: st.talk && { name: st.talk.name, text: st.talk.text, kind: st.talk.kind }, flow: st.flow }),
  };
}
