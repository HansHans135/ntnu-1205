// 通緝令／逮捕通知單：優先呼叫 /api/wanted-poster（伺服器端用 OpenRouter 圖片模型），失敗就在本機用 Canvas 畫一張，現場沒網路也能 Demo。

import { posterStats, templateVerdict } from '../../api/wanted-poster.js';
import { sanitize } from '../../api/heist-report.js';

export async function fetchWanted({ kind = 'wanted', stats, focusImage, upImage }, timeoutMs = 100000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let verdict = null;
  try {
    const r = await fetch('/api/wanted-poster', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, stats, focusImage, upImage }),
      signal: ctl.signal,
    });
    const data = await r.json().catch(() => ({}));
    if (data.crime) verdict = { crime: data.crime, comment: data.comment };
    if (!r.ok || !data.image) throw new Error(`HTTP ${r.status}`);
    return { image: data.image, ...verdict, source: 'ai' };
  } catch {
    verdict ||= templateVerdict({ ...sanitize(stats), kind });
    const image = await drawPoster({ kind, stats, focusImage, upImage, ...verdict });
    return { image, ...verdict, source: 'template' };
  } finally {
    clearTimeout(timer);
  }
}

const loadImage = src => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});

// 1080×1920 的離線版通緝令／逮捕通知單
export async function drawPoster({ kind = 'wanted', stats, focusImage, upImage, crime, comment }) {
  const arrest = kind === 'arrest';
  const s = sanitize(stats);
  const W = 1080, H = 1920;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  await document.fonts?.ready;
  const serif = '"Noto Serif TC", "Songti TC", serif';
  const ink = '#2a1d10';

  // 舊紙：底色、斑駁、暗角
  g.fillStyle = '#d8c39a';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${90 + Math.random() * 60},${60 + Math.random() * 40},20,${Math.random() * 0.06})`;
    const r = 4 + Math.random() * 60;
    g.beginPath();
    g.arc(Math.random() * W, Math.random() * H, r, 0, Math.PI * 2);
    g.fill();
  }
  const vg = g.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(40,20,0,0.55)');
  g.fillStyle = vg;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = ink;
  g.lineWidth = 6;
  g.strokeRect(60, 200, W - 120, 1560);
  g.lineWidth = 2;
  g.strokeRect(76, 216, W - 152, 1528);

  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `900 ${arrest ? 160 : 190}px ${serif}`;
  g.fillText(arrest ? 'ARRESTED' : 'WANTED', W / 2, 400, W - 200);
  g.font = `900 72px ${serif}`;
  g.fillText(arrest ? '逮捕通知單' : '通 緝', W / 2, 490);

  // 主照片：棕褐色調
  const px = 190, py = 540, pw = W - 380, ph = 520;
  g.fillStyle = ink;
  g.fillRect(px - 10, py - 10, pw + 20, ph + 20);
  if (focusImage) {
    const img = await loadImage(focusImage);
    const k = Math.max(pw / img.width, ph / img.height);
    const dw = img.width * k, dh = img.height * k;
    g.save();
    g.beginPath();
    g.rect(px, py, pw, ph);
    g.clip();
    g.filter = 'sepia(0.85) contrast(1.1) brightness(0.95)';
    g.drawImage(img, px + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh);
    g.restore();
  }
  // 落網：紅色印章
  if (arrest) {
    g.save();
    g.translate(px + 150, py + 110);
    g.rotate(-0.22);
    g.strokeStyle = g.fillStyle = 'rgba(178,24,32,0.85)';
    g.lineWidth = 8;
    g.strokeRect(-150, -62, 300, 124);
    g.textAlign = 'center';
    g.font = `900 92px ${serif}`;
    g.fillText('落網', 0, 32);
    g.restore();
  }
  // 抬頭截圖：監視器畫面小框
  if (upImage) {
    const img = await loadImage(upImage);
    const iw = 300, ih = Math.round(300 * img.height / img.width);
    const ix = px + pw - iw + 60, iy = py + ph - ih - 30;
    g.save();
    g.translate(ix + iw / 2, iy + ih / 2);
    g.rotate(0.05);
    g.fillStyle = '#f1e6cc';
    g.fillRect(-iw / 2 - 12, -ih / 2 - 12, iw + 24, ih + 58);
    g.filter = 'grayscale(1) contrast(1.2)';
    g.drawImage(img, -iw / 2, -ih / 2, iw, ih);
    g.filter = 'none';
    g.fillStyle = ink;
    g.font = '500 24px "JetBrains Mono", monospace';
    g.fillText('CAM 01 · 抬頭', 0, ih / 2 + 34);
    g.restore();
  }

  g.textAlign = 'center';
  g.fillStyle = ink;
  g.font = `900 84px ${serif}`;
  g.fillText('專注小偷', W / 2, 1165);
  g.font = `600 46px ${serif}`;
  g.fillText(`罪名：${crime}`, W / 2, 1238);

  g.font = `600 36px ${serif}`;
  posterStats(s).forEach(([k, v], i) => {
    const y = 1315 + i * 52;
    g.textAlign = 'left';
    g.fillText(k, 200, y);
    g.textAlign = 'right';
    g.fillText(v, W - 200, y);
  });

  g.textAlign = 'center';
  g.font = `600 38px ${serif}`;
  g.fillText(`「${comment}」`, W / 2, 1560, W - 200);

  g.font = `900 ${arrest ? 52 : 64}px ${serif}`;
  g.fillText(arrest ? `行動進度 ${Math.round(s.focusSec / Math.max(1, s.goalSec) * 100)}%・金庫未開啟` : `懸賞 ${s.coins} 金幣`, W / 2, 1660, W - 200);
  g.font = '500 26px "JetBrains Mono", monospace';
  g.fillText('FOCUS THIEF', W / 2, 1720);
  return c.toDataURL('image/jpeg', 0.9);
}
