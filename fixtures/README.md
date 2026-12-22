# fixtures/

燈庫：燈具定義檔（資料，不是程式碼）。

## 規劃

- 一個燈具一個檔案：`<manufacturer>/<model>.<ext>`，檔名小寫 kebab-case
- 文字格式（JSON 或 YAML），帶 `schemaVersion`
- schema 定義在 `fixtures/schema/`（格式決定時以 ADR 記錄）
- 考慮相容或可匯入 [Open Fixture Library](https://open-fixture-library.org/) 與 QLC+ `.qxf`

## 一個燈具定義至少要有

- 製造商、型號
- 一或多個 mode，每個 mode 的 channel 列表
- 每個 channel 的 attribute（Dimmer、Red、Pan…）、預設值、是否 16-bit（coarse / fine）
- 可選：數值區段的意義（例如 gobo 0–9 = open、10–19 = gobo 1）

狀態：格式未定（Phase 2）。
