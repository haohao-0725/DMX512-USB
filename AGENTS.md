# AGENTS.md

> 所有 agent 在這個 repo 做任何事之前，先讀完這份檔案。
> 這裡是 repo 的入口地圖，以及不能違反的規則。細節都在連結的文件裡，需要時再讀。

## 專案一句話

替 **CYL-6602 USB-DMX512** 介面（ATmega8A + V-USB，1 個 USB-B 輸入、2 個 XLR-3 DMX 輸出）從零開發 driver、燈光控制引擎與 GUI。
最終目標是一套工具同時做到兩件事：

1. **預編**：依時間碼（timecode）事先排好燈表（cue / timeline）
2. **現場**：演出中即時手動接手控制（live）

延伸方向：平板透過 Wi-Fi 遙控，或 Android App 直接以 USB OTG 驅動硬體。
完整願景見 [docs/vision.md](docs/vision.md)。

## 目前狀態

- **階段**：Phase 0 完成，進入 Phase 1–3 實作（見 [docs/roadmap.md](docs/roadmap.md)）
- **技術棧**：**Rust core / backend + Tauri 2 + Web 前端（React / TypeScript / Tailwind CSS）**，見 [ADR-0003](docs/adr/0003-tech-stack.md)（Accepted）
- **平板策略**：LAN Web 多點觸控遙控優先，見 [ADR-0004](docs/adr/0004-remote-control-strategy.md)（Accepted）

## Repo 地圖

| 路徑 | 用途 | 先讀 |
| --- | --- | --- |
| `AGENTS.md` | 本檔，agent 入口 | — |
| `.agents/skills/` | 本專案的 agent skills（寫 spec、記 ADR、收尾、研究紀錄、unslop） | 各 `SKILL.md` |
| `.githooks/` | 版本控管中的 git hooks（commit 訊息格式、禁止直接 commit 到 main） | [docs/conventions/git.md](docs/conventions/git.md) |
| `docs/` | 所有文件：願景、路線圖、架構、規範、spec、ADR、設計、研究紀錄 | [docs/README.md](docs/README.md) |
| `hardware/` | 硬體知識庫：照片、零件、電路分析、USB 協定、抓包、原廠檔案 | [hardware/AGENTS.md](hardware/AGENTS.md) |
| `firmware/` | （保留）自製 ATmega8A 韌體 | [firmware/AGENTS.md](firmware/AGENTS.md) |
| `core/` | 燈光引擎：universe、patch、燈庫模型、programmer、cue、timeline、timecode。純邏輯，不碰 IO | [core/README.md](core/README.md) |
| `drivers/` | 輸出後端：CYL-6602 USB、模擬器、未來的 Art-Net / sACN | [drivers/README.md](drivers/README.md) |
| `apps/` | 使用者介面：desktop、remote-web（平板）、android、cli | [apps/AGENTS.md](apps/AGENTS.md) |
| `fixtures/` | 燈庫資料（燈具定義檔） | [fixtures/README.md](fixtures/README.md) |
| `tools/` | 開發與診斷工具（USB 探測、DMX 監看） | [tools/README.md](tools/README.md) |
| `experiments/` | 可丟棄的 spike，不得被正式程式碼引用 | [experiments/AGENTS.md](experiments/AGENTS.md) |
| `scripts/` | repo 維護腳本（例如安裝 git hooks） | [scripts/README.md](scripts/README.md) |
| `.local/` | 個人暫存區，已被 gitignore，agent 可自由使用 | — |

**進入任何子資料夾工作前，先讀該資料夾的 `AGENTS.md`（若有）與 `README.md`。**

## 去哪裡找什麼

| 我想知道… | 讀這裡 |
| --- | --- |
| 現在該做什麼 | [docs/roadmap.md](docs/roadmap.md) |
| 某功能的需求與驗收條件 | [docs/specs/](docs/specs/README.md) |
| 為什麼做了某個技術決定 | [docs/adr/](docs/adr/README.md) |
| 系統分層與模組邊界 | [docs/architecture.md](docs/architecture.md) |
| 硬體是什麼、IC 型號、接腳 | [hardware/cyl-6602/README.md](hardware/cyl-6602/README.md) |
| 怎麼跟硬體通訊 | [hardware/cyl-6602/usb-protocol.md](hardware/cyl-6602/usb-protocol.md) |
| DMX512 訊號本身 | [docs/protocols/dmx512.md](docs/protocols/dmx512.md) |
| 術語（cue、patch、HTP/LTP…） | [docs/glossary.md](docs/glossary.md) |
| UI 長什麼樣、哪些不能做 | [docs/design/ui-direction.md](docs/design/ui-direction.md) |
| 過去做過哪些實驗、結果如何 | [docs/research/](docs/research/README.md) |
| git / 程式碼 / 文件規範 | [docs/conventions/](docs/conventions/) |

## 標準工作流程

1. **定位**：從 roadmap 找到任務；讀相關 spec、ADR、硬體文件。
2. **沒有 spec 的新功能**：用 `write-spec` skill 寫 spec（`status: draft`），請使用者確認後再實作。
3. **開分支**：`git switch -c <type>/<topic>`（main 上的直接 commit 會被 hook 擋下）。
4. **實作 + 測試**：遵守 [coding 規範](docs/conventions/coding.md)。
5. **重大或難以回頭的技術選擇**：用 `record-decision` skill 寫 ADR。
6. **硬體或協定實驗**：用 `log-research` skill 在 `docs/research/` 留紀錄，確認的事實回寫到 `hardware/`。
7. **收尾**：用 `finish-task` skill（檢查測試、更新 spec / roadmap / CHANGELOG、commit）。
8. **合併回 main**：使用者同意後，`git switch main && git merge --no-ff <branch>`。

## 硬規則

### 語言

- 與使用者溝通、撰寫文件：**繁體中文**；專有名詞（USB、DMX、driver、cue…）保留英文。
- 程式碼、識別字、程式註解、commit 訊息：**英文**。

### Git

- Commit 遵守 Conventional Commits，hook 會檢查。詳見 [docs/conventions/git.md](docs/conventions/git.md)。
- 不准 `--no-verify`、不准 `push --force`、不准改寫 main 的歷史。
- commit 前先看 `git status` 與 `git diff --staged`，只 stage 跟這個任務有關的檔案。
- 單檔超過 5 MiB 不進 git（hook 會擋）。

### 硬體安全

- **未經使用者在當下明確同意，不得**：燒錄韌體、寫入 fuse / lock bits、執行任何會改變裝置狀態且不可逆的操作。
- 燒錄前必須先嘗試備份原廠韌體並記錄結果。
- 對外輸出 DMX 時，預設值是全部 0（blackout）；測試程式結束時要送出 blackout 再關閉。

### 事實與推測

- 硬體與協定的描述要標明可信度：`[已驗證]`、`[推測]`、`[待確認]`。
- 不准把推測寫成事實。驗證後立刻回頭更新文件，並附上證據（研究紀錄連結、抓包檔）。

### 程式邊界

- `core/` 不得依賴任何 IO（USB、網路、檔案系統、UI 框架）。
- `drivers/` 只透過 [架構文件](docs/architecture.md) 中定義的輸出介面與 core 互動。
- 正式程式碼不得 import `experiments/` 的任何東西。
- DMX 位址：使用者看到的是 **1–512**（`address`），程式內陣列是 **0–511**（`index`），命名不可混用。

### UI

- 任何 UI 工作前先讀 [docs/design/ui-direction.md](docs/design/ui-direction.md)，並使用 `unslop` skill 自我審查。
- 現場操作優先：blackout 與 grand master 永遠可見、可一步觸及；UI 卡住不得影響 DMX 輸出。

### 結構變更

- 新增頂層資料夾、或改變模組邊界，要寫 ADR，並更新本檔的 Repo 地圖。

## 本專案的 skills

| Skill | 什麼時候用 |
| --- | --- |
| `write-spec` | 要開始一個新功能或模組，還沒有 spec |
| `record-decision` | 做了技術選擇（語言、框架、檔案格式、協定、架構） |
| `log-research` | 做硬體探測、抓包、量測、技術調查 |
| `finish-task` | 一個任務做完，準備 commit / 合併 |
| `unslop` | 任何 UI 設計或實作（第三方，CC BY 4.0，作者 Damir Sokolovsky） |
