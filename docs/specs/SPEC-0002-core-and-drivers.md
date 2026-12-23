---
id: SPEC-0002
title: Core 引擎、DMX Driver 介面與 CLI
status: done
phase: 1
created: 2026-12-23
updated: 2026-12-23
related: [ADR-0003, SPEC-0001]
---

# SPEC-0002：Core 引擎、DMX Driver 介面與 CLI

## 摘要

建立純邏輯的 Rust `core/` 燈光引擎、可替換的 `DmxOutput` driver 層（含 `simulator` 與 `cyl-6602`），以及命令列工具 `apps/cli/`，讓系統在無硬體與接上 CYL-6602 兩種狀態下都能穩定運作。

## 目標

- 定義 `DmxOutput` / `DmxOutputProvider` trait
- 實作 `core/`：Universe（512 bytes）、`address`（1–512）↔ `index`（0–511）、HTP / LTP 合併、Grand Master、Blackout、假時鐘抽象
- 實作 `drivers/simulator`（記錄輸出幀與統計）
- 實作 `drivers/cyl-6602`（`nusb` 實作 `0x11` 握手、`rand^0x02` 整幀/區段寫入、斷線重連、關閉前 blackout）
- 實作 `apps/cli` 支援 `devices`、`set`、`range`、`blackout`、`chase`、`bench`

## 非目標

- 不含 GUI、LAN 遙控與 3D 預覽（Phase 3–4）
- 不實作 Art-Net / sACN

## 需求

### 功能需求

| ID | 需求 | 優先度 |
| --- | --- | --- |
| FR-1 | `core/` 不得依賴 USB、網路、檔案系統、系統時鐘或 UI 框架 | must |
| FR-2 | 所有 DMX 位址轉換集中於型別安全的 `DmxAddress`（1–512）↔ `index`（0–511） | must |
| FR-3 | `Merger` 支援 HTP（亮度）與 LTP（其他屬性）合併，再套用 `grand_master`（0–255）與 `blackout` | must |
| FR-4 | `drivers/cyl-6602` 實作 `0x11` 握手並避開會產生 `0xF8` 的 `rand_byte = 0xFA` | must |
| FR-5 | `drivers/cyl-6602` 的 `close()` 必須先送出 512 bytes 全 `0`（blackout） | must |
| FR-6 | `apps/cli` 支援 `--simulator` 旗標在無硬體下執行 | should |

### 非功能需求

| ID | 需求 | 量測方式 |
| --- | --- | --- |
| NFR-1 | `core/` 單元測試免硬體全過 | `cargo test -p dmx-core` |
| NFR-2 | 實機輸出穩定幀率 ≥ 40 fps | `apps/cli bench` 與 `nanoDLA` |

## 驗收條件

- [x] **AC-1**：Given `core` 測試套件，When 執行 `cargo test --workspace`，Then 全部通過且不需連接 CYL-6602（`dmx-core` 18 passed，`dmx-driver-cyl-6602` 3 passed，`dmx-driver-simulator` 2 passed）
- [x] **AC-2**：Given HTP 來源 ch1 分別為 `100` 與 `200` 且 `grand_master = 128`，When 合併輸出，Then ch1 約為 `100`；開啟 `blackout` 時 ch1 為 `0`（`htp_grand_master_and_blackout_match_spec_ac2` 通過）
- [x] **AC-3**：Given 接上 CYL-6602，When 執行 `apps/cli` 的 `devices` / `set` / `bench`，Then 正確辨識 `2008:1066`、`Sun-light`、`USBDMX512` 並通過握手與 512 B 傳送（實測 `avg=18.81 ms / 53.16 fps`）
