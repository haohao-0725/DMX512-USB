# firmware/

**保留資料夾**。未來若決定替 CYL-6602 撰寫自製 ATmega8A 韌體，放在這裡。

可能的動機：

- 原廠韌體有限制（幀率、無法分開兩個輸出）
- 想支援兩個獨立 universe（需確認硬體是否允許：ATmega8A 只有一組 USART，第二路需軟體產生）
- 想加入裝置狀態回報

開始前必須：

1. 寫 ADR 說明為什麼需要自製韌體
2. 完成 [hardware/cyl-6602/circuit.md](../hardware/cyl-6602/circuit.md#isp-燒錄點) 的 ISP 腳位確認
3. 嘗試讀出並備份原廠韌體（記錄是否被 lock bits 擋住）

規則見 [AGENTS.md](AGENTS.md)。
