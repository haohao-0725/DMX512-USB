# CYL-6602 USB 協定

更新：2026-12-22。已透過靜態反組譯原廠 `Easy lighting control/USB-DMX.dll` 與 `Software/Martin Lightjockey/MartinUSB.dll` 揭開完整協定（詳見 [研究紀錄](../../docs/research/2026-12-22-cyl6602-phase0-analysis.md)）。

**狀態**：協定格式為 `[已驗證（靜態分析）]`，**尚未在實體 CYL-6602 上發送封包實測**（因目前 Windows 未綁定 WinUSB / libusb0 driver）。

## 結論：不是標準 uDMX，而是客製握手 + XOR 混淆版

| 欄位 | 標準 uDMX | CYL-6602 實測 / 原廠 DLL | 可信度 |
| --- | --- | --- | --- |
| VID | `0x16C0` | **`0x2008`** | [已驗證] [usb-descriptors.md](usb-descriptors.md) |
| PID | `0x05DC` | **`0x1066`** | [已驗證] [usb-descriptors.md](usb-descriptors.md) |
| `bcdDevice` | — | **`0x0505`** | [已驗證] |
| Manufacturer | `www.anyma.ch` | `"Sun-light"` | [待確認（DLL 比對值）] |
| Product | `uDMX` | `"USBDMX512"` | [已驗證（PnP 回報）] |
| Serial | 無固定 | `"USB-DMX512001"`（DLL 亦支援 `002`–`004`） | [已驗證] |
| Endpoints | 僅 EP0 | 僅 EP0（`bNumEndpoints = 0`） | [已驗證] |

## 1. 握手驗證（Handshake）`[已驗證（靜態分析）]`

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

`rand_byte` 為 1 byte（0–255），後續送 DMX 資料時會用它對 `bRequest` 做 XOR。
實作時建議避開會讓 `rand_byte ^ 0x02 == 0xF8` 的值（即 `rand_byte = 0xFA`），以防韌體殘留任何 uDMX bootloader 指令。

## 2. 傳送 DMX 資料（SetChannelRange）`[已驗證（靜態分析）]`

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
- `MartinUSB.dll` 中另有一段使用 `wIndex = start_index` 的區段更新，**待實機驗證韌體是否支援任意 `wIndex`**。
- 原廠兩個 DLL 皆沒有提供「設定單一 channel（`0x01`）」或「選擇 OUT1 / OUT2」的命令。

## 3. Windows Driver 策略

- 原廠驅動 `origin_data_ref/hardware Driver/Sun-light.inf` 是 **2010 年的 libusb-win32 1.2.2.0**（`libusb0.sys` / `libusb0.dll`），其 `Sun-light.cat` 實際內容僅是純文字佔位字串、**無任何數位簽章**，在現代 Windows 上難以直接安裝。
- 目標裝置目前未安裝任何 driver（Problem Code `28`）。
- 建議方案（待使用者同意後執行）：以 Zadig 將 `USB\VID_2008&PID_1066` 綁定為系統內建的 **WinUSB**（`winusb.sys`），即可透過 `libusb-1.0` / `pyusb` / `rusb` / WebUSB 存取，無須安裝過期的 `libusb0.sys`。

## 4. 待實機驗證項目

- [ ] 綁定 WinUSB 後以 `libusb` 讀取 `iManufacturer` / `iProduct` / `iSerialNumber`
- [ ] 送出 `0xC0 / bRequest=0x11` 握手並確認 `resp[3] == (rand_byte ^ 0x8A)`（測試多組 `rand_byte`，例如 `0x00` 與隨機值）
- [ ] 送出 `0x40 / bRequest=(rand_byte ^ 0x02)`：整幀 512 bytes 與非 0 `wIndex` 區段寫入
- [ ] 接燈確認 DMX 訊號反應與 `OUT1` / `OUT2` 關係
- [ ] 量測單幀 512 bytes 的實際耗時與最大穩定幀率
