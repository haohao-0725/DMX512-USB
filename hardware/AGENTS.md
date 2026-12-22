# hardware/ 的 agent 規則

在這個資料夾工作、或執行任何會碰到實體裝置的程式之前，先讀完這份。

## 絕對禁止（除非使用者在當下的對話中明確同意）

- 透過 ISP 燒錄韌體、讀寫 fuse 或 lock bits
- 送出任何可能讓裝置進入 bootloader 或改變其持久狀態的 USB request（例如 uDMX 的 `0xF8 StartBootloader`）
- 更換 Windows 對裝置綁定的 driver（例如用 Zadig 改成 WinUSB）。這會讓原廠軟體失效，必須先記錄原本的 driver 與還原方式

## 必須做到

- 每次實驗都用 `log-research` skill 留紀錄。
- 所有敘述標上 `[已驗證]` / `[推測]` / `[待確認]`；驗證後附證據連結。
- 原始資料（抓包、波形、descriptor dump）放 `captures/`，檔名：`YYYY-MM-DD-<what>.<ext>`。
- 接燈測試時，程式結束前送 blackout（全 0）。
- 照片新增時用 `NN-<內容>.jpg` 命名，並更新 `photos/README.md` 的說明表。

## 不要做

- 不要從網路上「類似產品」的規格直接抄到這台裝置的文件裡當成事實。可以引用，但要標 `[推測]` 並寫出來源。
