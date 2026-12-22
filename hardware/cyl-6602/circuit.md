# CYL-6602 電路分析

依照片推論的電路區塊。**全部都是 [推測]**，除非另外標示。實測確認後逐項更新。

![PCB 全景](photos/04-pcb-overview.jpg)

## 區塊圖

```mermaid
flowchart LR
  USB["USB Type-B<br/>D+ / D− / 5V / GND"] -->|"68Ω ×2<br/>3.6V 齊納 ×2<br/>1.5kΩ pull-up"| MCU["ATmega8A<br/>12 MHz<br/>V-USB 韌體"]
  MCU -->|"UART TX<br/>250 kbps"| INV["74HC04D<br/>反相 / 驅動"]
  INV --> OC1["6N137 #1"]
  INV --> OC2["6N137 #2"]
  OC1 --> TX1["SN75176BP #1"]
  OC2 --> TX2["SN75176BP #2"]
  TX1 -->|"10Ω / 120Ω / 10Ω"| X1["XLR OUT1"]
  TX2 -->|"10Ω / 120Ω / 10Ω"| X2["XLR OUT2"]
  MCU --> LED["紅 / 綠 LED"]
  ISP["6-pin ISP 通孔"] -.-> MCU
```

## USB 介面

![MCU 與 USB](photos/03-pcb-mcu-usb.jpg)

- ATmega8A 沒有硬體 USB。68 Ω 串聯電阻 + 兩顆齊納二極體 + 1.5 kΩ pull-up + 12 MHz 石英，是 Objective Development **V-USB** 的標準電路。
- V-USB 只能實作 **low-speed（1.5 Mbit/s）** USB。low-speed 的 control endpoint 每個封包最多 8 bytes，送一整個 universe（512 bytes）需要拆成多個封包，實際可達幀率需要量測。
- 這個組合（ATmega8 + 12 MHz + V-USB + RS-485）與開源 **uDMX** 設計幾乎相同，因此推測韌體與 uDMX 相容或衍生自 uDMX。見 [usb-protocol.md](usb-protocol.md)。

## MCU 與 DMX 訊號產生

- ATmega8A 只有一組 USART。DMX512 需要 250 kbit/s、8N2，USART 可直接產生；break 通常以暫時改變鮑率或直接控制 TX 腳產生。
- 只有一組 USART → 兩個輸出極可能是**同一個 universe 的鏡像**。[待確認：在兩個輸出分別接燈或接邏輯分析儀比對]

## 隔離

![光耦與收發器](photos/02-pcb-isolation-transceivers.jpg)

- 兩顆 6N137 分別對應兩個輸出，用途是把 MCU 端與 RS-485 端分開。
- **疑點**：真正的電氣隔離需要 RS-485 端有獨立電源（例如隔離 DC-DC 模組 B0505S 之類）。照片中沒有看到這類模組，RS-485 端可能仍由 USB 5 V 供電，使光耦只做訊號緩衝、沒有實際隔離效果。
- 驗證方式：斷電狀態下用電表量 **USB 外殼 / GND** 與 **XLR pin 1** 是否導通。導通 = 沒有隔離。[待確認]
- 若沒有隔離，現場使用時要注意接地迴路，必要時加 DMX 隔離分配器。

## RS-485 輸出

- 每個輸出一顆 SN75176BP（半雙工收發器），推測 DE 固定致能、只做發送。
- 每個輸出周邊有 10 Ω / 120 Ω / 10 Ω：推測 10 Ω 串聯在 A、B 線上做保護，120 Ω 跨接 A–B 做終端。
  - DMX 規範通常只在線路**末端**終端；發送端也加 120 Ω 會讓負載變成約 60 Ω，SN75176B 仍在規格內（可驅動 54 Ω），但值得記錄。
- XLR 3-pin 標準接法：pin 1 = common，pin 2 = Data−，pin 3 = Data+。這台的實際對應 [待確認]。

## ISP 燒錄點

- MCU 旁有一排 6 個未焊接的通孔，與 AVR ISP 的 6 支腳（MISO、VCC、SCK、MOSI、RESET、GND）數量相符。
- 意義：未來可以用 USBasp 之類的燒錄器**讀出或替換**韌體（見 [firmware/](../../firmware/README.md)）。
- 風險：原廠韌體可能有 lock bits，讀不出來；一旦燒入自製韌體，原廠韌體就無法復原。
- 接腳順序 [待確認]：用電表對照 ATmega8A TQFP-32 腳位（MOSI=PB3 腳 15、MISO=PB4 腳 16、SCK=PB5 腳 17、RESET=PC6 腳 29）。

## 指示燈

- 面板上有紅、綠 LED，經 200 Ω 電阻（絲印寫 1K）驅動。
- 推測紅 = 電源 / USB 連線，綠 = DMX 資料活動。[待確認]
