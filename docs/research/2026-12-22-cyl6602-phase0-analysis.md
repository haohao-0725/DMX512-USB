---
date: 2026-12-22
topic: CYL-6602 照片複查、電表量測、USB descriptor 與原廠 DLL 靜態分析
status: open
related: [SPEC-0001]
---

# CYL-6602 照片複查、電表量測、USB descriptor 與原廠 DLL 靜態分析

## 問題

確認 CYL-6602 的實際硬體細節（隔離、腳位、接線）、USB 身分（VID/PID/descriptor）與真實通訊協定，驗證先前「uDMX 相容（`16C0:05DC`）」的推測是否正確。

## 環境

| 項目 | 內容 |
| --- | --- |
| 主機 / OS | Windows（PowerShell 5.1，Python 3.10.8） |
| 裝置 | CYL-6602 USB-DMX512，接於 `Port_#0001.Hub_#0001`（`USB\ROOT_HUB30\4&1c1e67e3&0&0`） |
| 目前綁定的 driver | 無（Problem Code `28`，`libusb0.sys` / `libusb0.dll` 未安裝） |
| 工具與版本 | PowerShell `Get-PnpDeviceProperty`、`ctypes` 呼叫 `IOCTL_USB_GET_NODE_CONNECTION_INFORMATION_EX` / `IOCTL_USB_GET_DESCRIPTOR_FROM_NODE_CONNECTION`（唯讀）、Python PE 靜態分析、電表、目視檢視 |
| 接線 / 負載 | USB 單獨接電腦（未接燈具）；電表量測時皆為斷電狀態 |

## 步驟

1. 重新旋轉並放大 6 張拆機照片，核對 `components.md` / `circuit.md` 的元件標記與絲印。
2. 使用者拆板確認背面、電容容量、XLR 子板版本、排線外觀，並用電表量測隔離、XLR 接腳、USB D+/D−、SN75176BP DE//RE。
3. 透過 Windows `Get-PnpDeviceProperty` 與 `USBHUB3` IOCTL 唯讀讀取裝置硬體 ID、速度、device/config/string descriptor（未安裝或更換任何 driver）。
4. 檢視使用者提供的原廠光碟資料 `origin_data_ref/`（未進 git，約 569 MiB），靜態分析 `hardware Driver/Sun-light.inf`、`Easy lighting control/USB-DMX.dll`、`Software/Martin Lightjockey/MartinUSB.dll` 與 `.doc` 說明（未執行任何原廠 `.exe` / `.dll`）。

## 觀察

### 1. PnP 狀態與 USB descriptor（唯讀實測）

```text
Status: Error (ProblemCode = 28, ConfigFlags = 64)
FriendlyName / DeviceDesc / BusReportedDeviceDesc: USBDMX512
InstanceId:     USB\VID_2008&PID_1066\USB-DMX512001
HardwareIds:    USB\VID_2008&PID_1066&REV_0505, USB\VID_2008&PID_1066
CompatibleIds:  USB\Class_00&SubClass_00&Prot_00, USB\Class_00&SubClass_00, USB\Class_00
Stack:          \Driver\ACPI, \Driver\USBHUB3
libusb0.sys:    False
libusb0.dll:    False
winusb.sys:     True

IOCTL_USB_GET_NODE_CONNECTION_INFORMATION_EX (Port 1):
  bcdUSB=0x0110 class=0xff/0x00/0x00 maxPkt0=8
  VID=0x2008 PID=0x1066 bcdDev=0x0505
  iMfg=1 iProd=2 iSer=3 numCfg=1
  curCfg=0 speed=0 (Low Speed, 1.5 Mbit/s) addr=26 openPipes=0 status=1

IOCTL_USB_GET_DESCRIPTOR_FROM_NODE_CONNECTION:
  String[0] (LangID): ERR 31
  String[1] (Manufacturer, lang=0x0409): ERR 31
  String[2] (Product, lang=0x0409): ERR 31
  String[3] (Serial, lang=0x0409): 'USB-DMX512001'
  ConfigDesc (18 bytes): 09 02 12 00 01 01 00 80 fa 09 04 00 00 00 00 00 00 00
    TotalLength=18, bNumInterfaces=1, bConfigVal=1, bmAttr=0x80, MaxPower=500mA
    Interface 0 (alt 0): bNumEndpoints=0, class=0x00/0x00/0x00
```

註：`String[0..2]` 在此 hub IOCTL 回 `ERR 31`（`ERROR_GEN_FAILURE`），但 `BusReportedDeviceDesc` 已回報 `USBDMX512`；待綁定 WinUSB 後再用 `libusb` / WinUSB 直接複驗 `iMfg` / `iProd`。

### 2. 原廠驅動 `Sun-light.inf`

- 基於 2010 年的 **libusb-win32 1.2.2.0**（`libusb0.sys` / `libusb0.dll`），對應 `USB\VID_2008&PID_1066`。
- `Sun-light.cat` 僅 164 bytes，實際內容是純文字佔位字串（`"This file will contain the digital signature..."`），**完全沒有數位簽章**。

### 3. `USB-DMX.dll`（156,160 bytes，Borland C++）靜態反組譯

- 匯入 `LIBUSB0.DLL`：`usb_init`, `usb_find_busses`, `usb_find_devices`, `usb_get_busses`, `usb_open`, `usb_close`, `usb_get_string_simple`, `usb_control_msg`（**無 bulk / interrupt 端點傳輸**）。
- 內部匯出模組名仍為 `UDMX.dll`，匯出函式：`ChannelSet`, `ChannelsSet`, `Configure`, `DMXOpen`, `DMXClose`, `DMXSend`, `DMXSends`, `ShowAbout`。
- 裝置篩選（`0x401930`）：
  - `idVendor == 0x2008`、`idProduct == 0x1066`
  - `iManufacturer`（lang `0x0409`）== `"Sun-light"`
  - `iProduct`（lang `0x0409`）== `"USBDMX512"`
  - `iSerialNumber`：`0` → `"USB-DMX512001"`、`1` → `"USB-DMX512002"`、`2` → `"USB-DMX512003"`、`3` → `"USB-DMX512004"`
- 握手驗證（`0x401658`..`0x4016d5`）：
  - `usb_control_msg(dev, 0xC0, 0x11, 0x3322, (rand_byte << 8) | 0x44, recv_buf, 4, 5000)`
  - 檢查回傳長度 `== 4` 且 `(recv_buf[3] ^ rand_byte ^ 0x29) == 0xA3`，等價於 **`recv_buf[3] == rand_byte ^ 0x8A`**。
- DMX 資料輸出（`0x401760`..`0x401790`）：
  - `usb_control_msg(dev, 0x40, rand_byte ^ 0x02, count, 0, buffer, count, 50000)`
  - 每 5 ms 比對前後 512 bytes buffer，只有變化時才傳送；修剪尾端 0（若長度 > 500 則直接送滿 512）。
  - 失敗時關閉裝置，500 ms 後重連並重新握手。
- `ChannelSet(ch, val)`（`0x4014f8`）：`ch` 為 1-based（`0` 會被鉗制為 `1`），寫入 `buffer[ch - 1]`。

### 4. `MartinUSB.dll`（45,056 bytes）交叉比對

- 同樣匹配 `Sun-light` / `USBDMX512` / `USB-DMX512001..004`，使用 `libusb0.dll`。
- 握手（`0x10001506`）完全相同：`0xC0`, `0x11`, `0x3322`, `(rand_byte << 8) | 0x44`, len `4`。
- 支援**指定起始 index 的區段更新**（`0x100016c5`）：`0x40`, `rand_byte ^ 0x02`, `wValue = count`, `wIndex = start_index`, len `count`；以及整幀 512 bytes（`0x10001835`）。

### 5. 使用者目視與電表量測結果

- 剛插上 USB 時，**綠燈會亮**。
- **PCB 背面**：完全沒有其他零件、沒有隔離電源模組。
- **電解電容**：`220 µF / 10V`。
- **XLR 子板**：正面版本標示 `V1.0`；兩條排線都是白底藍色花紋（原本直接插在子板上，拍照才拆開）。
- **玻璃二極體**：看不到印字。
- **隔離量測**：
  - USB 外殼 ↔ XLR OUT1（使用者量的孔）不導通。
  - `6N137 Pin 5 (GND)` ↔ `ATmega8A GND` ↔ `SN75176BP Pin 5 (GND)` **有導通**。
  - `6N137 Pin 8 (VCC)` ↔ `SN75176BP Pin 8 (VCC)` ↔ `ATmega8A VCC` **有導通**。
- **XLR 接腳最終複測（第三次量測，含孔間電阻交叉驗證，完全自洽）**：
  - `XLR 2 ↔ 3` = **`140 Ω`**（兩顆 `10.5 Ω` + `120 Ω` 終端電阻）
  - `XLR 1 ↔ 2` = **`23 kΩ`**、`XLR 1 ↔ 3` = **`23 kΩ`**（對稱）
  - `SN75176BP Pin 5 (GND)` ↔ **`XLR 1`**（`0.4 Ω`）
  - `SN75176BP Pin 7 (B / Data−)` ↔ **`XLR 2`**（`10.5 Ω`；對 `XLR 3` 為 `133 Ω`）
  - `SN75176BP Pin 6 (A / Data+)` ↔ **`XLR 3`**（`10.5 Ω`；對 `XLR 2` 為 `133 Ω`）
  - 說明：前兩次量測誤將 XLR-3 母座正／背面視角的 `1`、`2` 記反（`3` 在正下方對稱未錯）；加上孔間電阻後確認完全符合標準 DMX512 XLR-3。
- **LED 接法**：
  - **綠燈**：接 `5V`（電源指示燈，插上即亮）。
  - **紅燈**：負極經 `1K` 電阻接 **`ATmega8A Pin 23 (PC0 / ADC0)`**（Active-Low 狀態 / 資料指示燈，實際亮滅時機待 USB 實測）。
- **兩組排線**：皆為白底藍紋 3 芯防呆插頭，不可反插。
- **SS14 接法**：`USB 5V` 接 `SS14` 有橫條紋端（陰極），無橫條紋端（陽極，絲印 `+`）接 USB 金屬外殼 / GND（跨接 5V–GND 反接保護 / 箝位二極體，而非串聯於電源路徑）。
- **120 Ω 終端電阻**：兩組 `120R` 兩端皆確實跨接在對應 `SN75176BP` 的 `Pin 6 (A)` 與 `Pin 7 (B)` 之間。
- **TXD 路徑**：`ATmega8A Pin 31 (PD1 / TXD)` 與 `74HC04D Pin 5 (3A)` 導通。
- **V-USB 與 RS-485 致能腳位**：
  - `USB-B Pin 2 (D−)` → `ATmega8A Pin 1 (PD3)`，且 `1.5 kΩ` 上拉接此線。
  - `USB-B Pin 3 (D+)` → `ATmega8A Pin 32 (PD2 / INT0)`。
  - 兩顆 `SN75176BP` 的 `Pin 2 (/RE)`、`Pin 3 (DE)`、`Pin 8 (VCC)` 彼此導通（常駐發送）。

## 結論

- [已驗證] CYL-6602 **不是**標準 uDMX（`16C0:05DC`），而是衍生/客製版：**`VID=0x2008`、`PID=0x1066`、`bcdDevice=0x0505`、Serial `USB-DMX512001`、Low-Speed USB 1.1、0 endpoint**。
- [已驗證] 雖然有兩顆 6N137 光耦且原廠文件宣稱「光電隔離」，但 **PCB 背面無隔離電源、兩側 VCC 與 GND 皆導通**，因此**實際上沒有電氣隔離**。
- [已驗證] **XLR 接腳為標準 DMX512 XLR-3 排列**（`XLR 1 = Common/GND (0.4 Ω)`、`XLR 2 = B/Data− (10.5 Ω)`、`XLR 3 = A/Data+ (10.5 Ω)`；`2↔3 = 140 Ω`、`1↔2 ≈ 1↔3 ≈ 23 kΩ`），**無須反接或做轉接線**。先前兩次記錄誤將母座正／背面 `1`、`2` 記反。
- [已驗證] **綠燈**接 `5V`（電源燈）；**紅燈**負極經 `1K` 接 `ATmega8A Pin 23 (PC0)`（Active-Low 狀態燈，觸發條件待 USB 實測）。
- [已驗證] `SS14` 跨接於 `5V`（陰極橫條紋）與 `GND`（陽極無橫條紋）之間，作反接保護 / 箝位。
- [已驗證] 兩組 `120R` 終端電阻皆跨接在 `SN75176BP` 的 `Pin 6 (A)` 與 `Pin 7 (B)` 之間。
- [已驗證] `ATmega8A Pin 31 (TXD)` → `74HC04D Pin 5 (3A)`。
- [已驗證] 兩顆 SN75176BP 的 `DE` / `/RE` 皆接 `VCC`（常駐 TX），硬體不支援 RDM。
- [已驗證] V-USB 腳位為 `D+ = PD2 (INT0, Pin 32)`、`D− = PD3 (Pin 1)`、`1.5 kΩ` 上拉 `D−`。
- [已驗證] 主 PCB 四顆 `1K` 電阻皆為 `102`（1 kΩ），先前誤讀成 `201`；兩顆 LED 直接焊在主 PCB 上。
- [已驗證（靜態分析）] 原廠協定為：先以 `0xC0 / bRequest=0x11` 做 `rand_byte` challenge-response 握手，再以 `0x40 / bRequest=(rand_byte ^ 0x02)` 傳送 DMX 資料（`wValue=count`, `wIndex=start_index`）；**尚待綁定 WinUSB 後實機送封包驗證**。
- [待確認] `String[1]` / `String[2]` 字串描述實測、`OUT1`/`OUT2` 是否鏡像、紅燈行為、實際最大幀率、實機接燈驗證。

## 後續

- [x] 回寫到 `hardware/cyl-6602/{README,components,circuit,usb-protocol,usb-descriptors}.md`
- [x] 回寫到 `docs/specs/SPEC-0001-device-identification.md` 與 `docs/roadmap.md`
- [x] 最終複測確認 XLR 1 / 2 / 3（含孔間電阻 `2↔3 = 140 Ω`，確認為標準 DMX512 XLR-3）
- [x] 確認綠 / 紅 LED 硬體接法（綠燈 = 5V 電源燈，紅燈 = 負極經 1K 接 `ATmega8A Pin 23`）
- [x] 使用者同意後，以 Zadig 將 `USBDMX512`（目前無 driver）綁定至 `WinUSB`，撰寫 `tools/usb-probe/` 實機驗證字串描述、握手 `0x11`、資料傳送 `rand_byte ^ 0x02` 與幀率（2026-12-22 通過）
- [ ] 用邏輯分析儀或接燈驗證 DMX 實際輸出值、錯誤 `bRequest` / 非 0 `wIndex` 行為、紅燈反應與 `OUT1` / `OUT2` 鏡像

### 6. WinUSB 實機驗證（2026-12-22，Zadig 2.9 + `tools/usb-probe/probe.py`）

```text
Status: OK, Class: USBDevice, FriendlyName: USBDMX512, Service: WinUSB, Problem: CM_PROB_NONE
DeviceDescriptor (18 B): 12 01 10 01 ff 00 00 08 08 20 66 10 05 05 01 02 03 01
String[0] LangIDs: 04 03 09 04
String[1] Manufacturer (lang=0x0409): 'Sun-light'
String[2] Product (lang=0x0409): 'USBDMX512'
String[3] Serial (lang=0x0409): 'USB-DMX512001'
ConfigDescriptor (18 B): 09 02 12 00 01 01 00 80 fa 09 04 00 00 00 00 00 00 00

Handshake (bRequest=0x11):
  rand=0x00 wIndex=0x0044 -> resp=b4 a4 5a 8a [OK]
  rand=0x3c wIndex=0x3c44 -> resp=88 98 66 b6 [OK]
  rand=0xa5 wIndex=0xa544 -> resp=11 01 ff 2f [OK]
  -> 完整 4-byte 公式：[rand ^ 0xB4, rand ^ 0xA4, rand ^ 0x5A, rand ^ 0x8A]

DMX Write (bRequest=rand^0x02):
  Full 512-byte frame: 19.17 ms
  Partial write (start_index=4, count=4): succeeded
  20-frame benchmark: avg=18.99 ms/frame (52.67 fps)
  100-frame stability: min=17.59 ms, median=19.00 ms, p95=20.05 ms, max=20.68 ms, avg=19.05 ms (52.49 fps)
  16-byte partial (20 avg): 0.95 ms
  wrong bRequest (0x02 after rand=0x3c): ACCEPTED (no USB STALL)
  uDMX-style SetSingleChannel (rand^0x01, len=0): ACCEPTED (no USB STALL)
```
