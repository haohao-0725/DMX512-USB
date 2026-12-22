---
name: finish-task
description: Wrap up a finished task in the DMX512-USB project - verify tests, update specs, roadmap, changelog and docs, then commit with Conventional Commits and prepare the merge to main. Use when an implementation, fix or documentation task is done, or when the user asks to commit or merge.
---

# Finish task

Run through every step. Report anything you skipped and why.

## 1. Verify

- Run the tests and linters of every module you touched (see the tools table in `docs/conventions/coding.md`). All must pass.
- Hardware tests are opt-in. If you ran them, say so; if you could not, say so.
- Check module boundaries from `AGENTS.md`: `core/` has no IO, nothing imports `experiments/`.

## 2. Update docs (same branch)

- Spec: tick the acceptance criteria that now pass; update `status` (`in-progress` / `done`) and `updated`; update the index in `docs/specs/README.md`.
- `docs/roadmap.md`: tick finished items and append the commit hash or research link.
- `CHANGELOG.md`: add user-visible changes under `[Unreleased]` (Added / Changed / Fixed / Removed).
- Hardware facts learned: write them into `hardware/` with the right confidence tag.
- New top-level folder or boundary change: ADR + `AGENTS.md` repo map.
- Module README if its usage changed.

## 3. Commit

```powershell
git status
git diff --staged
```

- Stage only files that belong to this task. Split unrelated changes into separate commits.
- Message: `<type>(<scope>): <summary>` in English, imperative, <= 72 chars, no trailing period. Body explains why. Footer: `Refs: SPEC-NNNN`.
- Never use `--no-verify`. If a hook fails, fix the cause.

## 4. Merge

- Summarize to the user (in Traditional Chinese): what changed, test results, docs updated, open questions.
- Merge only after the user agrees:

```powershell
git switch main
git merge --no-ff <branch>
git branch -d <branch>
```

- If the merge completes a roadmap phase, propose a version tag (see `docs/conventions/git.md`).
