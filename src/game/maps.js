// 地圖：關卡配置都一樣（窗戶、展示台、雕像、掩體的位置不變，玩法與判定完全相同），
// 換的是天空、遠景、天氣、室內飄浮物、牆面裝飾、窗戶形狀、地板花紋、配色、展示的文物和整體調色。
// render.js 用 theme 畫場景（renderer.setMap(theme)），商店用 name／desc／price。
//
// theme 欄位（每張地圖都要有全部的欄位，沒用到就給空字串或空陣列）：
//   sky        天空漸層 [上, 中, 下]（海底地圖就是海水的顏色）
//   orb        天上的主角：moon 月亮／sun 夕陽／earth 地球／none
//   skyline    遠景：city 城市／mountains 山／sea 海底／forest 森林／volcano 火山／none；cityLights 城市窗燈顏色
//   stars      星星數量；aurora 是否有極光；fog 地平線霧的顏色（'r,g,b'，空字串＝沒有霧）
//   weather    窗外天氣：rain 雨／snow 雪／sakura 櫻花／leaves 落葉／embers 火星／bubbles 氣泡／fireflies 螢火蟲／lanterns 天燈／none
//   lightning  會不會打雷
//   ambient    室內飄浮物（整個展廳都看得到）：sakura／leaves／embers／bubbles／fireflies，空字串＝沒有
//   window     窗形：arch 拱窗／rect 長窗／round 圓窗／gothic 尖拱／hex 六角窗
//   light      窗外照進來的光（'r,g,b'）；warm 展示台投射燈；glass 玻璃與雨絲的顏色
//   wall       牆面漸層 [上, 中, 下]；pilaster 壁柱；trim 壁柱飾帶；frame 窗框與窗台；wainscot 護牆板
//   decor      牆面裝飾：lanterns 燈籠／banners 長旗／shelves 書架／neon 霓虹招牌，空字串＝沒有
//   decorColors 裝飾的顏色（'r,g,b'，輪流用）；signs 霓虹招牌上的字（輪流用）
//   floor      地板漸層 [上, 下]（'r,g,b'）；floorStyle 地板花紋：tiles 棋盤格／planks 木地板／grid 發光格線，空字串＝磁磚接縫
//   grade      整體調色（soft-light 疊色）
//   artifacts  五個展示台上的文物（kind 見 src/services/loot.js）
//   lines      這張地圖警衛專屬的自言自語（會混進 src/game/chatter.js 的平常台詞）

export const MAPS = [
  {
    id: 'museum', name: '午夜美術館', desc: '雨夜裡的美術館，一切開始的地方。', price: 0,
    theme: {
      sky: ['#04070f', '#0b1424', '#1a2333'], orb: 'moon', skyline: 'city', cityLights: ['255,200,120', '170,210,255'],
      stars: 0, aurora: false, fog: '60,80,110', weather: 'rain', lightning: true, ambient: '', window: 'arch',
      light: '200,222,255', warm: '255,206,140', glass: '160,190,240',
      wall: ['#0a0e17', '#0d121d', '#0b0f18'], pilaster: '#0f1420', trim: '#141a28', frame: '#1b2333', wainscot: '#0a0e16',
      decor: '', decorColors: [], signs: [],
      floor: ['18,24,38', '8,11,18'], floorStyle: '', grade: 'rgba(30,70,110,0.35)',
      artifacts: ['vase', 'gem', 'crown', 'mask', 'egg'],
      lines: ['這幅畫一張好幾億，我一個月才三萬。', '雨好大，等等騎車回家又要濕了。', '打雷了……我才不怕呢。'],
    },
  },
  {
    id: 'bank', name: '黃金銀行', desc: '黃昏的金融大樓，金條就躺在玻璃櫃裡。', price: 120,
    theme: {
      sky: ['#140b1e', '#4a2440', '#b0603e'], orb: 'sun', skyline: 'city', cityLights: ['255,210,140', '255,170,100'],
      stars: 0, aurora: false, fog: '220,130,90', weather: 'none', lightning: false, ambient: '', window: 'rect',
      light: '255,200,140', warm: '255,190,110', glass: '255,200,150',
      wall: ['#1c130b', '#26190e', '#150d07'], pilaster: '#2e1f11', trim: '#4a3416', frame: '#4f3818', wainscot: '#1d130a',
      decor: '', decorColors: [], signs: [],
      floor: ['44,30,16', '14,9,5'], floorStyle: 'tiles', grade: 'rgba(130,75,20,0.32)',
      artifacts: ['gold', 'crown', 'gem', 'gold', 'egg'],
      lines: ['拿一條金條應該不會被發現吧？開玩笑的。', '銀行的冷氣比我家還強。', '夕陽好美，可惜我要上夜班。'],
    },
  },
  {
    id: 'palace', name: '紫禁古宮', desc: '雪夜的朱紅宮殿，紅燈籠一路掛到大殿。', price: 200,
    theme: {
      sky: ['#05060f', '#121a30', '#2c2638'], orb: 'moon', skyline: 'mountains', cityLights: [],
      stars: 60, aurora: false, fog: '130,120,160', weather: 'snow', lightning: false, ambient: '', window: 'round',
      light: '255,228,200', warm: '255,170,110', glass: '255,215,180',
      wall: ['#1e0707', '#2c0b0b', '#170505'], pilaster: '#3d0e0e', trim: '#6a4614', frame: '#5c3c12', wainscot: '#1b0606',
      decor: 'lanterns', decorColors: ['214,46,40'], signs: [],
      floor: ['34,22,16', '10,6,4'], floorStyle: '', grade: 'rgba(120,30,30,0.3)',
      artifacts: ['vase', 'jade', 'crown', 'mask', 'jade'],
      lines: ['雪下這麼大，來碗熱湯圓多好。', '聽說半夜會有格格出來散步……', '這玉璧比我的命還值錢。'],
    },
  },
  {
    id: 'nightmarket', name: '夜市大街', desc: '霓虹招牌閃個不停的夜市，寶物就藏在攤位後面。', price: 250,
    theme: {
      sky: ['#0a0612', '#2a1030', '#5a2440'], orb: 'none', skyline: 'city', cityLights: ['255,200,120', '255,120,160'],
      stars: 0, aurora: false, fog: '255,140,120', weather: 'none', lightning: false, ambient: '', window: 'rect',
      light: '255,190,140', warm: '255,170,100', glass: '255,200,170',
      wall: ['#160b0b', '#1f0f0d', '#120808'], pilaster: '#2a1210', trim: '#5a2a14', frame: '#4a2416', wainscot: '#140808',
      decor: 'neon', decorColors: ['255,90,120', '255,200,80', '90,220,255'], signs: ['夜市', '雞排', '珍奶', '臭豆腐', '大腸包小腸'],
      floor: ['40,24,20', '12,7,6'], floorStyle: 'tiles', grade: 'rgba(140,50,40,0.32)',
      artifacts: ['egg', 'meat', 'trophy', 'mask', 'gold'],
      lines: ['臭豆腐的味道飄過來了，好餓。', '老闆，大腸包小腸一份不要辣！', '夜市人這麼多，小偷應該很好混進來吧。'],
    },
  },
  {
    id: 'lab', name: '霓虹實驗室', desc: '賽博都市的地下實驗室，雨裡全是霓虹燈。', price: 300,
    theme: {
      sky: ['#05020c', '#1a0830', '#3a0d48'], orb: 'none', skyline: 'city', cityLights: ['80,255,240', '255,80,200'],
      stars: 0, aurora: false, fog: '200,60,220', weather: 'rain', lightning: false, ambient: '', window: 'rect',
      light: '120,255,240', warm: '190,120,255', glass: '120,255,240',
      wall: ['#070a12', '#0a1119', '#060810'], pilaster: '#0d1822', trim: '#13303c', frame: '#18404c', wainscot: '#071119',
      decor: 'neon', decorColors: ['80,255,240', '255,80,200'], signs: ['LAB-7', '危險', 'NO.42', '機密'],
      floor: ['12,24,34', '3,6,10'], floorStyle: 'grid', grade: 'rgba(70,20,120,0.36)',
      artifacts: ['chip', 'gem', 'egg', 'chip', 'gem'],
      lines: ['這些晶片比我的薪水還值錢。', '霓虹燈閃得我眼睛好痠。', '實驗室的宵夜只有能量飲料……'],
    },
  },
  {
    id: 'skylantern', name: '平溪天燈', desc: '山谷裡的老車站倉庫，窗外滿天天燈，螢火蟲飛進屋裡。', price: 350,
    theme: {
      sky: ['#03050d', '#0d1530', '#2a2440'], orb: 'moon', skyline: 'mountains', cityLights: [],
      stars: 90, aurora: false, fog: '255,170,110', weather: 'lanterns', lightning: false, ambient: 'fireflies', window: 'arch',
      light: '255,210,160', warm: '255,180,110', glass: '255,210,170',
      wall: ['#120d0a', '#1a120d', '#0e0a07'], pilaster: '#241810', trim: '#3c2814', frame: '#3a2716', wainscot: '#100b07',
      decor: 'banners', decorColors: ['200,60,50', '210,160,60'], signs: [],
      floor: ['36,26,18', '10,7,5'], floorStyle: 'planks', grade: 'rgba(120,70,30,0.3)',
      artifacts: ['scroll', 'jade', 'vase', 'watch', 'mask'],
      lines: ['天燈上寫「準時下班」，希望老天爺看得到。', '平溪線一小時才一班車，錯過就要等好久。', '天燈飛那麼高，會不會掉到別人家屋頂？'],
    },
  },
  {
    id: 'maple', name: '楓紅山寺', desc: '滿山楓葉的山寺，落葉一路飄進大殿。', price: 380,
    theme: {
      sky: ['#07050a', '#1d1220', '#40242a'], orb: 'moon', skyline: 'forest', cityLights: [],
      stars: 30, aurora: false, fog: '200,120,80', weather: 'leaves', lightning: false, ambient: 'leaves', window: 'round',
      light: '255,200,160', warm: '255,170,110', glass: '255,200,170',
      wall: ['#130c08', '#1b110b', '#0e0906'], pilaster: '#25160d', trim: '#4a2e14', frame: '#3c2614', wainscot: '#100a06',
      decor: 'lanterns', decorColors: ['255,176,96'], signs: [],
      floor: ['40,28,18', '11,8,5'], floorStyle: 'planks', grade: 'rgba(150,70,30,0.3)',
      artifacts: ['jade', 'scroll', 'vase', 'watch', 'mask'],
      lines: ['楓葉掉了滿地，明天又要掃了。', '師父說心靜才能專注，我只想睡覺。', '晚上的鐘聲有點嚇人……'],
    },
  },
  {
    id: 'aquarium', name: '深海水族館', desc: '海底隧道裡的水族館，圓窗外有魚群游過。', price: 400,
    theme: {
      sky: ['#01141f', '#03304a', '#05506a'], orb: 'none', skyline: 'sea', cityLights: [],
      stars: 0, aurora: false, fog: '20,120,150', weather: 'bubbles', lightning: false, ambient: 'bubbles', window: 'round',
      light: '120,230,255', warm: '140,220,255', glass: '150,230,255',
      wall: ['#04111a', '#061a24', '#030d14'], pilaster: '#082230', trim: '#0e3a48', frame: '#124656', wainscot: '#04121a',
      decor: '', decorColors: [], signs: [],
      floor: ['14,36,46', '4,10,14'], floorStyle: 'tiles', grade: 'rgba(20,90,120,0.36)',
      artifacts: ['gem', 'egg', 'crown', 'vase', 'gem'],
      lines: ['那條魚一直盯著我看……牠不會去告密吧？', '鯊魚缸的玻璃應該很厚吧，應該吧。', '水族館的冷氣好冷，像真的在海底。'],
    },
  },
  {
    id: 'space', name: '軌道太空站', desc: '繞著地球轉的太空站，舷窗外就是整顆藍色星球。', price: 450,
    theme: {
      sky: ['#000003', '#02030a', '#060918'], orb: 'earth', skyline: 'none', cityLights: [],
      stars: 320, aurora: false, fog: '', weather: 'none', lightning: false, ambient: '', window: 'round',
      light: '200,220,255', warm: '210,232,255', glass: '170,200,255',
      wall: ['#0e1116', '#161b23', '#0b0e13'], pilaster: '#1c222c', trim: '#2a3340', frame: '#323d4b', wainscot: '#0f1319',
      decor: '', decorColors: [], signs: [],
      floor: ['26,32,42', '8,10,14'], floorStyle: 'grid', grade: 'rgba(40,60,95,0.3)',
      artifacts: ['gem', 'egg', 'chip', 'gem', 'crown'],
      lines: ['在太空吃泡麵，湯會飄起來……', '從這裡看，家就在那顆藍色的球上。', '太空站的宵夜只有牙膏狀的咖哩。'],
    },
  },
  {
    id: 'library', name: '古堡圖書館', desc: '雷雨夜的古堡圖書館，尖拱窗下全是書。', price: 500,
    theme: {
      sky: ['#04040a', '#0d0f1c', '#1c1d2c'], orb: 'moon', skyline: 'mountains', cityLights: [],
      stars: 40, aurora: false, fog: '90,90,120', weather: 'rain', lightning: true, ambient: '', window: 'gothic',
      light: '190,200,255', warm: '255,190,120', glass: '170,180,230',
      wall: ['#0d0a0a', '#130e0d', '#0a0707'], pilaster: '#1c1412', trim: '#2e2018', frame: '#2a1e17', wainscot: '#0c0807',
      decor: 'shelves', decorColors: ['140,40,40', '40,70,120', '60,100,60', '150,110,50', '90,60,110'], signs: [],
      floor: ['30,22,18', '9,6,5'], floorStyle: 'planks', grade: 'rgba(70,50,90,0.3)',
      artifacts: ['scroll', 'watch', 'crown', 'scroll', 'gem'],
      lines: ['這本書我借了三年還沒還……', '圖書館裡要安靜，連小偷也一樣。', '打雷的時候，書架上的書好像在偷看我。'],
    },
  },
  {
    id: 'sakura', name: '櫻花古城', desc: '月光下的古城，櫻花瓣從窗外一路飄進來。', price: 550,
    theme: {
      sky: ['#06050f', '#1a1630', '#3a2a44'], orb: 'moon', skyline: 'mountains', cityLights: [],
      stars: 50, aurora: false, fog: '230,170,200', weather: 'sakura', lightning: false, ambient: 'sakura', window: 'rect',
      light: '255,220,235', warm: '255,190,170', glass: '255,215,230',
      wall: ['#140b0e', '#1c1015', '#0f080b'], pilaster: '#261419', trim: '#4a2a2a', frame: '#3a2024', wainscot: '#12090c',
      decor: 'banners', decorColors: ['170,30,40', '34,30,44'], signs: [],
      floor: ['38,26,28', '10,7,8'], floorStyle: 'planks', grade: 'rgba(140,60,100,0.28)',
      artifacts: ['vase', 'scroll', 'mask', 'jade', 'crown'],
      lines: ['櫻花飄進來了，打掃阿姨明天會哭。', '城主的寶物就在前面……走路要輕。', '月光下的櫻花，好想拍一張打卡。'],
    },
  },
  {
    id: 'chalet', name: '雪山別墅', desc: '極光下的木造山屋，壁爐的火光照著收藏品。', price: 600,
    theme: {
      sky: ['#020812', '#0a1a30', '#1c3552'], orb: 'moon', skyline: 'mountains', cityLights: [],
      stars: 120, aurora: true, fog: '150,190,220', weather: 'snow', lightning: false, ambient: '', window: 'rect',
      light: '190,232,255', warm: '255,180,110', glass: '200,232,255',
      wall: ['#150c07', '#20140b', '#110905'], pilaster: '#2c1b0e', trim: '#3a2711', frame: '#3e2a15', wainscot: '#170e07',
      decor: '', decorColors: [], signs: [],
      floor: ['40,28,18', '12,8,5'], floorStyle: 'planks', grade: 'rgba(90,55,25,0.26)',
      artifacts: ['vase', 'egg', 'mask', 'crown', 'gem'],
      lines: ['壁爐好暖，好想睡……不行，要撐住。', '極光好美，可惜我要上班。', '好想吃一碗薑母鴨。'],
    },
  },
  {
    id: 'volcano', name: '火山秘密基地', desc: '蓋在活火山裡的反派基地，六角窗外是熔岩，空氣裡都是火星。', price: 700,
    theme: {
      sky: ['#080202', '#250806', '#5a1a0a'], orb: 'none', skyline: 'volcano', cityLights: [],
      stars: 0, aurora: false, fog: '255,90,40', weather: 'embers', lightning: false, ambient: 'embers', window: 'hex',
      light: '255,140,80', warm: '255,120,60', glass: '255,150,100',
      wall: ['#120706', '#1a0a08', '#0d0504'], pilaster: '#241008', trim: '#3a1a0c', frame: '#40200e', wainscot: '#100504',
      decor: 'neon', decorColors: ['255,120,40', '255,60,40'], signs: ['DANGER', '高溫注意', 'B1'],
      floor: ['44,20,12', '12,5,3'], floorStyle: 'grid', grade: 'rgba(160,50,20,0.34)',
      artifacts: ['gem', 'gold', 'chip', 'crown', 'gem'],
      lines: ['基地蓋在火山裡，夏天一定熱死。', '老闆說熔岩只是裝飾，我不太信。', '這裡的溫泉蛋倒是超好吃。'],
    },
  },
];

export const mapTheme = id => (MAPS.find(m => m.id === id) || MAPS[0]).theme;
