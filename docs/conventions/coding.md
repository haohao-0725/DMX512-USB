# 程式碼規範

技術棧尚未決定（[ADR-0003](../adr/0003-tech-stack.md)），本文件只寫與語言無關的規則。技術棧決定後，在本文件末尾補上各語言的 formatter、linter、測試指令。

## 模組邊界

```
apps/*  ──►  core  ◄──  drivers/*
              ▲
          fixtures (data)
```

- `core/`：純邏輯。不得直接存取 USB、網路、檔案、時鐘、UI。需要時間就由外部注入 clock；需要讀檔就由 app 層讀好再傳入。
- `drivers/`：實作 [架構文件](../architecture.md#輸出介面草案) 中的輸出介面。driver 之間互不相依。
- `apps/`：組裝 core 與 drivers，處理 UI、設定與持久化。
- `experiments/`：任何人都不准 import。
- `tools/`：可以 import `drivers/` 與 `core/`，反之不行。

## 命名與單位

| 概念 | 規則 |
| --- | --- |
| DMX 位址（使用者可見） | `address`，範圍 1–512 |
| 陣列索引 | `index`，範圍 0–511；轉換集中在一個函式，不散落各處 |
| DMX 值 | `u8` / `byte`，0–255；百分比只在 UI 層換算 |
| universe | `universe`，從 1 開始（與多數燈光軟體一致），內部若用 0 起算要命名為 `universeIndex` |
| 時間 | 內部一律用整數毫秒或微秒，變數名帶單位：`fadeMs`、`offsetUs` |
| 時間碼 | 明確標出影格率：`fps` = 24 / 25 / 29.97df / 30 |

## 即時性與可靠性

- **輸出迴圈獨立**：DMX 輸出在獨立的執行緒 / task 以固定頻率執行（預設約 40 fps，可設定），不得被 UI 或檔案 IO 阻塞。
- **單一事實來源**：所有 UI（桌面、平板、Android）都只是 engine 狀態的檢視與指令來源，不得各自持有一份輸出狀態。
- **熱插拔**：裝置拔除時 engine 繼續運算、driver 進入重連；重新接上後立即送出目前狀態。
- **安全預設**：啟動時輸出全 0；正常結束時送 blackout 再關閉。
- **緊急操作**：blackout 與 grand master 的處理路徑必須最短，不經過任何可能阻塞的步驟。

## 錯誤處理與 log

- 硬體錯誤要帶上下文（裝置、操作、USB 錯誤碼），不得吞掉。
- log 分級：`error`（輸出中斷）、`warn`（可恢復）、`info`（狀態轉換）、`debug`（每幀細節，預設關閉）。
- 每幀的 log 只能在 `debug` 或 `trace`，不得在預設等級刷版。

## 測試

- `core/` 必須可以在沒有硬體的情況下 100% 測試。
- `drivers/` 要有一個 **simulator / null driver**，讓 app 與整合測試不需要硬體。
- 需要實體硬體的測試要明確標記（例如 `hardware` tag），預設不執行。
- 修 bug 先寫能重現的測試。
- 時間相關邏輯（fade、timeline、timecode）以注入的假時鐘測試，不用 sleep。

## 相依套件

- 新增相依套件前先問：標準函式庫能不能做？
- 新增時在 commit body 寫明理由與替代方案。
- 優先選擇維護中、授權相容（MIT / Apache-2.0 / BSD / MPL）的套件。

## 註解與程式風格

- 註解寫「為什麼」，不寫「做了什麼」。
- 跟硬體或協定細節有關的程式碼，註解附上對應文件連結，例如 `// see hardware/cyl-6602/usb-protocol.md#set-channel-range`。
- 不留下被註解掉的程式碼、不留 `TODO` 而不附說明；TODO 格式：`TODO(<scope>): <what> — <why>`。

## 各語言工具

| 語言 | formatter | linter | 測試 / 建置指令 |
| --- | --- | --- | --- |
| Rust | `cargo fmt` | `cargo clippy --workspace --all-targets` | `cargo test --workspace` |
| TypeScript / Web | `npm run format`（選用） | `npm run lint` / `tsc --noEmit` | `npm run build` |
| Tauri 2 Desktop | — | — | `npm run tauri build`（在 `apps/desktop/`） |
