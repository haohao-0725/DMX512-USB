# drivers/

DMX 輸出後端。每種後端各自一個 crate，全部實作 `drivers/api/`（`dmx-driver-api`）的 `DmxOutput` / `DmxOutputProvider` trait。

| 資料夾 | Crate | 後端 | 狀態 |
| --- | --- | --- | --- |
| `api/` | `dmx-driver-api` | 共用 trait 與錯誤型別 | Phase 1 完成 |
| `cyl-6602/` | `dmx-driver-cyl-6602` | CYL-6602 USB 介面（純 Rust `nusb`） | Phase 1 完成（實機通過） |
| `simulator/` | `dmx-driver-simulator` | 虛擬輸出後端，記錄幀與故障注入 | Phase 1 完成 |
| `artnet/`、`sacn/` | — | 網路 DMX | Backlog |

## 規則

- driver 之間互不相依。
- driver 只負責「把一幀送出去」，頻率由呼叫端輸出迴圈決定。
- 錯誤回傳給呼叫端，不得讓輸出迴圈崩潰。
- `close()` 與 `Drop` 前必須送出 blackout（512 bytes 全 0）。
