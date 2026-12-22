# firmware/ 的 agent 規則

- 先讀 [hardware/AGENTS.md](../hardware/AGENTS.md)，那裡的禁止事項全部適用。
- 任何燒錄（`avrdude -U flash:w`、fuse、lock）都要使用者在當下的對話中明確同意，並先確認原廠韌體備份狀態。
- 燒錄指令要在執行前完整顯示給使用者看。
- ATmega8A fuse 設定錯誤（例如關掉 SPIEN 或選錯時脈源）可能讓晶片無法再用 ISP 存取。寫 fuse 前列出新舊值與每個 bit 的意義。
