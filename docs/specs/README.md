# Specs

功能規格。每份 spec 定義「要做什麼」與「怎樣算完成」，不定義「怎麼實作」（那是 ADR 與程式碼的事）。

## 規則

- 新功能動工前必須有 spec，且狀態為 `ready`（使用者確認過）。
- 用 `write-spec` skill 從 [_template.md](_template.md) 建立。
- 編號連續：`SPEC-0001`、`SPEC-0002`…，不重複使用。
- 實作過程中需求改變：先改 spec，再改程式。

## 狀態

| 狀態 | 意思 |
| --- | --- |
| `draft` | 草稿，尚未經使用者確認 |
| `ready` | 已確認，可以動工 |
| `in-progress` | 實作中 |
| `done` | 所有驗收條件通過 |
| `superseded` | 被新 spec 取代（文件內連到新的） |

## 索引

| ID | 標題 | 狀態 | Phase |
| --- | --- | --- | --- |
| [SPEC-0001](SPEC-0001-device-identification.md) | CYL-6602 裝置辨識與協定確認 | draft | 0 |
