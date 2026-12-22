---
id: ADR-0001
title: 使用 ADR 記錄技術決策
status: accepted
date: 2026-12-22
related: []
---

# ADR-0001：使用 ADR 記錄技術決策

## 背景

本專案主要由 agent 協助開發。agent 每次對話都從零開始，若不知道過去的決定與理由，容易推翻已經想清楚的事，或在同一個問題上反覆討論。

## 決策

在 `docs/adr/` 以編號 Markdown 檔記錄每一個重大技術決策，格式見 [_template.md](_template.md)。Accepted 的 ADR 不修改，改變決定時寫新 ADR 取代。

## 後果

- agent 可以在動手前查到「為什麼這樣做」。
- 多一點文件成本；以 `record-decision` skill 降低成本。
