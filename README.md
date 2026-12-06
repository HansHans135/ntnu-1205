# 專注小偷 Focus Thief

> 你越專心，他越接近金庫。

一款用「真實專注度」控制的潛行網頁遊戲。你在現實中讀書、寫程式時，畫面裡的小偷會悄悄潛入金庫；一拿起手機、離開座位或發出太大的聲音，警衛就會起疑，被發現的話小偷要退回好幾步。**遊戲進行的時候你根本沒在玩，你在做正事。**

Haquaso 再吃一次黑客松作品。完整玩法與規格見 [企劃書.md](企劃書.md)，協作規範見 [CLAUDE.md](CLAUDE.md)。

![首頁：小偷在午夜美術館等你開始行動](docs/screenshots/title.jpg)

## 重點

1. **反差**：一款「不玩才會贏」的遊戲。你專心做正事，小偷才會前進；遊戲畫面從頭到尾不需要你操作。
2. **黑客松五個 track 都是核心機制，不是外掛功能**：
   - 網頁遊戲：整個遊戲本身
   - 放大他人能力：GitHub commit 換鑰匙、VS Code 擴充套件
   - 影像：鏡頭辨識手機、人、67 手勢
   - 聲音：麥克風噪音偵測、依懷疑度即時生成的配樂
   - 融入生活：番茄鐘、連續天數、休息引導
3. **跨裝置、不用安裝**：電腦用鏡頭、手機螢幕朝下蓋在桌上、編輯器用 VS Code 擴充套件，同一套規則。
4. **重視隱私**：鏡頭、麥克風、感測器的辨識都在瀏覽器裡跑，畫面不上傳。
5. **現場不怕出包**：沒網路、沒 API key、AI 回傳失敗都有離線備援（見下方 [AI 功能與離線備援](#ai-功能與離線備援)）；鏡頭出問題可以切示範模式。
6. **工程品質**：120 多個單元測試、Playwright e2e、commit 前自動掃描密鑰、Docker 一鍵部署。

**簡報**：網址後面加 `/slides/`（例如本機 `http://localhost:5173/slides/`、Docker `http://localhost:3000/slides/`、部署後 `https://<你的網域>/slides/`）。←／→ 換頁，`F` 全螢幕，`N` 講稿。

**快速試玩**：`npm install && npm run dev`，選「示範模式」、1 分鐘，按住 `P` 假裝看手機，就能看到懷疑度上升、小偷躲藏、被抓的完整流程。

## 畫面

| 心流：連續專心，小偷全身發光 | 分心太久：警報響起、進度倒退 |
|---|---|
| ![心流](docs/screenshots/flow.jpg) | ![警報](docs/screenshots/alarm.jpg) |
| **打開金庫：戰報、戰利品、關卡** | **休息：安全屋天亮、揭曉 commit 鑰匙** |
| ![結算](docs/screenshots/result.jpg) | ![休息](docs/screenshots/rest.jpg) |
| **黑市：外觀、地圖、道具** | **13 張地圖：遠景、天氣、窗形、地板都不同** |
| ![黑市](docs/screenshots/shop.jpg) | ![地圖](docs/screenshots/maps.jpg) |
| **行動路線：10 關犯罪生涯** | **VS Code 擴充套件：在編輯器裡潛入** |
| ![路線](docs/screenshots/route.jpg) | ![VS Code](docs/screenshots/vscode.jpg) |

<p align="center"><img src="docs/screenshots/mobile.jpg" width="260" alt="手機版"><br>手機版：直式畫面，手機蓋下模式拿起來就被發現</p>

## 架構

```mermaid
flowchart TB
    subgraph Browser[瀏覽器：辨識和遊戲全部在本地]
        CAM[鏡頭<br/>MediaPipe 物件與手部辨識] --> SIG[分心訊號]
        MIC[麥克風<br/>音量分析] --> SIG
        ORI[手機方向感測器<br/>頁面可見度] --> SIG
        SIG --> ENG[遊戲引擎 engine.js<br/>懷疑度、進度、警衛、道具]
        ENG --> RENDER[Canvas 畫面 render.js]
        ENG --> MUSIC[程序化配樂與音效]
        ENG --> LS[(localStorage／IndexedDB<br/>戰績、黑市、成就、收藏)]
    end
    PHONE[另一支手機<br/>蓋在桌上當感測器] -- HTTP 中繼／WebRTC --> SIG
    subgraph Server[伺服器 api/：唯一讀得到 API key 的地方]
        R[heist-report 戰報]
        W[wanted-poster 通緝令]
        L[real-loot 現實戰利品]
        G[github-commits]
        RR[remote-relay 手機中繼]
    end
    ENG -- 結算數字 --> R
    ENG -- 數字＋鏡頭畫面 --> W
    ENG -- 拍下的照片 --> L
    R --> OR[OpenRouter]
    W --> OR
    L --> OR
    ENG -- 每 60 秒 --> G --> GH[GitHub API]
    VS[VS Code 擴充套件] -. 共用 engine、render、黑市、成就 .-> ENG
```

## 玩法一覽

| 偵測方式 | 適合裝置 | 怎麼算分心 |
|---|---|---|
| **鏡頭模式** | 電腦、平板 | 鏡頭辨識手機與人、麥克風偵測噪音；比出 67 手勢會被警衛當場押走 |
| **手機蓋下模式** | 手機 | 把手機螢幕朝下放桌上，拿起來或切 App 就會被發現 |
| **鏡頭＋手機遙控** | 電腦＋手機 | 鏡頭模式打開「手機感測器」，手機掃 QR Code 後蓋在桌上，拿起來也算分心 |
| **示範模式** | 任何裝置 | 用按鈕或鍵盤假裝分心，Demo 用 |
| **VS Code** | 編輯器側邊欄 | 離開 VS Code 太久、在編輯器前發呆太久（見下方 [VS Code 擴充套件](#vs-code-擴充套件)） |

- **潛行與警衛**：懷疑度 50 小偷躲起來，100 被抓、進度倒退；每次分心多一位警衛（最多 5 位）。警衛有名字和個性，會講自己的台詞。
- **心流**：連續專心一段時間進入心流，小偷全身發光、配樂多一層旋律，金幣多 20%。
- **commit 換鑰匙**：專注時推的 commit 在背景換成鑰匙，快被抓時自動替你引開警衛，休息時才揭曉。
- **金庫密碼鎖**：專注達標後轉開三道密碼鎖拿額外獎勵。
- **休息**：結算後進安全屋，小偷在屋頂喝熱茶、即時生成的 lo-fi 音樂、呼吸引導。
- **黑市**：用金幣買小偷外觀（16 套）、地圖（13 張，每張的窗外遠景、天氣、窗形、牆面裝飾、地板都不一樣）、道具（12 種，例如 EX咖哩棒、半糖少冰珍奶、替身玩偶、招財貓）。
- **收藏與成長**：36 個成就、30 件金庫寶物（翠玉白菜、肉形石、茶葉蛋…）、犯罪生涯等級與 10 關路線。
- **AI 功能**：行動戰報、通緝令／逮捕通知單海報、現實戰利品（拍下桌上的東西，AI 鑑定取名、畫成收藏圖）。

## AI 功能與離線備援

所有 AI 功能都是選填，任何一步失敗都會自動改用離線版本，遊戲照樣能玩、Demo 不會卡住：

| 功能 | 正常情況 | 沒有 API key、沒網路、逾時，或 AI 回了英文 |
|---|---|---|
| 行動戰報 | AI 依這場數據寫 4～6 句戰報 | 改用離線模板，一樣依數據組出戰報 |
| 通緝令 | AI 寫罪名、代號、評語，再把鏡頭畫面畫成 9:16 海報 | 文字改用模板；海報改用瀏覽器裡用 Canvas 畫的離線版 |
| 現實戰利品 | AI 鑑定取名、畫成收藏圖，同一類東西不重複生圖 | 照片裁成圓形、取一個離線名字收進收藏櫃 |

- prompt 一律要求繁體中文，伺服器還會再檢查一次：AI 回的文字漢字比例不夠，就當作失敗、改用離線版（`api/_lib/lang.js`）。
- 傳給 AI 的數據只收數字和白名單字串，玩家沒辦法把任意文字塞進 prompt。

## 快速開始

```bash
npm install          # 會自動把 git hook 指到 .githooks（commit 前掃描密鑰）
npm run dev          # http://localhost:5173（簡報在 /slides/）
```

手機要用鏡頭、方向感測器必須走 HTTPS：

```bash
npm run dev:https    # 自簽憑證 + 區網 IP，手機瀏覽器開終端機印出的 Network 網址
```

## 環境變數（全部選填）

複製 `.env.example` 成 `.env`。這些變數只在 `api/` 伺服器端讀取，不要改成 `VITE_` 開頭（會被打包進前端）。

| 變數 | 用途 |
|---|---|
| `OPENROUTER_API_KEY` | AI 戰報、通緝令、現實戰利品；沒填就用離線模板 |
| `OPENROUTER_MODEL` | 文字模型，預設 `anthropic/claude-sonnet-5.5` |
| `OPENROUTER_IMAGE_MODEL` | 圖片模型（通緝令、現實戰利品），預設 `google/gemini-3-pro-image` |
| `GITHUB_REPO` | 預設監看的 repo（`owner/name`），遊戲裡也能輸入 |
| `GITHUB_TOKEN` | 私有 repo 或提高 rate limit |

## 測試

```bash
npm test             # 遊戲規則、商店、成就、API、VS Code 擴充套件的單元測試
npm run e2e          # Playwright 跑完各種模式並截圖到 test-results/
npm run check-secrets -- --all   # 掃描整個 repo 有沒有密鑰
```

網址加 `?speed=20` 可以快轉遊戲時間（測試用）。

## 示範模式快捷鍵

按住 `P` 看手機、`A` 離開座位、`N` 噪音、`S` 切換 App；`C` 模擬 commit、`L` 使用開鎖器、`7` 模擬 67 手勢。

## 部署

- **Vercel**：匯入此 repo 即可（自動偵測 Vite，`api/` 會變成 Serverless Functions）。環境變數設在 Vercel 後台。
- **Docker**：`docker build -t focus-thief .`，再 `docker run --rm -p 3000:3000 --env-file .env focus-thief`。用 `scripts/serve.mjs` 同時服務前端和 `api/`，手機遙控的中繼在單一行程裡最穩。

## 結構

```
src/game/engine.js     遊戲規則（純邏輯，有單元測試）
src/game/render.js     Canvas 場景、角色、地圖、光影與後製（全程式繪圖，沒有圖片素材）
src/game/maps.js       13 張地圖的場景設定
src/game/              另有 rest.js（安全屋）、vault.js（密碼鎖）、tutorial.js（新手教學）、chatter.js（警衛台詞）
src/audio/music.js     程序化配樂與音效
src/sensors/           鏡頭（MediaPipe 物件與手部偵測）、麥克風、手機方向、手機遙控
src/services/          戰績、黑市、成就、寶物、生涯等級、戰報、通緝令圖庫、現實戰利品、GitHub 輪詢
api/                   heist-report、wanted-poster、real-loot（OpenRouter）、github-commits、remote-relay
scripts/               e2e、密鑰掃描、Docker 用的小伺服器
slides/                黑客松簡報（GSAP，單一 HTML，build 時複製到 dist/slides/）
vscode-extension/      VS Code 擴充套件（見下一節）
```

## VS Code 擴充套件

不開網頁也能玩：`vscode-extension/` 是專注小偷的 VS Code 版。小偷住在側邊欄，在 VS Code 裡寫程式就算專心；離開 VS Code 太久、或在編輯器前發呆太久，警衛就會起疑。遊戲規則、畫面、黑市、成就、寶物都直接沿用網頁版的程式。

- 這場在本機做的 git commit 會在背景換成鑰匙（用 VS Code 內建的 Git，不用 token）
- 最下面的狀態列隨時顯示進度與懷疑度，側邊欄收起來也會繼續算
- 大廳有**黑市**（外觀、地圖、道具）、**成就**（含 VS Code 才有的「黏在編輯器上」「提交狂魔」等）、**寶物庫**
- 可以自訂專注（1～180 分鐘）和休息（1～60 分鐘）時間，開完金庫可以進安全屋休息
- 有「示範」模式，Demo 時用按鈕假裝分心
- 戰績、金幣、收藏存在 VS Code 裡，跟網頁版分開

安裝：

```bash
node vscode-extension/build.mjs --vsix   # 不用裝任何套件，會產生 vscode-extension/focus-thief-<版本>.vsix
```

在 VS Code「擴充功能」面板右上角「⋯」→「從 VSIX 安裝…」選那個檔案，左邊活動列就會多一個面具圖示。

開發：用 VS Code 打開 `vscode-extension/` 資料夾按 F5。詳細說明見 [vscode-extension/README.md](vscode-extension/README.md)。

## 隱私

- 鏡頭、麥克風、手機感測器的辨識都在瀏覽器裡跑，不錄影、不錄音、不上傳畫面。
- 只有用到 AI 功能時，才會把資料送到伺服器端的 `api/`，再由伺服器呼叫 OpenRouter：戰報送這場的統計數字；通緝令要自己打開，會送鏡頭拍到的畫面；現實戰利品送你拍或上傳的那張照片。
- API key 只放在伺服器端的 `.env`，不會進前端也不會進 git（commit 前有 hook 掃描密鑰）。
