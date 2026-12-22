# CYL-6602 USB-DMX512

主要目標硬體。一台把電腦 USB 轉成 DMX512 訊號的介面盒，外殼印有「YC」商標、型號 `CYL-6602`、`USB-DMX512`。

![外殼](photos/01-enclosure-top.jpg)

## 摘要

| 項目 | 內容 | 可信度 |
| --- | --- | --- |
| USB 身分 | VID `0x2008` / PID `0x1066` / `bcdDevice` `0x0505` / Serial `USB-DMX512001` | [已驗證] [usb-descriptors.md](usb-descriptors.md) |
| 輸入 | 1 × USB Type-B（Low-Speed USB 1.1，0 endpoint，僅 EP0） | [已驗證] 照片 05、[usb-descriptors.md](usb-descriptors.md) |
| 輸出 | 2 × XLR 3-pin 母座（DMX OUT1、DMX OUT2），附 PUSH 卡榫；子板版本 `V1.0` | [已驗證] 照片 06、使用者目視確認 |
| 面板指示燈 | 紅 / 綠 LED 各一（直焊主 PCB）；剛插上 USB 時綠燈亮 | [已驗證] 照片 04/05、使用者實測 |
| 供電 | USB bus power（descriptor 宣告 500 mA），無外部電源 | [已驗證] 照片、[usb-descriptors.md](usb-descriptors.md) |
| MCU | Atmel / Microchip ATmega8A，TQFP-32（`ATMEGA8A / U-TH / 354 9L / 23248UV`） | [已驗證] 照片 03 |
| 時脈 | 12.000 MHz 石英振盪器 | [已驗證] 照片 03 |
| USB 實作 | V-USB 軟體 USB（`D+ = PD2/INT0`、`D− = PD3`、`1.5 kΩ` 上拉 `D−`） | [已驗證] 電表量測、[研究紀錄](../../docs/research/2026-12-22-cyl6602-phase0-analysis.md) |
| 通訊協定 | 衍生自 uDMX：先以 `0x11` 握手取得/確認 `rand_byte`，再以 `bRequest = rand_byte ^ 0x02` 送資料 | [已驗證（靜態分析）] 見 [usb-protocol.md](usb-protocol.md)，待實機驗證 |
| Universe 數 | 1 個 universe（512 channels）；OUT1 / OUT2 是否鏡像待接燈確認 | [推測] ATmega8A 僅一組 USART |
| 隔離 | **無實際電氣隔離**：背面無隔離電源，6N137 兩側 VCC 與 GND 皆導通 | [已驗證] 電表量測、[研究紀錄](../../docs/research/2026-12-22-cyl6602-phase0-analysis.md) |
| ISP 燒錄點 | MCU 旁一排 6 個未焊接通孔 | [推測] 尚未量測腳位順序 |
| RDM | 不支援（兩顆 SN75176BP 的 `DE` 與 `/RE` 皆接 `VCC`，常駐發送） | [已驗證] 電表量測 |
| 原廠驅動 | `libusb-win32 1.2.2.0`（2010 年，`Sun-light.inf`，無有效簽章）；目前電腦尚未綁定 driver | [已驗證] 原廠檔案與 PnP 查詢 |

> [!WARNING]
> - 原廠文件宣稱「光電隔離」，但實測 **6N137 兩側共 VCC / 共 GND 且無隔離電源模組**，實際上沒有電氣隔離；現場使用需留意接地迴路。
> - **已複測確認：XLR 1 / 2 為非標準對調接腳**（兩組輸出皆為 `1 = B / Data− (10 Ω)`、`2 = Common / GND (0.4 Ω)`、`3 = A / Data+ (10 Ω)`；與 `USB-B Pin 4 GND` 導通的是 **XLR 2**）。接標準 DMX512 燈具（1=GND, 2=Data−, 3=Data+）前務必注意，建議製作 1↔2 交換轉接線或修正子板接線（見 [circuit.md](circuit.md#rs-485-輸出)）。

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
- [x] **複測 XLR 1 / 2 / 3 接腳對應** → **已確認非標準**（`1=B, 2=GND, 3=A`；`USB-B Pin 4 GND ↔ 外殼 ↔ XLR 2`）
- [ ] 綁定 WinUSB 後實機確認 `iManufacturer` 字串、握手 `0x11` 與 DMX 資料傳送（以及 `wIndex > 0` 區段寫入）
- [ ] 接燈確認 OUT1 / OUT2 是否為同一個 universe 鏡像
- [ ] 紅燈在什麼情況下亮起 / 閃爍
- [ ] 量測實際可達最大幀率
- [ ] （選做）確認 `6-pin ISP` 接腳順序
