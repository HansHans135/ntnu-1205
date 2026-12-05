// 查某個 repo 從 since 之後的 commit 數，用來換開鎖器。
// GITHUB_TOKEN 選填（私有 repo 或提高 rate limit 用），只在伺服器端讀取。

import { send } from './_lib/http.js';

// owner 只能是英數與連字號；repo 名稱不能是 . 或 ..，避免拼出別的 API 路徑
const REPO_RE = /^[A-Za-z0-9-]+\/(?!\.\.?$)[A-Za-z0-9_.-]+$/;

export default async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' });
  const url = new URL(req.url, 'http://localhost');
  const repo = url.searchParams.get('repo') || process.env.GITHUB_REPO || '';
  const since = new Date(url.searchParams.get('since') || '');
  if (!REPO_RE.test(repo)) return send(res, 400, { error: 'repo must be owner/name' });
  if (Number.isNaN(since.getTime())) return send(res, 400, { error: 'bad since' });

  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'focus-thief' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  try {
    const r = await fetch(`https://api.github.com/repos/${repo}/commits?since=${since.toISOString()}&per_page=100`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return send(res, r.status === 404 ? 404 : 502, { error: `github ${r.status}` });
    const list = await r.json();
    return send(res, 200, { count: Array.isArray(list) ? list.length : 0 });
  } catch (e) {
    return send(res, 502, { error: String(e.message || e) });
  }
}
