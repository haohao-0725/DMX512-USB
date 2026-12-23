---
id: SPEC-0007
title: 動態覆蓋目標、多層 FX Cue 與音檔路徑自動連結
status: in-progress
phase: 4
created: 2026-12-23
updated: 2026-12-23
---

# SPEC-0007：動態覆蓋目標、多層 FX Cue 與音檔路徑自動連結

## 背景

在 Phase 4（[SPEC-0005](SPEC-0005-3d-preview-and-timeline.md)、[SPEC-0006](SPEC-0006-custom-stage-fx-and-live-editing.md)）完成後，實測與操作回饋指出三個影響編寫體驗的結構限制：

1. 舊版 `TimelineScope` 將燈種寫死為 `面光 / 彩燈 / Beam / 其他`，無法對應使用者自訂的群組或個別燈具。
2. 舊版 `Cue` 一次只能掛一個 `fx` 層，無法在同一時間點同時疊加多種獨立燈光變化（例如奇偶彩燈反相、面光呼吸與 Beam 畫圓並行），導致範例燈表顯得單調。
3. `*.dmxtimeline.json` 僅紀錄 `audioFileName` 而無本機路徑，重新開啟燈表時每次都要手動重選音檔。

## 目標

- 以動態群組與個別燈具取代寫死燈種的 `TimelineScope`。
- 讓單一 `Cue` 支援多層獨立 `fxLayers`（並新增 `static_color` 靜態色彩層）及既有 Cue 直接編輯。
- 透過 Tauri 原生選檔儲存 `audioFilePath`，載入燈表時自動讀取音檔，遺失時提示一鍵重新連結。
- 保持對舊版 `*.dmxtimeline.json` 的向下相容。

## 非目標（Non-goals）

- 本階段不實作完整多軌 DAW 拖曳式剪輯時間軸（關鍵影格曲線編輯留待後續）。
- 不將受版權保護的音檔本體嵌入或提交進 repo / JSON。
- 不變更 DMX 輸出硬體協定與 `dmx-driver-cyl-6602`。

## 需求

| ID | 優先級 | 需求 |
| --- | --- | --- |
| FR-1 | must | `TimelineScope` 改為 `mode`（`all` / `include` / `exclude`）搭配 `groupIds` 與 `fixtureIds`，動態讀取目前 Patch 的群組與燈具，並隨 `*.dmxtimeline.json` 儲存。 |
| FR-2 | must | `LiveView` 與 `FloatingPlaybackBar` 依實際 `TimelineScope` 鎖定受控管燈具 / 群組並顯示範圍摘要；未受控管燈具維持手動即時控制。 |
| FR-3 | must | `Cue` 新增 `fxLayers: FxConfig[]`（保留舊欄位 `fx` 向下相容），引擎依序疊加每一層效果並套用 `TimelineScope` 遮罩；`FxKind` 新增 `static_color`。 |
| FR-4 | must | 「時間碼與 3D」提供多層 FX 編輯（新增/刪除效果層、選目標燈具/群組、顏色 A/B、速度、相位差、強度、爆閃頻率），並支援編輯既有 Cue。 |
| FR-5 | must | `TimelineFile` 與 `ShowFile` 新增 `audioFilePath`；桌面端透過原生對話框取得路徑，載入燈表時若檔案存在即自動載入，不存在則保留波形並顯示重新連結提示。 |
| FR-6 | should | 更新 `docs/examples/pay-money-to-my-pain-home.dmxtimeline.json` 為使用多層 FX 的範例燈表（奇偶交錯、面光/彩燈/Beam 各自獨立層次）。 |
| NFR-1 | must | `core/` 維持零 IO；所有音檔讀取皆在 `apps/desktop/src-tauri/` 透過 Tauri command 完成（單檔上限 100 MiB）。 |
| NFR-2 | must | 載入缺少 `fxLayers`、`audioFilePath` 或含舊版 `scope` 欄位的 JSON 時不報錯。 |

## 驗收條件

- **AC-1（FR-1, FR-2）**：Given 建立自訂群組 `前排彩燈`（含 `par-1`, `par-2`），When 將 `TimelineScope` 設為 `include` 並只選 `前排彩燈` 播放燈表，Then `par-1`, `par-2` 由燈表控管且在現場控制鎖定，其餘燈具仍可手動即時調整。
- **AC-2（FR-3, FR-4）**：Given 一個 Cue 同時包含「`par-1,3,5,7` 靜態暖琥珀」與「`beam-1,2` `pan_tilt_sweep`」兩層，When 觸發該 Cue，Then 彩燈奇數顆輸出琥珀且雙 Beam 同時畫圓開光。
- **AC-3（FR-5）**：Given 燈表已存有有效的 `audioFilePath`，When 重新載入該 `*.dmxtimeline.json`，Then 軟體自動載入並可按空白鍵同步播放該音檔；When `audioFilePath` 指向不存在的檔案，Then 軟體保留 420 點波形並顯示「重新連結音檔」按鈕。
- **AC-4（NFR-2）**：Given 舊版 `*.dmxtimeline.json`（僅有單一 `fx` 與舊版 `scope`），When 載入引擎，Then 成功解析且 `scope` 預設為 `all`、原有 `fx` 正常播放。

## 風險與待確認

| 風險 | 緩解方式 |
| --- | --- |
| Windows ↔ macOS 跨機開啟燈表時絕對路徑不同 | 保留 `audioFileName` 與 420 點嵌入波形，找不到路徑時不中斷，僅提示重新連結。 |
| Tauri IPC 回傳大音檔消耗記憶體 | 使用 `tauri::ipc::Response` 回傳原始 binary bytes，並限制單檔上限 100 MiB。 |
