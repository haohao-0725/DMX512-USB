# 研究紀錄

實驗、量測、抓包、技術調查的紀錄。像實驗室筆記本：記下做了什麼、看到什麼、結論是什麼，失敗的實驗也要記。

## 規則

- 用 `log-research` skill 從 [_template.md](_template.md) 建立。
- 檔名：`YYYY-MM-DD-<slug>.md`。
- 大型原始資料（抓包、波形）放到 `hardware/<device>/captures/`，這裡只放連結與摘要。
- 得到確定的事實後，回寫到 `hardware/` 或相關文件，並把可信度改成 `[已驗證]`。

## 索引

| 日期 | 主題 | 結論 |
| --- | --- | --- |
| [2026-12-23](2026-12-23-nanodla-dmx-verification.md) | nanoDLA 擷取與 DMX512 閉環驗證 | ANSI E1.11 時序全過（`BREAK=107 µs`、`MAB=23.5 µs`、`44.04 fps`、512 slots）、`OUT1`/`OUT2` 鏡像、支援 `wIndex>0` 與 `SetSingleChannel`、自主刷新；待確認 `D0`/`D1` 夾孔極性 |
| [2026-12-22](2026-12-22-cyl6602-phase0-analysis.md) | CYL-6602 照片複查、電表量測、USB descriptor 與原廠 DLL 靜態分析 | 確認 `VID_2008:PID_1066`、無隔離、DE/RE 常駐 TX、XLR 為標準接腳（`2↔3=140 Ω`）、綠燈 5V / 紅燈 PC0、SS14 箝位、TXD→74HC04D Pin 5、協定 `0x11` + `rand_byte ^ 0x02` |
