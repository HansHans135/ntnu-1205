// AI 通緝令／逮捕通知單：先用文字模型寫罪名與評語，再用圖片模型把玩家截圖畫成 9:16 海報（IG 限時動態比例）。
// kind = wanted：行動還在進行（剩一分鐘時產生）；arrest：行動失敗，小偷落網。
// 統計只接受數字與白名單字串（沿用戰報的 sanitize），截圖只接受 JPEG data URL。

import { readJson, send } from './_lib/http.js';
import { sanitize } from './heist-report.js';

const DEFAULT_TEXT_MODEL = 'anthropic/claude-sonnet-5.5';
const DEFAULT_IMAGE_MODEL = 'google/gemini-3-pro-image';
const DISTRACT = { phone: '滑手機', appSwitch: '切換 App', away: '擅離座位', noise: '製造噪音' };
const MAX_IMAGE = 400_000; // 單張 data URL 長度上限，前端是 512px JPEG，通常 40～80 KB
const JPEG = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;

export function cleanImage(v) {
  return typeof v === 'string' && v.length <= MAX_IMAGE && JPEG.test(v) ? v : null;
}

const mmss = sec => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

// 海報上要印的統計，前後端與模板共用同一份格式
export function posterStats(s) {
  const worst = Object.entries(s.distractSec).sort((a, b) => b[1] - a[1])[0];
  return [
    ['累積專注', mmss(s.focusSec)],
    ['最長連續專注', mmss(s.longestStreakSec)],
    ['被警衛發現', `${s.caught} 次`],
    ['最大破綻', worst && worst[1] > 0 ? `${DISTRACT[worst[0]]} ${worst[1]} 秒` : '無'],
  ];
}

export function templateVerdict(s) {
  const worst = Object.entries(s.distractSec).sort((a, b) => b[1] - a[1])[0];
  if (s.kind === 'arrest' && (!worst || worst[1] === 0)) return { crime: '臨陣脫逃', comment: '金庫就在眼前，他卻自己走進了警局。' };
  if (s.caught === 0 && (!worst || worst[1] === 0)) return { crime: '專注過度', comment: '全程沒有破綻，警衛到現在還不知道他來過。' };
  if (worst?.[0] === 'phone') return { crime: '當眾滑手機', comment: '手機一亮，整座博物館的燈也跟著亮了。' };
  if (worst?.[0] === 'away') return { crime: '擅離崗位', comment: '人不在座位上，小偷只好自己對著空氣潛行。' };
  if (worst?.[0] === 'noise') return { crime: '深夜擾民', comment: '潛入最忌出聲，他偏偏把這當成演唱會。' };
  return { crime: '意志不堅', comment: '專注是一把鎖，他差點把鑰匙弄丟了。' };
}

async function openrouter(key, body, timeout) {
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://focus-thief.vercel.app',
      'X-Title': 'Focus Thief',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (!r.ok) throw new Error(`openrouter ${r.status}`);
  return r.json();
}

export async function writeVerdict(key, s, kind) {
  const stats = posterStats(s).map(([k, v]) => `- ${k}：${v}`).join('\n');
  try {
    const data = await openrouter(key, {
      model: process.env.OPENROUTER_MODEL || DEFAULT_TEXT_MODEL,
      max_tokens: 1000, // 推理型模型會先花掉一部分 token
      temperature: 1,
      messages: [{
        role: 'user',
        content: `你在幫一款專注遊戲寫「${kind === 'arrest' ? '逮捕通知單' : '通緝令'}」上的文字。玩家在現實中專心工作，遊戲裡的小偷才能前進；一分心就會被警衛發現。${kind === 'arrest' ? '這次行動失敗，小偷在金庫前落網了。' : ''}
根據以下數據，用繁體中文寫：
1. crime：一個荒謬又貼切的罪名，2～6 個字
2. comment：一句黑色電影風格、帶點幽默的評語，不超過 22 個字，不要用引號、不要用 emoji
只回傳 JSON：{"crime":"…","comment":"…"}

${stats}
- 目前進度：${Math.round(s.focusSec / Math.max(1, s.goalSec) * 100)}%`,
      }],
    }, 25000);
    const text = data.choices?.[0]?.message?.content || '';
    const j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    const crime = String(j.crime || '').trim().slice(0, 8);
    const comment = String(j.comment || '').trim().slice(0, 28);
    if (crime && comment) return { crime, comment };
  } catch { /* 改用模板 */ }
  return templateVerdict({ ...s, kind });
}

function posterPrompt(s, v, hasUp, kind) {
  const stats = posterStats(s).map(([k, val]) => `${k}　${val}`).join('\n');
  if (kind === 'arrest') return `Create a vertical 9:16 Instagram story "ARREST NOTICE" in the style of a film-noir police booking document: an official museum-security / police form on off-white paper with a red "CAUGHT" rubber stamp, typewriter fields, paper clip, fingerprint box, and a mugshot with a height-chart background.
The first attached photo is the suspect: keep the person's face and likeness recognizable and render it as the booking mugshot${hasUp ? '. The second attached photo is evidence of the suspect slacking off: pin it as a smaller "EVIDENCE" surveillance still' : ''}.
Typography must be crisp, correctly spelled and fully legible. Render exactly this text (Traditional Chinese, do not translate or alter characters):
- Header: "ARRESTED" and below it "逮捕通知單"
- Next to the mugshot: "嫌犯：專注小偷"
- Crime line: "罪名：${v.crime}"
- A stats block with exactly these 4 lines, each shown once (do not repeat or invent stats):
${stats}
- Officer's note: 「${v.comment}」
- Bottom line: "行動進度 ${Math.round(s.focusSec / Math.max(1, s.goalSec) * 100)}%・金庫未開啟"
- Small footer: "FOCUS THIEF"
Leave safe margins at the top and bottom (about 12% each) free of important text, as Instagram story UI covers them. No other text, no watermarks.`;
  return `Create a vertical 9:16 Instagram story "WANTED" poster in the style of an aged sepia film-noir / old-west wanted poster on worn paper, with a museum-heist theme (dark vignette, subtle spotlight, faint vault and laser motifs).
The first attached photo is the suspect: keep the person's face and likeness recognizable, render them as the main mugshot in a framed portrait in the upper half${hasUp ? '. The second attached photo shows the same suspect caught looking up / slacking off: place it as a smaller inset "surveillance camera still" with a timestamp-style border' : ''}.
Typography must be crisp, correctly spelled and fully legible. Render exactly this text (Traditional Chinese, do not translate or alter characters):
- Big header: "WANTED" and below it "通緝"
- Under the portrait: "專注小偷"
- Crime line: "罪名：${v.crime}"
- A stats block with exactly these 4 lines, each shown once (do not repeat or invent stats):
${stats}
- The quote: 「${v.comment}」
- Bottom reward line: "懸賞 ${s.coins} 金幣"
- Small footer: "FOCUS THIEF"
Leave safe margins at the top and bottom (about 12% each) free of important text, as Instagram story UI covers them. No other text, no watermarks.`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return send(res, 503, { error: 'OPENROUTER_API_KEY not set' });
  let raw;
  try {
    raw = await readJson(req, 1_000_000);
  } catch {
    return send(res, 400, { error: 'bad json' });
  }
  const s = sanitize(raw.stats);
  const focusImage = cleanImage(raw.focusImage);
  const upImage = cleanImage(raw.upImage);
  const kind = raw.kind === 'arrest' ? 'arrest' : 'wanted';
  if (!focusImage) return send(res, 400, { error: 'focusImage required' });

  const verdict = await writeVerdict(key, s, kind);
  try {
    const content = [{ type: 'text', text: posterPrompt(s, verdict, !!upImage, kind) }, { type: 'image_url', image_url: { url: focusImage } }];
    if (upImage) content.push({ type: 'image_url', image_url: { url: upImage } });
    const data = await openrouter(key, {
      model: process.env.OPENROUTER_IMAGE_MODEL || DEFAULT_IMAGE_MODEL,
      modalities: ['image', 'text'],
      image_config: { aspect_ratio: '9:16' },
      messages: [{ role: 'user', content }],
    }, 90000);
    const image = data.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (!image?.startsWith('data:image/')) return send(res, 502, { error: 'no image', ...verdict });
    return send(res, 200, { image, ...verdict, model: data.model });
  } catch (e) {
    return send(res, 502, { error: String(e.message || e), ...verdict });
  }
}
