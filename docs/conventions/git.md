# Git 規範

本 repo 只在本機開發、單人使用，不需要考慮協作；規則的目的是讓歷史乾淨、可回溯，並讓 agent 不會把 main 弄壞。

## 一次性設定

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-hooks.ps1
```

這會設定：

| 設定 | 值 | 作用 |
| --- | --- | --- |
| `core.hooksPath` | `.githooks` | 使用 repo 內的 hooks |
| `merge.ff` | `false` | 合併一律產生 merge commit，保留分支脈絡 |
| `pull.rebase` | `false` | 保留預設行為（目前沒有 remote） |

## 分支

| 分支 | 用途 |
| --- | --- |
| `main` | 永遠是「可用」狀態。只接受合併，不直接 commit |
| `<type>/<topic>` | 工作分支，例如 `feat/usb-driver`、`docs/hardware-notes`、`exp/udmx-probe` |

- `<type>` 與 commit type 相同；`<topic>` 用小寫 kebab-case。
- 一個分支只做一件事。做完合併回 main 後刪除：`git branch -d <branch>`。
- 合併前要通過該模組的測試，並經過使用者同意。
- 真的只是改錯字之類的瑣碎文件修正，可以 `ALLOW_MAIN=1` 直接 commit 到 main（PowerShell：`$env:ALLOW_MAIN=1; git commit ...; Remove-Item Env:ALLOW_MAIN`）。

## Commit 訊息

採用 [Conventional Commits](https://www.conventionalcommits.org/)，由 `.githooks/commit-msg` 檢查。

```
<type>(<scope>): <summary>

<body：為什麼這樣改、有什麼取捨。可以用中文>

Refs: SPEC-0001, ADR-0003
```

- **summary**：英文、祈使句、小寫開頭、結尾不加句號、≤ 72 字元。
- **body**：選填。說明「為什麼」，而不是重複 diff。新增相依套件時必須在這裡說明理由。
- **footer**：關聯的 spec / ADR / 研究紀錄。破壞性變更加 `BREAKING CHANGE: ...` 或在 type 後加 `!`。

### type

| type | 用途 |
| --- | --- |
| `feat` | 新功能 |
| `fix` | 修 bug |
| `docs` | 只改文件 |
| `refactor` | 不改行為的重構 |
| `perf` | 效能 |
| `test` | 只改測試 |
| `build` | build 系統、相依套件 |
| `chore` | 雜項維護（repo 設定、hooks、腳本） |
| `style` | 格式（不影響語意） |
| `revert` | 還原 |
| `exp` | `experiments/` 或 `tools/` 內的探索性程式 |

### scope（建議值）

`core`、`driver`、`desktop`、`remote`、`android`、`cli`、`fixtures`、`firmware`、`hardware`、`tools`、`docs`、`design`、`agents`、`repo`

### 範例

```
feat(driver): send full universe via vendor control transfer
fix(core): clamp fade progress to [0, 1]
docs(hardware): confirm VID/PID of CYL-6602
exp(tools): add usb descriptor dump script
chore(repo): add pre-commit size guard
```

## Commit 粒度

- 一個 commit 是一個可以獨立理解、可以獨立 revert 的變更。
- 不要把「重構」與「新功能」放在同一個 commit。
- commit 前執行：`git status`、`git diff --staged`，確認沒有夾帶無關檔案。
- 不使用 `git add -A` / `git add .`，除非剛確認過 `git status` 的每一個檔案都屬於這次任務。

## 禁止事項

- `git commit --no-verify`
- 改寫 main 的歷史（`rebase`、`reset --hard`、`commit --amend` 到已合併的 commit）
- `git push --force`（目前也沒有 remote）
- commit 超過 5 MiB 的檔案、密鑰、`.env`

## 版本與 tag

- 每完成一個 roadmap 里程碑：把 `CHANGELOG.md` 的 `Unreleased` 改為版本號，然後 `git tag -a v0.X.0 -m "..."`。
- 1.0 之前用 `0.<phase>.<patch>`，例如 Phase 1 完成 = `v0.1.0`。

## Hooks 一覽

| Hook | 檢查 |
| --- | --- |
| `commit-msg` | Conventional Commits 格式、長度 ≤ 72、結尾無句號 |
| `pre-commit` | 禁止在 main 直接 commit、單檔 ≤ 5 MiB、禁止密鑰檔、禁止殘留的 conflict marker |
