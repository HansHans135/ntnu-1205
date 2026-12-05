# README 加上 VS Code 擴充套件說明

- 作者：Claude
- 時間：2026-12-05 22:22

## 做了什麼
- `README.md`：「結構」清單多一行 `vscode-extension/`；檔案最後面新增「VS Code 擴充套件」一節（功能重點、`node vscode-extension/build.mjs --vsix` 打包、從 VSIX 安裝、F5 開發，連到 `vscode-extension/README.md`）

## 為什麼
- 使用者希望專案首頁的 README 也介紹這個小套件，放在最後面；評審或隊友看 GitHub 首頁就知道有 VS Code 版、怎麼安裝。

## 考慮過但沒採用的做法
- 無

## 目前狀態
- 只改文件。README 裡的打包指令在專案根目錄實際跑過，會產生 `vscode-extension/focus-thief-0.2.0.vsix`。

## 待辦 / 未完成
- [ ] 部署到 Vercel 後，可以在 README 最上面加上線上試玩網址

## 注意事項
- 只在原本的 README 最後面加內容，前面的段落都沒動。
