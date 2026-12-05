# 專注小偷 Focus Thief：VS Code 版

> 你越專心寫程式，小偷越接近金庫。

網頁版「專注小偷」的 VS Code 擴充套件。小偷住在側邊欄，你在 VS Code 裡寫程式他就往金庫前進；
離開 VS Code 太久、或在編輯器前發呆太久，警衛就會起疑，被抓到進度會倒退。遊戲規則、畫面、警衛、心流、戰利品都跟網頁版一樣（直接沿用同一份程式）。

## 怎麼玩

1. 點左邊活動列的面具圖示，打開「專注小偷」側邊欄。
2. 選專注時間、休息時間和偵測方式，按「開始行動」。時間除了按鈕，也可以在「自訂」欄直接輸入分鐘數（專注 1～180、休息 1～60）。
3. 回去寫程式。小偷會自己前進，最下面的狀態列會顯示進度與懷疑度，側邊欄收起來也會繼續算。
4. 專注時間到就打開金庫：拿金幣、抽一件戰利品。
5. 按「休息 N 分鐘」進安全屋：屋頂上喝茶的小偷、跟著圓圈呼吸，狀態列倒數，時間到會跳通知，可以直接開始下一場。

也可以從命令面板（⇧⌘P／Ctrl+Shift+P）執行 **專注小偷：開始行動**（可以選「自訂…」輸入分鐘數），或用 **專注小偷：在編輯器開大畫面** 開一個大的遊戲畫面。

## 怎麼判斷分心

| 偵測方式 | 算專心 | 算分心 |
|---|---|---|
| **VS Code** | 在 VS Code 裡打字、移動游標、捲動程式碼、換檔案、用終端機、除錯 | 離開 VS Code 超過 90 秒（切出去）；在 VS Code 裡 5 分鐘完全沒動（發呆） |
| **示範** | 什麼都不按 | 按側邊欄下方的「滑手機／切出去／發呆」按鈕（適合 Demo） |

- 離開 VS Code 去查文件、回訊息，90 秒內回來都不算，側邊欄會顯示倒數。
- 分心時懷疑度上升，超過 50 小偷會躲起來，滿 100 被抓、進度倒退。每次開始分心還會多一位警衛。
- 連續專心一段時間會進入**心流**：小偷全身發光，這段時間的金幣多 20%。
- **commit 鑰匙**：這場行動中在本機做的 git commit 會在背景換成鑰匙（用 VS Code 內建的 Git，不用連 GitHub、不用 token），懷疑度到 90 時自動用掉一把替你引開警衛，結算時才揭曉。

## 設定

在設定裡搜尋「專注小偷」：

| 設定 | 預設 | 說明 |
|---|---|---|
| `focusThief.leaveGraceSeconds` | 90 | 離開 VS Code 幾秒內不算分心 |
| `focusThief.idleMinutes` | 5 | 幾分鐘完全沒動算發呆 |
| `focusThief.countCommits` | 開 | commit 換鑰匙 |
| `focusThief.map` | 午夜美術館 | 潛入的地圖（只換外觀） |

## 隱私

只看「VS Code 視窗有沒有在最前面」和「編輯器有沒有在動」，不讀你的程式碼內容、不錄影、不錄音、不上傳任何東西。
戰績（金幣、成功次數、連續天數、戰利品）存在 VS Code 裡，跟網頁版的瀏覽器紀錄分開。

## 安裝

- **裝 .vsix**：在 VS Code 的「擴充功能」面板右上角「⋯」→「從 VSIX 安裝…」，選 `focus-thief-<版本>.vsix`（更新時選新版本的檔案重新安裝就好）。
- **自己打包**：在專案根目錄執行 `node vscode-extension/build.mjs --vsix`（不用裝任何套件，Node 18 以上就行）。

## 開發

- 用 VS Code 打開 `vscode-extension/` 資料夾，按 F5：會先跑 `node build.mjs`，再開一個載入這個擴充套件的新視窗。
- `build.mjs` 會把網頁版的 `src/game/render.js`、`maps.js`、`chatter.js`、`rest.js`、`src/audio/music.js` 複製到 `media/game/`，
  並把 `src/game/engine.js`、`src/services/loot.js` 轉成 CommonJS 放到 `out/`。這些是產生出來的檔案（不進 git），要改請改網頁版的原檔。
- 檔案分工：
  - `extension.js`：擴充主程式（遊戲迴圈、狀態列、命令、把 VS Code 的事件接到偵測器）
  - `lib/watch.js`：分心偵測（純邏輯）
  - `lib/session.js`：畫面快照、狀態列文字、結算與戰績（純函式）
  - `lib/commits.js`：讀本機 git log 算新的 commit
  - `lib/html.js`、`media/webview.js`、`media/webview.css`：側邊欄與大畫面
- 測試在專案根目錄的 `tests/vscode-extension.test.js`（`node --test tests/*.test.js`）。
