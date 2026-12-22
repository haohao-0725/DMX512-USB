# CYL-6602 USB-DMX512

主要目標硬體。一台把電腦 USB 轉成 DMX512 訊號的介面盒，外殼印有「YC」商標、型號 `CYL-6602`、`USB-DMX512`。

![外殼](photos/01-enclosure-top.jpg)

## 摘要

| 項目 | 內容 | 可信度 |
| --- | --- | --- |
| 輸入 | 1 × USB Type-B | [已驗證] 照片 05 |
| 輸出 | 2 × XLR 3-pin 母座（DMX OUT1、DMX OUT2），附 PUSH 卡榫 | [已驗證] 照片 06 |
| 面板指示燈 | 紅色 LED、綠色 LED 各一（位於 USB 那一面） | [已驗證] 照片 05 |
| 供電 | USB bus power，無外部電源插座 | [已驗證] 照片（無其他電源接口） |
| MCU | Atmel / Microchip ATmega8A，TQFP-32 | [已驗證] 照片 03 |
| 時脈 | 12.000 MHz 石英振盪器 | [已驗證] 照片 03 |
| USB 實作 | 軟體 USB（V-USB 架構），low-speed USB 1.1 | [推測] 依電路特徵，見 [circuit.md](circuit.md#usb-介面) |
| 通訊協定 | 可能與開源 uDMX 相容（vendor control transfer） | [推測] 見 [usb-protocol.md](usb-protocol.md) |
| Universe 數 | 1 個 universe，OUT1 / OUT2 輸出相同資料 | [推測] ATmega8A 只有一組 UART；市售說明也寫 1 universe |
| 隔離 | 每個輸出有一顆 6N137 光耦；但未見隔離電源模組，實際是否電氣隔離存疑 | [待確認] 見 [circuit.md](circuit.md#隔離) |
| ISP 燒錄點 | MCU 旁一排 6 個未焊接的通孔 | [推測] 為 AVR ISP，見 [circuit.md](circuit.md#isp-燒錄點) |
| RDM | 不支援 | [推測] 光耦為單向 |
| 原廠支援軟體 | 市售說明列出 FreeStyler、LightJockey、Sunlite、MagicQ 等 | [推測] 來自販售頁面，未實測 |

## 文件索引

| 文件 | 內容 |
| --- | --- |
| [components.md](components.md) | 零件表：每顆 IC 的型號、用途、datasheet |
| [circuit.md](circuit.md) | 電路區塊分析：USB、MCU、隔離、RS-485、輸出 |
| [usb-protocol.md](usb-protocol.md) | 通訊協定假設與驗證計畫 |
| [photos/](photos/README.md) | 外觀與 PCB 照片 |
| [captures/](captures/README.md) | 抓包與量測原始資料 |
| [vendor/](vendor/README.md) | 原廠驅動與軟體歸檔 |

## 待確認清單

對應 [SPEC-0001](../../docs/specs/SPEC-0001-device-identification.md)：

- [ ] VID / PID / 字串描述 → 新增 `usb-descriptors.md`
- [ ] 是否 uDMX 相容
- [ ] OUT1 / OUT2 是否鏡像
- [ ] USB GND 與 XLR pin 1 是否導通（判斷有無隔離）
- [ ] 紅 / 綠 LED 各代表什麼
- [ ] XLR pin 2 / pin 3 與 SN75176 A / B 的對應
- [ ] 原廠驅動檔案與版本
