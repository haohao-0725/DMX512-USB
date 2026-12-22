# drivers/

DMX 輸出後端。每種後端一個子資料夾，全部實作 [架構文件](../docs/architecture.md#輸出介面草案) 中的 `DmxOutput` 介面。

| 資料夾 | 後端 | 狀態 |
| --- | --- | --- |
| [cyl-6602/](cyl-6602/README.md) | CYL-6602 USB 介面 | Phase 1 |
| `simulator/` | 不接硬體，記錄 / 顯示輸出內容，供開發與測試 | Phase 1（尚未建立） |
| `artnet/`、`sacn/` | 網路 DMX | Backlog |

## 規則

- driver 之間互不相依。
- driver 只負責「把一幀送出去」，頻率由 engine 決定。
- 錯誤要回傳給呼叫端，不得讓輸出迴圈崩潰。
- `close()` 前送 blackout。
