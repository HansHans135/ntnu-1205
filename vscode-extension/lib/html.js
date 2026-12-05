// webview 的 HTML（側邊欄和大畫面共用）。不碰 vscode 模組，測試時可以直接產生同一份 HTML 丟進瀏覽器看。
// asUri(path)：把 media/ 底下的檔案轉成 webview 讀得到的網址；cspSource：webview.cspSource

function renderHtml({ cspSource, asUri, nonce, kind = 'side' }) {
  const csp = [
    "default-src 'none'",
    `img-src ${cspSource} data:`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `font-src ${cspSource}`,
    `script-src 'nonce-${nonce}' ${cspSource}`,
  ].join('; ');
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asUri('webview.css')}">
<title>專注小偷</title>
</head>
<body class="${kind}" data-screen="lobby">
<canvas id="scene" aria-hidden="true"></canvas>
<div class="fx-beam" id="fx-beam" aria-hidden="true"></div>

<section class="screen" id="lobby">
  <div class="brand">
    <p class="eyebrow">VS CODE 潛入行動</p>
    <h1>專注小偷</h1>
    <p class="tag">你越專心寫程式，他越接近金庫。</p>
  </div>
  <dl class="stats">
    <div><dt>累積金幣</dt><dd id="st-coins">0</dd></div>
    <div><dt>成功潛入</dt><dd id="st-heists">0</dd></div>
    <div><dt>總專注</dt><dd id="st-focus">0 分</dd></div>
    <div><dt>連續</dt><dd id="st-streak">0 天</dd></div>
  </dl>
  <div class="field">
    <span class="label">專注時間（分鐘）</span>
    <div class="seg" id="minutes">
      <button data-min="1">1</button><button data-min="5">5</button><button data-min="15">15</button><button data-min="25">25</button><button data-min="50">50</button>
      <input class="custom" id="min-custom" type="number" min="1" max="180" step="1" inputmode="numeric" placeholder="自訂" aria-label="自訂專注分鐘數（1 到 180）">
    </div>
  </div>
  <div class="field">
    <span class="label">休息時間（分鐘）</span>
    <div class="seg" id="rests">
      <button data-rest="1">1</button><button data-rest="5">5</button><button data-rest="10">10</button><button data-rest="15">15</button>
      <input class="custom" id="rest-custom" type="number" min="1" max="60" step="1" inputmode="numeric" placeholder="自訂" aria-label="自訂休息分鐘數（1 到 60）">
    </div>
  </div>
  <div class="field">
    <span class="label">偵測方式</span>
    <div class="seg modes" id="modes">
      <button data-mode="vscode"><b>VS Code</b><small>離開太久、發呆太久算分心</small></button>
      <button data-mode="demo"><b>示範</b><small>用按鈕假裝分心</small></button>
    </div>
  </div>
  <nav class="menu" id="menu">
    <button data-go="shop"><b>黑市</b><small id="m-shop">可用 0 金幣</small></button>
    <button data-go="achv"><b>成就</b><small id="m-achv">0/0</small></button>
    <button data-go="vault"><b>寶物庫</b><small id="m-vault">0/0</small></button>
  </nav>
  <p class="bag-line" id="bag-line"></p>
  <p class="rules" id="rules"></p>
  <button class="btn primary" id="start">開始行動<span class="arrow"></span></button>
  <div class="links">
    <button id="open-panel">在編輯器開大畫面</button>
    <button id="sound">音效：關</button>
  </div>
  <p class="loot-line" id="st-loot"></p>
</section>

<section class="screen" id="game">
  <header class="hud">
    <div class="hud-focus">
      <span class="label">累積專注</span>
      <div class="timer"><b id="h-time">00:00</b><span id="h-goal">/ 25:00</span></div>
      <div class="route"><i id="h-route"></i></div>
    </div>
    <div class="hud-alert" id="h-alert">
      <div class="alert-head"><span class="label">懷疑度</span><b id="h-susp">0</b></div>
      <div class="meter" id="h-meter"></div>
      <div class="status" id="h-status">潛行中</div>
      <div class="sub" id="h-sub">警衛 ×1</div>
      <div class="sub" id="h-flow"></div>
    </div>
  </header>
  <div class="subtitle" id="subtitle" aria-live="polite"></div>
  <footer class="hud-bottom">
    <div class="chips" id="chips"></div>
    <div class="demo-pad" id="demo-pad" hidden>
      <button data-signal="phone">滑手機</button>
      <button data-signal="appSwitch">切出去</button>
      <button data-signal="away">發呆</button>
    </div>
    <div class="game-actions">
      <button class="pick" id="pick" hidden>開鎖器 ×<span id="pick-n">0</span></button>
      <button class="abort" id="abort">撤退</button>
    </div>
  </footer>
</section>

<section class="screen" id="result">
  <div class="card">
    <p class="eyebrow" id="r-eyebrow">OPERATION COMPLETE</p>
    <h2 id="r-title">金庫已開啟</h2>
    <dl class="rstats">
      <div><dt>累積專注</dt><dd id="r-focus">00:00</dd></div>
      <div><dt>被發現</dt><dd id="r-caught">0</dd></div>
      <div><dt>金幣</dt><dd id="r-coins">+0</dd></div>
      <div><dt>commit</dt><dd id="r-commits">0</dd></div>
    </dl>
    <p class="rline" id="r-line"></p>
    <p class="ritems" id="r-items"></p>
    <div class="rachv" id="r-achv"></div>
    <div class="loot" id="r-loot" hidden>
      <canvas id="r-loot-icon" width="120" height="120"></canvas>
      <div>
        <span class="label">戰利品</span>
        <b id="r-loot-name"></b>
        <span class="rar" id="r-loot-rar"></span>
        <p id="r-loot-desc"></p>
      </div>
    </div>
    <div class="actions">
      <button class="btn primary" id="rest-go">休息 5 分鐘<span class="arrow"></span></button>
      <button class="btn" id="again">再潛入一次</button>
      <button class="btn ghost" id="back">回大廳</button>
    </div>
  </div>
</section>

<section class="screen page" id="shop">
  <header class="page-head">
    <button class="back" data-back>‹ 大廳</button>
    <h2>黑市</h2>
    <span class="purse"><i class="coin"></i><b id="shop-coins">0</b></span>
  </header>
  <div class="tabs" role="tablist">
    <button role="tab" data-shop-tab="skins">外觀 <small id="shop-skin-count"></small></button>
    <button role="tab" data-shop-tab="maps">地圖 <small id="shop-map-count"></small></button>
    <button role="tab" data-shop-tab="items">道具 <small id="shop-bag-count"></small></button>
  </div>
  <p class="page-note" id="shop-note"></p>
  <div class="grid" id="shop-grid"></div>
</section>

<section class="screen page" id="achv">
  <header class="page-head">
    <button class="back" data-back>‹ 大廳</button>
    <h2>成就</h2>
    <span class="purse"><b id="achv-count">0/0</b></span>
  </header>
  <div class="list" id="achv-list"></div>
</section>

<section class="screen page" id="vault">
  <header class="page-head">
    <button class="back" data-back>‹ 大廳</button>
    <h2>寶物庫</h2>
    <span class="purse"><b id="vault-count">0/0</b></span>
  </header>
  <p class="page-note">每次打開金庫抽一件。專心越久、整場零被抓，越容易開出稀有和傳說。</p>
  <div class="grid loot-grid" id="vault-grid"></div>
  <div class="viewer" id="viewer" hidden>
    <div class="viewer-box">
      <canvas id="viewer-icon" width="320" height="320"></canvas>
      <span class="rar" id="viewer-rar"></span>
      <b id="viewer-name"></b>
      <p id="viewer-desc"></p>
      <small id="viewer-meta"></small>
      <button class="btn ghost" id="viewer-close">關閉</button>
    </div>
  </div>
</section>

<div class="toast" id="toast" aria-live="polite"></div>

<section class="screen" id="rest">
  <canvas id="rest-scene" aria-hidden="true"></canvas>
  <div class="rest-box">
    <p class="eyebrow">SAFEHOUSE · BREAK</p>
    <h2 id="rest-title">回安全屋喘口氣</h2>
    <div class="rest-time" id="rest-time">05:00</div>
    <div class="breath" id="breath"><i></i><span id="breath-text">吸氣</span></div>
    <p class="rest-tip" id="rest-tip"></p>
    <div class="rest-actions">
      <button class="btn ghost" id="rest-skip">提早結束休息</button>
      <button class="btn primary" id="rest-again" hidden>再潛入一次<span class="arrow"></span></button>
      <button class="btn ghost" id="rest-back" hidden>回大廳</button>
    </div>
  </div>
</section>

<script type="module" nonce="${nonce}" src="${asUri('webview.js')}"></script>
</body>
</html>`;
}

function makeNonce() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 32; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

module.exports = { renderHtml, makeNonce };
