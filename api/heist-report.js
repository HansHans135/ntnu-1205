// AI 行動戰報：用 OpenRouter 產生。API key 只在這裡從環境變數讀取，前端拿不到。
// 只接受數字與白名單字串，避免使用者把任意文字塞進 prompt。

import { readJson, send } from './_lib/http.js';
import { isChinese } from './_lib/lang.js';

const DEFAULT_MODEL = 'anthropic/claude-sonnet-5.5';
const MODES = { camera: '鏡頭模式', phone: '手機蓋下模式', demo: '示範模式' };
const DISTRACT = { phone: '手機', appSwitch: '切換 App', away: '離開座位', noise: '噪音' };

const num = (v, max = 1e6) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));

export function sanitize(b = {}) {
  const d = b.distractSec || {};
  return {
    success: b.success === true,
    busted: b.success !== true && b.busted === true,
    mode: MODES[b.mode] ? b.mode : 'demo',
    goalSec: num(b.goalSec, 36000),
    focusSec: num(b.focusSec, 36000),
    elapsedSec: num(b.elapsedSec, 86400),
    caught: num(b.caught, 999),
    commits: num(b.commits, 999),
    lockpicksUsed: num(b.lockpicksUsed, 999),
    coins: num(b.coins, 1e6),
    maxSuspicion: num(b.maxSuspicion, 100),
    longestStreakSec: num(b.longestStreakSec, 36000),
    distractSec: Object.fromEntries(Object.keys(DISTRACT).map(k => [k, num(d[k], 86400)])),
  };
}

function prompt(s) {
  const distract = Object.entries(s.distractSec).filter(([, v]) => v > 0).map(([k, v]) => `${DISTRACT[k]} ${v} 秒`).join('、') || '無';
  return `你是一部黑色電影風格的盜賊片旁白。玩家在現實中專心讀書或工作，遊戲裡的小偷才能潛入金庫；玩家一分心，警衛就會起疑。
請根據以下這場行動的數據，用繁體中文寫一段 4～6 句的「行動戰報」，語氣冷靜、帶點幽默和電影感，像是老大在點評手下。
要點：提到是否成功、被抓次數、最大的破綻（分心類型）、最長連續專注時間，最後給一句下次行動的建議。${s.busted ? `
這場的重點：玩家在專注途中對鏡頭比了「67」手勢（網路迷因，兩手掌心朝上一上一下），被警衛當場抓包、按在地上打，押到刑場綁上十字架鞭打，行動被強制結束。戰報一定要以這件事為主軸狠狠調侃。` : ''}
不要用條列、不要用 emoji、不要加標題、不要用引號包整段，總長不超過 180 字。

數據：
- 結果：${s.success ? '成功打開金庫' : s.busted ? '比 67 手勢被抓包，押赴刑場鞭打' : '中途撤退'}
- 模式：${MODES[s.mode]}
- 目標專注：${Math.round(s.goalSec / 60)} 分鐘；實際累積專注：${s.focusSec} 秒；行動總時間：${s.elapsedSec} 秒
- 被警衛發現：${s.caught} 次；最高懷疑度：${s.maxSuspicion}
- 分心累計：${distract}
- 最長連續專注：${s.longestStreakSec} 秒
- 途中 commit：${s.commits} 次；用掉開鎖器：${s.lockpicksUsed} 支
- 帶回金幣：${s.coins}`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return send(res, 503, { error: 'OPENROUTER_API_KEY not set' });
  let body;
  try {
    body = sanitize(await readJson(req));
  } catch {
    return send(res, 400, { error: 'bad json' });
  }
  try {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://focus-thief.vercel.app',
        'X-Title': 'Focus Thief',
      },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL || DEFAULT_MODEL,
        max_tokens: 500,
        temperature: 0.9,
        messages: [{ role: 'user', content: prompt(body) }],
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return send(res, 502, { error: `openrouter ${r.status}` });
    const data = await r.json();
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) return send(res, 502, { error: 'empty completion' });
    if (!isChinese(text)) return send(res, 502, { error: 'not chinese' }); // 前端會改用模板
    return send(res, 200, { text, model: data.model });
  } catch (e) {
    return send(res, 502, { error: String(e.message || e) });
  }
}
