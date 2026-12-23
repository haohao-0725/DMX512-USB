# ADR（Architecture Decision Records）

記錄「為什麼這樣決定」。程式碼會說明做了什麼，ADR 說明當時有哪些選項、為什麼選這個。

## 規則

- 用 `record-decision` skill 從 [_template.md](_template.md) 建立。
- 編號連續、不重複使用：`0001-<slug>.md`。
- **Accepted 的 ADR 不修改內容**；要改變決定就寫新的 ADR，並把舊的狀態改為 `superseded by ADR-XXXX`。
- 什麼時候要寫：選語言 / 框架 / 函式庫、定檔案格式、定通訊協定、改模組邊界、新增頂層資料夾、任何之後很難反悔的選擇。

## 狀態

| 狀態 | 意思 |
| --- | --- |
| `proposed` | 提案中，等使用者決定 |
| `accepted` | 已採納 |
| `rejected` | 討論後不採納（保留紀錄） |
| `superseded by ADR-XXXX` | 被取代 |

## 索引

| ADR | 標題 | 狀態 |
| --- | --- | --- |
| [0001](0001-record-architecture-decisions.md) | 使用 ADR 記錄技術決策 | accepted |
| [0002](0002-repository-layout.md) | Repo 目錄結構 | accepted |
| [0003](0003-tech-stack.md) | 技術棧選擇（Rust + Tauri 2 + Web 前端） | accepted |
| [0004](0004-remote-control-strategy.md) | 平板 / 行動裝置控制策略（LAN Web 多點觸控優先） | accepted |
| [0005](0005-split-file-formats.md) | 拆分 Patch、3D 舞台場景與燈表為獨立存檔格式 | accepted |
