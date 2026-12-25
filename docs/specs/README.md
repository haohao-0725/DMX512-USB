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
| [SPEC-0001](SPEC-0001-device-identification.md) | CYL-6602 裝置辨識與協定確認 | done | 0 |
| [SPEC-0002](SPEC-0002-core-and-drivers.md) | Core 引擎、DMX Driver 介面與 CLI | done | 1 |
| [SPEC-0003](SPEC-0003-fixtures-patch-and-show.md) | 燈庫、Patch、群組、場景與 Show 存檔 | done | 2 |
| [SPEC-0004](SPEC-0004-desktop-and-lan-remote.md) | 桌面即時控台與平板 LAN 多點觸控遙控 | done | 3 |
| [SPEC-0005](SPEC-0005-3d-preview-and-timeline.md) | 簡易 3D 舞台預覽、Cue List 與時間碼 Timeline | done | 4 |
| [SPEC-0006](SPEC-0006-custom-stage-fx-and-live-editing.md) | 自訂 3D 舞台、動態燈表效果、拆分檔案格式與現場編輯強化 | done | 4 |
| [SPEC-0007](SPEC-0007-dynamic-scope-multilayer-cue-and-audio-path.md) | 動態覆蓋目標、多層 FX Cue 與音檔路徑自動連結 | done | 4 |
| [SPEC-0008](SPEC-0008-fixture-library-icons-and-patch-ux.md) | 獨立燈庫檔案、燈具圖示與 Patch 體驗升級 | in-progress | 4 |
