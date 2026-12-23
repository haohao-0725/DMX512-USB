# CYL-6602 USB-DMX512

主要目標硬體。一台把電腦 USB 轉成 DMX512 訊號的介面盒，外殼印有「YC」商標、型號 `CYL-6602`、`USB-DMX512`。

![外殼](photos/01-enclosure-top.jpg)

## 摘要

| 項目 | 內容 | 可信度 |
| --- | --- | --- |
| USB 身分 | VID `0x2008` / PID `0x1066` / `bcdDevice` `0x0505` / Serial `USB-DMX512001` | [已驗證] [usb-descriptors.md](usb-descriptors.md) |
| 輸入 | 1 × USB Type-B（Low-Speed USB 1.1，0 endpoint，僅 EP0） | [已驗證] 照片 05、[usb-descriptors.md](usb-descriptors.md) |
| 輸出 | 2 × XLR 3-pin 母座（DMX OUT1、DMX OUT2），附 PUSH 卡榫；子板版本 `V1.0` | [已驗證] 照片 06、使用者目視確認 |
| 面板指示燈 | 綠燈接 `5V`（電源燈，插上即亮）；紅燈負極經 `1K` 接 `ATmega8A Pin 23 (PC0)`（Active-Low 狀態燈） | [已驗證] 照片 04/05、使用者實測 |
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
> 原廠文件宣稱「光電隔離」，但實測 **6N137 兩側共 VCC / 共 GND 且無隔離電源模組**，實際上沒有電氣隔離；正式演出建議在輸出端外接 DMX 光電隔離分配器。

> [!NOTE]
> 經第三次含孔間電阻複測（`2↔3 = 140 Ω`），**XLR 1 / 2 / 3 確認為標準 DMX512 排列**（`1=GND`、`2=Data−`、`3=Data+`），先前誤將正/背面 `1`、`2` 記反；無須反接。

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
- [x] **綁定 WinUSB 並完成 nanoDLA 閉環驗證** → ANSI E1.11 時序全過（`BREAK≈107 µs`、`MAB≈23.5 µs`、`44.04 fps`、512 slots）、`OUT1`/`OUT2` 同步鏡像、紅燈可正常亮起
- [ ] 確認 nanoDLA `D0`/`D1` 夾的是 `XLR 2` 還是 `XLR 3`（複核輸出極性）、補記紅燈亮滅時機
- [ ] （選做）示波器確認 `~417 ns` 轉態毛刺與 `6-pin ISP` 接腳順序
