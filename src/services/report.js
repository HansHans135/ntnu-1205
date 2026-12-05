// 行動戰報：優先呼叫 /api/heist-report（伺服器端用 OpenRouter），失敗就用模板，現場沒網路也能 Demo。

import { SIGNAL_LABELS } from '../game/engine.js';

export function reportPayload(s) {
  return {
    success: s.success,
    busted: !!s.busted, // 比了 67 手勢被抓包，這場被強制結束
    mode: s.mode,
    goalSec: Math.round(s.goalSec),
    focusSec: Math.round(s.focusSec),
    elapsedSec: Math.round(s.elapsedSec),
    caught: s.caught,
    commits: s.commits,
    lockpicksUsed: s.lockpicksUsed,
    coins: s.coins,
    maxSuspicion: Math.round(s.maxSuspicion),
    longestStreakSec: Math.round(s.longestStreak),
    distractSec: Object.fromEntries(Object.entries(s.distractSec).map(([k, v]) => [k, Math.round(v)])),
  };
}

export async function fetchReport(payload, timeoutMs = 12000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch('/api/heist-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    if (!data.text) throw new Error('empty');
    return { text: data.text.trim(), source: 'ai' };
  } catch {
    return { text: templateReport(payload), source: 'template' };
  } finally {
    clearTimeout(timer);
  }
}

const mmss = sec => `${Math.floor(sec / 60)} 分 ${String(sec % 60).padStart(2, '0')} 秒`;

export function templateReport(p) {
  const worst = Object.entries(p.distractSec).sort((a, b) => b[1] - a[1])[0];
  const lines = [];
  if (p.success) {
    lines.push(p.caught === 0
      ? `行動代號「靜默」：零失誤。小偷在 ${mmss(p.elapsedSec)} 內摸進金庫，警衛到現在還以為今晚很平靜。`
      : `金庫到手，但過程不太優雅。警衛被驚動了 ${p.caught} 次，小偷每次都得退回暗處重新來過。`);
  } else if (p.busted) {
    lines.push(`行動代號「六七」：小偷在 ${mmss(p.elapsedSec)} 時對著監視器比了 67，警衛當場把他按在地上，一路押到刑場綁上十字架，鞭子聲整座城都聽得到。`);
    lines.push(`走完 ${Math.round(p.focusSec / Math.max(1, p.goalSec) * 100)}% 的路線才破功，這不是失手，這是自首。`);
  } else {
    lines.push(`行動中止。小偷只走完 ${Math.round(p.focusSec / Math.max(1, p.goalSec) * 100)}% 的路線，就從通風口撤退了。`);
  }
  lines.push(`你最長一次連續專注了 ${mmss(p.longestStreakSec)}${p.longestStreakSec >= 300 ? '，那段時間你根本是空氣。' : '，下次試著撐更久一點。'}`);
  if (worst && worst[1] > 0) {
    lines.push(`今晚最大的破綻是「${SIGNAL_LABELS[worst[0]]}」，一共讓警衛起疑了 ${worst[1]} 秒。`);
  } else {
    lines.push('全程沒有任何破綻，這種紀律連老大都會點頭。');
  }
  if (p.commits > 0) lines.push(`途中你推了 ${p.commits} 個 commit，換到的開鎖器派上了用場。`);
  lines.push(`帶回 ${p.coins} 枚金幣。${p.success ? '下一間金庫，明天見。' : '休息一下，再潛入一次。'}`);
  return lines.join('\n');
}
