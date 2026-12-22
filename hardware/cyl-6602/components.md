# CYL-6602 零件表

依拆機照片放大複查與使用者目視確認整理。「照片標記」是實際印在零件上的字。**PCB 背面確認無任何元件。**

## 主要 IC

| 位置 | 零件 | 照片標記 | 數量 | 用途 | 可信度 |
| --- | --- | --- | --- | --- | --- |
| MCU | Microchip (Atmel) **ATmega8A**，TQFP-32 | `ATMEGA8A` / `U-TH` / `354 9L` / `23248UV`（末段略受反光影響） | 1 | 主控：V-USB 軟體 USB、產生 DMX 序列訊號 | [已驗證] 型號與 V-USB 腳位；DMX 輸出細節 [推測] |
| 光耦 | Everlight **EL 6N137**，DIP-8 | `EL 6N137 314` | 2 | 高速光耦（10 MBd）；但兩側共 VCC/GND，僅具緩衝作用、無隔離效果 | [已驗證] 型號與共電源/共地 |
| RS-485 收發器 | Texas Instruments **SN75176BP**，DIP-8 | `SN75176BP 23DNWY` | 2 | 差動線路驅動（互為 180° 反向對稱擺放）；`DE` 與 `/RE` 接 `VCC` 常駐發送 | [已驗證] 型號與常駐發送 |
| 反相器 | NXP **74HC04D**，SO-14 | `NXP 74HC04D XHDWT22 UnG2232G` | 1 | 六反相器；`Pin 5 (3A)` 接 `ATmega8A Pin 31 (TXD)` | [已驗證] 型號與 TXD 輸入；其餘連接 [推測] |

## 被動元件與其他

| 零件 | 標記 / 絲印 | 數量 | 用途 / 備註 |
| --- | --- | --- | --- |
| 石英振盪器 | `12.000` | 1 | MCU 時脈 12 MHz（V-USB 標準頻率之一） |
| 電容 | 絲印 `18pf`（MLCC） | 2 | 石英負載電容 |
| 電阻 | `680`（68 Ω），絲印 `68R` | 2 | USB D+ / D− 串聯電阻（V-USB 標準值） |
| 電阻 | `152`（1.5 kΩ），絲印 `1.5K` | 1 | USB D− 上拉電阻（low-speed USB 1.1）[已驗證] |
| 齊納二極體 | 玻璃紅底藍環（無可見印字），絲印 `− +` | 2 | 藍色陰極環朝 USB 側；推測約 3.6 V V-USB 箝位 [推測] |
| 蕭特基二極體 | `SS14` | 1 | 1 A / 40 V；陰極（灰條紋）接 `USB +5V`、陽極（絲印 `+`）接 `GND` / USB 外殼，作反接保護 / 箝位 [已驗證] |
| 電解電容 | `220 µF / 10V`，絲印 `10v` | 1 | 電源濾波 [已驗證] 使用者目視確認 |
| 電阻 | `100`（10 Ω），絲印 `10R` | 4 | 每個輸出兩顆，串接在 SN75176BP Pin 6 / Pin 7 與 XLR 之間 [已驗證] |
| 電阻 | `121`（120 Ω），絲印 `120R` | 2 | 每個輸出一顆，跨接在 SN75176BP Pin 6 (A) 與 Pin 7 (B) 之間 [已驗證] |
| 電阻 | `103`（10 kΩ），絲印 `10K` | 4 | ATmega8A 下方 1、兩顆 SN75176BP 間 2、74HC04D 旁 1 |
| 電阻 | `102`（1 kΩ），絲印 `1K` / `1k` | 4 | LED 旁 2、兩顆 6N137 旁各 1（先前誤將倒立 `102` 讀成 `201`，已更正） |
| 電容 | 絲印 `100nf`（MLCC） | 5 | 各 IC 去耦 |
| LED | 紅、綠（直焊主 PCB） | 2 | 靠 USB 為綠燈（接 `5V` 電源指示燈，插上即亮）；靠邊緣為紅燈（負極經 `1K` 接 `ATmega8A Pin 23 / PC0`，Active-Low）[已驗證] |
| 連接器 | USB Type-B 母座 | 1 | 主機連接 |
| 連接器 | 白色 3-pin 端子 + 白底藍紋 3 芯防呆排線 | 2 組 | 兩組皆用於連接主 PCB 與 XLR 子板，防呆不可反插（拆機拍照時才拔開） |
| 子板 | 絲印 `USB-DMX512`、`V1.0`、`1`/`2`/`3` | 1 | 垂直安裝，內側兩個 3-pin 插座、外側兩顆 XLR 3-pin 母座（模印 `1`/`2`/`3`） |
| 通孔 | 6 個未焊接圓形焊盤，一字排開 | 1 組 | 緊鄰 ATmega8A Pin 9–16 側，推測 AVR ISP 燒錄點 [推測] |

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
