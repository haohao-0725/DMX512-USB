---
name: log-research
description: Keep a lab-notebook entry in docs/research/ for hardware probing, USB captures, DMX timing measurements or technical investigations in the DMX512-USB project. Use whenever you run an experiment against the CYL-6602, sniff USB traffic, measure signals, or evaluate a library or approach.
---

# Log research

1. Before the experiment, read `hardware/AGENTS.md` and the relevant files in `hardware/cyl-6602/`. Never do irreversible device operations without explicit user consent in the current conversation.
2. Copy `docs/research/_template.md` to `docs/research/YYYY-MM-DD-<kebab-slug>.md` (today's date). Write in Traditional Chinese.
3. Fill the environment table before running anything: OS, currently bound USB driver, tool versions, wiring and load.
4. Record steps as you go so the experiment can be repeated. Put scripts in `tools/` (reusable) or `experiments/` (throwaway) and link them.
5. Paste raw output in the Observations section. Large raw files (pcapng, logic captures) go to `hardware/cyl-6602/captures/` with a descriptive name; link them.
6. Conclusions must be tagged `[已驗證]` or `[推測]`. Failed experiments are still valuable; record why they failed.
7. Write verified facts back to `hardware/cyl-6602/*.md` and change their tags to `[已驗證]` with a link to this entry. Tick the matching item in `docs/roadmap.md` if one is done.
8. Add a row to the index in `docs/research/README.md` and set `status` (`concluded` / `abandoned` / `open`).
9. Commit: `docs(hardware): <what was learned>` (plus `exp(tools): ...` for scripts in a separate commit).
