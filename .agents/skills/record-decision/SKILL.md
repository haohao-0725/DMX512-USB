---
name: record-decision
description: Record an architecture decision (ADR) in docs/adr/ for the DMX512-USB project. Use when choosing a language, framework, library, file format, protocol or module boundary, when adding a top-level folder, or when the user makes a technical choice that would be hard to reverse.
---

# Record decision

1. Read `docs/adr/README.md`. If an existing ADR covers the topic and is `accepted`, do not edit it. Write a new ADR that supersedes it instead.
2. Copy `docs/adr/_template.md` to `docs/adr/NNNN-<kebab-slug>.md` with the next free number.
3. Write in Traditional Chinese. In this order:
   - Context: facts and constraints only.
   - Decision drivers: what matters, ranked.
   - Options: at least two real options, each with honest pros and cons.
   - Decision: if the user has not decided, write `待使用者決定` and keep `status: proposed`. You may add a recommendation, clearly labelled.
   - Consequences: what gets better, what it costs, which files must be updated.
4. Add a row to the index in `docs/adr/README.md`. If superseding, change the old ADR's status line to `superseded by ADR-NNNN` (the only allowed edit to an accepted ADR).
5. When the user accepts it, set `status: accepted` and apply the listed follow-up updates (architecture, conventions, AGENTS.md repo map, .gitignore).
6. Commit: `docs(adr): add ADR-NNNN <short title>` or `docs(adr): accept ADR-NNNN`.
