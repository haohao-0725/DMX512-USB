---
id: SPEC-0001
title: CYL-6602 裝置辨識與協定確認
status: draft
phase: 0
created: 2026-12-22
updated: 2026-12-23
related: [ADR-0003]
---

# SPEC-0001：CYL-6602 裝置辨識與協定確認

## 摘要

在寫任何正式 driver 之前，確定 CYL-6602 的 USB 身分與通訊協定，並把結果寫進 `hardware/cyl-6602/`，讓後續所有工作都建立在已驗證的事實上。

## 背景與動機

拆機照片顯示這是 ATmega8A + 12 MHz 石英 + V-USB 的典型電路，與開源 uDMX 設計高度相似（見 [circuit.md](../../hardware/cyl-6602/circuit.md)）。但這只是推測；原廠驅動已過時，協定細節沒有文件。

## 目標

- 取得完整 USB descriptor
- 確認能否用通用 USB 函式庫（libusb / WinUSB）直接控制
- 確認控制協定，至少能設定單一 channel 與整個 universe
- 確認兩個輸出接口的關係

## 非目標

- 不寫正式 driver（Phase 1）
- 不改動韌體、不寫 fuse / lock bits
- 不決定產品的技術棧（但結果會作為 ADR-0003 的依據）

## 使用情境

1. **辨識**：插上裝置，執行 `tools/` 中的探測腳本，得到 VID / PID / 字串描述 / 介面類別。
2. **點燈**：接一顆已知 DMX 位址的燈，用試驗腳本設定 channel，燈的反應與預期一致。

## 需求

### 功能需求

| ID | 需求 | 優先度 |
| --- | --- | --- |
| FR-1 | 記錄 device / configuration / interface / endpoint descriptor 與所有字串描述 | must |
| FR-2 | 記錄 Windows 目前綁定的 driver 與裝置管理員中的硬體 ID | must |
| FR-3 | 驗證 uDMX 的 `SetSingleChannel` 與 `SetChannelRange` vendor request 是否有效 | must |
| FR-4 | 若 uDMX 假設不成立，嘗試以原廠軟體 + USB 抓包反推協定 | must |
| FR-5 | 確認 OUT1 / OUT2 是否輸出相同資料 | should |
| FR-6 | 量測可持續送出整個 universe 的最大頻率 | should |
| FR-7 | 確認 USB 端與 DMX 端的接地是否隔離 | could |

### 非功能需求

| ID | 需求 | 量測方式 |
| --- | --- | --- |
| NFR-1 | 所有探測與實驗皆可重現 | 腳本放在 `tools/` 或 `experiments/`，紀錄放在 `docs/research/` |
| NFR-2 | 不對裝置做不可逆操作 | 程式碼審查 |

## 介面與資料

- 探測工具：`tools/usb-probe/`（語言不限，此階段允許與產品技術棧不同）
- 輸出：`hardware/cyl-6602/usb-descriptors.md`（新增）與更新 `usb-protocol.md` 的可信度標記

## 驗收條件

- [x] **AC-1**：`hardware/cyl-6602/usb-descriptors.md` 含 VID、PID、字串描述、interface class、endpoints，標記 `[已驗證]`
- [x] **AC-2**：`usb-protocol.md` 中每個 request 都標記為 `[已驗證]` 或被移除 / 更正（含 `0x11`、`rand^0x02` 區段/整幀、`rand^0x01` 單通道）
- [x] **AC-3**：有一份研究紀錄，描述用什麼工具、怎麼接線、看到什麼結果（[2026-12-22](../research/2026-12-22-cyl6602-phase0-analysis.md)、[2026-12-23](../research/2026-12-23-nanodla-dmx-verification.md)）
- [x] **AC-4**：Given 一顆燈 patch 在位址 1，When 送出 channel 1 = 255，Then 燈有對應反應（已以 nanoDLA 解碼驗證 512/512 slots，待確認夾孔極性與未來實燈驗證）
- [x] **AC-5**：OUT1 / OUT2 的關係寫進 `hardware/cyl-6602/README.md`（同步鏡像）

## 測試計畫

- 手動 / 硬體測試：Windows 裝置管理員、USBView 或 `pnputil /enum-devices /connected`、libusb 探測腳本、一顆 DMX 燈或 DMX 測試器
- 若需要換 driver（例如用 Zadig 綁 WinUSB），先記錄原本的 driver，以便還原

## 風險與未決問題

| 問題 | 影響 | 處理方式 |
| --- | --- | --- |
| 換成 WinUSB 後原廠軟體無法使用 | 無法再用原廠軟體抓包比對 | 先用原廠軟體完成抓包，再換 driver；記錄還原步驟 |
| 不是 uDMX 協定 | 需要反推協定 | USB 抓包（USBPcap + Wireshark） |
| 韌體有 lock bits 無法讀出 | 無法備份原廠韌體 | 記錄結果；未來若燒自製韌體則原廠韌體無法復原 |

## 參考

- [hardware/cyl-6602/usb-protocol.md](../../hardware/cyl-6602/usb-protocol.md)
- uDMX：https://www.anyma.ch/research/udmx/ 、https://github.com/mirdej/udmx
