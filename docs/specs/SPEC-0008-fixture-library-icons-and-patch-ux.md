---
id: SPEC-0008
title: 獨立燈庫檔案、燈具圖示與 Patch 體驗升級
status: in-progress
phase: 4
created: 2026-12-25
updated: 2026-12-25
related: [ADR-0005, SPEC-0003, SPEC-0006]
---

# SPEC-0008：獨立燈庫檔案、燈具圖示與 Patch 體驗升級

## 摘要

讓燈光操作員能將單一燈具定義存成獨立的 `*.dmxfixture.json`（並選擇性保存到本機個人燈庫跨場次共用）、替燈庫與 Patch 燈具指定單色線條圖示，同時修復刪除 Patch 後起始位址不會自動更新的問題並簡化批次新增與 512 通道視覺化檢視。

## 背景與動機

在 `v0.7.0` 中：

- 刪除或變更 Patch 位址後，「新增 Patch」表單的起始位址不會自動重算，容易造成跳號或重疊。
- 使用者必須手動填寫內部用的 `ID`，且缺乏一次批次新增多顆燈具的流程。
- `fixtureLibrary` 僅能隨 `*.dmxpatch.json` 整體存檔，缺少獨立匯入 / 匯出單一燈庫檔與個人燈庫目錄。
- 燈庫編輯器缺少 `manufacturer`、多模式切換、中文角色標籤與快速範本，且缺乏直覺的燈具圖示與 1–512 通道佔用條。

## 目標

- 修復起始位址自動更新邏輯，並支援填補空隙（`first-fit`）與接續尾端兩種計算提示。
- 新增 `*.dmxfixture.json`（`kind: "dmx-fixture"`）獨立燈庫格式，同時向下相容無 `kind` 欄位的舊式 `fixtures/generic/*.json`。
- 提供本機個人燈庫目錄（`app_config_dir()/fixtures/`），使自訂燈具能在開新空白 Patch 時自動載入。
- 為 `FixtureDefinition` 與 `PatchedFixture` 新增選填 `icon` 欄位，於燈庫、Patch 表格與現場控制預覽條顯示統一的 `lucide-react` 單色線條圖示。
- 支援隱藏自動生成 `ID`、批次新增多顆燈具（原子驗證）、行內修改名稱與圖示、以及互動式 1–512 通道佔用條。

## 非目標

- 不移除 `*.dmxpatch.json` 內的 `fixtureLibrary` 快照（保留跨電腦單檔可攜性）。
- 不導入 emoji 或彩色圖示，嚴格遵守 `docs/design/ui-direction.md` 與 `unslop` 規範。
- 不變更 DMX 輸出協定、硬體驅動或 `core/` 零 IO 邊界。
- 本次不實作 GDTF / Open Fixture Library 自動轉檔。

## 使用情境

1. **新增後刪除再新增**：在社團模式（1–112 ch）新增一顆 2ch 面光於 113，再刪除該顆燈具；新增表單的起始位址應立即回到 `113`。若刪除 `1–2` 的面光 1，表單自動提示可補回空位 `1`（並可一鍵切回 `113`）。
2. **批次新增與自動 ID**：選擇「RGBW 彩燈 8ch」、名稱前綴填「補光」、數量填 `4`，系統自動預覽 4 顆連續位址與自動產生不重複的 `ID`，點擊加入後原子寫入。
3. **跨場次共用單一燈庫**：編輯完成一款自訂燈具後，可匯出為 `my-par.dmxfixture.json`，或點「儲存至個人燈庫」；下次開新空白 Patch 時可直接選用。
4. **燈具圖示與行內編輯**：在燈庫或 Patch 表格替煙機或頻閃燈挑選對應圖示，並直接點編輯圖示改名；現場控制頁的「燈具即時輸出」同步顯示圖示且保留既有群組、場景與 3D 舞台綁定（因為 `ID` 不變）。

## 需求

### 功能需求

| ID | 需求 | 優先度 |
| --- | --- | --- |
| FR-1 | 新增 / 刪除 / 變更 Patch 位址 / 載入檔案 / 切換燈庫或模式時，自動重算下一個可用連續起始位址（支援 `first-fit` 補空位與接續尾端切換；手動修改過位址時不覆蓋直到完成操作或點擊自動）。 | must |
| FR-2 | 「新增 Patch」表單預設隱藏 `ID` 與 `Universe`（收進「進階選項」），背景自動產生唯一 kebab-case `ID`；支援一次批次新增 `1..=64` 顆燈具且採原子驗證（任一顆衝突或超過 512 則整批拒絕）。 | must |
| FR-3 | 新增獨立 `*.dmxfixture.json`（`schemaVersion: 1`, `kind: "dmx-fixture"`）匯出與匯入，相容不含 `kind` 的舊式 `fixtures/generic/*.json`，並整合進資料夾掃描清單（`FolderPanel`）。 | must |
| FR-4 | 桌面版支援本機個人燈庫目錄（`app_config_dir()/fixtures/`），可保存 / 移除自訂燈庫，啟動與開新空白 Patch 時自動合併載入（不覆蓋當前場次既有定義、不標記 `dirtyPatch`）。 | should |
| FR-5 | `FixtureDefinition` 與 `PatchedFixture` 新增選填 `icon` 欄位；提供 14 款專屬舞台燈具單色 SVG 剪影圖示挑選器（附中文標籤：面光燈、Par 單色、RGBW Par、搖頭 Beam、搖頭 Wash、搖頭 Spot、LED 條燈、頻閃燈、盲光燈、聚光燈、雷射燈、煙霧機、調光器、通用，依 `category` 自動預設並向下相容舊 ID），同步顯示於燈庫、Patch 表格與現場控制預覽條。 | must |
| FR-6 | Patch 表格支援行內改名與覆寫圖示（保留 `ID` 不變），並使用 `NumericInput` 修改起始位址。 | should |
| FR-7 | 提供互動式 1–512 通道視覺化佔用條：顯示每顆燈具佔用區段、滑鼠懸停資訊、批次新增預覽範圍（衝突顯示警示色），並可點擊空位帶入起始位址。 | should |
| FR-8 | 燈庫編輯器補齊 `manufacturer`、多模式（`modes`）新增/切換/刪除、中文角色與類別標籤、以及快速範本（2ch 面光 / 8ch RGBW / 16ch Beam / 空白 1ch）。 | must |
| FR-9 | `FixturePreviewStrip` 支援將自訂 `strobe` / `dimmer` / `other` 類別清楚標示於各自區段（若存在），並顯示燈具圖示。 | should |

### 非功能需求

| ID | 需求 | 量測方式 |
| --- | --- | --- |
| NFR-1 | 向下相容所有既有 `.dmxpatch.json`、`ShowFile` 與 `fixtures/generic/*.json` | `cargo test --workspace` 驗證既有資料與範例檔反序列化 |
| NFR-2 | UI 符合 `docs/design/ui-direction.md` 與 `unslop`（無 emoji、無漸層發光、統一 `lucide-react` 1.5 stroke、tabular 等寬數字） | 視覺與程式碼審查 |
| NFR-3 | `ConsoleTick` 高頻推播不攜帶 `userFixtures` 等靜態清單，維持低延遲 | 檢查 `EngineTick` / `ConsoleTick` 欄位 |

## 介面與資料

- **核心型別（`dmx-core`）**：
  - `FixtureDefinition` 新增選填 `kind: Option<String>`（匯出時寫入 `"dmx-fixture"`）與 `icon: Option<String>`。
  - `PatchedFixture` 新增選填 `icon: Option<String>`。
  - `ShowFile` / `EngineState` 新增 `add_patch_batch`、`update_patch_meta`、`next_free_address` 與 `merge_user_fixture_defs`。
- **檔案格式**：
  - `*.dmxfixture.json`：`schemaVersion: 1`、`kind: "dmx-fixture"`，保留於 [ADR-0005](../adr/0005-split-file-formats.md) 的獨立檔案體系中；`*.dmxpatch.json` 仍內含 `fixtureLibrary` 快照確保單檔可攜。
- **Tauri IPC / 命令**：
  - `EngineCommand::AddPatchBatch { items }`
  - `EngineCommand::UpdatePatchMeta { id, name, icon }`
  - `save_user_fixture` / `delete_user_fixture` / `export_fixture_json`
  - `import_any_json` 與 `list_project_files` 支援辨識 `fixture`（`*.dmxfixture.json` 與無 `kind` 的燈庫 JSON）。
  - `ConsoleSnapshot` 新增 `userFixtures: FixtureDefinition[]`。

## 驗收條件

- [x] **AC-1**：Given 社團模式（總佔用 112 ch），When 新增一顆 2ch 燈具於 113 再刪除它，Then 新增表單的起始位址自動回到 `113`；若刪除 `1–2`（面光 1），Then 自動算出可用空位 `1` 並提供一鍵切換至 `113`。（核心 `next_free_address` 單測通過 + `FixturesPatchView` 改為即時衍生狀態，待桌面版互動覆測）
- [x] **AC-2**：Given 選擇任一燈庫與數量 `4`，When 點擊「加入」，Then 原子建立 4 顆連續位址且 `ID` 互不重複的燈具；若第 4 顆與既有位址重疊或超過 `512`，Then 整批拒絕且不產生半套新增。（`batch_patch_is_atomic_and_next_free_address_tracks_gaps` 單測通過）
- [x] **AC-3**：Given 任一燈庫定義，When 匯出為 `*.dmxfixture.json` 後再透過匯入或資料夾清單讀取，Then 成功通過驗證並加入目前 `fixtureLibrary`；原本不含 `kind` 的 `fixtures/generic/*.json` 亦可成功匯入。（`standalone_fixture_envelope_round_trips_and_validates_kind_and_icon` 與 `import_any_and_user_fixtures_support_standalone_dmxfixture_files` 通過）
- [x] **AC-4**：Given 儲存一筆自訂燈庫至「本機個人燈庫」，When 重設為空白 Patch 或重啟桌面版，Then 該燈庫自動出現在燈庫清單且 `dirtyPatch` 保持 `false`。（`import_any_and_user_fixtures_support_standalone_dmxfixture_files` 通過）
- [ ] **AC-5**：Given 在燈庫或 Patch 表格設定 `icon` 並改名，When 切至「現場控制」，Then 預覽條同步顯示對應單色圖示與新名稱，且既有群組、場景與 3D 舞台綁定完全不受影響。（`update_patch_meta_preserves_id_and_upsert_guards_in_use_channel_count` 通過；UI 連動待桌面版互動確認）
- [ ] **AC-6**：Given 512 通道佔用條，When 滑鼠移至既有區段或空位，Then 顯示名稱與位址範圍，點擊空位會將起始位址填入新增表單；批次新增超過或重疊時會以警示色標示。（已實作，待桌面版互動確認）
- [x] **AC-7**：Given `cargo test --workspace`、`cargo clippy --workspace --all-targets -- -D warnings`、`npm --prefix apps/desktop run build`，Then 全部通過零錯誤。（49/49 tests passed、0 clippy warnings、build succeeded）

## 測試計畫

- **自動測試**：
  - `core`: 驗證 `dmx-fixture` `kind` 與 `icon` 解析、舊式無 `kind` 燈庫相容、`add_patch_batch` 原子回滾、`update_patch_meta` 保留 ID、`next_free_address` 空位計算。
  - `src-tauri`: 驗證 `import_any_json` 辨識 `dmx-fixture` / 舊式燈庫 JSON、個人燈庫磁碟讀寫與重啟載入。
  - `apps/desktop`: `tsc --noEmit && vite build` 與手動檢查 `FixturesPatchView` / `FixturePreviewStrip`。
- **手動測試**：在桌面版實測新增/刪除自動位址更新、批次新增、512 佔用條點擊空位、個人燈庫跨空白 Patch 共用、匯入/匯出 `.dmxfixture.json`、行內改名與圖示同步至現場控制。

## 風險與未決問題

| 問題 | 影響 | 處理方式 |
| --- | --- | --- |
| 匯入的 `.dmxfixture.json` 若與場次內同 `id` 燈庫的通道數不同，可能影響既有 Patch | 既有 Patch 與 `channelCount` 不符 | `upsert_fixture_def` 時檢查：若該 `id` 已被 Patch 引用且對應模式不存在或通道數變更，回傳明確錯誤阻止覆蓋（或提示另存新 `id`）。 |
| macOS 實體機尚未實測 `v0.7.0+` 新增/編輯燈庫與個人目錄權限 | 可能有平台差異 | 沿用 Tauri `app_config_dir()` 與原生對話框（與 `remote-pages.json` 相同模式），標註 `[已確認程式路徑]` / 實機待測 `[待確認]`。 |

## 參考

- [ADR-0005：拆分 Patch、3D 舞台場景與燈表為獨立存檔格式](../adr/0005-split-file-formats.md)
- [SPEC-0003：燈庫、Patch、群組、場景與 Show 存檔](SPEC-0003-fixtures-patch-and-show.md)
- [UI 方向](../design/ui-direction.md)
