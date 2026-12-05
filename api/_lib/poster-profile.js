// 通緝令個性化：依這場的玩法（最大破綻、被抓次數、commit、作案時段）挑海報風格，再加一點隨機。
// 純函式、沒有 Node 專用程式：伺服器（api/wanted-poster.js）與前端離線版（src/services/wanted.js）共用，
// 同一個 seed 會得到同一份設定，前後端畫出來的主題一致。

// paper / ink / accent / photo 是離線 Canvas 版用的配色與照片濾鏡
export const THEMES = {
  // ── 依玩法觸發 ──
  legend: {
    name: '傳說大盜', header: 'LEGEND', sub: 'S 級通緝',
    style: 'a luxurious art-deco heist-movie poster: matte black card with embossed gold-foil linework, champagne highlights, a single dramatic spotlight, the feel of an invitation to the heist of the century',
    paper: '#111014', ink: '#e2bd63', accent: '#f6dc96', photo: 'grayscale(1) contrast(1.2) sepia(0.4)',
  },
  hacker: {
    name: '賽博懸賞', header: 'BOUNTY', sub: '數位通緝',
    style: 'a cyberpunk holographic bounty notice: dark glass terminal UI, neon green and magenta glow, scanlines, glitch artifacts, code rain, the suspect rendered as a hologram',
    paper: '#05110b', ink: '#5cff9d', accent: '#ff3fa4', photo: 'grayscale(1) sepia(1) hue-rotate(80deg) saturate(3) contrast(1.2)',
  },
  missing: {
    name: '尋人啟事', header: 'MISSING', sub: '尋人啟事',
    style: 'a home-made "missing person" flyer taped to a rainy street lamppost: photocopied paper, a wonky laser-printed photo, red marker circles, tear-off phone-number tabs at the bottom, wet streaks, humorous and slightly pathetic',
    paper: '#f1eee6', ink: '#1b1b1b', accent: '#d0202a', photo: 'grayscale(1) contrast(1.4) brightness(1.05)',
  },
  tabloid: {
    name: '八卦週刊', header: 'EXCLUSIVE', sub: '獨家直擊',
    style: 'a loud celebrity gossip tabloid magazine cover: paparazzi flash photo, bold yellow and red headline boxes, starburst stickers, "exclusive" banners, cheeky sensational tone',
    paper: '#ffe24a', ink: '#141414', accent: '#e3002b', photo: 'contrast(1.25) saturate(1.3)',
  },
  concert: {
    name: '擾民巡演', header: 'LIVE TONIGHT', sub: '深夜擾民巡迴演唱會',
    style: 'a 1980s punk gig poster: xerox collage, ransom-note cut-out letters, hot pink and black, torn tape, halftone grit, the suspect posed like the lead singer',
    paper: '#ececec', ink: '#121212', accent: '#ff2d77', photo: 'grayscale(1) contrast(1.8) brightness(1.1)',
  },
  error: {
    name: '系統錯誤', header: 'FATAL ERROR', sub: '偵測到分心.exe',
    style: 'a retro 1990s desktop operating-system error dialog blown up to poster size: grey bevelled windows, pixel fonts, a blue title bar, cascading duplicate pop-ups, a pixelated cursor, the suspect photo inside a window',
    paper: '#c3c3c3', ink: '#000000', accent: '#000a84', photo: 'contrast(1.1) saturate(0.8)',
  },
  midnight: {
    name: '午夜場', header: 'MIDNIGHT', sub: '午夜場',
    style: 'a 1950s film-noir midnight-screening movie poster: deep indigo night, venetian-blind shadows, rain on glass, a crescent moon, painted illustration style',
    paper: '#0e1124', ink: '#ece4cf', accent: '#7fa8ff', photo: 'grayscale(1) contrast(1.3) brightness(0.9)',
  },
  // ── 隨機池：通緝令 ──
  western: {
    name: '西部通緝', header: 'WANTED', sub: '通 緝',
    style: 'an aged sepia old-west wanted poster on worn, nail-pinned paper with a museum-heist twist: dark vignette, subtle spotlight, faint vault and laser motifs',
    paper: '#d8c39a', ink: '#2a1d10', accent: '#7a1f12', photo: 'sepia(0.85) contrast(1.1) brightness(0.95)',
  },
  showa: {
    name: '昭和號外', header: '號外', sub: '怪盜現身',
    style: 'a Showa-era Japanese newspaper extra edition (gogai): dense vertical columns, halftone photo, bold red-and-black headline blocks, slightly crumpled newsprint',
    paper: '#eee5cf', ink: '#1a1a1a', accent: '#b3121b', photo: 'grayscale(1) contrast(1.35)',
  },
  ukiyoe: {
    name: '浮世繪', header: '御尋者', sub: '通 緝',
    style: 'an Edo-period ukiyo-e woodblock print wanted notice: flat indigo and vermilion inks, washi paper texture, stylized waves and clouds, the suspect drawn as a kabuki-style portrait, red seal stamps',
    paper: '#efe2c4', ink: '#1f2b47', accent: '#c13a2b', photo: 'sepia(0.5) contrast(1.15) saturate(0.6)',
  },
  dossier: {
    name: '機密檔案', header: 'TOP SECRET', sub: '機密檔案',
    style: 'a classified intelligence dossier spread on a desk: manila folder, paper-clipped surveillance photo, black redaction bars, "TOP SECRET" stamps, coffee ring, typewriter text',
    paper: '#e7e0cd', ink: '#202020', accent: '#a3101a', photo: 'grayscale(1) contrast(1.2)',
  },
  hkfilm: {
    name: '港片海報', header: '怪盜', sub: '本週強檔',
    style: 'a hand-painted 1980s Hong Kong action-movie poster: dramatic airbrushed portrait, explosions and neon city skyline, gold and red brush-stroke Chinese title calligraphy, cast-list strip at the bottom',
    paper: '#1a0c09', ink: '#ffd34a', accent: '#e8392e', photo: 'contrast(1.25) saturate(1.4) sepia(0.2)',
  },
  // ── 逮捕通知單 ──
  booking: {
    name: '警局檔案', header: 'ARRESTED', sub: '逮捕通知單',
    style: 'a film-noir police booking document: official museum-security form on off-white paper, red "CAUGHT" rubber stamp, typewriter fields, paper clip, fingerprint box, mugshot with a height-chart background',
    paper: '#ece6d6', ink: '#22201c', accent: '#b2181f', photo: 'grayscale(1) contrast(1.2)',
  },
  headline: {
    name: '頭版新聞', header: '大盜落網', sub: '本報訊',
    style: 'the front page of a big-city morning newspaper: giant headline, grainy flash photo of the arrest, column text, masthead and date line, newsprint texture',
    paper: '#efe9db', ink: '#111111', accent: '#9b1118', photo: 'grayscale(1) contrast(1.45)',
  },
  courtroom: {
    name: '法庭素描', header: 'ON TRIAL', sub: '法庭素描',
    style: 'a courtroom sketch in chalk pastel and charcoal on toned paper: loose expressive strokes, the suspect at the defendant table, a judge silhouette and gavel, sketch-artist signature',
    paper: '#e9dfcf', ink: '#3a2e28', accent: '#8d3b2a', photo: 'grayscale(0.6) sepia(0.4) contrast(1.1)',
  },
};

const WANTED_POOL = ['western', 'showa', 'ukiyoe', 'dossier', 'hkfilm'];
const ARREST_POOL = ['booking', 'headline', 'courtroom'];
const BEHAVIOR_CHANCE = 0.75; // 符合玩法的主題出現機率，其餘隨機，常玩的人也會有驚喜

const ARTIFACTS = [
  ['青花瓷瓶', 'a blue-and-white Ming porcelain vase'],
  ['翡翠原石', 'a glowing raw emerald'],
  ['黃金王冠', 'a jeweled golden crown'],
  ['黃金面具', 'an ancient golden funeral mask'],
  ['寶石彩蛋', 'a jeweled Faberge-style egg'],
];

const ALIASES = {
  phone: ['螢幕幽靈', '藍光怪盜', '低頭大盜', '指尖滑行者'],
  away: ['空椅子先生', '神隱怪盜', '茶水間遊俠', '來去無蹤'],
  noise: ['噪音怪盜', '深夜鼓手', '回音大盜', '吵鬧的影子'],
  appSwitch: ['分頁遊俠', '視窗跳跳虎', '多工怪盜', 'Alt-Tab 大師'],
  commit: ['程式碼竊賊', 'Commit 怪盜', '綠格子大盜'],
  clean: ['無聲之影', '午夜白狐', '靜默大師', '空氣怪盜'],
};

// mulberry32：小而穩定的種子亂數
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const int = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));

// 前端送來的作案情境，只收數字
export function cleanContext(c = {}) {
  return { hour: int(c.hour, 23), minute: int(c.minute, 59), streak: int(c.streak, 999), seed: int(c.seed, 999_999) };
}

export function worstDistraction(s) {
  const [k, v] = Object.entries(s.distractSec).sort((a, b) => b[1] - a[1])[0] || [];
  return v > 0 ? { key: k, sec: v } : null;
}

// 危險等級：越專心越危險（對金庫來說）
export function dangerGrade(s) {
  const total = Object.values(s.distractSec).reduce((a, b) => a + b, 0);
  const share = total / Math.max(1, s.elapsedSec || s.focusSec + total);
  if (s.caught === 0 && share < 0.03) return 'S';
  if (s.caught <= 1 && share < 0.1) return 'A';
  if (share < 0.25) return 'B';
  if (share < 0.45) return 'C';
  return 'D';
}

function period(h) {
  if (h < 5) return ['深夜', 'deep-night, moonlit'];
  if (h < 9) return ['清晨', 'pale early-morning'];
  if (h < 12) return ['上午', 'bright morning'];
  if (h < 18) return ['午後', 'warm late-afternoon'];
  return ['夜晚', 'evening, lamplit'];
}

// s：sanitize 過的統計；kind：wanted | arrest；ctx：cleanContext 過的情境
export function buildProfile(s, kind, ctx) {
  const rand = rng(ctx.seed * 7919 + 17);
  const pick = arr => arr[Math.floor(rand() * arr.length)];
  const worst = worstDistraction(s);
  const big = worst && worst.sec >= 8 ? worst.key : null;
  const grade = dangerGrade(s);

  let behavior = null;
  if (kind === 'arrest') {
    if (big === 'phone') behavior = 'tabloid';
  } else if (grade === 'S') {
    behavior = 'legend';
  } else if (s.commits > 0) {
    behavior = 'hacker';
  } else if (big) {
    behavior = { phone: 'tabloid', away: 'missing', noise: 'concert', appSwitch: 'error' }[big];
  } else if (ctx.hour < 5) {
    behavior = 'midnight';
  }
  const roll = rand();
  // 傳說等級是玩家贏來的，一定給
  const theme = behavior && (behavior === 'legend' || roll < BEHAVIOR_CHANCE)
    ? behavior
    : pick(kind === 'arrest' ? ARREST_POOL : WANTED_POOL);

  const aliasKey = s.commits > 0 && rand() < 0.5 ? 'commit' : worst ? worst.key : 'clean';
  const [artifact, artifactEn] = pick(ARTIFACTS);
  const [periodZh, periodEn] = period(ctx.hour);
  return {
    theme,
    themeName: THEMES[theme].name,
    grade,
    caseNo: `FT-${String(ctx.seed % 10000).padStart(4, '0')}`,
    artifact,
    artifactEn,
    time: `${periodZh} ${String(ctx.hour).padStart(2, '0')}:${String(ctx.minute).padStart(2, '0')}`,
    periodEn,
    streak: ctx.streak,
    alias: pick(ALIASES[aliasKey]),
  };
}

// 海報上那一行小字：危險等級・案件編號・作案時間（・連續天數）
export function profileLine(p) {
  return [`危險等級 ${p.grade}`, `案件 ${p.caseNo}`, `作案 ${p.time}`, p.streak >= 2 ? `連續作案第 ${p.streak} 天` : null]
    .filter(Boolean).join('・');
}
