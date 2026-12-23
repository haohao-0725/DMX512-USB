# core/

燈光引擎（crate：`dmx-core`）。純邏輯，不碰任何 IO（無 USB、無網路、無檔案系統、無系統時鐘、無 UI 框架）。

## 模組

| 模組 | 內容 |
| --- | --- |
| `address.rs` | `DmxAddress`（1–512）↔ `index`（0–511）、`UniverseId`（1 起算）、`CoreError` |
| `universe.rs` | 512 bytes `Universe` buffer（預設全 0 blackout） |
| `clock.rs` | `Clock` trait 與測試用 `FakeClock` |
| `merger.rs` | `MergeMode`（HTP / LTP）、`MergeLayer`、`Fade`、`Merger`（grand master + blackout） |
| `fixture.rs` | 符合 `fixtures/schema/fixture.schema.json` 的資料模型與驗證，編譯期嵌入三款社團預設燈具 |
| `show.rs` | `ShowFile`（`schemaVersion: 1`）、Patch 重疊 / 越界驗證、Groups、Scenes、Chases、社團預設場次（112 ch） |
| `engine.rs` | `EngineState` 單一事實來源狀態機（接受外部注入 `now_ms`） |

## 測試

```powershell
cargo test -p dmx-core
```

狀態：Phase 1–2 完成（[SPEC-0002](../docs/specs/SPEC-0002-core-and-drivers.md)、[SPEC-0003](../docs/specs/SPEC-0003-fixtures-patch-and-show.md)）。
