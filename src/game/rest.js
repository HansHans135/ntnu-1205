// 休息時間的畫面：小偷坐在安全屋屋頂上喝熱茶，看著城市從深夜慢慢天亮。
// 天色跟著休息進度變化（0 = 深夜、1 = 清晨），休息結束剛好天亮。全程式繪圖，沒有圖片素材。

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (c1, c2, t) => `rgb(${c1.map((v, i) => Math.round(lerp(v, c2[i], t))).join(',')})`;

// 夜 → 黎明的天空顏色（上、中、地平線）
const NIGHT = [[8, 10, 28], [22, 22, 58], [52, 40, 92]];
const DAWN = [[40, 56, 112], [150, 110, 160], [250, 176, 140]];

export function createRestScene(canvas) {
  const g = canvas.getContext('2d');
  let w = 0, h = 0, dpr = 1, time = 0;
  let stars = [], city = [], clouds = [], motes = [], steam = [];

  function resize() {
    dpr = Math.min(2, devicePixelRatio || 1);
    w = canvas.clientWidth || innerWidth;
    h = canvas.clientHeight || innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    build();
  }

  function build() {
    const rnd = mulberry(1205);
    stars = Array.from({ length: Math.round(w * h / 5000) }, () => ({
      x: rnd() * w, y: rnd() * h * 0.6, r: 0.4 + rnd() * 1.3, ph: rnd() * 6.28, sp: 0.6 + rnd() * 1.6,
    }));
    // 遠近兩排大樓，窗戶隨機亮暗
    city = [];
    for (const layer of [0, 1]) {
      let x = -20;
      while (x < w + 40) {
        const bw = (layer ? 50 : 34) + rnd() * (layer ? 70 : 50);
        const bh = h * (layer ? 0.16 : 0.24) + rnd() * h * (layer ? 0.18 : 0.2);
        const wins = [];
        for (let wy = 12; wy < bh - 10; wy += 14) {
          for (let wx = 8; wx < bw - 8; wx += 12) if (rnd() < 0.35) wins.push({ x: wx, y: wy, on: rnd() < 0.55, t: rnd() * 30 });
        }
        city.push({ layer, x, w: bw, h: bh, wins, antenna: rnd() < 0.2 });
        x += bw + (layer ? 6 : 2) + rnd() * 10;
      }
    }
    clouds = Array.from({ length: 5 }, (_, i) => ({ x: rnd() * w, y: h * (0.08 + rnd() * 0.3), s: 60 + rnd() * 120, sp: 4 + rnd() * 6, i }));
    motes = Array.from({ length: 26 }, () => ({ x: rnd() * w, y: h * (0.3 + rnd() * 0.6), ph: rnd() * 6.28, sp: 0.2 + rnd() * 0.5 }));
    steam = [];
  }

  // progress：休息進度 0～1；breath：呼吸引導 0（吐完）～1（吸飽）
  function frame(dt, { progress = 0, breath = 0.5 } = {}) {
    time += dt;
    const p = Math.max(0, Math.min(1, progress));
    const dawn = smooth(p);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 天空
    const sky = g.createLinearGradient(0, 0, 0, h * 0.75);
    sky.addColorStop(0, mix(NIGHT[0], DAWN[0], dawn));
    sky.addColorStop(0.55, mix(NIGHT[1], DAWN[1], dawn));
    sky.addColorStop(1, mix(NIGHT[2], DAWN[2], dawn));
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);

    // 星星：天越亮越淡
    for (const s of stars) {
      const a = (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * s.sp + s.ph))) * (1 - dawn * 0.95);
      if (a < 0.02) continue;
      g.fillStyle = `rgba(255,248,230,${a.toFixed(3)})`;
      g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.283); g.fill();
    }

    // 月亮往西沉，太陽的光暈從地平線升起
    const mx = w * lerp(0.78, 0.92, p), my = h * lerp(0.16, 0.5, p);
    const moonA = 1 - dawn * 0.7;
    const halo = g.createRadialGradient(mx, my, 0, mx, my, 90);
    halo.addColorStop(0, `rgba(255,240,210,${0.25 * moonA})`);
    halo.addColorStop(1, 'rgba(255,240,210,0)');
    g.fillStyle = halo; g.fillRect(mx - 90, my - 90, 180, 180);
    g.fillStyle = `rgba(250,240,215,${moonA})`;
    g.beginPath(); g.arc(mx, my, 22, 0, 6.283); g.fill();
    g.fillStyle = mix(NIGHT[1], DAWN[1], dawn);
    g.globalAlpha = 0.9 * moonA;
    g.beginPath(); g.arc(mx + 9, my - 6, 19, 0, 6.283); g.fill();
    g.globalAlpha = 1;
    if (dawn > 0.05) {
      const sx = w * 0.3, sy = h * 0.72;
      const sun = g.createRadialGradient(sx, sy, 0, sx, sy, w * 0.5);
      sun.addColorStop(0, `rgba(255,200,140,${0.5 * dawn})`);
      sun.addColorStop(1, 'rgba(255,200,140,0)');
      g.fillStyle = sun; g.fillRect(0, 0, w, h);
    }

    // 雲慢慢飄
    for (const c of clouds) {
      c.x += c.sp * dt;
      if (c.x - c.s * 2 > w) c.x = -c.s * 2;
      g.fillStyle = dawn > 0.3 ? `rgba(255,${Math.round(lerp(200, 225, dawn))},${Math.round(lerp(210, 200, dawn))},${0.12 + dawn * 0.18})` : 'rgba(150,150,200,0.08)';
      for (let k = 0; k < 4; k++) {
        g.beginPath();
        g.ellipse(c.x + k * c.s * 0.45, c.y + Math.sin(k * 2.1) * 6, c.s * 0.5, c.s * 0.16, 0, 0, 6.283);
        g.fill();
      }
    }

    // 城市剪影
    const base = h * 0.78;
    for (const layer of [0, 1]) {
      const col = layer ? mix([14, 14, 34], [70, 60, 100], dawn) : mix([22, 22, 48], [110, 90, 130], dawn);
      for (const b of city) {
        if (b.layer !== layer) continue;
        const top = base - b.h;
        g.fillStyle = col;
        g.fillRect(b.x, top, b.w, b.h + 2);
        if (b.antenna) g.fillRect(b.x + b.w / 2 - 1, top - 16, 2, 16);
        // 窗戶：偶爾有人開燈關燈；天亮後慢慢熄掉
        for (const wn of b.wins) {
          wn.t -= dt;
          if (wn.t <= 0) { wn.on = Math.random() < 0.55 - dawn * 0.4; wn.t = 8 + Math.random() * 30; }
          if (!wn.on) continue;
          g.fillStyle = `rgba(255,${layer ? 214 : 200},${layer ? 140 : 120},${(layer ? 0.75 : 0.45) * (1 - dawn * 0.6)})`;
          g.fillRect(b.x + wn.x, top + wn.y, 4, 6);
        }
      }
    }

    // 前景屋頂
    const roofY = h * 0.8;
    g.fillStyle = '#07080f';
    g.fillRect(0, roofY, w, h - roofY);
    g.fillStyle = mix([26, 26, 46], [90, 70, 90], dawn);
    g.fillRect(0, roofY, w, 3);
    // 水塔
    const tx = w * 0.12;
    g.fillStyle = '#0a0b14';
    g.fillRect(tx, roofY - 70, 46, 52);
    g.beginPath(); g.moveTo(tx - 4, roofY - 70); g.lineTo(tx + 23, roofY - 88); g.lineTo(tx + 50, roofY - 70); g.fill();
    g.fillRect(tx + 6, roofY - 18, 4, 18); g.fillRect(tx + 36, roofY - 18, 4, 18);

    drawThief(w * 0.56, roofY, breath, dawn, dt);

    // 漂浮的光點（螢火蟲），天亮後變成塵埃般的金光
    for (const m of motes) {
      m.ph += dt * m.sp;
      const x = m.x + Math.sin(m.ph) * 20, y = m.y + Math.cos(m.ph * 0.7) * 14 - Math.sin(time * 0.1) * 6;
      const a = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(m.ph * 3));
      g.fillStyle = `rgba(255,${Math.round(lerp(230, 210, dawn))},${Math.round(lerp(150, 170, dawn))},${a.toFixed(3)})`;
      g.beginPath(); g.arc(x, y, 1.6, 0, 6.283); g.fill();
    }

    // 暗角
    const vig = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.45)');
    g.fillStyle = vig;
    g.fillRect(0, 0, w, h);
  }

  // 坐在屋簷邊的小偷：跟著呼吸引導慢慢起伏，手上的茶冒著熱氣
  function drawThief(x, y, breath, dawn, dt) {
    const k = Math.max(0.7, Math.min(1.4, h / 700));
    const lift = (breath - 0.5) * 3 * k;
    g.save();
    g.translate(x, y);
    g.scale(k, k);
    const body = '#0b0c16';
    const rim = `rgba(255,${Math.round(lerp(200, 190, dawn))},${Math.round(lerp(150, 160, dawn))},${0.35 + dawn * 0.3})`;
    // 腿垂在屋簷外
    g.strokeStyle = body; g.lineCap = 'round'; g.lineWidth = 9;
    const swing = Math.sin(time * 0.9) * 3;
    g.beginPath(); g.moveTo(-6, -2); g.lineTo(-10 + swing, 26); g.stroke();
    g.beginPath(); g.moveTo(8, -2); g.lineTo(6 - swing, 27); g.stroke();
    // 身體
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(-16, 0);
    g.quadraticCurveTo(-20, -34 - lift, -2, -46 - lift);
    g.quadraticCurveTo(16, -40 - lift, 16, 0);
    g.closePath(); g.fill();
    // 頭（戴毛帽）
    const hy = -58 - lift;
    g.beginPath(); g.arc(0, hy, 12, 0, 6.283); g.fill();
    g.beginPath(); g.moveTo(-12, hy - 2); g.quadraticCurveTo(0, hy - 22, 12, hy - 2); g.fill();
    g.beginPath(); g.arc(2, hy - 19, 3.5, 0, 6.283); g.fill();
    // 圍巾隨風飄
    g.strokeStyle = '#a3323f'; g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-6, hy + 11);
    g.quadraticCurveTo(-22, hy + 10 + Math.sin(time * 2) * 3, -34, hy + 16 + Math.sin(time * 2.4) * 4);
    g.stroke();
    // 輪廓光（天邊的光打在身上）
    g.strokeStyle = rim; g.lineWidth = 1.2;
    g.beginPath(); g.arc(0, hy, 12, Math.PI * 1.1, Math.PI * 1.75); g.stroke();
    // 手和杯子
    const cx = 18, cy = -22 - lift;
    g.strokeStyle = body; g.lineWidth = 6;
    g.beginPath(); g.moveTo(8, -32 - lift); g.lineTo(cx - 2, cy + 2); g.stroke();
    g.fillStyle = '#d9a441';
    g.fillRect(cx - 5, cy - 9, 11, 12);
    g.strokeStyle = '#d9a441'; g.lineWidth = 2;
    g.beginPath(); g.arc(cx + 7, cy - 3, 3.5, -1.4, 1.4); g.stroke();
    g.restore();

    // 熱氣：一縷一縷往上飄、慢慢散開
    if (Math.random() < dt * 3) steam.push({ x: x + cx * k, y: y + (cy - 10) * k, life: 0 });
    for (const s of steam) s.life += dt;
    steam = steam.filter(s => s.life < 3.2);
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1.4;
    for (const s of steam) {
      const a = Math.max(0, 1 - s.life / 3.2);
      g.globalAlpha = a * 0.9;
      g.beginPath();
      for (let i = 0; i <= 6; i++) {
        const yy = s.y - s.life * 16 - i * 4;
        const xx = s.x + Math.sin(s.life * 2 + i * 0.8) * (3 + s.life * 3);
        i ? g.lineTo(xx, yy) : g.moveTo(xx, yy);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  return { resize, frame };
}

const smooth = t => t * t * (3 - 2 * t);

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
