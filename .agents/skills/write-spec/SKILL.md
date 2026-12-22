---
name: write-spec
description: Create a new feature spec in docs/specs/ for the DMX512-USB project. Use before starting any new feature, module or phase that has no spec yet, or when the user asks to plan or specify a feature.
---

# Write spec

1. Read `docs/specs/README.md` to find the next free number and check that no existing spec already covers the feature.
2. Read the related roadmap item in `docs/roadmap.md`, plus any related ADRs and hardware docs.
3. Copy `docs/specs/_template.md` to `docs/specs/SPEC-NNNN-<kebab-slug>.md`. Write in Traditional Chinese, keep technical terms in English.
4. Fill every section. Rules:
   - Goals and non-goals are both required. Non-goals stop scope creep.
   - Requirements get IDs (`FR-n`, `NFR-n`) and a priority (`must` / `should` / `could`).
   - Every acceptance criterion must be checkable, written as Given / When / Then.
   - Describe externally visible contracts only (commands, APIs, file formats, screens). No implementation details.
   - Unknowns go into the risks table, not into guessed requirements.
5. Set `status: draft`, fill `created` / `updated` with today's date.
6. Add a row to the index table in `docs/specs/README.md`.
7. Show the spec to the user and ask for confirmation. Only after they agree, set `status: ready`.
8. Commit on a `docs/<topic>` branch: `docs(specs): add SPEC-NNNN <short title>`.
