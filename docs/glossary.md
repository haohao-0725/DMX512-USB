# 術語表

| 術語 | 說明 |
| --- | --- |
| DMX512 | 舞台燈光的序列通訊標準（ANSI E1.11），以 RS-485 電氣層傳送，每幀最多 512 個 slot |
| Universe | 一條 DMX 線上的 512 個 channel 的集合 |
| Channel / Slot | universe 中的一個 byte，值 0–255 |
| Address | channel 的使用者可見編號，1–512 |
| Start code | 每幀第一個 byte；一般燈光資料為 `0x00` |
| Break / MAB | 每幀開頭的長低電位（Break）與其後的高電位（Mark After Break），用來標示新幀開始 |
| Fixture | 一台燈具，佔用連續的數個 channel |
| Fixture definition / 燈庫 | 描述燈具每個 channel 意義的資料（亮度、顏色、pan / tilt、gobo…） |
| Mode / Personality | 同一燈具的不同 channel 配置（例如 7ch / 16ch） |
| Patch | 把燈具指派到某個 universe 的某個起始位址 |
| Attribute | 燈具可控制的屬性，例如 Dimmer、Red、Pan |
| Programmer | 現場暫存手動設定的區域，優先於播放內容 |
| Cue | 一個「場景狀態」加上進入它的時間參數（fade、delay） |
| Cue list | 依序排列的 cue，用 GO / BACK 推進 |
| Chase | 自動循環的一串步驟 |
| Palette / Preset | 可重複使用的屬性值組合（例如「暖白」、「舞台中央」） |
| Group | 燈具的集合，方便一次選取 |
| Timeline | 以時間軸排列的 cue / 事件，跟著時間碼播放 |
| Timecode | 時間同步訊號：SMPTE `HH:MM:SS:FF` |
| LTC | Linear Timecode，以音訊訊號傳送的時間碼 |
| MTC | MIDI Timecode，以 MIDI 訊息傳送的時間碼 |
| Fade | 數值在一段時間內平滑過渡 |
| HTP | Highest Takes Precedence，多個來源取最大值，通常用於亮度 |
| LTP | Latest Takes Precedence，最後變動的來源勝出，通常用於顏色、位置 |
| Grand master | 總亮度推桿，縮放所有亮度輸出 |
| Blackout | 把所有亮度瞬間歸零 |
| Art-Net / sACN | 透過乙太網路傳送 DMX 的協定 |
| RDM | Remote Device Management，DMX 線上的雙向管理協定 |
| V-USB | 以 AVR 韌體模擬 low-speed USB 的軟體堆疊，CYL-6602 使用此架構 [推測] |
| uDMX | 開源的 ATmega8 + V-USB USB-DMX 介面設計，CYL-6602 可能與其相容 [推測] |
| Control transfer | USB 的控制傳輸，vendor request 走這個通道 |
| VID / PID | USB Vendor ID / Product ID，用來辨識裝置 |
| ISP | In-System Programming，AVR 的燒錄介面（MOSI / MISO / SCK / RESET） |
