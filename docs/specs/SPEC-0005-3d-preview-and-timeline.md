---
id: SPEC-0005
title: 簡易 3D 舞台預覽、Cue List 與時間碼 Timeline
status: in-progress
phase: 4
created: 2026-12-23
updated: 2026-12-23
related: [ADR-0003, SPEC-0003, SPEC-0004]
---

# SPEC-0005：簡易 3D 舞台預覽、Cue List 與時間碼 Timeline

## 摘要

讓使用者在沒有接上實際燈具的情況下，能透過輕量 3D 舞台即時預覽面光、RGBW 分區彩燈與 Beam 搖頭燈的輸出效果，並透過 Cue List、音訊波形 Timeline 與時間碼（24 / 25 / 29.97df / 30 fps）預編燈表，同時保留現場手動推桿的 HTP / LTP 合併接手能力。

本規格同時納入 Phase 3 實測回饋修正：Chase / Fade 單調時鐘同步、LAN IP 手動 / 自動重新偵測、空白 Patch 場次、平板全螢幕與版面縮放、以及平板自動淡入淡出跟隨（Slew Fade）。

## 背景與動機

社團使用場景包含「現場即時手控」與「事先依歌曲排好燈表」。在沒有實燈接在旁邊的練習或編排環境下，需要即時 3D 舞台光錐預覽確認顏色、亮度、Pan/Tilt 與頻閃；並以音訊波形對齊 Cue 時間碼。

## 目標

- 修復 `EngineHost` 單調時鐘不一致導致 Chase 與 Scene Fade 無法前進的問題
- 支援手動重新偵測 LAN IP（並於啟動後未連上 Wi-Fi 時自動定期重抓）
- 新增「空白場次（Blank Patch）」選項，保留預設三款燈庫但清空 Patch / Groups / Scenes / Chases
- 平板 `/remote` 支援：全螢幕切換、版面縮放（90% / 100% / 115% / 130%）、常駐明顯全黑按鈕、以及自動淡入淡出跟隨（固定上升/下降速度追隨滑桿目標）
- `core/` 新增純邏輯 `timeline` 模組：`TimecodeFps`（24 / 25 / 29.97df / 30）、`Cue`、`CueList`、`TimeSource`（`internal` / `audio` / `ltc` / `mtc` 抽象）、與 `FakeClock` 可測之播放引擎
- 桌面端新增輕量 Three.js 3D 舞台預覽（舞台地板、Truss、面光 / RGBW 分區燈珠 / Beam 光錐即時反映實際 DMX 輸出）
- 桌面端新增 Cue List（GO / BACK / Jump / 停止 / Fade / Delay）與音檔波形對位 Timeline 編輯器，GO 作為唯一琥珀色主強調按鈕

## 非目標

- 不做寫實物理光線追蹤、煙霧體積散射渲染或 CAD 級桁架匯入
- 此次不實作外部實體 LTC 音訊解碼或 MIDI MTC 硬體輸入驅動（僅在 `core/` 定義 `TimeSource` 介面供後續 app 層擴充）
- 不變更 CYL-6602 USB 協定或韌體

## 使用情境

1. **排練與預編**：使用者載入一首 MP3，在波形上點選副歌拍點新增 Cue，按下播放後同時在 3D 舞台預覽確認彩燈換色與 Beam 轉向，再另存 Show JSON。
2. **演出即時接手**：Timeline 播放到一半時，使用者從筆電或平板拉高「全部面光」推桿或開啟「全黑」，立即透過 HTP / LTP 合併接手輸出。
3. **無 Wi-Fi 先開軟體**：使用者先開啟 `dmx-desktop.exe`，連上路由器或熱點後按下「重新偵測區網 IP」，即可取得新 IP 的 `/remote` 網址。

## 需求

### 功能需求

| ID | 需求 | 優先度 |
| --- | --- | --- |
| FR-1 | `EngineHost` 所有命令（`RecallScene`、`StartChase`、`SetAutoFade`、`TimelinePlay`）與輸出迴圈必須共用同一組單調時鐘 | must |
| FR-2 | 系統必須支援 `RefreshLanUrls` 指令，並在 `ShowRemoteView` 提供「重新偵測區網 IP」按鈕 | must |
| FR-3 | 系統必須提供「空白場次」重設（保留內建燈庫定義，Patch / Groups / Scenes / Chases / Cues 皆為空） | must |
| FR-4 | 平板 `/remote` 必須提供全螢幕切換、版面縮放選項，與明顯常駐的「全黑」按鈕 | must |
| FR-5 | 系統必須支援手動亮度自動淡入淡出（Slew Fade）：啟用後，滑桿目標改變時實際 DMX 輸出以固定速率（`0→255` 全程時間可設）平滑追上目標 | must |
| FR-6 | `core/` 必須實作 `TimecodeFps`（24 / 25 / 29.97df / 30）、`Cue` 編輯（新增/刪除/排序/Jump/GO/BACK）與 `ShowFile.cues` 向下相容序列化（舊版 Show 缺欄位時預設空陣列） | must |
| FR-7 | 3D 舞台預覽必須即時反映每顆已 Patch 燈具的 Dimmer、RGBW（含分區固定色燈珠）、Pan/Tilt、色盤與 Strobe，並提供視角預設（觀眾席 / 俯視 / 側視） | must |
| FR-8 | Timeline 必須支援載入本機音檔繪製波形、以音檔 `currentTime` 同步驅動播放與點擊拖曳跳轉（Scrub） | should |
| FR-9 | GO 按鈕依 [ui-direction.md](../design/ui-direction.md) 作為頁面唯一琥珀色主強調按鈕，無須二次確認 | must |

### 非功能需求

| ID | 需求 | 量測方式 |
| --- | --- | --- |
| NFR-1 | 3D 預覽與波形繪製不得阻塞 DMX 40 fps 獨立輸出執行緒 | 架構隔離與實測 fps |
| NFR-2 | `core/` 時間碼與 Cue List 邏輯免硬體 100% 以 `FakeClock` 可測 | `cargo test -p dmx-core` |

## 介面與資料

- `ShowFile` 新增選填欄位（向下相容）：
  - `cues: Vec<Cue>`（預設 `[]`）
  - `timelineDurationMs: u64`（預設 `60000`）
  - `timecodeFps: TimecodeFps`（預設 `fps30`）
- `EngineCommand` 新增：`RefreshLanUrls`、`ResetBlankShow`、`SetAutoFade { enabled, full_travel_ms }`、`CueGo`、`CueBack`、`JumpCue { cue_id }`、`UpsertCue { cue }`、`DeleteCue { cue_id }`、`TimelinePlay`、`TimelinePause`、`TimelineStop`、`TimelineSeek { position_ms }`、`SetTimecodeFps { fps }`、`SetTimelineDuration { duration_ms }`
- 桌面導覽列新增「時間碼與 3D」分頁，並在「現場控制」提供可折疊的「3D 舞台預覽」檢視。

## 驗收條件

- [x] **AC-1**：Given 啟動「RGBW 四色輪替」Chase，When 經過 800 ms 以上（免實燈），Then 引擎輸出與介面燈具預覽色塊確實依紅 → 綠 → 藍 → 白輪替（`chase_steps_automatically_with_shared_monotonic_clock` 與 `dmx-core` 測試通過）
- [x] **AC-2**：Given 啟用自動淡入淡出（例如全程 `2000 ms`），When 將群組亮度目標從 `0` 拉到 `255`，Then 實際 DMX 輸出在約 `1000 ms` 時位於 `128` 附近並持續平滑追至 `255`（`auto_fade_slews_at_constant_rate_ac2` 通過）
- [x] **AC-3**：Given 載入「空白場次」，When 檢查 Patch / Groups / Scenes / Chases / Cues，Then 皆為空陣列且仍保有 3 款內建燈庫；舊版無 `cues` 欄位之 Show JSON 仍可正常讀入（`blank_show_has_empty_patch_and_keeps_library` 與 `legacy_show_json_without_cues_deserializes` 通過）
- [x] **AC-4**：Given `core` 時間碼測試套件，When 以 `FakeClock` 驗證 `24 / 25 / 29.97df / 30 fps` 格式與 Timeline 自動觸發 Cue，Then 全部通過且免硬體（`dmx-core` 24/24 通過）
- [x] **AC-5**：Given 桌面端開啟「時間碼與 3D」分頁，When 播放 Cue / 調整推桿或拖曳 Beam Pan/Tilt，Then 3D 舞台對應光錐即時變化且 `cargo test --workspace`、`clippy -D warnings`、`npm run build` 與 `dmx-desktop.exe` 打包全數通過（32/32 測試、12.28 MiB exe；待使用者實機視覺檢視）

## 測試計畫

- 自動測試：`dmx-core` 單元測試（Chase 時鐘、Slew Fade、Blank Show、向下相容 Show JSON、Timecode 24/25/29.97df/30、Cue GO/BACK 與 Timeline 觸發）；`dmx-desktop` 整合測試
- 手動測試：啟動 `dmx-desktop.exe` 驗證 Chase 即時變色、LAN IP 重新偵測、空白場次、3D 舞台視角、載入音檔波形對位，以及平板全螢幕 / 縮放 / 自動淡入淡出跟隨

## 風險與未決問題

| 問題 | 影響 | 處理方式 |
| --- | --- | --- |
| iOS Safari 不支援非 video 元素的 Fullscreen API | 部分舊款 iPad 按全螢幕按鈕無法進入原生全螢幕 | 偵測 API 支援度，不支援時顯示加入主畫面提示 |
| 較舊筆電整合顯示卡渲染大量透明光錐可能吃 GPU | 3D 預覽掉幀 | 控制幾何段數與關閉陰影/後處理，並提供折疊開關 |
| 音檔解碼需瀏覽器支援格式 | 特殊編碼音檔可能無法繪波形 | 支援 MP3 / WAV / OGG / M4A，解碼失敗時仍保留時間軸與 Cue 播放 |

## 參考

- [docs/roadmap.md](../roadmap.md)
- [docs/design/ui-direction.md](../design/ui-direction.md)
- [SPEC-0003](SPEC-0003-fixtures-patch-and-show.md)
- [SPEC-0004](SPEC-0004-desktop-and-lan-remote.md)
