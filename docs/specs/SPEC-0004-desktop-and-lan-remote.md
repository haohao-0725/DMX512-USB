---
id: SPEC-0004
title: 桌面即時控台與平板 LAN 多點觸控遙控
status: in-progress
phase: 3
created: 2026-12-23
updated: 2026-12-23
related: [ADR-0003, ADR-0004, SPEC-0002, SPEC-0003]
---

# SPEC-0004：桌面即時控台與平板 LAN 多點觸控遙控

## 摘要

以 Tauri 2 + React/TypeScript/Tailwind CSS 打造符合 [ui-direction.md](../design/ui-direction.md)（`unslop`）的桌面即時控台，並內嵌 `axum` HTTP/WebSocket server 提供平板瀏覽器多點觸控遙控介面。

## 目標

- **桌面端**（Windows 可打包 exe，架構相容 macOS）：
  - 常駐頂列：裝置連線狀態（CYL-6602 / Simulator）、LAN 遙控網址與連線數、**Blackout 按鈕**、**Grand Master 推桿**
  - Live 控制視圖：群組 / 燈具多點觸控推桿、Scene 預設按鈕、Chase 輪替啟動與速度調整、原始 512 channel 覆蓋檢視
  - Fixture & Patch 視圖：瀏覽 / 新增 / 編輯自訂燈庫、Patch 配置與衝突提示
  - Show 存檔 / 讀檔（另存新檔 JSON）
- **平板 LAN Remote**（同源 `/remote` 或獨立觸控路由）：
  - 觸控元件 ≥ `44 px`、推桿寬 ≥ `48 px`
  - 自訂多點觸控推桿（Pointer Events API 依 `pointerId` 分別追蹤 + `touch-action: none`），支援多指同時拖曳
  - Blackout、Grand Master、常用通道/群組推桿、彩燈換色 Scene 與 Chase 按鈕
  - Wi-Fi 斷線時筆電端持續輸出，平板重連自動同步完整狀態
- **UI 品質**：遵循 `unslop` 與 `ui-direction.md`（暗色 graphite 灰階、基本圓角 8–12 px、無紫藍漸層/發光/emoji、燈光色塊作為唯一大量用色區、`tabular-nums` 等寬數字、繁體中文 Noto Sans TC / 系統 CJK 字體）。

## 非目標

- 不含 3D 舞台預覽與 Timeline / Timecode（Phase 4）
- 不含 Android 原生 USB OTG App（Phase 5）

## 驗收條件

- [x] **AC-1**：Blackout 與 Grand Master 在桌面與平板的每個主要畫面皆常駐且一步觸及（實作於 `TopBar.tsx` `sticky top-0`）
- [ ] **AC-2**：使用 Pointer Events 模擬同時拖曳 2+ 根推桿，互不干擾且數值皆透過 WebSocket 即時反映到 engine（已完成 `Fader.tsx` 依 `pointerId` 獨立追蹤與 `touch-action: none`，待實機平板觸控驗證）
- [x] **AC-3**：平板斷開 WebSocket 後，engine 與 DMX 輸出維持不變；重新連線立即收到完整狀態快照（`server.rs` `engine_host_executes_commands_and_preserves_state_across_snapshots` 通過，斷線重連自動推送初始快照）
- [x] **AC-4**：使用者可於介面新增自訂燈庫、加入 Patch、另存 Show JSON 並重新讀回（`FixturesPatchView.tsx`、`ShowRemoteView.tsx` 與 Tauri native dialog 已完成）
- [x] **AC-5**：`cargo test --workspace`、`npm run build` 通過，並完成 unslop checklist 審查（`25/25` 測試、`clippy -D warnings` 零警告、`target/release/dmx-desktop.exe` 打包成功、unslop 靜態掃描零違規；待使用者實機視覺檢視）
