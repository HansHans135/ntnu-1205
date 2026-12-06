import { defineConfig, loadEnv } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';

// MediaPipe 的 wasm 放在自己的網站上，現場不用再連 CDN 抓（只複製用得到的那一組）
const WASM_SRC = 'node_modules/@mediapipe/tasks-vision/wasm';
const WASM_DST = 'public/mediapipe/wasm';
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  if (existsSync(`${WASM_SRC}/${f}`) && !existsSync(`${WASM_DST}/${f}`)) {
    mkdirSync(WASM_DST, { recursive: true });
    copyFileSync(`${WASM_SRC}/${f}`, `${WASM_DST}/${f}`);
  }
}

// 本機開發時用 Vite 中介層模擬 Vercel 的 api/ 函式，部署後由 Vercel 直接執行同一份檔案
function devApi() {
  return {
    name: 'focus-thief-dev-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const m = req.url.match(/^\/api\/([a-z0-9-]+)(?:\?|$)/);
        if (!m) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${m[1]}.js`);
          await mod.default(req, res);
        } catch (e) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: String(e.message || e) }));
        }
      });
    },
  };
}

// 簡報（/slides/）是獨立的靜態頁，build 時原封不動複製進 dist；證物牆用到 docs/screenshots，一起帶上
function copySlides() {
  return {
    name: 'focus-thief-slides',
    apply: 'build',
    closeBundle() {
      cpSync('slides', 'dist/slides', { recursive: true, filter: (f) => !f.endsWith('noir.html') });
      cpSync('docs/screenshots', 'dist/docs/screenshots', { recursive: true });
    },
  };
}

export default defineConfig(({ mode }) => {
  // 只把 .env 載入 Node 端的 process.env，不會進前端
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return {
    plugins: [devApi(), copySlides(), mode === 'https' && basicSsl()].filter(Boolean),
    server: { host: mode === 'https' },
  };
});
