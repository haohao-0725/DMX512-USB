---
date: 2026-12-23
topic: nanoDLA 擷取與 DMX512 閉環驗證
status: concluded
related: [SPEC-0001, 2026-12-22-cyl6602-phase0-analysis]
---

# nanoDLA 擷取與 DMX512 閉環驗證

## 問題

驗證 CYL-6602 透過 USB 收到的資料是否真的正確輸出成符合 **ANSI E1.11（DMX512-A）** 的線路訊號，並確認：
- `BREAK`、`MAB`、`BREAK-to-BREAK` 幀率、`Start Code`、`512 slots` 與 `framing errors`
- `OUT1` / `OUT2` 是否完全鏡像
- 非 0 `wIndex` 區段寫入、錯誤 `bRequest`、`uDMX SetSingleChannel (rand ^ 0x01)` 的實際線路行為
- 停止 USB 更新後，韌體是否自主刷新 DMX 線路
- 先前觀察到的約 `22.7 kHz` 方波（`1 / 44 µs` = 全 0 blackout 的 DMX slot 速率）

## 環境

| 項目 | 內容 |
| --- | --- |
| 主機 / OS | Windows（PowerShell 5.1，Python 3.10.8，numpy 2.2.6） |
| 目標裝置 | CYL-6602（`USB\VID_2008&PID_1066\USB-DMX512001`，綁定 `WinUSB`） |
| 邏輯分析儀 | nanoDLA（`fx2lafw`，`USB\VID_1D50&PID_608C\SIGROK_FX2_8CH`） |
| 擷取工具 | `Z:\VScode\nanoDLA\runtime\sigrok-cli\sigrok-cli.exe`、`tools/dmx-capture/capture_verify.py`、`tools/usb-probe/probe.py` |
| 接線 / 負載 | 通道 `D0`、`D1`（無燈具負載，單端擷取；具體夾於 `XLR 2` 或 `XLR 3` 待使用者確認） |

## 步驟

1. 確認無其他程式佔用 nanoDLA，以 `sigrok-cli` 掃描 `D0–D7`（100 ms @ 4 MHz），確認僅 `D0` 與 `D1` 有訊號（`raw_high ≈ 81.8%`）。
2. 撰寫 `tools/dmx-capture/capture_verify.py` 執行 `--suite` 閉環測試（4 MHz）：
   - Test 1：Blackout（全 0）
   - Test 2：已知 512-byte 花樣（含 `ch1=255, ch2=128, ch3=64, ch4=17, ch5=85, ch6=170, ch7=1, ch8=254, ch100=42, ch256=123, ch512=233`）與 `D0`/`D1` 鏡像比對
   - Test 3：非 0 `wIndex` 區段寫入（`start_index=4`, `[0x11, 0x22, 0x33, 0x44]`）
   - Test 4：握手後送錯誤 `bRequest = 0x02`
   - Test 5：送出 `uDMX-style SetSingleChannel`（`bRequest = rand ^ 0x01`, `wValue=77`, `wIndex=0`, `len=0`）
   - Test 6：靜置 0.5 s 無 USB 流量，確認自主刷新
   - Cleanup：送出 blackout 並擷取驗證全 `0`
3. 以 `12 MHz` 擷取 100 ms 已知花樣並儲存至 [`hardware/cyl-6602/captures/2026-12-23-pattern-d0-d1-12mhz.bin`](../../hardware/cyl-6602/captures/2026-12-23-pattern-d0-d1-12mhz.bin)（1,200,022 bytes），檢查短於 `1 µs` 的轉態毛刺與 `ch256`/`ch512`。

## 觀察

### 1. 閉環測試結果（4 MHz，`--suite`）

```text
TEST 1 (Blackout):       raw_high=81.81%/81.89%, BREAK=107.0-107.2 us, B2B=22707.4 us (44.04 fps), all 0
TEST 2 (512B pattern):   D0 PASS (all 512 exact match!), D1 PASS (all 512 exact match!)
                         Mirror check (D0 vs D1): 99.895% sample-identical
TEST 3 (wIndex=4, 4B):   ch1..10 = [255, 128, 64, 17, 17, 34, 51, 68, 0, 0] -> PASS
TEST 4 (wrong bReq=02):  ch1..6 unchanged [255, 128, 64, 17, 17, 34] (silently ignored)
TEST 5 (rand^0x01 ch1):  ch1..6 = [77, 128, 64, 17, 17, 34] (SetSingleChannel WORKS!)
TEST 6 (0.5 s idle):     6 frames captured, ch1..6 = [77, 128, 64, 17, 17, 34] (autonomous refresh)
Cleanup (Blackout):      PASS (all 512 zeros)
```

### 2. 高取樣率毛刺診斷與 ANSI E1.11 檢查（12 MHz，100 ms）

原始波形在部分轉態點後約 `36.00 µs`（1 byte 邊界）與 `BREAK` 結束處出現 **`~0.42 µs`（417 ns）回彈 + `0.08 µs`（83 ns）抖動**：
- `D0`：524 個 `≤ 1 µs` 短脈波
- `D1`：2,992 個 `≤ 1 µs` 短脈波
- `D0 != D1`：僅佔 `0.1069%`（1,283 / 1,200,000 samples），且最大差異長度僅 `1 sample`（`83 ns`）。

以 `deglitch_us = 1.0` 濾波後，**兩口皆完全一致（`4680` edges）**：

```text
D0 (deglitch=1us) [inverted]:
  edges=4680  BREAK: 107.0-107.6 us  MAB: 22.8-23.5 us  B2B: 22707.3-22708.2 us (44.04 fps)
  Slots: 512  StartCodes=['0x0']  FramingErrors=0  ANSI E1.11: ALL PASS
D1 (deglitch=1us) [inverted]:
  edges=4680  BREAK: 107.0-107.6 us  MAB: 22.8-23.5 us  B2B: 22707.3-22708.2 us (44.04 fps)
  Slots: 512  StartCodes=['0x0']  FramingErrors=0  ANSI E1.11: ALL PASS
```

未濾波前，`D0` 與 `D1` 完整 512 slot 幀的 `ch256 = 123`、`ch512 = 233` 皆正確解碼（`full[0]`、`full[2]` 0 mismatches）。

## 結論

- [已驗證] **CYL-6602 的 DMX512 輸出符合 ANSI E1.11 時序規格**：`BREAK ≈ 107 µs`（≥ 92 µs）、`MAB ≈ 23.5 µs`（≥ 12 µs）、`Start Code = 0x00`、完整 `512 slots`、`B2B ≈ 22.71 ms`（**`44.04 fps`**）。
- [已驗證] **先前量到的 ~22.7 kHz 方波**即為 blackout 全 0 的 DMX512 slot 速率（`1 / 44 µs = 22.73 kHz`）。
- [已驗證] **`DMX OUT1` 與 `DMX OUT2` 為同步的完全鏡像輸出**（同一 universe，去毛刺後兩口皆為 `4680` edges，差異僅為 1-sample 邊緣抖動）。
- [已驗證] **USB 協定在線路上完整生效**：
  - `bRequest = rand_byte ^ 0x02`：支援整幀 `512 bytes` 與**非 0 `wIndex` 區段寫入**。
  - `bRequest = rand_byte ^ 0x01`（uDMX `SetSingleChannel`）：**實測有效**（可單獨改寫指定 channel）。
  - 錯誤 `bRequest`：韌體默默忽略（不改動輸出、不 STALL）。
  - 無 USB 流量時，AVR 韌體會自主持續刷新最後的 DMX 畫面。
- [已驗證] 紅燈在下 USB 命令時會閃一下（`ATmega8A Pin 23 / PC0` TX 活動指示燈）。
- [已驗證] **兩口排線（`OUT1` / `OUT2`）的差動訊號皆完全健康，但原裝接法極性反相**：
  - 兩條 3-pin 排線順序完全一致（左 / 中 / 右）：**`左 = Data− (反相)`、`中 = GND`、`右 = Data+ (正相)`**。
  - `V1.0` 子板排座順序（左 / 中 / 右）為 **`3 - 1 - 2`**，因此原裝插回會變 `XLR 3 = Data−`、`XLR 1 = GND`、`XLR 2 = Data+`（極性反相）。
  - **修正方式**：把兩條排線各自的「左 ↔ 右」端子對調（中間 `GND` 不動）。
- [已驗證] **`OUT1` 拔除子板後實測完全健康（`99.993%–99.994%` 互補）**，`OUT2` 為 `99.575%–99.580%` 互補；先前 `OUT1 Pin 7 = 0.38 V` 可能是量測誤差或子板端異常 `[待複測：插回子板前後各量一次 Pin 7 DC 電壓確認]`。
- [推測] 12 MHz 單端擷取在轉態緣出現 `~417 ns` 短毛刺（`D1` 多於 `D0`），為空載飛線振鈴跨過邏輯分析儀閾值；日後可用示波器確認類比波形。

### 3. 極性與差動輸出最終確認（2026-12-23，電表直流電壓 + 排線第 1/3 孔掃描）

| 晶片 | `Pin 8 (VCC)` | `Pin 4 (D)` | `Pin 6 (A / XLR 3)` | `Pin 7 (B / XLR 2)` | 診斷 |
| --- | --- | --- | --- | --- | --- |
| `OUT1`（`#1`） | `5.00 V` | **`4.00 V`**（`81.8%`） | `3.02 V` | **`0.38 V`** | `Pin 7 (B)` 驅動異常偏低 |
| `OUT2`（`#2`） | `5.02 V` | *(同源)* | `3.35 V` | **`1.54 V`** | 差動輸出健康 |

```text
OUT2 (left=D0, mid=GND, right=D1):
  ALL 0x00: LEFT=81.76% [INV]  | RIGHT=18.25% [NORM] | D0==NOT D1: 99.575%
  ALL 0xFF: LEFT= 9.56% [INV]  | RIGHT=90.45% [NORM] | D0==NOT D1: 99.580%

OUT1 (left=D0, mid=GND, right=D1, daughterboard unplugged):
  ALL 0x00: LEFT=81.78% [INV]  | RIGHT=18.22% [NORM] | D0==NOT D1: 99.993%
            RIGHT normal BREAK=108.5us MAB=23.5us SC=0x0 ferr=0
  ALL 0xFF: LEFT= 9.58% [INV]  | RIGHT=90.43% [NORM] | D0==NOT D1: 99.994%
```

## 後續

- [x] 確認 `OUT2` 差動對互補與反相極性
- [x] 確認紅燈行為（下 cmd 時閃一下）
- [x] （硬體修復）將兩條排線各自的「左 ↔ 右」端子對調（不動中間 `GND`），並複驗 `OUT2`（`99.994%`）與另一組排線（`99.995%`）皆已變為標準 DMX512（`D0 / XLR 3` 正相、`D1 / XLR 2` 反相、`BREAK=107.0 µs`、`MAB=23.5 µs`、`44.04 fps`、`0` errors、`0` glitches）
- [ ] （選做）插回 `V1.0` 子板後，從正面 `XLR 3` 複測確認無異常（並順手複測 `OUT1 Pin 7` DC 電壓）

### 4. 排線極性修復後複驗（2026-12-23）

```text
OUT2 swapped (left=D0->XLR3, mid=GND->XLR1, right=D1->XLR2):
  ALL 0x00: D0=18.23% [NORM] | D1=81.77% [INV] | D0==NOT D1: 99.994%
  ALL 0xFF: D0=90.45% [NORM] | D1= 9.56% [INV] | D0==NOT D1: 99.994%
  PATTERN:  BREAK=107.0-108.5us MAB=23.2-23.5us 44.04fps SC=0x0 ferr=0 glitches=0 ALL PASS

OUT1 swapped (left=D0->XLR3, mid=GND->XLR1, right=D1->XLR2):
  ALL 0x00: D0=18.22% [NORM] | D1=81.79% [INV] | D0==NOT D1: 99.995%
  ALL 0xFF: D0=90.43% [NORM] | D1= 9.58% [INV] | D0==NOT D1: 99.995%
  PATTERN:  BREAK=107.0us MAB=23.5us 44.04fps SC=0x0 ferr=0 glitches=0 ALL PASS (edges 6832 vs 6832)
```
