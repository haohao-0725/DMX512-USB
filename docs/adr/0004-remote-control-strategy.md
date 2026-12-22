---
id: ADR-0004
title: 平板 / 行動裝置控制策略
status: proposed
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

**待使用者決定。** 建議：先做 A（Phase 5），C 作為後續（Phase 6），B 可作為早期快速測試手段，D 放 backlog。

## 後果

- 選 A：engine 需要提供區網控制 API（例如 WebSocket），並設計身分驗證以外的簡單保護（例如只在指定網段開放）。
- 選 C：core 必須能在 Android 上執行，影響 ADR-0003。
