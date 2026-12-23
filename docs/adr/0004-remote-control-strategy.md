---
id: ADR-0004
title: 平板 / 行動裝置控制策略
status: accepted
date: 2026-12-22
related: [ADR-0003]
---

# ADR-0004：平板 / 行動裝置控制策略

## 背景

希望在舞台邊用平板控制燈光。CYL-6602 是 USB 裝置，不能直接接 Wi-Fi，所以平板要嘛透過某台接著 USB 的主機轉發，要嘛自己接 USB。

## 決策驅動因素

- 現場可靠度（Wi-Fi 斷線時燈光不能亂）
- 開發成本與 UI 重用
- 是否需要額外硬體

## 選項

### 選項 A：Web remote（電腦跑 engine，平板用瀏覽器經區網連線）

- 優點：平板不用裝 App；UI 可與桌面共用（若桌面為 Web 技術）；engine 只有一份
- 缺點：需要一台電腦；依賴 Wi-Fi（可用專用 router 降低干擾）
- 斷線處理：engine 持續輸出，平板重連後同步狀態

### 選項 B：OSC 控制（TouchOSC 等現成 App）

- 優點：幾乎不用寫平板端 UI
- 缺點：UI 受限於第三方 App，無法實現自己的設計；仍需要電腦

### 選項 C：Android 原生 App + USB OTG 直連

- 優點：不需要電腦、不依賴 Wi-Fi
- 缺點：要寫 Android App；平板需支援 USB OTG 並供電給裝置（約 100 mA 級，多數平板可行 [待確認]）

### 選項 D：自製 Wi-Fi 橋接（ESP32 接 RS-485，走 Art-Net）

- 優點：完全無線
- 缺點：等於做一台新硬體，繞過了 CYL-6602；超出目前範圍

## 決策

選擇 **選項 A：LAN Web 遙控（筆電跑 engine + 內嵌 HTTP/WebSocket server，平板使用瀏覽器連線）** 作為主要方案；選項 C（Android USB OTG 單機）保留為後續 Phase 5。

- 延遲與多點觸控評估：專用 Wi-Fi 路由器下 WebSocket 單包僅數十 bytes，延遲約 `2–10 ms`（遠低於 DMX 幀週期 `22.7 ms`）；前端推桿使用 Pointer Events API（依 `pointerId` 分別追蹤）與 `touch-action: none`，支援多指同時操作。
- 斷線行為：engine 持續以筆電狀態輸出，不因 Wi-Fi 斷線熄燈或跳動；平板重連後同步完整狀態。
- 安全邊界：僅預設綁定區網介面並顯示連線網址 / QR Code；可設定簡單 PIN（選用）。

## 後果

- 筆電端需內嵌 `axum` HTTP/WebSocket 服務（見 [ADR-0003](0003-tech-stack.md)）。
- 平板端無須安裝 App；iPad Safari 與 Android Chrome 皆可使用。
- 若實測 LAN 手感仍不符預期，再評估選項 C（Android 原生 App，共用 Rust `core/`）。
