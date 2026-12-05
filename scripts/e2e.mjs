// 端對端檢查：啟動 dev server，用 Playwright 跑一遍示範模式並截圖。
// 用法：npm run e2e（截圖輸出到 E2E_OUT，預設 test-results/）
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const OUT = process.env.E2E_OUT || 'test-results';
mkdirSync(OUT, { recursive: true });

const server = await createServer({ server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();
const base = 'http://localhost:5199';
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = false;
const check = (cond, msg) => { console.log(`${cond ? '✔' : '✘'} ${msg}`); if (!cond) failed = true; };

// 金庫密碼鎖：在頁面裡每一幀檢查，指針進到金色區域就送出按鍵（或點擊），回傳結果
async function crackVault(page, via = 'key') {
  await page.waitForSelector('#vault-game:not([hidden])', { timeout: 30000 });
  return page.evaluate(via => new Promise(resolve => {
    const step = () => {
      const v = window.__ft.vault;
      if (!v || v.state.done) return resolve(v ? { opened: v.opened, perfect: v.perfect, bonus: v.bonus } : null);
      if (v.inZone()) {
        if (via === 'key') window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
        else document.querySelector('#vault-game').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      }
      requestAnimationFrame(step);
    };
    step();
  }), via);
}

// tutorial：要不要保留「第一次來」的狀態；其他流程預設當作看過新手教學，直接進簡報
async function open(viewport, query = '', { tutorial = false } = {}) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|fonts\.g|status of (400|404|502|503)|^INFO: /.test(m.text())) errors.push(`console: ${m.text()}`); });
  await page.goto(`${base}/${query}`);
  await page.evaluate(seen => { localStorage.clear(); if (seen) localStorage.setItem('focus-thief:tutorial', '{"at":"e2e"}'); }, !tutorial);
  await page.reload();
  await sleep(1800);
  return page;
}

try {
  // ── 桌機 ──
  const page = await open({ width: 1440, height: 900 }, '?speed=12', { tutorial: true });
  await page.screenshot({ path: `${OUT}/01-title.png` });
  await page.click('[data-action=qr]');
  await sleep(500);
  check(await page.isVisible('#qr-canvas'), '首頁可以打開手機掃碼 QR Code');
  await page.screenshot({ path: `${OUT}/01b-qr.png` });

  // 新手教學：第一次按「開始行動」先跳出教學，看完才進簡報；瀏覽器記住之後就不再跳
  await page.click('[data-action=briefing]');
  await sleep(900);
  check(await page.isVisible('#screen-tutorial[data-active]'), '第一次開始行動先跳出新手教學');
  await page.screenshot({ path: `${OUT}/01c-tutorial.png` });
  await page.click('[data-action=tutorial-next]');
  await sleep(400);
  const hb = await (await page.$('#tut-hold')).boundingBox();
  await page.mouse.move(hb.x + 20, hb.y + 20);
  await page.mouse.down();
  await page.waitForFunction(() => Number(document.querySelector('#tut-susp').textContent) >= 60, null, { timeout: 5000 });
  check(await page.evaluate(() => document.querySelector('#tut-hold').classList.contains('on') && document.querySelector('#tut-status').textContent === '躲藏中'), '教學裡按住按鈕假裝分心：懷疑度上升、小偷躲起來');
  await page.screenshot({ path: `${OUT}/01d-tutorial-hold.png` });
  await page.mouse.up();
  for (let i = 0; i < 4; i++) { await page.keyboard.press('ArrowRight'); await sleep(250); }
  check((await page.textContent('#tut-count')).startsWith('06'), '方向鍵翻到教學最後一步');
  await page.click('[data-action=tutorial-next]');
  await sleep(900);
  check(await page.isVisible('#screen-briefing[data-active]') && await page.evaluate(() => !!localStorage.getItem('focus-thief:tutorial')), '看完教學進簡報，瀏覽器記住看過了');
  await page.click('#screen-briefing [data-action=home]');
  await sleep(900);
  await page.click('[data-action=briefing]');
  await sleep(900);
  await page.click('[data-mode=demo]');
  // 自訂時間：輸入框打數字就用那個值，按鈕都不亮；超出範圍會收回到上下限
  await page.fill('#custom-min', '7');
  await page.fill('#custom-rest', '2');
  await page.press('#custom-rest', 'Enter');
  const custom = await page.evaluate(() => ({ p: JSON.parse(localStorage.getItem('focus-thief:prefs')), pressed: document.querySelectorAll('.durations [aria-pressed=true]').length, on: document.querySelectorAll('.dur-custom.on').length }));
  check(custom.p.minutes === 7 && custom.p.rest === 2 && custom.pressed === 0 && custom.on === 2, `簡報可以自訂專注與休息時間（${custom.p.minutes} / ${custom.p.rest} 分鐘）`);
  await page.fill('#custom-rest', '999');
  await page.press('#custom-rest', 'Enter');
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('focus-thief:prefs')).rest === 60), '自訂休息超過 60 分鐘會收回到 60');
  await page.click('[data-min="1"]');
  await page.click('[data-rest="1"]');
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('focus-thief:prefs')).rest === 1 && document.querySelector('#custom-min').value === '' && !document.querySelector('#custom-rest').classList.contains('on')), '簡報可以自己設定休息時間，按回按鈕會清掉自訂');
  await page.screenshot({ path: `${OUT}/02-briefing.png` });
  await page.click('[data-action=start]');
  await sleep(1200);
  check(await page.isVisible('#screen-game[data-active]'), '示範模式進入遊戲畫面');
  await sleep(1000);
  await page.screenshot({ path: `${OUT}/03-sneak.png` });
  const p1 = await page.evaluate(() => window.__ft.engine.state.focusSec);
  check(p1 > 5, `專心時進度前進（${p1.toFixed(1)} 秒）`);

  // 看手機 → 躲藏
  await page.click('[data-signal=phone]');
  await sleep(250);
  const phase1 = await page.evaluate(() => window.__ft.engine.state.phase);
  await page.screenshot({ path: `${OUT}/04-hide.png` });
  check(['hide', 'alarm'].includes(phase1), `看手機後警衛起疑（${phase1}）`);
  await sleep(400);
  const caught = await page.evaluate(() => window.__ft.engine.state.caught);
  check(caught >= 1, `懷疑度 100 被抓（${caught} 次）`);
  await page.screenshot({ path: `${OUT}/05-alarm.png` });
  await page.click('[data-signal=phone]');

  // 模擬 commit → 背景安靜地換成鑰匙：不給手動開鎖器、不跳字幕
  await page.click('[data-action=fake-commit]');
  await sleep(100);
  const st = await page.evaluate(() => ({ keys: window.__ft.engine.state.keys, picks: window.__ft.engine.state.lockpicks }));
  check(st.keys === 1 && st.picks === 0, '模擬 commit 安靜地換成鑰匙（不是手動開鎖器）');
  check(!/commit|開鎖器|鑰匙/.test(await page.textContent('#subtitle')), 'commit 不跳字幕打斷專注');

  // 等到完成
  await page.waitForFunction(() => window.__ft.engine.state.finished, null, { timeout: 30000 });
  check(await page.evaluate(() => window.__ft.engine.state.success), '累積專注達標');
  // 金庫密碼鎖：先故意按錯一次（指針不在區域時點擊），再全部對準
  await page.waitForSelector('#vault-game:not([hidden])', { timeout: 5000 });
  check(await page.evaluate(() => !window.__ft.vault.inZone()), '密碼鎖一開始指針不在金色區域');
  // 在頁面裡同一個時間點確認指針不在區域再點下去；用 page.click 的話，檢查到點擊之間指針可能剛好轉進金色區域，測試會偶爾失敗
  await page.evaluate(() => new Promise(resolve => {
    const step = () => {
      if (window.__ft.vault.inZone()) return requestAnimationFrame(step);
      document.querySelector('#vault-game').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      resolve();
    };
    step();
  }));
  check(await page.evaluate(() => window.__ft.vault.state.misses === 1), '密碼鎖沒對準算失手');
  await sleep(700);
  await page.screenshot({ path: `${OUT}/06a-vault-lock.png` });
  const coinsBefore = await page.evaluate(() => window.__ft.engine.state.coins);
  const lock = await crackVault(page);
  check(lock?.opened && !lock.perfect && lock.bonus === 20, `密碼鎖解開（獎勵 ${lock?.bonus}，失手過不算完美）`);
  await sleep(1300);
  check(await page.evaluate(() => window.__ft.engine.state.coins - (window.__ft.engine.state.stageBonus || 0)) === coinsBefore + 20, '密碼鎖獎勵加進這場金幣（不含過關獎勵）');
  check(await page.isHidden('#vault-game'), '密碼鎖結束後關閉');
  await sleep(1400);
  await page.screenshot({ path: `${OUT}/06-vault.png` });
  await page.waitForSelector('#screen-result[data-active]', { timeout: 8000 });
  await page.waitForFunction(() => document.querySelector('#res-source').textContent !== '正在撰寫…', null, { timeout: 25000 });
  await sleep(6000);
  await page.screenshot({ path: `${OUT}/07-result.png` });
  const report = await page.textContent('#res-report');
  check(report.length > 30, `戰報有內容（${await page.textContent('#res-source')}，${report.length} 字）`);
  const stats = await page.evaluate(() => JSON.parse(localStorage.getItem('focus-thief:v1')));
  check(stats.heists === 1 && stats.coins > 0 && stats.streak === 1, `戰績寫入 localStorage（金幣 ${stats.coins}）`);
  const achv = await page.textContent('#res-achv');
  check(achv.includes('初次得手'), `結算顯示解鎖的成就（${achv.replace(/\s+/g, ' ').trim()}）`);
  const loot = await page.evaluate(() => ({ shown: !document.querySelector('#res-loot').hidden, name: document.querySelector('#res-loot-name').textContent, saved: Object.keys(JSON.parse(localStorage.getItem('focus-thief:loot') || '{}')).length }));
  check(loot.shown && loot.name && loot.saved === 1, `打開金庫抽到戰利品（${loot.name}）`);

  // 關卡：第一關「打開金庫」就過關
  check(await page.evaluate(() => document.querySelector('#res-stage.passed') !== null), '結算顯示過關（第一關）');
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('focus-thief:career')).cleared === 1), '關卡進度寫入 localStorage');

  // 休息時間：安全屋畫面、贓物袋揭曉 commit 鑰匙、經驗值
  await page.click('[data-action=rest]');
  await sleep(600);
  check(await page.isVisible('#screen-rest[data-active]'), '進入休息畫面');
  check(await page.evaluate(() => window.__ft.rest?.total === 60), '休息長度照簡報設定（1 分鐘）');
  await page.waitForSelector('.reveal-card.bag.show', { timeout: 6000 });
  check((await page.textContent('.reveal-card.bag')).includes('+1 把鑰匙'), '休息時揭曉 commit 換來的鑰匙');
  await page.waitForSelector('.reveal-card.xp.show', { timeout: 6000 });
  await sleep(1600);
  await page.screenshot({ path: `${OUT}/07b-rest.png` });
  await page.waitForSelector('#rest-again:not([hidden])', { timeout: 15000 });
  check(true, '休息倒數結束後出現「再潛入一次」');
  await page.screenshot({ path: `${OUT}/07c-rest-done.png` });

  await page.click('#screen-rest [data-action=home]');
  await sleep(1500);
  check((await page.textContent('#career-lv')).startsWith('Lv.'), '首頁顯示生涯等級');

  // 行動路線：可以上下滑動的關卡地圖
  await page.click('#career-chip');
  await sleep(900);
  check(await page.isVisible('#screen-route[data-active]'), '點等級卡打開行動路線');
  const route = await page.evaluate(() => ({
    nodes: document.querySelectorAll('#route-map .case').length,
    done: document.querySelectorAll('#route-map .case.done').length,
    current: document.querySelector('#route-map .case.current')?.dataset.stage,
    scrollable: document.querySelector('#route-scroll').scrollHeight > document.querySelector('#route-scroll').clientHeight,
  }));
  check(route.nodes === 10 && route.done === 1 && route.current === '1' && route.scrollable, `路線地圖 10 關、第 1 關打過、目前在第 2 關、可以捲動（${JSON.stringify(route)}）`);
  check(await page.isVisible('#route-map .case.current [data-action=briefing]'), '目前這關的案件卡有「潛入這關」');
  await page.screenshot({ path: `${OUT}/07d-route.png` });
  await page.click('#screen-route [data-action=home]');
  await sleep(900);
  check((await page.textContent('[data-stat=heists]')) === '1', '回首頁後顯示成功潛入次數');
  check(/^[1-9]\d*\/\d+$/.test(await page.textContent('#archive-count')), '首頁檔案室顯示成就數');

  // 檔案室：成就與通緝令圖庫
  await page.click('[data-action=archive]');
  await sleep(900);
  check(await page.isVisible('#screen-archive[data-active]'), '打開檔案室');
  const unlocked = await page.$$eval('.achv:not(.locked)', els => els.length);
  check(unlocked >= 1, `成就頁顯示已解鎖的成就（${unlocked} 個）`);
  const achvTotal = Number((await page.textContent('#tab-achv-count')).split('/')[1]);
  check(achvTotal >= 36 && (await page.$$eval('.achv', els => els.length)) === achvTotal, `成就頁列出全部 ${achvTotal} 個成就`);
  await page.screenshot({ path: `${OUT}/08a-archive-achv.png` });
  await page.click('[data-tab=posters]');
  await sleep(300);
  check(await page.isVisible('#poster-empty'), '圖庫沒有海報時顯示說明');
  // 塞一張海報進圖庫（模擬鏡頭模式做好的通緝令）
  await page.evaluate(async () => {
    const { drawPoster } = await import('/src/services/wanted.js');
    const { savePoster } = await import('/src/services/gallery.js');
    const image = await drawPoster({ kind: 'wanted', stats: { success: true, focusSec: 1500, goalSec: 1500, caught: 1 }, crime: '專注過度', alias: '測試代號' });
    await savePoster({ id: 'p-e2e', at: new Date().toISOString(), kind: 'wanted', image, alias: '<b>測試代號</b>', themeName: '經典西部', crime: '', source: 'template' });
  });
  await page.click('[data-tab=achievements]');
  await page.click('[data-tab=posters]');
  await sleep(500);
  check(await page.$$eval('.poster-card', els => els.length) === 1, '圖庫列出存好的海報');
  check((await page.textContent('.poster-card span')).includes('<b>測試代號</b>'), '海報代號用純文字顯示');
  await page.screenshot({ path: `${OUT}/08b-archive-posters.png` });
  await page.click('[data-tab=loot]');
  await sleep(300);
  check(await page.$$eval('.loot-card:not(.locked)', els => els.length) === 1 && (await page.textContent('#tab-loot-count')).startsWith('1/'), '收藏櫃列出抽到的戰利品');
  await page.click('[data-tab=posters]');
  await page.click('.poster-card');
  await sleep(300);
  check(await page.isVisible('#poster-view') && await page.isVisible('#poster-delete'), '從圖庫打開海報，可以刪除');
  await page.click('[data-action=poster-delete]');
  await sleep(500);
  check(await page.isHidden('#poster-view') && await page.$$eval('.poster-card', els => els.length) === 0, '刪除後圖庫清空');
  await page.click('#screen-archive [data-action=home]');
  await sleep(900);

  // 金幣商店：買外觀、地圖、道具（先塞 1000 金幣進戰績）
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('focus-thief:v1') || '{}');
    localStorage.setItem('focus-thief:v1', JSON.stringify({ ...s, coins: (s.coins || 0) + 1000 }));
  });
  await page.click('[data-action=shop]');
  await sleep(500);
  check(await page.isVisible('#screen-shop[data-active]'), '打開商店');
  await page.click('[data-buy=scarf]');
  const skinTotal = Number((await page.textContent('#shop-skin-count')).split('/')[1]);
  check(skinTotal >= 16 && (await page.$$eval('#shop-skins .shop-card canvas', els => els.length)) === skinTotal, `外觀頁列出全部 ${skinTotal} 套外觀`);
  await page.click('[data-shop-tab=maps]');
  // 每張地圖都有縮圖（數量看商店上「x/總數」的總數）
  await page.waitForFunction(() => document.querySelectorAll('#shop-maps img[src^="data:image"]').length === Number(document.querySelector('#shop-map-count').textContent.split('/')[1]), null, { timeout: 30000 });
  check(Number((await page.textContent('#shop-map-count')).split('/')[1]) >= 13, `地圖頁列出全部地圖縮圖（${await page.textContent('#shop-map-count')}）`);
  await page.click('[data-buy=palace]');
  await page.click('[data-shop-tab=items]');
  await page.click('[data-buy=lockpick]');
  await sleep(300);
  const shop = await page.evaluate(() => JSON.parse(localStorage.getItem('focus-thief:shop')));
  check(shop.equipped === 'scarf' && shop.map === 'palace' && shop.bag.lockpick === 1 && shop.spent === 300, `商店買外觀、地圖、道具（花 ${shop.spent} 金幣）`);
  await page.screenshot({ path: `${OUT}/08c-shop.png` });
  // 新道具：12 張道具卡都有圖示；再買 EX咖哩棒和珍奶帶進下一場
  const cards = await page.$$eval('#shop-items .shop-card', els => els.map(e => !!e.querySelector('.item-icon svg')));
  check(cards.length === 12 && cards.every(Boolean), `道具卡 ${cards.length} 張，每張都有圖示`);
  await page.click('[data-buy=curry]');
  await page.click('[data-buy=boba]');
  await sleep(300);
  const bag = await page.evaluate(() => JSON.parse(localStorage.getItem('focus-thief:shop')).bag);
  check(bag.curry === 1 && bag.boba === 1 && bag.lockpick === 1, '買了 EX咖哩棒和珍奶');
  await page.click('[data-shop-tab=maps]');
  await page.click('[data-equip=museum]');
  check((await page.evaluate(() => JSON.parse(localStorage.getItem('focus-thief:shop')).map)) === 'museum', '地圖可以換回美術館');
  await page.click('#screen-shop [data-action=home]');
  await sleep(900);

  // 撤退流程（順便確認商店買的開鎖器有帶進這場）
  await page.click('[data-action=briefing]');
  await sleep(700);
  await page.click('[data-action=start]');
  await sleep(1500);
  check(await page.evaluate(() => window.__ft.engine.state.bonusLockpicks) === 1, '商店買的開鎖器帶進下一場');
  // 珍奶擋掉第一次分心，EX咖哩棒在第 3 位警衛到場時發動（直接餵引擎訊號：分心 0.1 秒、專心 3.5 秒，不用等真的時間）
  const fired = await page.evaluate(() => {
    const e = window.__ft.engine;
    const log = [];
    e.on((t, d) => t === 'item' && log.push(d.id));
    for (let i = 0; i < 3; i++) {
      e.tick(0.1, { phone: true });
      if (i < 2) e.tick(3.5, {});
    }
    return { log, guards: e.state.guards, beam: document.querySelector('#fx-beam').classList.contains('go'), sub: document.querySelector('#subtitle').textContent };
  });
  check(fired.log.join() === 'boba,curry' && fired.guards === 1 && fired.beam && fired.sub.includes('EX咖哩棒'), `珍奶擋第一次、EX咖哩棒打暈增援（${fired.log.join('、')}）`);
  await sleep(250);
  await page.screenshot({ path: `${OUT}/08d-curry-beam.png` });
  await page.click('[data-action=abort]');
  await page.waitForSelector('#screen-result[data-active]', { timeout: 8000 });
  check((await page.textContent('#res-title')) === '行動中止', '撤退後顯示行動中止');
  const resItems = await page.textContent('#res-items');
  check(resItems.includes('EX咖哩棒（打暈 2 位警衛）') && resItems.includes('半糖少冰珍奶（擋下 1 位增援）') && resItems.includes('沒用到：備用開鎖器'), `結算列出道具：${resItems}`);
  const resAchv = (await page.textContent('#res-achv')).replace(/\s+/g, ' ').trim();
  check(resAchv.includes('咖哩之王') && resAchv.includes('半糖少冰'), `道具成就在結算解鎖（${resAchv}）`);
  await page.screenshot({ path: `${OUT}/08e-result-items.png` });
  await page.close();

  // ── 鏡頭模式（Chromium 假鏡頭 + 真的 MediaPipe 模型）──
  const c = await open({ width: 1280, height: 800 });
  await c.context().grantPermissions(['camera', 'microphone']);
  await c.click('[data-action=briefing]');
  await sleep(700);
  await c.click('[data-mode=camera]');
  await c.click('[data-min="5"]');
  await c.click('[data-action=start]');
  await c.waitForSelector('#screen-game[data-active]', { timeout: 60000 });
  check(true, '鏡頭模式：模型載入、麥克風底噪量測完成，進入遊戲');
  // 假鏡頭畫面裡沒有人 → 幾秒後應判定離開座位（進入 6 秒寬限）
  await c.waitForFunction(() => window.__ft.engine.state.awaySec > 0, null, { timeout: 15000 }).then(
    () => check(true, '鏡頭模式：畫面沒有人時偵測到離開座位'),
    () => check(false, '鏡頭模式：畫面沒有人時偵測到離開座位'));
  await sleep(1500);
  await c.screenshot({ path: `${OUT}/08-camera.png` });
  await c.click('[data-action=abort]');
  await sleep(500);
  await c.close();

  // ── 手機蓋下模式（模擬方向感測器）──
  const ph = await open({ width: 390, height: 844 });
  const orient = (beta, gamma = 0) => ph.evaluate(([b, g]) => window.dispatchEvent(Object.assign(new Event('deviceorientation'), { beta: b, gamma: g, alpha: 0 })), [beta, gamma]);
  await ph.click('[data-action=briefing]');
  await sleep(700);
  await ph.click('[data-mode=phone]');
  await ph.click('[data-min="5"]');
  await ph.click('[data-action=start]');
  await sleep(600);
  check(await ph.isVisible('#screen-prep[data-active]'), '手機模式：提示把手機蓋下');
  await ph.screenshot({ path: `${OUT}/14-m-facedown.png` });
  for (let i = 0; i < 20; i++) { await orient(178); await sleep(100); }
  await ph.waitForSelector('#screen-game[data-active]', { timeout: 5000 });
  check(true, '手機模式：蓋下後自動開始');
  for (let i = 0; i < 20; i++) { await orient(178); await sleep(100); }
  const before = await ph.evaluate(() => window.__ft.engine.state.focusSec);
  check(before > 1, `手機模式：蓋著時進度前進（${before.toFixed(1)} 秒）`);
  for (let i = 0; i < 60; i++) { await orient(20); await sleep(100); }
  const st2 = await ph.evaluate(() => window.__ft.engine.state);
  check(st2.caught >= 1, `手機模式：拿起來就被抓（懷疑度 ${Math.round(st2.suspicion)}，被抓 ${st2.caught} 次）`);
  await ph.screenshot({ path: `${OUT}/15-m-pickup.png` });
  await ph.close();

  // ── 手機直式 ──
  const m = await open({ width: 390, height: 844 }, '?speed=12', { tutorial: true });
  await m.screenshot({ path: `${OUT}/10-m-title.png` });
  await m.click('[data-action=briefing]');
  await sleep(900);
  check(await m.isVisible('#screen-tutorial[data-active]'), '手機版第一次也跳出新手教學');
  check(await m.evaluate(() => document.documentElement.scrollWidth) <= 390, '手機版教學沒有水平捲動');
  await m.screenshot({ path: `${OUT}/10b-m-tutorial.png` });
  await m.click('[data-action=tutorial-skip]');
  await sleep(900);
  check(await m.isVisible('#screen-briefing[data-active]'), '跳過教學直接進簡報');
  await m.screenshot({ path: `${OUT}/11-m-briefing.png` });
  await m.click('[data-mode=demo]');
  await m.click('[data-min="1"]');
  await m.click('[data-action=start]');
  await sleep(2500);
  await m.click('[data-signal=noise]');
  await sleep(500);
  await m.screenshot({ path: `${OUT}/12-m-game.png` });
  const noScroll = await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  check(noScroll, '手機版沒有水平捲動');
  await m.click('[data-signal=noise]');
  await m.waitForFunction(() => window.__ft.engine.state.finished, null, { timeout: 40000 });
  await sleep(600);
  await m.screenshot({ path: `${OUT}/12b-m-vault.png` });
  const mlock = await crackVault(m, 'tap');
  check(mlock?.opened && mlock.perfect, `手機版點擊轉開密碼鎖（獎勵 ${mlock?.bonus}）`);
  await m.waitForSelector('#screen-result[data-active]', { timeout: 10000 });
  await sleep(5000);
  await m.screenshot({ path: `${OUT}/13-m-result.png` });
  await m.close();

  // ── 手機直式：躲掩體與兩人距離（正常速度）──
  const hv = await open({ width: 390, height: 844 });
  await hv.click('[data-action=briefing]');
  await sleep(700);
  await hv.click('[data-mode=demo]');
  await hv.click('[data-min="5"]');
  await hv.click('[data-action=start]');
  let minGap = Infinity;
  for (let i = 0; i < 16; i++) {
    const d = await hv.evaluate(() => window.__ft.renderer.debug());
    minGap = Math.min(minGap, d.guardX - d.thiefX);
    await sleep(250);
  }
  check(minGap >= 195, `手機版潛行時兩人保持距離（最近 ${Math.round(minGap)}）`);
  await hv.click('[data-signal=phone]');
  await hv.waitForFunction(() => window.__ft.engine.state.suspicion >= 56, null, { timeout: 8000 });
  await hv.click('[data-signal=phone]');
  await sleep(1800);
  const hd = await hv.evaluate(() => ({ ...window.__ft.renderer.debug(), phase: window.__ft.engine.state.phase }));
  check(hd.phase === 'hide' && hd.coverX !== null && hd.inCover > 0.8, `起疑時小偷躲到掩體後（掩體 x=${hd.coverX}，inCover ${hd.inCover.toFixed(2)}）`);
  check(hd.guardX - hd.thiefX >= 195, `起疑時警衛沒有貼到小偷身上（距離 ${Math.round(hd.guardX - hd.thiefX)}）`);
  await hv.screenshot({ path: `${OUT}/16-m-cover.png` });
  await hv.waitForFunction(() => window.__ft.engine.state.phase === 'sneak', null, { timeout: 8000 });
  await sleep(1200);
  const out = await hv.evaluate(() => window.__ft.renderer.debug());
  check(out.coverX === null && out.inCover < 0.2, '懷疑度降下來後小偷離開掩體繼續前進');
  await hv.close();

  // ── 手機橫式 ──
  const l = await open({ width: 844, height: 390 }, '?speed=12');
  await l.screenshot({ path: `${OUT}/20-l-title.png` });
  await l.click('[data-action=briefing]');
  await sleep(700);
  await l.click('[data-mode=demo]');
  await l.click('[data-action=start]');
  await sleep(2000);
  await l.screenshot({ path: `${OUT}/21-l-game.png` });
  await l.close();

  // ── API ──
  const r = await fetch(`${base}/api/heist-report`, { method: 'POST', body: '{"success":true,"focusSec":60}', headers: { 'Content-Type': 'application/json' } });
  check([200, 502, 503].includes(r.status), `/api/heist-report 回應 ${r.status}`);
  const g = await fetch(`${base}/api/github-commits?repo=bad&since=2026-01-01`);
  check(g.status === 400, '/api/github-commits 會擋掉不合法的 repo');
} catch (e) {
  console.error(e);
  failed = true;
} finally {
  check(errors.length === 0, `沒有 JS 錯誤${errors.length ? '：\n  ' + errors.join('\n  ') : ''}`);
  await browser.close();
  await server.close();
  process.exit(failed ? 1 : 0);
}
