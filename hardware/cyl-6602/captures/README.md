# captures/

原始量測資料：USB 抓包（`.pcapng`）、邏輯分析儀波形（`.sal` 等）、descriptor dump（`.txt`）。

- 檔名：`YYYY-MM-DD-<what>.<ext>`，例如 `2026-12-23-freestyler-ch1-fade.pcapng`
- 每個檔案都要有一份對應的研究紀錄（`docs/research/`）說明怎麼錄的、看到什麼
- 單檔 ≤ 5 MiB；更大的檔案留在 `.local/`，紀錄中寫明位置

| 檔案 | 說明 | 研究紀錄 |
| --- | --- | --- |
| [2026-12-23-pattern-d0-d1-12mhz.bin](2026-12-23-pattern-d0-d1-12mhz.bin) | nanoDLA 12 MHz 擷取 `D0`/`D1`（100 ms，已知 512-byte 花樣，1.14 MiB） | [2026-12-23](../../../docs/research/2026-12-23-nanodla-dmx-verification.md) |
