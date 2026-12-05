// 地圖：關卡配置都一樣（窗戶、展示台、雕像、掩體的位置不變，玩法與判定完全相同），
// 只換天空、天氣、牆面與地板配色、窗戶形狀、展示的文物和整體調色。
// render.js 用 theme 畫場景（renderer.setMap(theme)），商店用 name／desc／price。
//
// theme 欄位：
//   sky       天空漸層 [上, 中, 下]
//   orb       天上的主角：moon 月亮／sun 夕陽／earth 地球／none
//   skyline   遠景：city 城市／mountains 山／none；cityLights 城市窗燈顏色
//   stars     星星數量；aurora 是否有極光；fog 地平線霧的顏色（'r,g,b'，空字串＝沒有霧）
//   weather   窗外天氣：rain 雨／snow 雪／none；lightning 會不會打雷
//   window    窗形：arch 拱窗／rect 長窗／round 圓窗
//   light     窗外照進來的光（'r,g,b'）；warm 展示台投射燈；glass 玻璃與雨絲的顏色
//   wall      牆面漸層 [上, 中, 下]；pilaster 壁柱；trim 壁柱飾帶；frame 窗框與窗台；wainscot 護牆板
//   floor     地板漸層 [上, 下]（'r,g,b'）
//   grade     整體調色（soft-light 疊色）
//   artifacts 五個展示台上的文物（vase gem crown mask egg gold jade chip）
//   lines     這張地圖警衛專屬的自言自語（會混進 src/game/chatter.js 的平常台詞）

export const MAPS = [
  {
    id: 'museum', name: '午夜美術館', desc: '雨夜裡的美術館，一切開始的地方。', price: 0,
    theme: {
      sky: ['#04070f', '#0b1424', '#1a2333'], orb: 'moon', skyline: 'city', cityLights: ['255,200,120', '170,210,255'],
      stars: 0, aurora: false, fog: '60,80,110', weather: 'rain', lightning: true, window: 'arch',
      light: '200,222,255', warm: '255,206,140', glass: '160,190,240',
      wall: ['#0a0e17', '#0d121d', '#0b0f18'], pilaster: '#0f1420', trim: '#141a28', frame: '#1b2333', wainscot: '#0a0e16',
      floor: ['18,24,38', '8,11,18'], grade: 'rgba(30,70,110,0.35)',
      artifacts: ['vase', 'gem', 'crown', 'mask', 'egg'],
      lines: ['這幅畫一張好幾億，我一個月才三萬。', '雨好大，等等騎車回家又要濕了。', '打雷了……我才不怕呢。'],
    },
  },
  {
    id: 'bank', name: '黃金銀行', desc: '黃昏的金融大樓，金條就躺在玻璃櫃裡。', price: 120,
    theme: {
      sky: ['#140b1e', '#4a2440', '#b0603e'], orb: 'sun', skyline: 'city', cityLights: ['255,210,140', '255,170,100'],
      stars: 0, aurora: false, fog: '220,130,90', weather: 'none', lightning: false, window: 'rect',
      light: '255,200,140', warm: '255,190,110', glass: '255,200,150',
      wall: ['#1c130b', '#26190e', '#150d07'], pilaster: '#2e1f11', trim: '#4a3416', frame: '#4f3818', wainscot: '#1d130a',
      floor: ['44,30,16', '14,9,5'], grade: 'rgba(130,75,20,0.32)',
      artifacts: ['gold', 'crown', 'gem', 'gold', 'egg'],
      lines: ['拿一條金條應該不會被發現吧？開玩笑的。', '銀行的冷氣比我家還強。', '夕陽好美，可惜我要上夜班。'],
    },
  },
  {
    id: 'palace', name: '紫禁古宮', desc: '雪夜的朱紅宮殿，圓窗外是遠山與明月。', price: 200,
    theme: {
      sky: ['#05060f', '#121a30', '#2c2638'], orb: 'moon', skyline: 'mountains', cityLights: [],
      stars: 60, aurora: false, fog: '130,120,160', weather: 'snow', lightning: false, window: 'round',
      light: '255,228,200', warm: '255,170,110', glass: '255,215,180',
      wall: ['#1e0707', '#2c0b0b', '#170505'], pilaster: '#3d0e0e', trim: '#6a4614', frame: '#5c3c12', wainscot: '#1b0606',
      floor: ['34,22,16', '10,6,4'], grade: 'rgba(120,30,30,0.3)',
      artifacts: ['vase', 'jade', 'crown', 'mask', 'jade'],
      lines: ['雪下這麼大，來碗熱湯圓多好。', '聽說半夜會有格格出來散步……', '這玉璧比我的命還值錢。'],
    },
  },
  {
    id: 'lab', name: '霓虹實驗室', desc: '賽博都市的地下實驗室，雨裡全是霓虹燈。', price: 300,
    theme: {
      sky: ['#05020c', '#1a0830', '#3a0d48'], orb: 'none', skyline: 'city', cityLights: ['80,255,240', '255,80,200'],
      stars: 0, aurora: false, fog: '200,60,220', weather: 'rain', lightning: false, window: 'rect',
      light: '120,255,240', warm: '190,120,255', glass: '120,255,240',
      wall: ['#070a12', '#0a1119', '#060810'], pilaster: '#0d1822', trim: '#13303c', frame: '#18404c', wainscot: '#071119',
      floor: ['12,24,34', '3,6,10'], grade: 'rgba(70,20,120,0.36)',
      artifacts: ['chip', 'gem', 'egg', 'chip', 'gem'],
      lines: ['這些晶片比我的薪水還值錢。', '霓虹燈閃得我眼睛好痠。', '實驗室的宵夜只有能量飲料……'],
    },
  },
  {
    id: 'space', name: '軌道太空站', desc: '繞著地球轉的太空站，舷窗外就是整顆藍色星球。', price: 450,
    theme: {
      sky: ['#000003', '#02030a', '#060918'], orb: 'earth', skyline: 'none', cityLights: [],
      stars: 320, aurora: false, fog: '', weather: 'none', lightning: false, window: 'round',
      light: '200,220,255', warm: '210,232,255', glass: '170,200,255',
      wall: ['#0e1116', '#161b23', '#0b0e13'], pilaster: '#1c222c', trim: '#2a3340', frame: '#323d4b', wainscot: '#0f1319',
      floor: ['26,32,42', '8,10,14'], grade: 'rgba(40,60,95,0.3)',
      artifacts: ['gem', 'egg', 'chip', 'gem', 'crown'],
      lines: ['在太空吃泡麵，湯會飄起來……', '從這裡看，家就在那顆藍色的球上。', '太空站的宵夜只有牙膏狀的咖哩。'],
    },
  },
  {
    id: 'chalet', name: '雪山別墅', desc: '極光下的木造山屋，壁爐的火光照著收藏品。', price: 600,
    theme: {
      sky: ['#020812', '#0a1a30', '#1c3552'], orb: 'moon', skyline: 'mountains', cityLights: [],
      stars: 120, aurora: true, fog: '150,190,220', weather: 'snow', lightning: false, window: 'rect',
      light: '190,232,255', warm: '255,180,110', glass: '200,232,255',
      wall: ['#150c07', '#20140b', '#110905'], pilaster: '#2c1b0e', trim: '#3a2711', frame: '#3e2a15', wainscot: '#170e07',
      floor: ['40,28,18', '12,8,5'], grade: 'rgba(90,55,25,0.26)',
      artifacts: ['vase', 'egg', 'mask', 'crown', 'gem'],
      lines: ['壁爐好暖，好想睡……不行，要撐住。', '極光好美，可惜我要上班。', '好想吃一碗薑母鴨。'],
    },
  },
];

export const mapTheme = id => (MAPS.find(m => m.id === id) || MAPS[0]).theme;
