# 新增 Dockerfile

- 作者：Hans
- 時間：2026-12-05 18:07

## 做了什麼
- 新增 `Dockerfile`：多階段建置，第一階段 `npm ci --ignore-scripts` + `npm run build`，第二階段只帶 `dist/`、`api/`、`scripts/serve.mjs`，用 `node` 使用者跑在 3000 埠。
- 新增 `scripts/serve.mjs`：零相依的 Node 伺服器，服務 `dist/` 靜態檔（找不到檔案就回 `index.html`，`assets/` 加長快取），並把 `/api/<name>` 交給 `api/<name>.js` 的 default handler（跟 `vite.config.js` 的 `devApi` 同一套做法）。
- 新增 `.dockerignore`：排除 `.env`、`node_modules`、`dist`、`.git` 等。

## 為什麼
- 除了 Vercel 之外，需要能在任何有 Docker 的環境（例如黑客松平台的沙箱）一鍵跑起完整作品，包含 AI 戰報、通緝令、GitHub commit 這些 `api/` 功能。

## 考慮過但沒採用的做法
- 用 nginx 只服務靜態檔：`api/` 功能會全部失效，放棄。
- 用 express / serve 套件：handler 本來就只用 Node 原生 req/res，不值得多加相依。

## 目前狀態
- 本機測過：`docker build -t focus-thief .` 成功；`docker run --rm -p 3000:3000 --env-file .env focus-thief` 後首頁 200、`/mediapipe/wasm/*.wasm` 200 且 `application/wasm`、`POST /api/heist-report` 沒給 key 時回 503（前端會改用模板）、不存在的 API 回 404。

## 待辦 / 未完成
- [ ] 鏡頭（getUserMedia）只在 `localhost` 或 HTTPS 下可用；部署到遠端要放在有 TLS 的反向代理後面。
- [ ] `vercel.json` 的 `maxDuration` 在 Docker 沒有對應限制，通緝令生成很久也不會被砍，必要時再加 timeout。

## 注意事項
- 影響全隊：新增建置設定（`Dockerfile`、`.dockerignore`）。沒有新增 npm 套件。
- 環境變數照 `.env.example`（`OPENROUTER_API_KEY`、`OPENROUTER_MODEL`、`OPENROUTER_IMAGE_MODEL`、`GITHUB_REPO`、`GITHUB_TOKEN`），用 `--env-file .env` 或 `-e` 傳入，不要寫進映像檔。另外可用 `PORT` 改埠號。
- 之後在 `api/` 新增檔案不用改 `serve.mjs`，自動對應 `/api/<檔名>`；但 api 檔若 import `src/` 或 npm 套件，需要同步調整 Dockerfile 第二階段要複製的東西。
