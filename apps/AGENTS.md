# apps/ 的 agent 規則

## UI 工作前必讀

1. [docs/design/ui-direction.md](../docs/design/ui-direction.md)
2. `.agents/skills/unslop/SKILL.md`，以及 `references/tokens.md`、`references/signs.md`、`references/cjk.md`

完成 UI 變更後，跑一次 unslop 的 checklist，並在回報中列出結果。

## 架構規則

- app 不持有自己的輸出狀態；所有輸出都來自 engine。
- UI 執行緒不得執行 USB 或檔案 IO。
- blackout 與 grand master 必須在每個主要畫面可一步觸及。
- 裝置斷線狀態必須明顯可見。
- 不同 app 之間共用 UI 元件或 design tokens 時，抽到共用位置並寫 ADR，不要複製貼上。
