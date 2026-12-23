# tools/usb-probe/

CYL-6602（`VID_2008:PID_1066`）的 WinUSB 實機探測工具。

- 僅使用 Python 標準函式庫 + Windows 內建 `setupapi.dll` / `winusb.dll`，不需額外安裝套件。
- 預設**只讀取 descriptor**；送出握手或 DMX 幀必須加上明確旗標。
- 程式內阻擋禁用指令 `0xF8`（`StartBootloader`），且 `--write` 結束前一定送出 512 bytes 全 `0`（blackout）。

## 前置需求

- Windows 10 / 11，Python 3.10+
- 已使用 Zadig 將 `USBDMX512`（`2008 1066`）綁定為 **WinUSB**

## 用法

```powershell
# 1. 唯讀：讀取 device / config / string descriptors
python tools\usb-probe\probe.py

# 2. 驗證 0x11 challenge-response 握手
python tools\usb-probe\probe.py --handshake

# 3. 驗證 512-byte 寫入、非 0 起始 index 區段寫入，以及 20 幀耗時量測
python tools\usb-probe\probe.py --write --partial --benchmark 20

# 4. 設定特定 channel（1-based address）並維持 10 秒供邏輯分析儀量測（結束自動 blackout）
python tools\usb-probe\probe.py --write --set 1=255 --set 2=128 --set 3=64 --hold 10
```
