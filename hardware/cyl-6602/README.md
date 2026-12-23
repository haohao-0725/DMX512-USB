# CYL-6602 USB-DMX512

主要目標硬體。一台把電腦 USB 轉成 DMX512 訊號的介面盒，外殼印有「YC」商標、型號 `CYL-6602`、`USB-DMX512`。

![外殼](photos/01-enclosure-top.jpg)

## 摘要

| 項目 | 內容 | 可信度 |
| --- | --- | --- |
| USB 身分 | VID `0x2008` / PID `0x1066` / `bcdDevice` `0x0505` / Serial `USB-DMX512001` | [已驗證] [usb-descriptors.md](usb-descriptors.md) |
| 輸入 | 1 × USB Type-B（Low-Speed USB 1.1，0 endpoint，僅 EP0） | [已驗證] 照片 05、[usb-descriptors.md](usb-descriptors.md) |
| 輸出 | 2 × XLR 3-pin 母座（DMX OUT1、DMX OUT2），附 PUSH 卡榫；子板版本 `V1.0` | [已驗證] 照片 06、使用者目視確認 |
| 面板指示燈 | 綠燈接 `5V`（電源燈，插上即亮）；紅燈負極經 `1K` 接 `ATmega8A Pin 23 (PC0)`（下 USB 命令時閃一下） | [已驗證] 照片 04/05、使用者實測 |
| 供電 | USB bus power（descriptor 宣告 500 mA），無外部電源 | [已驗證] 照片、[usb-descriptors.md](usb-descriptors.md) |
| MCU | Atmel / Microchip ATmega8A，TQFP-32（`ATMEGA8A / U-TH / 354 9L / 23248UV`） | [已驗證] 照片 03 |
| 時脈 | 12.000 MHz 石英振盪器 | [已驗證] 照片 03 |
| USB 實作 | V-USB 軟體 USB（`D+ = PD2/INT0`、`D− = PD3`、`1.5 kΩ` 上拉 `D−`） | [已驗證] 電表量測、[研究紀錄](../../docs/research/2026-12-22-cyl6602-phase0-analysis.md) |
| 通訊協定 | 衍生自 uDMX：`0x11` 握手 + `rand ^ 0x02`（Range）/ `rand ^ 0x01`（Single），USB 52.5 fps、DMX 線路 44.04 fps | [已驗證] 見 [usb-protocol.md](usb-protocol.md) |
| Universe 數 | 1 個 universe（512 channels）；**`OUT1` / `OUT2` 為同步鏡像輸出** | [已驗證] [nanoDLA 驗證](../../docs/research/2026-12-23-nanodla-dmx-verification.md) |
| 隔離 | **無實際電氣隔離**：背面無隔離電源，6N137 兩側 VCC 與 GND 皆導通 | [已驗證] 電表量測、[研究紀錄](../../docs/research/2026-12-22-cyl6602-phase0-analysis.md) |
| ISP 燒錄點 | MCU 旁一排 6 個未焊接通孔 | [推測] 尚未量測腳位順序 |
| RDM | 不支援（兩顆 SN75176BP 的 `DE` 與 `/RE` 皆接 `VCC`，常駐發送） | [已驗證] 電表量測 |
| 原廠驅動 | `libusb-win32 1.2.2.0`（2010 年，無簽章）；**本機已改綁 Windows 內建 `WinUSB`** | [已驗證] Zadig 2.9 綁定完成 |

> [!WARNING]
> 本機已知 **2 項硬體問題 / 限制**：
> 1. **輸出極性反相（兩口皆然）**：兩條 3-pin 排線實測（左 / 中 / 右）皆為 **`Data− (反相)` / `GND` / `Data+ (正相)`**，但 `V1.0` 子板排座順序為 **`3 - 1 - 2`**，故原裝插回會導致 `XLR 3 = Data−`、`XLR 2 = Data+`。把兩條排線各自的**左、右兩根端子對調**（中間 `GND` 不動）即可變為標準 DMX512。
> 2. **無實際電氣隔離**：6N137 兩側共 VCC / 共 GND 且無隔離電源模組；正式演出建議在輸出端外接 DMX 光電隔離分配器。
>
> *(備註：先前在 `OUT1 SN75176BP #1 Pin 7` 曾量得 `0.38 V`，但拔除子板後實測 `OUT1` 差動輸出達 `99.994%` 互補健康；建議插回子板前後複測確認。)*

> [!NOTE]
> 腳位位置（`1=GND`、`2=B`、`3=A`、`2↔3 = 140 Ω`）本身符合標準 XLR-3；反的是**訊號邏輯極性**。

## 文件索引

| 文件 | 內容 |
| --- | --- |
| [components.md](components.md) | 零件表：每顆 IC 與被動元件的標記、數量、用途、datasheet |
| [circuit.md](circuit.md) | 電路區塊分析：USB、MCU、假隔離、RS-485、XLR 接腳異常 |
| [usb-descriptors.md](usb-descriptors.md) | USB descriptor 實測結果 |
| [usb-protocol.md](usb-protocol.md) | 原廠通訊協定（靜態反組譯）與實機驗證計畫 |
| [photos/](photos/README.md) | 外觀與 PCB 照片 |
| [captures/](captures/README.md) | 抓包與量測原始資料 |
| [vendor/](vendor/README.md) | 原廠驅動與軟體歸檔索引 |

## 待確認清單

對應 [SPEC-0001](../../docs/specs/SPEC-0001-device-identification.md)：

- [x] VID / PID / Serial / Config descriptor → [usb-descriptors.md](usb-descriptors.md)
- [x] USB 端與 DMX 端是否電氣隔離 → **否**（VCC/GND 導通，背面無隔離電源）
- [x] 原廠驅動類型與協定靜態分析 → `libusb-win32 1.2.2.0`（無簽章）、握手 `0x11` + `rand_byte ^ 0x02`
- [x] **確認 XLR 1 / 2 / 3 接腳對應** → **標準 DMX512 XLR-3**（`1=GND, 2=Data−, 3=Data+`；`2↔3 = 140 Ω`）
- [x] **確認綠 / 紅 LED 硬體接法** → 綠燈接 `5V`（電源燈）、紅燈負極經 `1K` 接 `ATmega8A Pin 23 (PC0)`
- [x] **綁定 WinUSB 並完成 nanoDLA 閉環驗證** → ANSI E1.11 時序全過（`BREAK≈107 µs`、`MAB≈23.5 µs`、`44.04 fps`、512 slots）、`OUT1`/`OUT2` 同步鏡像、紅燈下 cmd 時閃一下
- [x] **確認輸出極性與差動健康度** → `OUT1`（`99.994%`）與 `OUT2`（`99.58%`）排線差動輸出皆健康，但**原裝極性反相**（排線 `Data−/GND/Data+` 對應子板 `3-1-2`）
- [ ] 硬體修復：對調兩條排線各自的左 ↔ 右端子（不動 `GND`），插回子板後複驗 `XLR 3` 為正相並確認 `OUT1 Pin 7` 電壓正常
- [ ] （選做）示波器確認 `~417 ns` 轉態毛刺與 `6-pin ISP` 接腳順序
