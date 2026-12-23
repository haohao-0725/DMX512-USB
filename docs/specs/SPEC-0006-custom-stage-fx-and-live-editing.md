---
id: SPEC-0006
title: 自訂 3D 舞台、動態燈表效果、拆分檔案格式與現場編輯強化
status: in-progress
phase: 4
created: 2026-12-23
updated: 2026-12-23
related: [ADR-0003, ADR-0005, SPEC-0004, SPEC-0005]
---

# SPEC-0006：自訂 3D 舞台、動態燈表效果、拆分檔案格式與現場編輯強化

## 摘要

將 Patch、3D 舞台場景與歌曲燈表拆分為獨立存檔並提供資料夾清單快速切換；新增可自由擺放三腳架橫桿與燈具座標的 3D 場景編輯器；為燈表加入參數化動態效果（顏色循環、雙色交替、呼吸脈衝、頻閃與搖頭燈掃動）；修復播放時 3D 視角鎖定與燈表停止後現場面板卡死問題；並開放現場彩燈複選、自訂群組與自訂場景編輯。

## 目標

- 修復播放燈表時 `Stage3DPreview` 反覆重建 WebGLRenderer 導致視角無法切換的 bug
- 修復播放過燈表後現場面板被鎖定卡死的 bug（`timeline_stop` 完整釋放 playback/fade/FX，且手動操作 Programmer 優先覆寫 playback，另提供「釋放燈表 / 場景」按鈕）
- 區分波形軸中「時間軸 playhead（琥珀 `#d9922e`）」與「目前跳轉 Cue（青藍 `#38bdf8`）」的顯示顏色
- 依 [ADR-0005](../adr/0005-split-file-formats.md) 拆分 `*.dmxpatch.json`、`*.dmxstage.json`、`*.dmxtimeline.json`，並提供資料夾清單面板快速切換多首歌曲
- 新增「3D 場景編輯」介面：支援 `tripod`（大三腳架 + 橫桿，預設兩支各 2 燈共 4 燈範本）、`truss`、`floor` 支架增刪與燈具 `X/Y/Z` / `Yaw/Pitch` 自由調整
- 燈表 Cue 支援 `Scene`、`Chase` 與參數化動態 `Fx`（`color_cycle`、`color_alt`、`dimmer_pulse`、`strobe_burst`、`pan_tilt_sweep`）
- 現場控制面板支援：燈具複選同步調整軌道、自訂群組（名稱、顏色標籤、對應燈具與通道角色）、自訂場景（擷取目前輸出 / 新增 / 編輯 / 刪除）

## 非目標

- 不實作拖曳 3D Gizmo 或匯入 `.obj` / `.gltf` 外部模型（先以即時數值滑桿 + 即時 3D 預覽達成精準且輕量的編輯）
- 不實作音檔內嵌打包（僅記錄檔名提示）

## 需求

### 功能需求

| ID | 需求 | 優先度 |
| --- | --- | --- |
| FR-1 | 播放燈表時，只要 Patch 與 3D 場景結構未變，3D 視角不得重置或重建 Renderer | must |
| FR-2 | 手動拖曳現場推桿（Programmer）必須優先覆寫同通道的 Playback / Cue / FX 輸出，且 `timeline_stop` 與「釋放燈表」必須清空 playback、fade 與動態 FX | must |
| FR-3 | 音訊波形軸必須以不同顏色區分 Playhead（`#d9922e`）與目前作用/跳轉 Cue（`#38bdf8`） | must |
| FR-4 | 必須支援獨立讀寫 `*.dmxpatch.json`、`*.dmxstage.json`、`*.dmxtimeline.json` 與資料夾掃描清單 | must |
| FR-5 | 3D 場景必須支援自訂 `tripod`（三腳架 + 橫桿）、`truss`、`floor` 與每顆燈具的 `x/y/z/yaw/pitch`，內建「社團三腳架 4 燈」與「雙層 Truss」預設 | must |
| FR-6 | Cue 必須支援 `scene`、`chase` 與 `fx`（`color_cycle` / `color_alt` / `dimmer_pulse` / `strobe_burst` / `pan_tilt_sweep`），並於 `dmx-core` 內以注入時間純函數運算 | must |
| FR-7 | 現場控制必須支援複選多顆燈具（含快捷全選彩燈/單數/雙數）同步調整細部軌道 | must |
| FR-8 | 群組必須支援自訂名稱、顏色標籤、綁定燈具清單與目標通道角色（`dimmer`/`red`/`green`/`blue`/`white`/`strobe`/`pan`/`tilt` 等），並即時反映至平板 `/remote` | must |
| FR-9 | 場景必須支援將目前輸出快照擷取為新場景、編輯名稱/顏色/Fade 與刪除 | must |

## 驗收條件

- [x] **AC-1**：Given 播放燈表並拖曳 3D 旋轉視角或點「俯視 / 側視」，When 經過數秒持續播放，Then 視角保持在使用者設定位置不被拉回（`Stage3DPreview` 改以序列化 `layoutKey` 控制重建，不再於 DMX 幀更新時重建 WebGLRenderer）
- [x] **AC-2**：Given 播放燈表觸發亮燈 Cue，When 拖曳群組或單燈推桿往下調，Then 立即跟隨手動數值；按下「停止」或「釋放燈表」後，playback / FX 完全歸零（`manual_fader_overrides_playing_cue_and_stop_releases_playback_ac2` 通過）
- [x] **AC-3**：Given 啟用 `color_cycle` 或 `dimmer_pulse` FX Cue，When `FakeClock` 前進，Then 輸出 RGBW / Dimmer 隨時間與 `phaseSpread` 平滑變化（`fx_color_cycle_and_dimmer_pulse_vary_across_time_and_phase` 通過）
- [x] **AC-4**：Given 獨立匯出 Patch / Stage / Timeline 三種 JSON 並讀回，Then 各自往返一致且彼此不互相覆蓋（`split_patch_and_timeline_files_round_trip` 與 `tripod_preset_mounts_two_fixtures_per_bar` 通過）
- [x] **AC-5**：Given 在現場面板複選兩顆彩燈並調整紅色推桿，Then 兩顆彩燈的紅色通道同步改變（`multi_fixture_batch_updates_all_selected_pars_ac5` 通過）
- [x] **AC-6**：Given 自訂一個新群組（如「前排紅光」綁定紅色角色與紅色標籤），Then 桌面與平板 `/remote` 同步顯示該群組推桿並正確控制目標通道（`scene_capture_and_custom_role_group_work` 通過）
- [x] **AC-7**：`cargo test --workspace`、`clippy -D warnings`、`npm run build`、`unslop` 靜態掃描與 `dmx-desktop.exe` 打包全數通過（35/35 測試、12.81 MiB exe；待使用者實機檢視）
