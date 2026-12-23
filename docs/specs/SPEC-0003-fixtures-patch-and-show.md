---
id: SPEC-0003
title: 燈庫、Patch、群組、場景與 Show 存檔
status: done
phase: 2
created: 2026-12-23
updated: 2026-12-23
related: [ADR-0003, SPEC-0002]
---

# SPEC-0003：燈庫、Patch、群組、場景與 Show 存檔

## 摘要

定義人類可讀的 JSON 燈庫格式（含 `schemaVersion`）與社團預設三款燈具，並提供 Patch 重疊檢查、群組、場景/預設、簡易彩燈換色輪替（Chase）以及 Show 檔的另存新檔與讀檔。

## 目標

- `fixtures/schema/fixture.schema.json`
- 三款預設燈具定義檔：
  - 面光燈 2ch（亮度、閃爍）
  - 彩光燈 RGBW 8ch（亮度、紅、綠、藍、白、閃爍、自動變化速度、變色；標註分區固定色燈珠）
  - 230W 7R Beam 搖頭燈 16ch（常見標準 16ch 配置）
- 支援自訂新增 / 編輯 / 刪除燈庫並匯出 / 讀入 JSON
- Patch 管理（燈具指派至 universe 與起始位址 1–512，防止位址範圍重疊或超出 512）
- Show 檔包含：Patch、Groups、Scenes / Palettes、Chases，支援另存新檔 / 讀檔與預設社團範例 Show（8 面光 + 8 RGBW + 2 Beam）

## 非目標

- 不含 Open Fixture Library / QLC+ `.qxf` 匯入（backlog）
- 不含時間碼 Timeline（Phase 4）

## 需求

### 功能需求

| ID | 需求 | 優先度 |
| --- | --- | --- |
| FR-1 | 每份燈庫 JSON 必須含 `schemaVersion: 1`、`id`、`manufacturer`、`model`、`category`、`emitterType`、`modes` | must |
| FR-2 | 彩光燈燈庫必須明確區分 8 個 channel 並註明為 `discrete-rgbw` 分區固定色燈珠 | must |
| FR-3 | Patch 驗證必須拒絕位址越界（> 512）與不同燈具佔用重疊 channel | must |
| FR-4 | Scene 儲存一組 `(fixture_id, channel_offset) -> value` 或直接 channel 快照，可一鍵召回並選擇 fade 時間（預設 0 ms 即時） | must |
| FR-5 | Chase 支援多步驟 scene 循環與 BPM / 間隔毫秒設定 | should |
| FR-6 | Show JSON 支援完整序列化 / 反序列化（另存新檔與讀檔） | must |

## 驗收條件

- [x] **AC-1**：Given 社團預設 Show（8 面光 2ch + 8 彩燈 8ch + 2 Beam 16ch），When 載入並檢查 Patch，Then 總佔用 `112 ch`、零衝突（`default_club_show_matches_spec_ac1` 通過）
- [x] **AC-2**：Given 新增兩顆燈具且位址重疊，When 呼叫 `patch.add()`，Then 回傳明確的衝突錯誤並列出重疊位址（`patch_add_rejects_overlap_and_overflow_ac2` 通過）
- [x] **AC-3**：Given 將 Show 存檔再讀回，When 比對 Patch / Groups / Scenes / Chases，Then 資料完全一致（`show_json_round_trip_matches_ac3` 通過）
