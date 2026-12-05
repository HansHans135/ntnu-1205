// 警衛自言自語：render.js 在警衛頭上畫對話泡泡（含名字）。每位警衛有名字和個性，平常講自己的台詞；
// 起疑、被抓、放心、被打暈、增援、守在金庫門口時講對應的台詞，個性鮮明的警衛會有自己的版本。
// 只有文字，不出聲，不打擾專心的玩家。純資料＋純函式，方便測試。各地圖專屬的台詞在 src/game/maps.js 的 theme.lines。

// 警衛名冊：每場隨機一位當主警衛，增援警衛依序挑還沒上場的
export const GUARDS = [
  {
    id: 'wang', name: '老王', trait: '貪吃',
    idle: [
      '宵夜要吃鹽酥雞還是滷味……好難選。',
      '巡完這圈就去買雞排，要加辣。',
      '好想喝珍奶，半糖少冰。',
      '泡麵加蛋，是我最後的尊嚴。',
      '這個月的宵夜預算只剩 35 塊……',
      '鹽酥雞裡的九層塔才是靈魂。',
      '凌晨的超商關東煮，最懂我。',
      '今天要不要奢侈一下，蛋餅加起司？',
    ],
    suspicious: ['誰偷吃我的雞排？', '我聞到……不是雞排的味道。'],
    calm: ['一定是太餓了才會眼花。'],
    ko: ['雞排……幫我加辣……', '我只是想吃個宵夜……'],
    arrive: ['雞排還沒吃完就被叫來了……'],
  },
  {
    id: 'chen', name: '小陳', trait: '冷笑話大師',
    idle: [
      '為什麼海是鹹的？因為魚一直在流汗。',
      '電腦為什麼會感冒？因為視窗一直開著。',
      '哪個英文字母水最多？C，因為 sea。',
      '什麼東西越洗越髒？……水。',
      '熊貓最大的願望？拍一張彩色照片。',
      '什麼門永遠關不起來？球門。',
      '小明的媽媽有三個兒子：大毛、二毛，還有……小明啊。',
      '金庫跟我一樣，都很難打開心房。',
      '我跟手電筒一樣，晚上才會發光。',
    ],
    suspicious: ['是誰？我數到三喔！', '出來吧，我保證不講冷笑話。'],
    calm: ['剛剛那個，也算一種冷笑話吧。'],
    ko: ['眼前……好多星星……這個好笑嗎……'],
    arrive: ['聽說這裡需要一點歡笑？'],
  },
  {
    id: 'qiang', name: '阿強', trait: '厭世上班族',
    idle: [
      '老闆說月底加薪，已經說了三年。',
      '腳好痠，這裡為什麼要蓋這麼大……',
      '再撐一下就下班了，再撐一下。',
      '今天的步數應該破兩萬了。',
      '我媽一直問我什麼時候要結婚。',
      '保全的最高境界：保持安全，也保持安靜。',
      '布怕一萬，紙怕萬一。所以我怕夜班。',
    ],
    alarm: ['就是你在偷懶對吧！', '害我又要寫報告了！'],
    calm: ['算了，繼續巡邏。'],
    ko: ['明天……再上班……'],
    arrive: ['換班換班，有什麼狀況？'],
  },
  {
    id: 'ling', name: '美玲', trait: '膽小',
    idle: [
      '這幅畫的眼睛，是不是一直在看我……',
      '手電筒快沒電了，希望今晚平安。',
      '好安靜……安靜到有點可怕。',
      '剛剛那尊雕像是不是動了一下？',
      '其實我也在準備考試，大家一起加油吧。',
    ],
    suspicious: ['我、我好像看到什麼東西……', '是、是誰在那裡？'],
    alarm: ['救命啊！……不對，站住！'],
    calm: ['是老鼠吧……希望是。'],
    arrive: ['我、我來支援了！'],
  },
  {
    id: 'bo', name: '阿伯', trait: '三十年老鳥',
    idle: [
      '想當年，我一個人顧三間博物館。',
      '年輕人，巡邏要用腳，不是用手機。',
      '這行做了三十年，什麼小偷沒看過。',
      '以前哪有什麼監視器，全靠一雙眼睛。',
      '我孫子說我很潮，因為我會用貼圖。',
    ],
    suspicious: ['這招我三十年前就看過了。', '別躲了，老夫看得到。'],
    calm: ['年紀大了，眼睛有點花。'],
    door: ['這扇門，老夫守了三十年。'],
  },
];

// 所有警衛共用的情境台詞；idle 是全部警衛平常台詞的總和（沒指定警衛時用）
export const LINES = {
  idle: GUARDS.flatMap(g => g.idle),
  suspicious: [
    '嗯？剛剛是不是有聲音？',
    '誰在那裡？出來！',
    '我好像看到什麼東西……',
    '奇怪，剛剛好像有人在滑手機？',
    '手機的光……我看到了喔。',
  ],
  alarm: [
    '站住！',
    '抓到了！……咦，人呢？',
    '警報！警報！',
    '這次別想跑！',
  ],
  calm: [
    '大概是風吧。',
    '應該是我想太多了。',
  ],
  ko: [
    '眼前……好多星星……',
    '我是誰……我在哪……',
  ],
  arrive: [
    '我來支援了！',
    '聽說這裡有人在偷懶？',
  ],
  door: [
    '這扇門我守定了。',
    '金庫的密碼……我也不知道。',
    '守在這裡最安全，誰都別想過。',
    '好像有人越來越近了……錯覺吧。',
  ],
};

// 幫一位新上場的警衛挑名字：避開場上已經有的
export function pickGuard(usedIds = [], random = Math.random) {
  const free = GUARDS.filter(g => !usedIds.includes(g.id));
  const list = free.length ? free : GUARDS;
  return list[Math.floor(random() * list.length) % list.length];
}

// 挑一句：避開最近講過的。有指定警衛時，平常講自己的台詞（加上地圖專屬台詞），
// 其他情境優先講自己的版本（權重加倍），再混進共用台詞。recent 會被更新（最多記 8 句）
export function pickLine(kind, { guard = null, extra = [], recent = [], random = Math.random } = {}) {
  const base = LINES[kind] || LINES.idle;
  const own = (guard && guard[kind]) || [];
  let pool;
  if (kind === 'idle' || !LINES[kind]) pool = [...(guard ? guard.idle : LINES.idle), ...extra];
  else pool = [...own, ...own, ...base];
  const fresh = pool.filter(l => !recent.includes(l));
  const list = fresh.length ? fresh : pool;
  const line = list[Math.floor(random() * list.length) % list.length];
  recent.push(line);
  while (recent.length > 8) recent.shift();
  return line;
}
