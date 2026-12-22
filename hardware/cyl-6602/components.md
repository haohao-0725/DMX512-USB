# CYL-6602 零件表

依拆機照片整理。「照片標記」是實際印在零件上的字，方便日後比對。

## 主要 IC

| 位置 | 零件 | 照片標記 | 數量 | 用途 | 可信度 |
| --- | --- | --- | --- | --- | --- |
| MCU | Microchip (Atmel) **ATmega8A**，TQFP-32 | `ATMEGA8A` / `U-TH` / `354 9L` | 1 | 主控：V-USB 軟體 USB、產生 DMX 序列訊號 | [已驗證] 型號；用途 [推測] |
| 光耦 | Everlight **EL 6N137**，DIP-8 | `EL 6N137 314` | 2 | 高速光耦（10 MBd），隔離 MCU 與 RS-485 端的資料訊號 | [已驗證] 型號；用途 [推測] |
| RS-485 收發器 | Texas Instruments **SN75176BP**，DIP-8 | `SN75176BP 23DNWY` | 2 | 差動線路驅動，每個 DMX 輸出一顆 | [已驗證] 型號；用途 [推測] |
| 反相器 | NXP **74HC04D**，SO-14 | `NXP 74HC04D XHDWT22 UnG2232G` | 1 | 六反相器；推測用於驅動光耦 LED 或修正訊號極性 | [已驗證] 型號；用途 [推測] |

## 被動元件與其他

| 零件 | 標記 / 絲印 | 數量 | 推測用途 |
| --- | --- | --- | --- |
| 石英振盪器 | `12.000` | 1 | MCU 時脈 12 MHz（V-USB 支援的頻率之一） |
| 電容 | 絲印 `18pf` | 2 | 石英負載電容 |
| 電阻 | `680`（68 Ω），絲印 `68R` | 2 | USB D+ / D− 串聯電阻（V-USB 典型值） |
| 電阻 | `152`（1.5 kΩ），絲印 `1.5K` | 1 | USB pull-up，表示 low-speed 裝置（D− 上拉）[推測] |
| 齊納二極體 | 玻璃封裝紅色本體，絲印 `− +` | 2 | 將 USB 資料線箝位到約 3.6 V（V-USB 典型做法）[推測] |
| 蕭特基二極體 | `SS14` | 1 | 1 A / 40 V；電源路徑保護 [推測] |
| 電解電容 | 印有 `10V` | 1 | 電源濾波 |
| 電阻 | `100`（10 Ω），絲印 `10R` | 4 | 每個輸出兩顆，串聯在 RS-485 A / B 線上 [推測] |
| 電阻 | `121`（120 Ω），絲印 `120R` | 2 | 每個輸出一顆，跨接 A / B，終端電阻 [推測] |
| 電阻 | `103`（10 kΩ），絲印 `10K` | 數顆 | 上拉 / 下拉（光耦輸出、收發器致能腳）[推測] |
| 電阻 | `102`（1 kΩ），絲印 `1K` | 數顆 | 光耦輸入限流 [推測] |
| 電阻 | `201`（200 Ω），絲印 `1K` | 2 | LED 限流；實際零件值與絲印不符 [待確認] |
| 電容 | 絲印 `100nf` | 多顆 | 各 IC 去耦 |
| LED | 紅、綠 | 2 | 面板指示燈（電源 / 資料）[推測] |
| 連接器 | USB Type-B 母座 | 1 | 主機連接 |
| 連接器 | 白色 3-pin 端子（推測 JST XH 2.54 mm） | 多個 | 連接 XLR 子板與面板 LED [待確認] |
| 連接器 | XLR 3-pin 母座，焊在獨立子板上 | 2 | DMX OUT1 / OUT2 |
| 通孔 | 6 個未焊接的圓形焊盤，一字排開 | 1 組 | AVR ISP 燒錄點 [推測] |

## Datasheet 與參考

| 零件 | 連結 |
| --- | --- |
| ATmega8A | https://www.microchip.com/en-us/product/ATmega8A |
| 6N137（Everlight） | https://www.everlight.com/ （搜尋 6N137） |
| SN75176B | https://www.ti.com/product/SN75176B |
| 74HC04 | https://www.nexperia.com/product/74HC04D |
| SS14 | 1 A / 40 V SMA 封裝蕭特基二極體（多家廠商） |
| V-USB | https://www.obdev.at/products/vusb/ |
| uDMX（參考設計） | https://www.anyma.ch/research/udmx/ 、 https://github.com/mirdej/udmx |

datasheet PDF 若需要離線保存，放在 `vendor/datasheets/`（單檔 ≤ 5 MiB）。
