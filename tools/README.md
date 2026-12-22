# tools/

開發與診斷工具，可以重複使用的那種（一次性的放 `experiments/`）。

| 工具 | 用途 | 狀態 |
| --- | --- | --- |
| `usb-probe/` | 列出 USB 裝置、讀 descriptor、發送測試 vendor request | Phase 0 待建立 |
| `dmx-monitor/` | 顯示正在送出的 universe 內容 | 未規劃 |

## 規則

- 在 ADR-0003 決定前，工具可以用任何語言（Python 適合快速探測）。決定後新工具優先用正式技術棧。
- 每個工具一個資料夾，內含 `README.md`：用途、安裝、用法、範例輸出。
- 會改變裝置狀態的操作要有明確的旗標（例如 `--write`），預設只讀。
- 遵守 [hardware/AGENTS.md](../hardware/AGENTS.md)。
