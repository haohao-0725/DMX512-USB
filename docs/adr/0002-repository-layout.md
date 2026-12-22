---
id: ADR-0002
title: Repo 目錄結構
status: accepted
date: 2026-12-22
related: [ADR-0003]
---

# ADR-0002：Repo 目錄結構

## 背景

專案涵蓋硬體逆向、driver、燈光引擎、桌面 GUI、平板網頁、Android App，未來可能還有自製韌體。技術棧尚未決定，但需要先有一個不會因為選了某個語言就要整個重排的結構，而且 agent 要能快速找到東西。

## 決策驅動因素

- 依「職責」分資料夾，而不是依「語言」
- 頂層名稱一看就懂，agent 不用猜
- 硬體知識是一級公民，不埋在 docs 深處
- 試驗碼與正式碼明確分離

## 決策

採用單一 repo（monorepo），頂層依職責分：

| 資料夾 | 職責 |
| --- | --- |
| `docs/` | 跨模組的文件 |
| `hardware/` | 特定硬體的知識庫，每台裝置一個子資料夾 |
| `firmware/` | 自製韌體（保留） |
| `core/` | 純邏輯燈光引擎 |
| `drivers/` | 輸出後端，每種一個子資料夾 |
| `apps/` | 使用者介面，每種一個子資料夾 |
| `fixtures/` | 燈庫資料 |
| `tools/` | 開發與診斷工具 |
| `experiments/` | 可丟棄的 spike |
| `scripts/` | repo 維護腳本 |
| `.agents/` | agent skills |
| `.githooks/` | 版本控管中的 git hooks |

每個資料夾有 `README.md`；需要特別規則的資料夾另有 `AGENTS.md`。

## 後果

- 技術棧決定後，各語言的 workspace / package 設定放在對應資料夾內（或 repo 根目錄的 workspace 檔），不需要搬移結構。
- 若某個語言的工具鏈強烈要求不同結構（例如 Gradle 多模組），以新 ADR 調整。
