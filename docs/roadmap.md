# 路線圖

本檔同時是任務清單。完成一項就打勾，並在後面附上 commit 或研究紀錄連結。
每個 Phase 完成時更新 `CHANGELOG.md` 並打 tag（見 [git 規範](conventions/git.md#版本與-tag)）。

```mermaid
flowchart LR
  P0["Phase 0<br/>硬體辨識"] --> P1["Phase 1<br/>Driver + CLI"]
  P1 --> P2["Phase 2<br/>Core engine"]
  P2 --> P3["Phase 3<br/>Desktop live"]
  P3 --> P4["Phase 4<br/>Timeline / timecode"]
  P3 --> P5["Phase 5<br/>平板 Wi-Fi 遙控"]
  P2 --> P6["Phase 6<br/>Android USB 直連"]
```

## Phase 0：硬體辨識 ← 目前

目標：確定怎麼跟這台硬體說話。詳見 [SPEC-0001](specs/SPEC-0001-device-identification.md)。

- [x] 讀取 USB descriptor（VID / PID / manufacturer / product / class / endpoints）並記錄（[usb-descriptors.md](../hardware/cyl-6602/usb-descriptors.md)，`iManufacturer` 待 WinUSB 複驗）
- [x] 確認 Windows 目前對它綁定的 driver（無 driver / Problem Code 28；原廠為 libusb-win32 1.2.2.0）
- [x] 若有原廠驅動 / 軟體，歸檔記錄版本（本機 `origin_data_ref/` 已 gitignore，索引見 [vendor/README.md](../hardware/cyl-6602/vendor/README.md)）
- [x] 綁定 WinUSB 並實機驗證客製 uDMX 衍生協定 USB 層（`0x11` 握手通過、512 B 實測 `52.5 fps`，見 [usb-protocol.md](../hardware/cyl-6602/usb-protocol.md)）
- [x] 用邏輯分析儀或接燈確認 DMX 實際輸出值、錯誤 `bRequest` / 非 0 `wIndex` 與 OUT1 / OUT2 鏡像關係（[nanoDLA 驗證](research/2026-12-23-nanodla-dmx-verification.md)：兩條排線已對調修正並複驗為標準 DMX512，`OUT2` `99.994%`、`OUT1` `99.995%` 互補、`0` glitches）
- [x] 確認 USB 端與 DMX 端是否真的電氣隔離（**無隔離**：背面無隔離電源，VCC/GND 導通）
- [x] 確認 XLR 1 / 2 / 3 接腳對應（**標準 DMX512**：`1=GND, 2=Data−, 3=Data+`，`2↔3 = 140 Ω`）
- [x] （選做）用邏輯分析儀量測 break / MAB / 幀率（`BREAK≈107 µs`、`MAB≈23.5 µs`、`44.04 fps`）
- [ ] 決定技術棧：讓 [ADR-0003](adr/0003-tech-stack.md) 進入 Accepted

## Phase 1：Driver + CLI

目標：用命令列推動一顆燈。

- [ ] 定義輸出介面（[architecture.md](architecture.md#輸出介面草案) 草案定稿）
- [ ] simulator driver（無硬體也能開發）
- [ ] CYL-6602 driver：開啟、送整個 universe、關閉、熱插拔重連
- [ ] CLI：`set <address> <value>`、`blackout`、`chase` 測試
- [ ] 量測實際可達幀率並記錄

## Phase 2：Core engine

- [ ] Universe buffer 與固定頻率輸出迴圈
- [ ] 燈庫資料模型與 `fixtures/` 檔案格式（考慮相容 Open Fixture Library / QLC+）
- [ ] Patch：燈具 → universe / 起始位址
- [ ] Programmer：選燈、設定屬性
- [ ] 合併規則：HTP（亮度）、LTP（其他屬性）
- [ ] Show 檔案格式（人類可讀、含版本號）

## Phase 3：Desktop live 控制

- [ ] 依 [ui-direction.md](design/ui-direction.md) 建立介面骨架
- [ ] 推桿 / 群組 / palette
- [ ] Blackout、grand master
- [ ] 燈具輸出預覽

## Phase 4：Timeline 與 timecode

- [ ] Cue list：GO / BACK / fade time / delay
- [ ] Timeline 編輯器（音訊波形對位）
- [ ] 時間來源：內部時鐘、音檔播放、LTC、MTC
- [ ] 預編播放與現場手動的合併

## Phase 5：平板 Wi-Fi 遙控

- [ ] 決策：[ADR-0004](adr/0004-remote-control-strategy.md) 定案
- [ ] Engine 對區網提供控制 API（例如 WebSocket）
- [ ] remote-web UI（觸控優化）
- [ ] 連線中斷時的行為（engine 持續輸出、平板重連）

## Phase 6：Android USB 直連

- [ ] 驗證 Android USB Host API 能對 CYL-6602 發送 control transfer
- [ ] Android App（與 core 共用邏輯的方式依 ADR-0003）

## Backlog（未排程）

- Art-Net / sACN 輸出（可驅動其他網路燈光設備）
- MIDI / OSC 控制器輸入
- 自製 ATmega8A 韌體（見 [firmware/](../firmware/README.md)）
- 燈庫匯入：Open Fixture Library、QLC+ `.qxf`
