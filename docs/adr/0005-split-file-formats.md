---
id: ADR-0005
title: 拆分 Patch、3D 舞台場景與燈表為獨立存檔格式
status: accepted
date: 2026-12-23
---

# ADR-0005：拆分 Patch、3D 舞台場景與燈表為獨立存檔格式

## 背景

在 Phase 2–4 實作中，所有設定（燈庫、Patch、群組、場景、輪替、Cue 時間碼、未來的 3D 舞台座標）原本打包在單一 `ShowFile` JSON。實際社團演出情境中：
- 同一組燈具與 Patch 常跨多場活動共用，但每次演出包含 10 首以上不同歌曲的燈表（Timeline）。
- 場地架設（例如兩支三腳架搭配橫桿放 4 顆燈，或借用場館 Truss）與燈表內容、Patch 位址各自獨立變動。

## 決定

新增三種獨立、人類可讀、帶 `schemaVersion: 1` 與 `kind` 欄位的 JSON 檔案格式：

| 類型 | 副檔名 | `kind` | 內容 |
| --- | --- | --- | --- |
| Patch 檔 | `*.dmxpatch.json` | `"dmx-patch"` | 燈庫定義（`fixtureLibrary`）、`patch`、自訂 `groups`（含綁定屬性與顏色標籤）、`scenes`、`chases` |
| 3D 舞台檔 | `*.dmxstage.json` | `"dmx-stage"` | 舞台尺寸、支架（`tripod` 三腳架橫桿 / `truss` / `floor`）與每顆已 Patch 燈具的 `X/Y/Z`、`Yaw/Pitch` 擺放 |
| 燈表檔 | `*.dmxtimeline.json` | `"dmx-timeline"` | 歌曲名稱、音檔提示、總長度、時間碼 `fps`、含靜態 Scene / Chase / 參數化 FX 的 `cues` |

同時保留原本整合式 `ShowFile` JSON（`schemaVersion: 1`）作為整包備份與向下相容格式，並提供「專案資料夾掃描清單」讓使用者在單一資料夾內快速切換多首歌的燈表。

## 影響

- `dmx-core` 新增 `stage.rs` 與 `files.rs`（純記憶體 `serde_json` 轉換，零 IO）。
- `apps/desktop` 透過 Tauri 原生檔案/資料夾對話框處理讀寫與目錄列舉，所有檔案驗證仍在 `dmx-core` 執行。
- `EngineState` 永遠是唯一事實來源；分別載入 Patch / Stage / Timeline 只替換對應區塊，不破壞其他區塊。

## 後續修訂（2026-12-25，SPEC-0008）

新增第四種獨立單檔格式 **`*.dmxfixture.json`**（`kind: "dmx-fixture"`、`schemaVersion: 1`），並向下相容不含 `kind` 欄位的舊式 `fixtures/generic/*.json`。同時保留 `*.dmxpatch.json` 內的 `fixtureLibrary` 快照，確保跨電腦單檔可攜性；桌面版額外支援本機個人燈庫目錄（`app_config_dir()/fixtures/`）以便跨場次共用。
