# tools/dmx-capture/

搭配 **nanoDLA**（`fx2lafw` / `sigrok-cli`）擷取並驗證 CYL-6602 的 DMX512 實際線路輸出。

- 會自動尋找 `SIGROK_CLI`、`PATH`，或 `Z:\VScode\nanoDLA\runtime\sigrok-cli\sigrok-cli.exe`。
- 解析 `BREAK`、`MAB`、`BREAK-to-BREAK` 幀率、`Start Code`、最多 512 個 slots 與 `framing errors`，並自動比對 ANSI E1.11 規格。
- `--suite` 模式會透過 [tools/usb-probe/probe.py](../usb-probe/probe.py) 自動完成閉環驗證（blackout、512-byte 花樣、兩口鏡像、非 0 `wIndex`、錯誤 `bRequest`、`SetSingleChannel`、閒置自主刷新、結束 blackout）。

## 前置需求

- nanoDLA 已接上電腦並綁定 `WinUSB`（`fx2lafw`），且關閉 PulseView / nanoDLA Studio。
- Python 3.10+ 與 `numpy`。

## 用法

```powershell
# 1. 只擷取並解碼目前線路上的 DMX512 輸出
python tools\dmx-capture\capture_verify.py --channels D0,D1 --duration 200

# 2. 儲存原始 binary capture（供事後分析或歸檔）
python tools\dmx-capture\capture_verify.py --channels D0,D1 --duration 200 --save hardware\cyl-6602\captures\2026-12-23-blackout.bin

# 3. 執行完整閉環驗證（CYL-6602 + nanoDLA）
python tools\dmx-capture\capture_verify.py --channels D0,D1 --samplerate 4000000 --suite
```
