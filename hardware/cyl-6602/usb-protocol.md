# CYL-6602 USB 協定

更新：2026-12-22。已透過靜態反組譯原廠 `Easy lighting control/USB-DMX.dll` 與 `Software/Martin Lightjockey/MartinUSB.dll` 揭開完整協定（詳見 [研究紀錄](../../docs/research/2026-12-22-cyl6602-phase0-analysis.md)）。

**狀態**：已於 2026-12-22–23 完成 **USB 層與 nanoDLA 線路層閉環驗證**（見 [2026-12-22](../../docs/research/2026-12-22-cyl6602-phase0-analysis.md) 與 [2026-12-23](../../docs/research/2026-12-23-nanodla-dmx-verification.md)）。僅剩確認 `D0`/`D1` 夾孔極性與實燈測試。

## 結論：不是標準 uDMX，而是客製握手 + XOR 混淆版

| 欄位 | 標準 uDMX | CYL-6602 實測 | 可信度 |
| --- | --- | --- | --- |
| VID | `0x16C0` | **`0x2008`** | [已驗證] [usb-descriptors.md](usb-descriptors.md) |
| PID | `0x05DC` | **`0x1066`** | [已驗證] [usb-descriptors.md](usb-descriptors.md) |
| `bcdDevice` | — | **`0x0505`** | [已驗證] |
| Manufacturer | `www.anyma.ch` | **`"Sun-light"`** | [已驗證] |
| Product | `uDMX` | **`"USBDMX512"`** | [已驗證] |
| Serial | 無固定 | **`"USB-DMX512001"`**（DLL 亦支援 `002`–`004`） | [已驗證] |
| Endpoints | 僅 EP0 | 僅 EP0（`bNumEndpoints = 0`） | [已驗證] |

## 1. 握手驗證（Handshake）`[已驗證（實機）]`

在傳送 DMX 資料前，原廠 DLL 會先執行一次 challenge-response control transfer：

| 參數 | 值 |
| --- | --- |
| `bmRequestType` | `0xC0`（Vendor、Device、IN） |
| `bRequest` | `0x11` |
| `wValue` | `0x3322` |
| `wIndex` | `(rand_byte << 8) \| 0x44` |
| `wLength` | `4`（接收 4 bytes） |
| `timeout` | `5000` ms |

驗證條件（`USB-DMX.dll` `0x4016b8`..`0x4016d5`）：

- 回傳長度必須為 `4`。
- `(resp[3] ^ rand_byte ^ 0x29) == 0xA3`，等價於 **`resp[3] == (rand_byte ^ 0x8A)`**。

實機驗證回應（`0x00` / `0x3C` / `0xA5` 三組皆通過）：

- 完整 4-byte 回應符合 **`[rand ^ 0xB4, rand ^ 0xA4, rand ^ 0x5A, rand ^ 0x8A]`**（原廠 DLL 只檢查 `resp[3]`）。
  - `rand=0x00` → `b4 a4 5a 8a`
  - `rand=0x3c` → `88 98 66 b6`
  - `rand=0xa5` → `11 01 ff 2f`

`rand_byte` 為 1 byte（0–255），後續送 DMX 資料時會用它對 `bRequest` 做 XOR。
實作時建議避開會讓 `rand_byte ^ 0x02 == 0xF8` 的值（即 `rand_byte = 0xFA`），以防韌體殘留任何 uDMX bootloader 指令。

## 2. 傳送 DMX 資料（SetChannelRange / SetSingleChannel）`[已驗證（實機 + nanoDLA 線路解碼）]`

### 2a. SetChannelRange（`rand_byte ^ 0x02`）

| 參數 | 值 |
| --- | --- |
| `bmRequestType` | `0x40`（Vendor、Device、OUT） |
| `bRequest` | **`rand_byte ^ 0x02`** |
| `wValue` | `count`（要寫入的連續 channel 數量，1–512） |
| `wIndex` | `start_index`（起始 channel，0 起算；`USB-DMX.dll` 固定傳 `0`，`MartinUSB.dll` 會傳非 0 起始位置） |
| `data` | `count` bytes（DMX 值 0–255） |
| `wLength` | `count` |
| `timeout` | `50000` ms（原廠 DLL 設定值；正式 driver 應使用較短且合理的 timeout） |

註：

- `USB-DMX.dll` 只在 512 bytes buffer 有變化時才送出（每 5 ms 檢查一次）；並會修剪尾端的 `0`（若最後一個非零位置 > 500 則送滿 512 bytes）。
- 我們自己寫 driver 時，除了變動送出之外，也應在實機測試是否需要週期性重送（理論上 AVR 韌體會自行持續刷新 DMX 線路）。
- `MartinUSB.dll` 與 **nanoDLA 閉環實測**皆確認支援 **`wIndex > 0` 區段寫入**（實測 `start_index=4, count=4` 僅更新 ch5–8）。
- 握手後送錯誤 `bRequest`（例如 `0x02`）不會 STALL，但**韌體會忽略、不改寫 DMX 輸出**。
- 無 USB 流量時，AVR 韌體會自主以 **`44.04 fps`** 持續輸出最後一幀。

### 2b. SetSingleChannel（`rand_byte ^ 0x01`）`[已驗證（實機 + nanoDLA 線路解碼）]`

原廠 DLL 未使用此命令，但韌體**保留了 uDMX 的單通道寫入**（同樣經過 `rand_byte` XOR）：

| 參數 | 值 |
| --- | --- |
| `bmRequestType` | `0x40`（Vendor、Device、OUT） |
| `bRequest` | **`rand_byte ^ 0x01`** |
| `wValue` | `value`（0–255） |
| `wIndex` | `channel_index`（0–511） |
| `wLength` | `0`（無 data stage） |

實測送出 `wValue=77, wIndex=0` 成功只將 `ch1` 由 `255` 改為 `77`。

- 本機無「選擇 OUT1 / OUT2」的命令；兩口為同一 universe 的同步鏡像。

## 3. 實測傳輸效能（WinUSB，`tools/usb-probe/probe.py`）`[已驗證]`

| 測試項目 | 結果 |
| --- | --- |
| 單幀 512 bytes（100 幀連續） | `avg = 19.05 ms`（**`52.49 fps`**），`min = 17.59 ms`、`median = 19.00 ms`、`p95 = 20.05 ms`、`max = 20.68 ms`（零錯誤） |
| 區段 16 bytes（20 幀平均） | `0.95 ms` |
| 非 0 `wIndex` 寫入（`start_index=4, count=4`） | `[已驗證]` 線路上僅 ch5–8 更新 |
| 錯誤 `bRequest`（握手後送 `0x02`） | `[已驗證]` USB 未 STALL，線路輸出保持不變 |
| `SetSingleChannel`（`rand ^ 0x01`） | `[已驗證]` 線路上單通道成功更新 |
| DMX512 線路輸出（nanoDLA 12 MHz） | `BREAK ≈ 107 µs`、`MAB ≈ 23.5 µs`、`B2B ≈ 22.71 ms`（**`44.04 fps`**）、`512 slots`、`StartCode = 0x00` |

註：DMX512 完整 512 slot 的線路更新上限約 `44 fps`，因此 **USB 傳輸速度不是瓶頸**。

## 4. Windows Driver 策略

- 原廠驅動 `origin_data_ref/hardware Driver/Sun-light.inf` 是 **2010 年的 libusb-win32 1.2.2.0**（`libusb0.sys` / `libusb0.dll`），其 `Sun-light.cat` 實際內容僅是純文字佔位字串、**無任何數位簽章**。
- 已於 2026-12-22 使用 **Zadig 2.9** 將 `USB\VID_2008&PID_1066` 綁定至 Windows 內建的 **WinUSB**（`winusb.sys`），實測可直接透過 `winusb.dll`（無須額外套件）穩定控制。

## 5. 待線路實測項目

- [x] 綁定 WinUSB 後以 `winusb.dll` 讀取 `iManufacturer` / `iProduct` / `iSerialNumber`
- [x] 送出 `0xC0 / bRequest=0x11` 握手並確認 4-byte 回應公式
- [x] 送出 `0x40 / bRequest=(rand_byte ^ 0x02)`：整幀 512 bytes 與非 0 `wIndex` 區段寫入
- [x] 量測單幀 512 bytes 的實際耗時與最大穩定幀率（~19.05 ms / 52.5 fps）
- [x] 用 nanoDLA 確認 DMX 輸出值、非 0 `wIndex`、`SetSingleChannel` 與錯誤 `bRequest` 的實際線路行為
- [x] 確認 `OUT1`（`99.994%`）與 `OUT2`（`99.58%`）排線差動輸出皆健康，DMX `BREAK`/`MAB`/`44.04 fps`
- [x] 確認紅燈行為（下 USB 命令時閃一下）與輸出極性（兩條排線左 / 中 / 右皆為 `Data− / GND / Data+`，對子板 `3-1-2` 導致原裝反相）
- [x] 對調兩條排線左 ↔ 右端子，以 nanoDLA 複驗皆為標準 DMX512（`OUT2` `99.994%`、`OUT1` `99.995%` 互補，`0` errors、`0` glitches）
- [ ] （選測）插回子板後接燈實測與示波器確認類比波形
