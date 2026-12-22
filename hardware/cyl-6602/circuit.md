# CYL-6602 電路分析

依照片複查、使用者目視確認與電表量測整理。詳見 [研究紀錄](../../docs/research/2026-12-22-cyl6602-phase0-analysis.md)。**PCB 背面無任何元件。**

![PCB 全景](photos/04-pcb-overview.jpg)

## 區塊圖

```mermaid
flowchart LR
  USB["USB Type-B<br/>D+ / D− / 5V / GND"] -->|"68Ω ×2<br/>1.5kΩ pull-up on D−"| MCU["ATmega8A<br/>12 MHz<br/>V-USB 韌體"]
  MCU -->|"Pin 31 TXD → Pin 5 (3A)"| INV["74HC04D<br/>反相 / 驅動"]
  INV -.-> OC1["6N137 #1<br/>(共 VCC / GND)"]
  INV -.-> OC2["6N137 #2<br/>(共 VCC / GND)"]
  OC1 --> TX1["SN75176BP #1<br/>(DE / /RE 接 VCC)"]
  OC2 --> TX2["SN75176BP #2<br/>(DE / /RE 接 VCC)"]
  TX1 -->|"10Ω / 120Ω / 10Ω<br/>白底藍紋排線"| X1["XLR OUT1<br/>(子板 V1.0)"]
  TX2 -->|"10Ω / 120Ω / 10Ω<br/>白底藍紋排線"| X2["XLR OUT2<br/>(子板 V1.0)"]
  MCU --> LED["紅 / 綠 LED（直焊主板）"]
  ISP["6-pin ISP 通孔"] -.-> MCU
```

## USB 介面

![MCU 與 USB](photos/03-pcb-mcu-usb.jpg)

- `[已驗證]` `USB-B Pin 2 (D−)` 接至 `ATmega8A Pin 1 (PD3)`，`1.5 kΩ` 上拉電阻接在 D− 線上（標準 low-speed USB 1.1）。
- `[已驗證]` `USB-B Pin 3 (D+)` 接至 `ATmega8A Pin 32 (PD2 / INT0)`（V-USB 標準接法，使用 INT0 中斷）。
- `[已驗證]` USB 實測速度為 Low-Speed（1.5 Mbit/s），`bMaxPacketSize0 = 8`，`bNumEndpoints = 0`（僅 EP0 control transfer）。
- `[推測]` 兩顆紅底藍環玻璃二極體為 3.6 V 齊納二極體箝位（表面無可見字樣，未通電量測 D+/D− 電壓）。
- `[已驗證]` 濾波電解電容為 `220 µF / 10V`。
- `[已驗證]` `SS14` 蕭特基二極體跨接在電源軌：陰極（灰條紋）接 `USB +5V`、陽極（無條紋、絲印 `+`）接 USB 金屬外殼 / `GND`（反接保護 / 負壓箝位，非串聯於 +5V 路徑）。
- `[已驗證]` `USB-B Pin 4 (GND)` 與 USB 金屬外殼導通。

## MCU 與 DMX 訊號產生

- `[已驗證]` 12.000 MHz 石英與兩顆 `18pf` 負載電容位於 ATmega8A 的 Pin 7/8（XTAL1/XTAL2）旁。
- `[已驗證]` `ATmega8A Pin 31 (PD1 / TXD)` 接至 `74HC04D Pin 5 (3A)`。
- `[推測]` ATmega8A 只有一組 USART，因此兩個輸出極可能是**同一個 universe 的鏡像**（待接燈或邏輯分析儀驗證）。

## 隔離（確認：無實際電氣隔離）

![光耦與收發器](photos/02-pcb-isolation-transceivers.jpg)

- `[已驗證]` 雖然板上有兩顆 `EL 6N137` 光耦、原廠文件亦宣稱「光電隔離」，但：
  1. 主 PCB 正面與背面均無隔離 DC-DC 模組、變壓器或獨立電源，且無切出 PCB 隔離槽。
  2. 電表量測 **`6N137 Pin 5 (GND)` ↔ `ATmega8A GND` ↔ `SN75176BP Pin 5 (GND)` 導通**。
  3. 電表量測 **`6N137 Pin 8 (VCC)` ↔ `SN75176BP Pin 8 (VCC)` ↔ `ATmega8A VCC` 導通**。
- 結論：**此硬體不具電氣隔離**，光耦僅作訊號緩衝。現場使用時應注意接地迴路，必要時外接 DMX 隔離分配器。
- 備註：先前量測 `USB 外殼 ↔ XLR 1` 不導通的原因已釐清——`USB-B Pin 4 (GND)` 與 USB 金屬外殼及 **`XLR 2`** 皆導通，因為此硬體把 `GND` 接到 `XLR 2` 而非 `XLR 1`（見下方）。

## RS-485 輸出

- `[已驗證]` 兩顆 `SN75176BP` 互為 180° 反向對稱擺放，共用中間兩顆 `10K`（`103`）電阻。
- `[已驗證]` 兩顆的 `Pin 2 (/RE)`、`Pin 3 (DE)`、`Pin 8 (VCC)` 彼此導通，表示固定致能發送、只做單向輸出（不支援 RDM）。
- `[已驗證]` 每個輸出串接兩顆 `10 Ω`（`100`），且兩顆 `120 Ω`（`121`）終端電阻確實各自跨接在 `SN75176BP Pin 6 (A)` 與 `Pin 7 (B)` 之間。
  - DMX 規範通常只在線路末端終端；發送端也加 120 Ω 會讓負載變約 60 Ω，SN75176B 仍可驅動（規格最低 54 Ω）。
- `[已驗證]` 兩條排線皆為白底藍色花紋 3 芯防呆排線（不可反插），插在 `V1.0` XLR 子板上；兩顆 XLR-3 母座正面塑膠模印為右孔 `1`、左孔 `2`、下孔 `3`。

### XLR 接腳非標準排列 `[已驗證]`

經第二次複測與 `USB-B Pin 4 (GND)` 交叉確認，**兩個輸出完全一致**：

| SN75176BP 腳位 | 功能 | 實測對應 XLR 孔 | 電阻 / 導通 | 標準 DMX512 XLR-3 |
| --- | --- | --- | --- | --- |
| Pin 6 | A（Data+） | XLR `3` | ~10 Ω | Pin 3 = Data+（相符） |
| Pin 7 | B（Data−） | XLR `1` | ~10 Ω | Pin 2 = Data−（**對調**） |
| Pin 5 | GND（Common） | XLR `2` | ~0.4 Ω（且與 `USB Pin 4` / 外殼導通） | Pin 1 = Common（**對調**） |

> [!CAUTION]
> **確認是這台硬體的 `V1.0` 子板／接線把 `Pin 1` 與 `Pin 2` 對調了**（並非量測錯誤）。若直接用標準 XLR 線接標準 DMX512 燈具（`1=GND, 2=Data−, 3=Data+`），會把盒子的 `Data−` 接到燈具的 `GND`、`GND` 接到燈具的 `Data−`。**接燈前請務必確認燈具接腳定義；標準燈具請使用 1↔2 交換轉接線，或評估修改子板接線。**

## ISP 燒錄點

- `[推測]` MCU 旁（Pin 9–16 側）一排 6 個未焊接通孔，與 AVR ISP 6 腳數量相符。
- 接腳順序 `[待確認]`（尚未量測；參考 `MOSI=15`、`MISO=16`、`SCK=17`、`RESET=29`）。

## 指示燈

- `[已驗證]` 紅、綠兩顆 LED 直接焊在主 PCB 邊緣，各經一顆 `1K`（`102`）電阻（先前誤讀成 `201`，已更正）。
- `[已驗證]` 剛插上 USB 時，**綠燈亮**。
- `[待確認]` 紅燈在什麼狀況下亮起或閃爍。
