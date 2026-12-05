// 本機的 git commit → 遊戲裡的鑰匙。用 VS Code 內建 Git 擴充的 API 讀 log，不用連 GitHub、不用 token。
// countNewCommits 是純函式；watchCommits 把 vscode 當參數傳進來（測試時可以換成假的）。

// commits：Git API 的 repo.log() 結果；只算這場開始之後才 commit 的，同一個 hash 只算一次
function countNewCommits(commits, sinceMs, seen) {
  let n = 0;
  for (const c of commits || []) {
    if (!c || !c.hash || seen.has(c.hash)) continue;
    const at = c.commitDate || c.authorDate;
    const t = at instanceof Date ? at.getTime() : at ? new Date(at).getTime() : NaN;
    if (!(t >= sinceMs - 2000)) continue; // 時間對不上（或沒有時間）的不算
    seen.add(c.hash);
    n += 1;
  }
  return n;
}

// 開始監看：repo 狀態一變就查一次，另外每 15 秒保險再查一次。回傳停止用的函式
async function watchCommits(vscode, { sinceMs, onNew, intervalMs = 15000 }) {
  const ext = vscode.extensions.getExtension('vscode.git');
  if (!ext) return () => {};
  let api;
  try {
    const exports = ext.isActive ? ext.exports : await ext.activate();
    api = exports.getAPI(1);
  } catch {
    return () => {}; // 使用者關掉了 Git 功能
  }
  const seen = new Set();
  let stopped = false;
  let pending = null;
  const check = async () => {
    if (stopped) return;
    let n = 0;
    for (const repo of api.repositories) {
      try { n += countNewCommits(await repo.log({ maxEntries: 20 }), sinceMs, seen); } catch { /* 這個 repo 讀不到就跳過 */ }
    }
    if (n > 0 && !stopped) onNew(n);
  };
  const soon = () => {
    clearTimeout(pending);
    pending = setTimeout(check, 800);
  };
  const subs = api.repositories.map(r => r.state.onDidChange(soon));
  if (api.onDidOpenRepository) subs.push(api.onDidOpenRepository(r => subs.push(r.state.onDidChange(soon))));
  const timer = setInterval(check, intervalMs);
  return () => {
    stopped = true;
    clearInterval(timer);
    clearTimeout(pending);
    for (const d of subs) d.dispose?.();
  };
}

module.exports = { countNewCommits, watchCommits };
