# 文件規範

文件的讀者主要是 agent，其次是未來的自己。目標：好找、可信、不過時。

## 放哪裡

| 內容 | 位置 | 檔名 |
| --- | --- | --- |
| 願景、路線圖、架構、術語 | `docs/` 根目錄 | 固定檔名 |
| 規範 | `docs/conventions/` | `<topic>.md` |
| 功能 spec | `docs/specs/` | `SPEC-NNNN-<slug>.md` |
| 技術決策 | `docs/adr/` | `NNNN-<slug>.md` |
| UI / 視覺設計 | `docs/design/` | `<topic>.md` |
| 通訊協定（通用，與特定硬體無關） | `docs/protocols/` | `<protocol>.md` |
| 研究 / 實驗紀錄 | `docs/research/` | `YYYY-MM-DD-<slug>.md` |
| 特定硬體的一切 | `hardware/<device>/` | 見該資料夾 README |
| 模組說明 | 該模組資料夾的 `README.md` | — |
| 只給 agent 的目錄規則 | 該資料夾的 `AGENTS.md` | — |

## 寫法

- 繁體中文；專有名詞保留英文；全形標點（，。「」）。
- 檔名一律小寫 kebab-case（`SPEC-` 前綴例外）。
- 開頭一句話說明這份文件是什麼。
- 用表格整理可列舉的資訊，用 Mermaid 畫流程與架構。
- 連結用相對路徑，讓編輯器與 agent 都能點。
- 一份文件只講一件事；超過約 300 行就考慮拆開。

## 可信度標記

硬體、協定、量測相關敘述必須標出可信度：

| 標記 | 意思 |
| --- | --- |
| `[已驗證]` | 有實測證據，並附上連結（研究紀錄、抓包、照片） |
| `[推測]` | 根據線索推論，尚未實測 |
| `[待確認]` | 已知需要查證的問題 |

## Front matter

spec、ADR、研究紀錄使用 YAML front matter，讓 agent 能快速判斷狀態：

```yaml
---
id: SPEC-0001
title: 裝置辨識與協定確認
status: draft        # 依文件類型，見各模板
created: 2026-12-22
updated: 2026-12-22
related: [ADR-0003]
---
```

## 索引

新增 spec、ADR、研究紀錄時，**同時更新**該資料夾 `README.md` 的索引表。這是 agent 找文件的主要入口。

## 保持新鮮

- 程式行為改變時，同一個分支內更新對應文件。
- 過時的 spec / ADR 不刪除，把狀態改成 `superseded` 並連到新文件。
