---
id: ADR-0003
title: 技術棧選擇
status: proposed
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

**待使用者決定。**

建議的決定方式：

1. 先完成 SPEC-0001（硬體辨識）。探測工具不受此 ADR 限制，可用任何最快的語言（例如 Python）寫在 `tools/`。
2. 以「Android 單機（Phase 6）有多重要」作為主要分歧點：
   - 不重要或可以晚很久 → A 或 C
   - 很重要，希望 core 共用 → A（Rust core 經 JNI）或 D
3. 決定後把本 ADR 改為 `accepted`，並在 [coding.md](../conventions/coding.md) 補上工具表。

## 後果

決定後更新：`docs/architecture.md`、`docs/conventions/coding.md`、`.gitignore`（移除不需要的段落）、各模組 README。
