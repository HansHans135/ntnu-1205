// 商店道具的小圖示（SVG 字串）。網頁版黑市和 VS Code 版黑市共用（vscode-extension/build.mjs 會複製一份過去）。
// 不能有 import，VS Code 版的 webview 直接載入這個檔案。

export const ITEM_ICONS = {
  lockpick: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><circle cx="9" cy="16" r="5"/><path d="M14 16h14M23 16v4M27 16v3"/></svg>',
  decoy: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><circle cx="16" cy="8" r="4"/><path d="M16 12v10M10 15l6 2 6-2M12 29l4-7 4 7M7 6l2 2M25 6l-2 2"/></svg>',
  earplugs: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M7 12a3 3 0 0 1 6 0v8a3 3 0 0 1-6 0zM16 15a3 3 0 0 1 6 0v8a3 3 0 0 1-6 0zM7 16h6M16 19h6M23 4h5l-5 5h5"/></svg>',
  jacket: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M21 4v25M21 17h7M28 17v12M7 6h10l2 5-2 10H7L5 11zM10 6l2 4 2-4M12 10v11"/></svg>',
  badge: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M16 3l11 6.5v13L16 29 5 22.5v-13zM16 9l6 3.5v7L16 23l-6-3.5v-7zM14 12l2.5 3.5L15 19"/></svg>',
  boba: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M8 9h16M9.5 9l2 19h9l2-19M17 9l4-7M12 14h8"/><circle cx="14" cy="24" r="1.3"/><circle cx="18" cy="24" r="1.3"/><circle cx="16" cy="21" r="1.3"/><circle cx="13.5" cy="18.5" r="1.3"/><circle cx="18.5" cy="18.5" r="1.3"/></svg>',
  energy: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M12 8a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v17a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2zM13 9h6M17 11l-3 6h4l-3 6M12 14c-3-2-7-1-9 2 3 0 6 0 9 1M20 14c3-2 7-1 9 2-3 0-6 0-9 1"/></svg>',
  snack: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M9 7l1.75-2 1.75 2 1.75-2 1.75 2 1.75-2 1.75 2 1.75-2 1.75 2M9 7l1 21h12l1-21M12.5 21c2 2 5 2 7 0"/><circle cx="13" cy="15" r="1"/><circle cx="19" cy="15" r="1"/></svg>',
  glowstick: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M7.5 22.5l11-11a2.1 2.1 0 0 1 3 3l-11 11a2.1 2.1 0 0 1-3-3zM10 20l3 3M24 5l1.5-2.5M27.5 9l2.5-1M27 14h3M19.5 5.5L19 3"/></svg>',
  box: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M5 13h22v15H5zM5 13l4-6h14l4 6M16 7v6M10 19h12"/><circle cx="13" cy="21.5" r="0.9"/><circle cx="19" cy="21.5" r="0.9"/></svg>',
  luckycat: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M9 9l1-5 4 3h4l4-3 1 5M8.5 12a7.5 7 0 0 0 15 0 7.5 7 0 0 0-15 0M12 11.5c.6.6 1.4.6 2 0M18 11.5c.6.6 1.4.6 2 0M15 15l1 1 1-1M10 18v10h12V18M22 19c3-1 4-5 4-9"/><circle cx="26" cy="8" r="2"/><circle cx="16" cy="23" r="2.5"/></svg>',
  curry: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor"><path d="M16 2l2.5 4v14h-5V6zM9 20h14M16 20v6M6 8l3 1.5M26 8l-3 1.5M6 14h3M26 14h-3M18.5 11c1.2.4 1.2 2 0 2.4"/><circle cx="16" cy="28" r="1.6"/></svg>',
};
