# 休息時間、犯罪生涯關卡、commit 鑰匙改為不打斷專注

- 作者：Larryeng（由 Claude 實作）
- 時間：2026-12-05 20:04

## 做了什麼
- **備份**：改動前把整個專案（不含 `node_modules`）複製到 `D:\Desktop\ntnu-1205-main-backup-20261205`。這個資料夾不是 git repo，所以用複製備份。
- **commit 鑰匙（`src/game/engine.js`）**
  - 新增 `KEY_AUTO_AT = 90`；state 多 `keys`、`keysUsed`
  - `addCommits` 不再加 `lockpicks`，改加 `keys`（隱藏鑰匙）；打暈警衛照舊
  - `tick` 裡懷疑度 ≥ 90 且有鑰匙 → 自動用一把（−40），發 `key-auto` 事件
  - 開鎖器（`lockpicks`）現在只來自商店，手動按 L 使用
- **`src/main.js`**
  - `commit` 事件不再出聲、不跳字幕；HUD 的金幣不含 commit 金幣；結算「開鎖器」只算商店的
  - `key-auto` 事件：音效＋字幕「有人替你引開了警衛…休息時揭曉」（這時玩家本來就在分心）
  - `endHeist`：算生涯經驗與關卡（`applySession`），過關獎勵加進 `s.coins`（`s.stageBonus`）後才 `recordSession`；把 commit 獎勵、經驗、`coder`／`knockout` 成就收進 localStorage `focus-thief:stash`，休息時揭曉
  - 結算畫面：新增 `#res-stage` 關卡結果、主按鈕改成「休息 N 分鐘」
  - 新增休息畫面邏輯：`startRest` / `restFrame` / `finishRest` / `stopRest` / `buildReveal`、`breakLength`
  - 首頁 `renderCareerChip`（等級、稱號、經驗條、下一關），簡報 `renderMission`（本次任務與條件）
- **新增 `src/services/career.js`**：等級（`levelInfo`、`sessionXp`、稱號 `RANKS`）、10 關 `STAGES`、`stageChecks`、`applySession`（純函式）、`loadCareer` / `saveCareer`（localStorage `focus-thief:career`）
- **新增 `src/game/rest.js`**：休息畫面 canvas。屋頂上喝熱茶的小偷（跟呼吸引導起伏、熱氣、圍巾）、星星、月亮下沉、雲、城市窗戶亮暗、螢火蟲；天色隨休息進度從深夜變清晨
- **`src/audio/music.js`**（檔尾新增，原本的配樂沒動）：`restMusic` 即時生成 lo-fi 輕音樂（68 BPM、F 大調馬可夫鏈和弦、電鋼琴、pad、五聲音階隨機旋律、輕鼓、雨聲／黑膠噪音），`sfx.chime()` 休息結束鐘聲
- `index.html`：首頁 `#career-chip`、簡報 `#mission`、結算 `#res-stage` 與「休息」按鈕、新畫面 `#screen-rest`；簡報第 03 欄改名「commit 鑰匙」並改說明
- `src/style.css` 檔尾：生涯、任務、關卡、休息畫面、揭曉卡片樣式
- 測試：新增 `tests/career.test.js`；`tests/engine.test.js` 改 commit 相關兩個測試；`scripts/e2e.mjs` 改 commit 檢查、加關卡與休息畫面檢查
- `企劃書.md`：Track 1 說明、4.2 規則（commit 鑰匙、休息時間、等級、關卡）、功能清單、Demo 腳本第 4 步

## 為什麼
- 使用者希望：番茄鐘的休息有放鬆的動畫和即時生成的輕音樂；有關卡進度感，不只是計時器；commit 換獎勵保留，但不要在專注時跳通知打斷心流。
- commit 原本會出聲、跳字幕、還要手動按 L 用開鎖器，等於叫正在寫程式的人回來看畫面。改成背景換鑰匙、在「本來就分心」的時刻自動使用、休息時才揭曉，獎勵還在，專注不被打斷，也讓人更想進休息畫面。

## 考慮過但沒採用的做法
- commit 在遊戲中完全不生效、只在休息時給金幣：獎勵感太弱，所以保留「自動替你擋一次」。
- 關卡換地圖：地圖已經是商店商品，關卡改成「目標＋條件」，不跟商店衝突。
- 用音檔或 Tone.js 做休息音樂：不想加套件、也不想有音檔，沿用原本純 Web Audio 的做法。

## 目前狀態
- `node --test tests/*.test.js`：除了 `tests/storage.test.js`（原本就壞：import 不存在的 `buyItem`，跟這次無關）都過。
- `npm run e2e`：54 項全過（新增：commit 安靜換鑰匙、不跳字幕、結算顯示過關、關卡寫入 localStorage、進休息畫面、短行動休息 1 分鐘、休息時揭曉鑰匙、倒數結束出現再潛入、首頁顯示等級）。`npm run build` 通過。
- 戰報（AI 與模板）傳進去的 commit 數改成 0、金幣扣掉 commit 金幣，避免結算時先劇透。
- 首頁的生涯卡用 `data-action="career"`（不要用 briefing，會讓 e2e 的 `[data-action=briefing]` 選到兩個元素）。
- 手動測法：示範模式 1 分鐘 → 中途按 C 模擬 commit（畫面不會有任何提示）→ 開完金庫看結算的關卡結果 → 按「休息 1 分鐘」→ 安全屋畫面、輕音樂、贓物袋「+1 把鑰匙」、經驗條 → 倒數結束天亮、出現「再潛入一次」。

## 待辦 / 未完成
- [ ] 實際遊玩後調整經驗值、升級門檻、關卡條件與過關金幣
- [ ] 休息時可以加「站起來」偵測（鏡頭看人有沒有離開座位）當加分
- [ ] 檔案室可以加一頁「行動路線」，列出 10 關哪些過了
- [ ] `tests/storage.test.js` 要改成用 `shop.js` 的 API（原本就壞）

## 注意事項
- 新的 localStorage key：`focus-thief:career`（`{ xp, cleared }`）、`focus-thief:stash`（待揭曉的贓物袋陣列，最多留 10 筆）。
- **commit 不再給 `lockpicks`**，改給 `keys`；有讀 `state.lockpicks` 的地方要注意。`computeCoins` 沒變，commit 金幣仍算進總金幣，只是 HUD 和結算顯示時先扣掉。
- 進休息畫面會 `music.stop()` 停掉潛行配樂，按「再潛入一次」才 `music.start()`。休息時主迴圈只畫休息畫面，不跑 `renderer.frame`。
- 動到大家共用的 `engine.js`、`main.js`、`music.js`、`index.html`、`style.css`；`music.js` 和 `style.css` 都是只在檔尾新增。
