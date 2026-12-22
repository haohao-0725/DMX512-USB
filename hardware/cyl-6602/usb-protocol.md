# CYL-6602 USB 協定

狀態：**全部為 [推測]**，待 [SPEC-0001](../../docs/specs/SPEC-0001-device-identification.md) 驗證。

## 主要假設：uDMX 相容

依據：電路與 uDMX 參考設計相同（ATmega8 + 12 MHz + V-USB + RS-485），且市售同類產品多宣稱可搭配支援 uDMX 的軟體。

### 預期的 USB 身分

| 欄位 | uDMX 的值 | CYL-6602 實測 |
| --- | --- | --- |
| VID | `0x16C0`（V-USB 共用 VID） | [待確認] |
| PID | `0x05DC`（V-USB 共用 PID，「vendor class」） | [待確認] |
| Manufacturer 字串 | `www.anyma.ch` | [待確認] |
| Product 字串 | `uDMX` | [待確認] |
| Class | vendor specific（無標準 class driver） | [待確認] |

注意：`16C0:05DC` 是 V-USB 給所有 vendor class 裝置共用的 ID（USBasp 也用），**必須再用字串描述區分**。

### Vendor requests

所有命令都是 control transfer，`bmRequestType = 0x40`（vendor、device、host→device）。

| bRequest | 名稱 | wValue | wIndex | data stage | 用途 |
| --- | --- | --- | --- | --- | --- |
| `0x01` | SetSingleChannel | 值 0–255 | channel index（0 起算） | 無 | 設定單一 channel |
| `0x02` | SetChannelRange | channel 數量 | 起始 channel index（0 起算） | 每個 channel 一個 byte | 一次設定一段連續 channel |
| `0xF8` | StartBootloader | — | — | — | **禁止送出**：讓裝置進入 bootloader |

> [!NOTE]
> 上表已對照 uDMX 原始碼 `common/uDMX_cmds.h`（https://github.com/mirdej/udmx ，2026-12-22 確認）：`SetChannelRange` 的 **wValue = channel 數量**（1 .. 512−wIndex）、**wIndex = 起始 index**（0 .. 511）、wLength ≥ wValue。網路上有二手資料把兩者寫反，以原始碼為準。
> 這只證明「uDMX 的協定是這樣」，CYL-6602 是否相容仍是 [推測]。

補充（同樣來自 uDMX 原始碼）：

- 韌體 `usbconfig.h`：manufacturer `www.anyma.ch`、product `uDMX`、VID/PID `16C0:05DC`。
- uDMX 的 bootloader 是以 USBasp 為基礎，進入 bootloader 後裝置會以 `www.fischl.de` / `USBasp` 的身分出現。若實測看到這組字串，代表裝置正處於 bootloader 模式。

### 預期的 driver 情況

- 沒有標準 class driver，Windows 需要綁定一個通用 USB driver 才能從使用者程式存取：
  - 舊做法：libusb-win32（原廠「舊驅動」可能就是這個）[推測]
  - 現代做法：WinUSB（可用 Zadig 綁定），搭配 libusb-1.0 或 WinUSB API
- Android：USB Host API 可直接 `controlTransfer()`，不需要 driver。
- Chrome WebUSB：可用，但 Windows 上同樣需要先綁 WinUSB。

## 備案：協定不是 uDMX

1. 安裝原廠驅動與軟體（例如 FreeStyler 搭配原廠 driver）。
2. 用 USBPcap + Wireshark 抓取原廠軟體推動 channel 時的封包。
3. 存檔到 `captures/`，在 `docs/research/` 分析，反推出 request 格式。

## 驗證步驟摘要

1. 裝置管理員 / `pnputil /enum-devices /connected` / USBView 讀 VID、PID、字串、driver。
2. 若為 `16C0:05DC` + `uDMX` 字串 → 用 libusb 發 `SetSingleChannel(0, 255)`，觀察 address 1 的燈。
3. 再測 `SetChannelRange` 送 512 bytes，量測每秒可送幾次。
4. 結果寫入 `usb-descriptors.md` 與本檔，更新可信度標記。
