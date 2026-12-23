# 路線圖

本檔同時是任務清單。完成一項就打勾，並在後面附上 commit 或研究紀錄連結。
每個 Phase 完成時更新 `CHANGELOG.md` 並打 tag（見 [git 規範](conventions/git.md#版本與-tag)）。

依社團實際需求調整順序：**先做即時控台 + 平板 LAN 多點觸控遙控，再做 3D 模擬與時間碼燈表。**

```mermaid
flowchart LR
  P0["Phase 0<br/>硬體辨識 ✅"] --> P1["Phase 1<br/>Core + Driver + CLI"]
  P1 --> P2["Phase 2<br/>燈庫 + Patch + Show"]
  P2 --> P3["Phase 3<br/>桌面即時控台 + 平板 LAN"]
  P3 --> P4["Phase 4<br/>3D 預覽 + Timeline / Timecode"]
  P3 --> P5["Phase 5<br/>Android USB OTG"]
```

## Phase 0：硬體辨識 ✅

目標：確定怎麼跟這台硬體說話。詳見 [SPEC-0001](specs/SPEC-0001-device-identification.md)（`done`）。

- [x] 讀取 USB descriptor（VID / PID / manufacturer / product / class / endpoints）並記錄（[usb-descriptors.md](../hardware/cyl-6602/usb-descriptors.md)）
- [x] 確認 Windows 目前對它綁定的 driver（已改綁 `WinUSB`）
- [x] 若有原廠驅動 / 軟體，歸檔記錄版本（本機 `origin_data_ref/` 已 gitignore，索引見 [vendor/README.md](../hardware/cyl-6602/vendor/README.md)）
- [x] 綁定 WinUSB 並實機驗證客製 uDMX 衍生協定（`0x11` 握手通過、512 B 實測 `52.5 fps`，見 [usb-protocol.md](../hardware/cyl-6602/usb-protocol.md)）
- [x] 用邏輯分析儀確認 DMX 實際輸出值、錯誤 `bRequest` / 非 0 `wIndex` 與 OUT1 / OUT2 鏡像關係，完成極性修復（[nanoDLA 驗證](research/2026-12-23-nanodla-dmx-verification.md)）
- [x] 確認 USB 端與 DMX 端是否真的電氣隔離（**無隔離**：背面無隔離電源，VCC/GND 導通）
- [x] 確認 XLR 1 / 2 / 3 接腳對應（**標準 DMX512**：`1=GND, 2=Data−, 3=Data+`，`2↔3 = 140 Ω`）
- [x] 用邏輯分析儀量測 break / MAB / 幀率（`BREAK=107 µs`、`MAB=23.5 µs`、`44.04 fps`）
- [x] 決定技術棧：[ADR-0003](adr/0003-tech-stack.md) 與 [ADR-0004](adr/0004-remote-control-strategy.md) 進入 `accepted`

## Phase 1：Core + Driver + CLI ✅

目標：建立純邏輯 `core/`、可替換輸出後端與命令列測試工具。詳見 [SPEC-0002](specs/SPEC-0002-core-and-drivers.md)（`done`）。

- [x] 定義 `DmxOutput` / `DmxOutputProvider` trait
- [x] `core`：Universe buffer、1–512 `address` ↔ 0–511 `index`、HTP/LTP 合併、grand master、blackout、假時鐘
- [x] `drivers/simulator`（無硬體開發與測試）
- [x] `drivers/cyl-6602`：開啟、`0x11` 握手、`rand^0x02` 整幀/區段寫入、`rand^0x01` 單通道寫入、斷線自動重連、關閉前 blackout（實測 `53.16 fps`）
- [x] `apps/cli`：`devices`、`set`、`range`、`blackout`、`chase`、`bench`
- [x] 固定頻率輸出迴圈（預設 40 fps，不阻塞 UI）

## Phase 2：燈庫、Patch 與 Show 存檔 ✅

目標：定義社團常用燈具、支援自訂燈庫與 Show 檔另存 / 讀檔。詳見 [SPEC-0003](specs/SPEC-0003-fixtures-patch-and-show.md)（`done`）。

- [x] `fixtures/schema/fixture.schema.json` 與三款預設燈具：面光 2ch、RGBW 彩燈 8ch（分區固定色燈珠）、230W 7R Beam 16ch
- [x] 燈庫 CRUD 與驗證（自訂新增 / 編輯 / 匯出 JSON）
- [x] Patch：燈具 → universe 起始位址、重疊衝突檢查
- [x] Show 模型：patch、群組（groups）、場景/預設（scenes / palettes）、彩燈換色輪替（chases）
- [x] Show JSON 另存新檔 / 讀檔與 `schemaVersion`

## Phase 3：桌面即時控台 + 平板 LAN 多點觸控遙控 ✅

目標：打造符合 [ui-direction.md](design/ui-direction.md)（unslop）的桌面主程式與區網觸控網頁，可打包為 Windows exe 並支援未來 macOS。詳見 [SPEC-0004](specs/SPEC-0004-desktop-and-lan-remote.md)（`done`）。

- [x] Tauri 2 + React/TypeScript/Tailwind 桌面殼與內建 `axum` LAN HTTP/WebSocket server
- [x] Blackout 與 Grand Master 永遠可見、一步觸及
- [x] 多點觸控滑桿元件（`pointerId` + `touch-action: none`），支援多指同時拖曳
- [x] 群組 / 燈具控制、彩燈換色場景（Scene / Chase 輪替按鈕）、Channel 檢視與覆蓋
- [x] 燈庫管理介面（新增 / 編輯自訂燈庫）、Patch 設定介面、Show 另存新檔 / 讀檔
- [x] 平板 LAN 遙控介面（顯示區網網址與連線狀態；斷線後引擎持續輸出，重連自動同步）
- [x] 實測回饋修正：Chase 單調時鐘同步、LAN IP 手動 / 自動重新偵測、空白場次（Blank Patch）、平板全螢幕與版面縮放、自動淡入淡出跟隨（Slew Fade）
- [x] unslop 靜態審查與 Windows 打包驗證（`target/release/dmx-desktop.exe`）

## Phase 4：簡易 3D 舞台預覽 + Timeline / Timecode ← 實作完成，待實機體驗

詳見 [SPEC-0005](specs/SPEC-0005-3d-preview-and-timeline.md)。

- [x] Three.js 輕量 3D 舞台預覽（地板、Truss、面光 / RGBW 分區燈珠 / Beam 光錐即時反映 Dimmer / RGBW / Pan / Tilt / Strobe，附視角預設）
- [x] Cue list：GO（琥珀色主強調按鈕）/ BACK / Jump / fade time / delay
- [x] Timeline 編輯器（本機音訊波形繪製、點擊跳轉與 Cue 對位）
- [x] 時間來源抽象：內部時鐘、音檔播放同步（`ltc` / `mtc` 介面已於 `core/` 預留）
- [x] 預編播放與現場手動的 HTP / LTP 合併
- [ ] 使用者實機視覺檢視、音檔對位與 LTC / MTC 硬體輸入（選做）

## Phase 5：Android USB OTG 直連（選做）

- [ ] 驗證 Android USB Host API 對 CYL-6602 發送 `0x11` 握手與 `rand^0x02`
- [ ] 評估以 Tauri 2 Mobile 或 JNI 共用 Rust `core/`

## Backlog（未排程）

- Art-Net / sACN 輸出（多 universe 擴充）
- MIDI / OSC 控制器輸入
- macOS 實機建置與驗證（免驅 `nusb`）
- 內建 `libwdi` 一鍵 WinUSB 綁定工具
- 燈庫匯入：Open Fixture Library、QLC+ `.qxf`
- 自製 ATmega8A 韌體（見 [firmware/](../firmware/README.md)）
