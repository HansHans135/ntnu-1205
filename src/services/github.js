// GitHub commit 換開鎖器：專注期間每 60 秒問一次 /api/github-commits，新 commit 就換成道具。

const POLL_MS = 60_000;

export function startCommitWatcher({ repo, since, onNew, onError = () => {} }) {
  let known = 0, timer = null, stopped = false; // since = 開場時間，所以起始就是 0
  async function poll() {
    try {
      const q = new URLSearchParams({ since: since.toISOString() });
      if (repo) q.set('repo', repo);
      const r = await fetch(`/api/github-commits?${q}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const { count } = await r.json();
      if (stopped) return;
      if (count > known) onNew(count - known);
      known = count;
    } catch (e) {
      onError(e);
    }
  }
  poll();
  timer = setInterval(poll, POLL_MS);
  return () => { stopped = true; clearInterval(timer); };
}
