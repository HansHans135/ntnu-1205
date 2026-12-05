// VS Code 裡的分心偵測：離開 VS Code 太久、或在 VS Code 裡太久沒動。
// 純邏輯，時間（毫秒）都用參數傳進來，方便測試；extension.js 負責把 VS Code 的事件接進來。
//
// 對應到 engine.js 的分心訊號：
//   離開 VS Code 超過寬限 → appSwitch（切換 App，懷疑度漲最快）
//   太久沒打字、沒移動游標、沒捲動、沒用終端機 → away（離開座位，engine 另外有 6 秒寬限）
//   示範模式：只看側邊欄按鈕（phone / appSwitch / away / noise），不偵測 VS Code

class FocusWatcher {
  constructor({ leaveGraceSec = 90, idleSec = 300, now = Date.now(), focused = true } = {}) {
    this.leaveGraceSec = leaveGraceSec;
    this.idleSec = idleSec;
    this.focused = focused;
    this.blurAt = focused ? null : now;
    this.lastActivity = now;
    this.demoSignals = { phone: false, appSwitch: false, away: false, noise: false };
  }

  setOptions({ leaveGraceSec, idleSec } = {}) {
    if (leaveGraceSec > 0) this.leaveGraceSec = leaveGraceSec;
    if (idleSec > 0) this.idleSec = idleSec;
  }

  // 打字、移動游標、捲動、換分頁、用終端機、開始除錯、點側邊欄……都算有在動
  activity(now = Date.now()) {
    this.lastActivity = now;
  }

  windowFocus(focused, now = Date.now()) {
    if (focused === this.focused) return;
    this.focused = focused;
    if (focused) {
      this.blurAt = null;
      this.lastActivity = now; // 回到 VS Code 本身就算有動
    } else {
      this.blurAt = now;
    }
  }

  demo(signal, on) {
    if (signal in this.demoSignals) this.demoSignals[signal] = !!on;
  }

  clearDemo() {
    for (const k of Object.keys(this.demoSignals)) this.demoSignals[k] = false;
  }

  // 新的一場開始：重新計時，不要把上一場的發呆算進來
  reset(now = Date.now()) {
    this.lastActivity = now;
    if (!this.focused) this.blurAt = now;
    this.clearDemo();
  }

  leftSec(now = Date.now()) {
    return this.focused || this.blurAt == null ? 0 : Math.max(0, (now - this.blurAt) / 1000);
  }

  idleFor(now = Date.now()) {
    return this.focused ? Math.max(0, (now - this.lastActivity) / 1000) : 0;
  }

  signals(now = Date.now(), mode = 'vscode') {
    if (mode === 'demo') return { ...this.demoSignals };
    return {
      phone: false,
      noise: false,
      appSwitch: this.leftSec(now) > this.leaveGraceSec,
      away: this.idleFor(now) > this.idleSec,
    };
  }

  // 給畫面顯示的小標籤：{ text, tone: 'grace' | 'hot' }
  chips(now = Date.now(), mode = 'vscode') {
    if (mode === 'demo') {
      const labels = { phone: '手機', appSwitch: '切換 App', away: '離開座位', noise: '噪音' };
      return Object.keys(labels).filter(k => this.demoSignals[k]).map(k => ({ text: labels[k], tone: 'hot' }));
    }
    const out = [];
    const left = this.leftSec(now);
    if (left > this.leaveGraceSec) out.push({ text: '離開 VS Code', tone: 'hot' });
    else if (left >= 1) out.push({ text: `離開 VS Code ${Math.floor(left)} 秒・${Math.ceil(this.leaveGraceSec - left)} 秒內回來不算`, tone: 'grace' });
    const idle = this.idleFor(now);
    if (idle > this.idleSec) out.push({ text: '好像在發呆', tone: 'hot' });
    else if (idle > this.idleSec - 30) out.push({ text: `一陣子沒動了・${Math.ceil(this.idleSec - idle)} 秒後算發呆`, tone: 'grace' });
    return out;
  }
}

module.exports = { FocusWatcher };
