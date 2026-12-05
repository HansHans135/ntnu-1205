// 現實戰利品：專注結束後拍下桌上的一樣東西，AI 幫它取一個寶物名字，再畫成遊戲風格的收藏品（或照原樣摳圖）。
// 先用視覺模型辨識並和玩家已經有的收藏比對，認出是同一類東西就直接 +1，不再花錢生圖。
// 圖片只接受 JPEG data URL；已有收藏只收 id／名字／key 三個短字串。

import { readJson, send } from './_lib/http.js';
import { cleanImage, openrouter } from './wanted-poster.js';
import { isChinese } from './_lib/lang.js';

const DEFAULT_TEXT_MODEL = 'anthropic/claude-sonnet-5.5';
const DEFAULT_IMAGE_MODEL = 'google/gemini-3-pro-image';
const MAX_KNOWN = 80;

const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f"`\\]/g, '').trim().slice(0, n) : '');
export const cleanKey = v => str(v, 40).toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/\s+/g, ' ').trim();

// 前端送來的已有收藏，只留看得懂的格式
export function cleanKnown(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_KNOWN)
    .map(k => ({ id: str(k?.id, 24).replace(/[^\w-]/g, ''), name: str(k?.name, 12), key: cleanKey(k?.key) }))
    .filter(k => k.id && k.key);
}

export function identifyPrompt(known) {
  const list = known.length ? known.map(k => `- ${k.id}｜${k.name}｜${k.key}`).join('\n') : '（還沒有任何收藏）';
  return `你在幫一款專注遊戲鑑定「現實戰利品」。玩家專心工作完，拍下書桌上的一樣東西，遊戲裡的小偷把它當成寶物偷回家。
請看照片中最主要的那一樣物品，用繁體中文回答：
1. key：這個物品是什麼的英文通用名詞，小寫、1～3 個字，例如 "coffee mug"、"pencil"、"water bottle"、"cat"
2. name：把它包裝成誇張的寶物名字，3～8 個字，例如馬克杯叫「不眠者聖杯」
3. desc：一句好笑的收藏說明，不超過 22 個字，不要用引號、不要用 emoji
4. match：如果它和下面玩家已經有的收藏是同一類東西（同一種物品，就算顏色、角度、品牌不同也算），填那一件的 id；不是就填 null

玩家已有的收藏（id｜名字｜key）：
${list}

照片裡如果看不出明確的物品，key 填 "mystery"。只回傳 JSON：{"key":"…","name":"…","desc":"…","match":null}`;
}

export function relicPrompt(style) {
  if (style === 'cutout') {
    return `Cut out the single main object from this photo. Keep the object exactly as it looks in the photo (same shape, colors, labels and details), just isolate it cleanly and center it.
Place it on a perfectly flat pure white background (#FFFFFF), no shadow, no floor, no other objects, no text. Square image, the object fills about 75% of the frame.`;
  }
  return `Turn the single main object in this photo into a treasure item icon for a moody heist video game.
Keep it clearly recognizable as the same object (same shape and main colors), but render it as a polished, slightly exaggerated collectible: painterly game-art style, soft rim light in warm gold, a few sparkles, looks precious and a bit funny.
Centered, object fills about 75% of the frame, isolated on a perfectly flat pure white background (#FFFFFF), no shadow on the background, no pedestal, no text, no frame. Square image.`;
}

async function identify(key, image, known) {
  const data = await openrouter(key, {
    model: process.env.OPENROUTER_MODEL || DEFAULT_TEXT_MODEL,
    max_tokens: 800,
    temperature: 0.8,
    messages: [{ role: 'user', content: [{ type: 'text', text: identifyPrompt(known) }, { type: 'image_url', image_url: { url: image } }] }],
  }, 25000);
  const text = data.choices?.[0]?.message?.content || '';
  const j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  const out = { key: cleanKey(j.key) || 'mystery', name: str(j.name, 10), desc: str(j.desc, 28), match: null };
  // 名字和說明要是中文；模型回英文就當作鑑定失敗，前端會改用離線名字
  if (!isChinese(out.name) || !isChinese(out.desc)) throw new Error('not chinese');
  // match 只能是清單裡的 id；模型沒填但 key 一模一樣也算同一類
  out.match = known.find(k => k.id === j.match)?.id || known.find(k => k.key === out.key && out.key !== 'mystery')?.id || null;
  return out;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return send(res, 503, { error: 'OPENROUTER_API_KEY not set' });
  let raw;
  try {
    raw = await readJson(req, 500_000);
  } catch {
    return send(res, 400, { error: 'bad json' });
  }
  const image = cleanImage(raw.image);
  if (!image) return send(res, 400, { error: 'image required' });
  const style = raw.style === 'cutout' ? 'cutout' : 'art';

  let info;
  try {
    info = await identify(key, image, cleanKnown(raw.known));
  } catch (e) {
    return send(res, 502, { error: `identify: ${e.message || e}` });
  }
  if (info.match) return send(res, 200, info);
  if (!info.name) info.name = '神秘的桌上之物';
  try {
    const data = await openrouter(key, {
      model: process.env.OPENROUTER_IMAGE_MODEL || DEFAULT_IMAGE_MODEL,
      modalities: ['image', 'text'],
      image_config: { aspect_ratio: '1:1' },
      max_tokens: 8000, // 不設的話 OpenRouter 會照模型最大輸出預估花費，餘額不多時直接回 402
      messages: [{ role: 'user', content: [{ type: 'text', text: relicPrompt(style) }, { type: 'image_url', image_url: { url: image } }] }],
    }, 90000);
    const out = data.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (!out?.startsWith('data:image/')) return send(res, 200, { error: 'no image', ...info });
    return send(res, 200, { ...info, image: out, model: data.model });
  } catch (e) {
    // 生圖失敗還是回 200：前面有 Cloudflare 的話 5xx 的內容會被換成它的錯誤頁，前端就拿不到 AI 取好的名字
    return send(res, 200, { error: String(e.message || e), ...info });
  }
}
