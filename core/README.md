# core/

燈光引擎。純邏輯，不碰任何 IO。

## 職責

| 子模組 | 內容 |
| --- | --- |
| universe | 512 bytes 的 buffer 與 address / index 轉換 |
| fixtures model | 燈具定義、mode、attribute 的資料模型（資料本身在 `fixtures/`） |
| patch | 燈具 → universe / 起始位址 |
| programmer | 現場手動設定 |
| playback | cue list（GO / BACK / fade / delay）、chase |
| timeline | 依時間排列的事件 |
| timecode | 時間來源抽象（內部、音檔、LTC、MTC 由 app 層提供實作） |
| merger | HTP / LTP 合併、grand master、blackout |
| show | show 檔的資料模型與版本遷移 |

## 規則

- 不得依賴 USB、網路、檔案系統、系統時鐘、UI 框架。
- 時間由外部注入；測試用假時鐘。
- 必須可以在沒有硬體的情況下完整測試。

狀態：尚未開始（等 [ADR-0003](../docs/adr/0003-tech-stack.md)）。
