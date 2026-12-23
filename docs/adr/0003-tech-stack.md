---
id: ADR-0003
title: 技術棧選擇
status: accepted
date: 2026-12-22
related: [ADR-0004, SPEC-0001]
---

# ADR-0003：技術棧選擇

## 背景

需要選定 engine、driver、桌面 UI、平板 UI、Android 的語言與框架。硬體層面的已知條件：

- CYL-6602 為 low-speed USB 裝置，預期透過 vendor control transfer 控制 [推測，見 SPEC-0001]
- Windows 上通用的做法是綁定 WinUSB（例如用 Zadig），再透過 libusb 或 WinUSB API 存取
- Android 的 USB Host API 可以直接發 control transfer，不需要 root 或 driver
- Chrome 的 WebUSB（桌面與 Android 皆有）也能發 control transfer，但 Windows 上同樣需要 WinUSB

## 決策驅動因素

1. 能可靠地存取 USB vendor request（Windows 與 Android）
2. 輸出迴圈的時間穩定度
3. UI 品質：能不能做出符合 [ui-direction.md](../design/ui-direction.md) 的介面（unslop 的工具鏈以 HTML / CSS 為主）
4. 平板遙控與桌面 UI 能不能共用
5. Android 能重用多少
6. 由 agent 開發的效率（生態成熟度、型別系統、測試工具）

## 選項

### 選項 A：Rust core + Tauri（Web 前端）

- 優點：core 效能與時間穩定度佳；`rusb` 成熟；前端是 Web 技術，可直接作為平板 remote-web；Tauri 2 支援 Android
- 缺點：Tauri 在 Android 上存取 USB 需要自寫 Kotlin plugin；Rust 學習曲線

### 選項 B：TypeScript 全端（Node / Electron + Web 前端，或純 WebUSB PWA）

- 優點：一種語言走到底；Web 前端可直接給平板；WebUSB PWA 可能同時涵蓋桌面 Chrome 與 Android Chrome
- 缺點：瀏覽器分頁在背景會被節流，輸出迴圈穩定度存疑；Electron 體積大；node-usb 在 Windows 的相容性需驗證

### 選項 C：Python engine + Web 前端（本機 server）

- 優點：原型最快，`pyusb` 簡單；Web 前端可直接給平板
- 缺點：Android 單機無法重用 engine；打包發佈較麻煩；長期維護的型別安全較弱

### 選項 D：Kotlin Multiplatform（JVM 桌面 + Android，Compose UI）

- 優點：Android 原生 USB 支援最好；core 可在桌面與 Android 共用
- 缺點：桌面 USB 需 usb4java（libusb 綁定）；平板 remote 若要用瀏覽器，UI 要另寫；unslop 的工具無法直接套在 Compose 上

## 決策

選擇 **選項 A：Rust core / backend + Tauri 2 + Web 前端（TypeScript + React + Vite + Tailwind CSS）**。

具體選型：

- **Workspace**：Repo 根目錄 `Cargo.toml` 管理 `core/`、`drivers/*`、`apps/cli/`、`apps/desktop/src-tauri/`；前端位於 `apps/desktop/`（日後 3D 預覽用 Three.js）。
- **USB 存取**：優先使用純 Rust、跨平台的 `nusb`（Windows 走 WinUSB、macOS 免裝驅動、無須編譯 C `libusb`），實作時驗證 low-speed control transfer 穩定度；必要時以 `rusb` 或 `windows-sys` WinUSB 備援。
- **LAN 遙控服務**：`axum`（HTTP 靜態檔 + WebSocket 即時狀態與推桿指令），由 `apps/desktop` 內嵌啟動，同源提供平板多點觸控頁面。
- **Windows 打包**：Tauri 2 使用系統內建 WebView2，產出小型安裝檔 / 單一可執行檔；跨平台支援 macOS（Phase 3 後驗證打包）。
- **UI 設計**：HTML / CSS / Tailwind 直接搭配 `.agents/skills/unslop/` 審查。

## 後果

- `core/` 為純 Rust crate，零 IO，可 100% 單元測試，並可編譯至 Windows / macOS / 未來 Android。
- 桌面與平板遙控共用 Web UI 技術與設計 tokens（`apps/remote-web/` 或由 `apps/desktop/` 同源輸出觸控視圖）。
- 別台 Windows 電腦首次插上 CYL-6602 仍需綁定一次 `WinUSB`（後續可附 Zadig 說明或整合 `libwdi`）。
- 開發機需安裝 **Rust（`rustup`）與 MSVC Build Tools**。
- 已同步更新：`AGENTS.md`、`docs/architecture.md`、`docs/conventions/coding.md`、`docs/roadmap.md`、`.gitignore`。
