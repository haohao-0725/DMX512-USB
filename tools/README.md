# tools/

開發與診斷工具，可以重複使用的那種（一次性的放 `experiments/`）。

| 工具 | 用途 | 狀態 |
| --- | --- | --- |
| [usb-probe/](usb-probe/README.md) | 讀取 WinUSB descriptor、驗證 `0x11` 握手、送出 DMX 測試幀與量測幀率 | Phase 0 已實測 |
| [dmx-capture/](dmx-capture/README.md) | 搭配 nanoDLA（`sigrok-cli`）擷取、解碼 DMX512 波形與閉環驗證 CYL-6602 輸出 | Phase 0 已建立 |

## 規則

- 在 ADR-0003 決定前，工具可以用任何語言（Python 適合快速探測）。決定後新工具優先用正式技術棧。
- 每個工具一個資料夾，內含 `README.md`：用途、安裝、用法、範例輸出。
- 會改變裝置狀態的操作要有明確的旗標（例如 `--write`），預設只讀。
- 遵守 [hardware/AGENTS.md](../hardware/AGENTS.md)。
