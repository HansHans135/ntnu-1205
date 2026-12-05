// 通緝令圖庫：做好的通緝令／逮捕通知單存在 IndexedDB（圖片 data URL 太大，localStorage 放不下），只留在這台裝置。
// 任何錯誤（無痕模式、不支援）都安靜失敗，圖庫就是空的。

const DB = 'focus-thief';
const STORE = 'posters';
// 第 2 版多一個 relics（現實戰利品，見 relics.js），兩邊共用同一個資料庫
const STORES = [STORE, 'relics'];
const MAX = 60; // 超過就刪掉最舊的

let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 2);
      req.onupgradeneeded = () => {
        for (const name of STORES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}

export function run(mode, fn, store = STORE) {
  return db().then(d => new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode);
    const out = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(out?.result);
    tx.onerror = () => reject(tx.error);
  }));
}

// entry: { id, at, kind, image, alias, themeName, crime, success, focusSec }；同一個 id 會覆蓋（撤退蓋章後更新）
export async function savePoster(entry) {
  try {
    await run('readwrite', st => st.put(entry));
    const all = await listPosters();
    if (all.length > MAX) await run('readwrite', st => all.slice(MAX).forEach(p => st.delete(p.id)));
    return true;
  } catch {
    return false;
  }
}

export async function listPosters() {
  try {
    const all = await run('readonly', st => st.getAll());
    return (all || []).sort((a, b) => b.at.localeCompare(a.at));
  } catch {
    return [];
  }
}

export async function deletePoster(id) {
  try { await run('readwrite', st => st.delete(id)); } catch { /* 忽略 */ }
}

export async function countPosters() {
  try { return (await run('readonly', st => st.count())) || 0; } catch { return 0; }
}
