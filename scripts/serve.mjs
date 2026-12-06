// 正式環境用的小伺服器（Docker 用）：服務 vite build 出來的 dist/，並把 /api/<name> 交給 api/<name>.js。
// 跟 vite.config.js 的 devApi 一樣直接呼叫 Vercel 函式，不需要額外套件。

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const ROOT = resolve('dist');
const PORT = Number(process.env.PORT) || 3000;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.task': 'application/octet-stream',
  '.tflite': 'application/octet-stream',
};

async function serveApi(name, req, res) {
  let mod;
  try {
    mod = await import(`../api/${name}.js`);
  } catch {
    res.statusCode = 404;
    return res.end(JSON.stringify({ error: 'not found' }));
  }
  try {
    await mod.default(req, res);
  } catch (e) {
    if (!res.headersSent) res.statusCode = 500;
    res.end(JSON.stringify({ error: String(e.message || e) }));
  }
}

async function serveStatic(pathname, res) {
  let file = normalize(join(ROOT, decodeURIComponent(pathname)));
  if (!file.startsWith(ROOT)) {
    res.statusCode = 403;
    return res.end();
  }
  try {
    if ((await stat(file)).isDirectory()) {
      // 資料夾網址補上結尾斜線（例如 /slides → /slides/），頁面裡的相對路徑才會對
      if (!pathname.endsWith('/')) {
        res.writeHead(301, { Location: `${pathname}/` });
        return res.end();
      }
      file = join(file, 'index.html');
    }
  } catch {
    file = join(ROOT, 'index.html');
  }
  try {
    const body = await readFile(file);
    res.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream');
    if (file.includes(`${ROOT}/assets/`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end('not found');
  }
}

createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const m = pathname.match(/^\/api\/([a-z0-9-]+)\/?$/);
  if (m) return serveApi(m[1], req, res);
  serveStatic(pathname, res);
}).listen(PORT, () => console.log(`Focus Thief on http://localhost:${PORT}`));
