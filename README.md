# 專注小偷 Focus Thief

> 你越專心，他越接近金庫。

一款用「真實專注度」控制的潛行網頁遊戲。玩法與規格見 [企劃書.md](企劃書.md)，協作規範見 [CLAUDE.md](CLAUDE.md)。

## 快速開始

```bash
npm install          # 會自動把 git hook 指到 .githooks（commit 前掃描密鑰）
npm run dev          # http://localhost:5173
```

手機要用鏡頭、方向感測器必須走 HTTPS：

```bash
npm run dev:https    # 自簽憑證 + 區網 IP，手機瀏覽器開終端機印出的 Network 網址
```

## 環境變數（全部選填）

複製 `.env.example` 成 `.env`。這些變數只在 `api/` 伺服器端讀取。

| 變數 | 用途 |
|---|---|
| `OPENROUTER_API_KEY` | AI 行動戰報；沒填就用離線模板 |
| `OPENROUTER_MODEL` | 預設 `anthropic/claude-sonnet-5.5` |
| `GITHUB_REPO` | 預設監看的 repo（`owner/name`），遊戲裡也能輸入 |
| `GITHUB_TOKEN` | 私有 repo 或提高 rate limit |

## 測試

```bash
npm test             # 遊戲規則與 API 單元測試
npm run e2e          # Playwright 跑完三種模式並截圖到 test-results/
npm run check-secrets -- --all   # 掃描整個 repo 有沒有密鑰
```

網址加 `?speed=20` 可以快轉遊戲時間（測試用）。

## 示範模式快捷鍵

按住 `P` 看手機、`A` 離開座位、`N` 噪音、`S` 切換 App；`C` 模擬 commit、`L` 使用開鎖器。

## 部署

Vercel 匯入此 repo 即可（自動偵測 Vite，`api/` 會變成 Serverless Functions）。環境變數設在 Vercel 後台。

## 結構

```
src/game/engine.js   遊戲規則（純邏輯，有單元測試）
src/game/render.js   Canvas 場景、角色骨架、光影與後製
src/audio/music.js   程序化配樂與音效
src/sensors/         鏡頭（MediaPipe）、麥克風、手機方向
src/services/        戰績、戰報、GitHub 輪詢
api/                 Vercel 函式：heist-report（OpenRouter）、github-commits
scripts/             e2e、密鑰掃描
```
