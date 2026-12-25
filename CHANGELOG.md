# Changelog

格式依循 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/)，版本號依循 [SemVer](https://semver.org/lang/zh-TW/)。
每個任務收尾時，把使用者看得到的變化加到 `Unreleased`。里程碑完成時改成版本號並打 git tag。

## [Unreleased]

## [0.8.0] - 2026-12-25

### Added

- 獨立燈庫檔案格式 **`*.dmxfixture.json`**（`kind: "dmx-fixture"`、`schemaVersion: 1`），支援原生匯入／匯出對話框與 `FolderPanel` 資料夾清單辨識，並向下相容無 `kind` 的舊式 `fixtures/generic/*.json`
- **本機個人燈庫目錄**（`app_config_dir()/fixtures/`）：可在燈庫清單一鍵保存／移除自訂燈具，啟動與開新空白 Patch 時自動合併載入且不污染 `dirtyPatch`
- **燈具單色 SVG 剪影圖示**（`icon` 欄位，14 款專屬舞台燈具剪影含中文標籤挑選器：面光燈、Par 單色、RGBW Par、搖頭 Beam、搖頭 Wash、搖頭 Spot、LED 條燈、頻閃燈、盲光燈、聚光燈、雷射燈、煙霧機、調光器、通用）：可設定於燈庫預設或個別 Patch 燈具覆寫，同步顯示於燈庫清單、Patch 表格與現場控制預覽條（`FixturePreviewStrip` 並將頻閃 / 調光 / 其他獨立標示）
- Patch **批次新增**（`1..=64` 顆原子驗證，背景自動產生唯一 `ID`，進階選項可自訂）與 **行內改名 / 換圖示**（保留穩定 `ID` 不破壞群組、場景、3D 舞台與燈表綁定）
- 互動式 **1–512 通道視覺化佔用條**（顯示燈具區塊、空位點擊填入起始位址、批次新增範圍預覽與衝突警示色）
- 燈庫編輯器補齊 **廠牌（`manufacturer`）**、**多模式（`modes`）新增／切換／刪除**、中文類別／光源／角色標籤、HTP 勾選與快速範本（`2ch 面光` / `8ch RGBW` / `16ch Beam` / `空白 1ch`）

### Fixed

- 修復刪除 Patch、變更起始位址或載入其他 Patch 後，「新增 Patch」表單的 **起始位址不會自動更新** 的問題（改為即時計算可用位址，支援「補空位」與「接尾端」一鍵切換）
- 防止更新已被 Patch 引用之燈庫時意外變更模式名稱或通道數（`upsert_fixture_def` 新增相容性防護）

## [0.7.0] - 2026-12-24

### Added

- 現場控制新增 **「局部覆蓋（Overlay）」場景按鈕**（圓角膠囊虛線樣式，同步至平板）：可只勾選指定軌道（如閃爍）或直接輸入 DMX 位址（如 `2=255, 4=255`），點擊疊加、再點關閉且不改變目前顏色與其他軌道
- 現場控制 3D 舞台預覽新增 **「隱藏 / 上方橫幅 / 側邊欄對位」** 版面切換（記住偏好），側邊欄模式下可一邊拉動 Pan/Tilt 推桿一邊即時對位燈光
- 平板遙控自訂分頁支援 **編輯名稱、調整推桿與群組左右順序、安全長按刪除**，並改由 **主控電腦本機持久化儲存**（`remote-pages.json`，所有平板共用且切換 Wi-Fi 或重開軟體皆保留；自動遷移舊版瀏覽器暫存分頁）
- 高解析波形：取樣點數由 420 提升至 **1200 筆**（融合 `0.72 * RMS + 0.28 * Peak` 以清楚呈現鼓點瞬態），引擎上限同步放寬至 2000 筆，並更新 `Home` 範例燈表
- 3D 場景頁新增 **「匯入 3D 場景」** 按鈕
- 現場控制新增 **RGBW 顏色選取器**（含色塊快捷鍵與自動換算 W 白光選項，可同步套用多選燈具）
- 場景色標支援 **單色 / 雙色對角標籤**（`colorHint2`），並同步顯示於平板遙控端
- 場景輪替（Chase）全面改為 **可自訂新增 / 刪除**，支援自由編排步驟與選擇 **「漸變輪替」或「切換輪替（硬切）」**
- 平板遙控（`/remote`）升級：同步顯示燈表播放鎖定狀態與一鍵釋放、自動淡入淡出同步套用至場景切換、支援自訂複數推桿分頁與單列橫向捲動
- **未儲存變更提醒**：即時追蹤 Patch / 3D 舞台 / 燈表三組未儲存狀態（頂列分頁顯示琥珀色圓點），關閉桌面視窗時跳出確認對話框列出未儲存項目

### Fixed

- 修復現場控制 **選擇燈具卡頓與選取框延遲**（`Stage3DPreview` 改為按需重繪 demand-render、DPR 上限調至 `1.25`、關閉漸層貼圖 mipmap 並包上 `React.memo`，同時移除燈具預覽按鈕的 `transition-colors` 動畫延遲）
- 修復現場控制 **3D 側邊欄在捲動滑桿時跟著滾出畫面**（`App.tsx` 外層改為 `h-dvh overflow-hidden`、內層 `<main>` 成為唯一捲動區，同步確保頂列「主控 / 全黑」永遠固定可見，並將側邊欄斷點放寬至 `lg:` 以支援縮放筆電螢幕）
- 修復桌面版 **新增 Patch、新增燈庫與匯入檔案出現 `failed to fetch`**（於 `lib.rs` 補上原生 Tauri IPC `execute_command` / `import_any_json` 並在 `client.ts` 桌面模式優先走 IPC；同時於 `server.rs` 補上 `/api/*` CORS middleware，僅放行 Tauri 與本機 loopback 來源）
- 升級 **「局部覆蓋」建立器為「差異擷取（Selective Capture）」**：預設直接擷取目前手動調整過（Programmer）的軌道，通用任何自訂燈庫與跨燈種組合，並完整保留每顆燈具的獨立數值（如兩顆 Beam 各自不同的 Pan/Tilt 定位）；建立後可自動啟用並清除對應手動覆蓋；進階區保留單列「手動加入軌道」與直接 DMX 位址輸入，並於現場頂列與覆蓋編輯器內提供 **「按住清空手動記憶（N 軌）」** 與 **「清空清單」** 按鈕
- 現場控制所有場景與局部覆蓋按鈕新增 **右鍵選單（及懸停鉛筆按鈕）**：可直接編輯名稱、單／雙色標籤、淡入時間或覆蓋內容（保留原本燈光數值），一般場景支援「以目前輸出覆蓋數值」，局部覆蓋支援「併入目前手動調整」
- 3D 舞台光錐優化：面光與彩燈光錐改依地面射線距離精確縮放，加入垂直柔化漸層與橢圓柔邊地面光斑，改善燈具較遠或傾斜角度較大時的穿地、懸空與過曝色塊問題
- 時間碼與 3D 頁面的 **Cue 編輯表單改為預設收合**（需按「＋ 新增 Cue」或點鉛筆「編輯」才會展開，並標示目前模式），避免重播調整後誤建成新 Cue
- 另存檔案對話框預設僅顯示純檔名（隱藏 `.dmxtimeline.json` / `.dmxstage.json` / `.dmxpatch.json`），存檔時由系統自動補齊副檔名並檢查同名覆蓋
- 效能最佳化（「時間碼與 3D」滿燈播放、±5s 快進快退與拖拉時間軸卡頓修復）：
  - 後端 WebSocket 改為 **輕量 `tick` 增量推播**（略過重複傳送 1200 筆波形與完整燈庫／舞台資料，payload 縮減約 95%），並避免高頻 WS 指令複製整份 `ShowFile`
  - 波形圖拆分為 **靜態底層 + 動態覆蓋層雙 `<canvas>`**（播放與拖拉時不再重畫 1200 根波形與重建 `ResizeObserver`）
  - 拖曳時間軸節流為 ~25 Hz，`<audio>` 改在放開滑鼠時一次 seek，消除音訊解碼卡頓與快速按 `← / →` 連跳回彈；同一 Cue 區間內拖曳不再重設 FX 相位
  - 3D 預覽移除 `low-power` GPU 限制、DPR 上限調至 `1.5`、光束錐體改為 `FrontSide` 減半透明疊加負擔，靜態面光 / 彩燈地面光斑改為重建時計算一次並釋放舊 WebGL 資源
- 修復 Cue `fadeMs` 不作用於 FX 效果層的問題（例如 `all-off` → `static_color(255)` 配 `fade = 10000 ms` 現在會平滑淡入 10 秒，Cue 之間亦支援交叉過渡）
- 修復空白鍵播放 / 暫停會誤觸前一個滑鼠點擊按鈕的問題

- 3D 場景編輯器：Pitch 俯仰角範圍擴大至 `-180° ~ +180°`（支援地燈朝正上方投射），並替所有燈具位置 / 角度與支架座標加上可反白輸入、滾輪微調（`Shift+滾輪` 5×）的 `NumericInput`
- 時間碼與 3D：
  - 新增 **「開新燈表」** 一鍵清空開啟空白燈表（保留 Patch 與 3D 舞台），將 **「另存燈表」** 改為高辨識度的亮色按鈕（有未存變更時加琥珀圓點）
  - Cue 排序與編號：拖曳或新增／編輯 Cue 後，自動依時間順序重新編號為 `1, 2, 3...`（保留名稱不變）
  - 於 Cue 列表與編輯器直接顯示 `Fade ms` 換算秒數（如 `1000 ms（1.0 s）`），避免少打或多打一個 0
  - 新增全域 `← / →` 方向鍵快退 / 快進 5 秒快捷鍵，新增 Cue 時預設落在目前播放位置
  - 波形對位軸支援 `1× / 2× / 4× / 8×` 與 `Ctrl+滾輪` 縮放、拖曳播放縱軸以及直接拖曳 Cue 標籤調整觸發時間
  - FX 效果層改以 **BPM** 顯示速度並新增 **TAP BPM** 測速按鈕（一鍵套用），且**隱藏非爆閃效果的「爆閃 Hz」欄位**並補齊繁體中文效果說明
  - 修正輸入欄位按 `Enter` 會意外提交表單 / 結束編輯或跳轉下一個 Cue 的問題
- 閃爍模擬：於「現場控制」燈具即時預覽色條與「3D 舞台即時預覽」同步模擬 Wash、RGBW Par 與 Beam 的頻閃閃爍效果
- 現場控制「彩燈換色輪替」改為統一 BPM 速度推桿（搭配 `NumericInput`、滾輪微調與 `TAP BPM`），開啟效果前即可預先調整並持久化保留
- 納入個人測試檔案 `my_data/club-stage_simpleone.dmxstage.json`、`my_data/club-stage_02.dmxstage.json`、`my_data/song01.dmxtimeline.json`

## [0.6.0] - 2026-12-23

### Added

- 實作 [SPEC-0007](docs/specs/SPEC-0007-dynamic-scope-multilayer-cue-and-audio-path.md)：
  - 動態覆蓋目標（`TimelineScope`）：取代寫死燈種，改為 `全部燈具` / `僅控管所選` / `排除所選`，可直接勾選目前 Patch 中的任何自訂群組與個別燈具，並同步套用至現場鎖定與浮動控制列摘要
  - 多層 FX Cue（`fxLayers`）與 `static_color` 固定單色層：單一 Cue 可同時疊加多組獨立效果（例如奇偶反相、內外分區、左右面光錯拍與雙 Beam 反向掃動），並新增「編輯 Cue」功能
  - 燈表 `audioFilePath` 自動連結：桌面端以原生對話框選取音檔後寫入 `*.dmxtimeline.json`，重開燈表時若原路徑存在即自動載入，找不到則保留 420 點波形並顯示「重新連結音檔」按鈕
- 將範例燈表 `pay-money-to-my-pain-home.dmxtimeline.json` 升級為 19 個多層 FX Cue 的動態演出版本
- 記錄 macOS Apple Silicon 實測自動連線 CYL-6602 通過（免驅動約 `35 fps`，見 [docs/macos-setup.md](docs/macos-setup.md)）

## [0.5.1] - 2026-12-23

### Fixed

- 改善 macOS CYL-6602 相容性：實測 macOS IOKit 對 `bDeviceClass = 0xFF` 的 `USBDMX512` 未自動建立 `IOUSBHostInterface@0`，改為主動呼叫 `set_configuration(1)`、跳過掃描階段的非 Windows `claim_interface`，並在 `claim_interface(0)` 失敗時自動改用 `nusb::Device` EP0 控制傳輸
- 不再隱藏硬體連線錯誤：於「場次與連線」的「DMX 輸出裝置」區塊明確顯示 USB 掃描 / 開啟 / 握手（含 `set_configuration` / `claim_interface`）錯誤訊息與未枚舉提示
- 音訊波形改用 420 筆 RMS 能量曲線（搭配 `pow(x, 1.35)` 對比整形）取代扁平 Peak，同步更新範例燈表 `pay-money-to-my-pain-home.dmxtimeline.json`

## [0.5.0] - 2026-12-23

### Added

- 範例燈表 [`docs/examples/pay-money-to-my-pain-home.dmxtimeline.json`](docs/examples/README.md)（依 `Pay money To my Pain - Home.mp3` 實際能量曲線與段落轉折編排 22 個 Cue 與 280 筆波形點，不含受版權保護的音檔）
- macOS Universal（Apple Silicon + Intel）支援與打包設定：`apps/desktop/src-tauri/icons/icon.icns`、`Info.plist`（音訊裝置名稱與區域網路權限說明）、`tauri.conf.json` macOS bundle 設定與 `minimumSystemVersion: 11.0`
- GitHub Actions 雙平台自動發布工作流程（`.github/workflows/release.yml`），同步建置並發布 Windows `dmx-desktop.exe` 與 macOS `DMX512-USB_<version>_universal.dmg`
- 新增 [macOS 安裝與使用指南](docs/macos-setup.md) 並更新 [Windows 安裝與驅動指南](docs/windows-setup.md) 與 [README.md](README.md)
- 燈表覆蓋軌道選項（`TimelineScope`：`面光` / `彩燈` / `Beam` / `其他`），可設定單首燈表只控管指定燈種並隨 `*.dmxtimeline.json` 儲存，未勾選燈種維持手動控制
- 全域浮動播放控制列（`FloatingPlaybackBar`）：燈表播放中或暫停於曲中時，於畫面下方疊加顯示時間碼、作用中 Cue、覆蓋軌道摘要、進度拖曳軸與「暫停 / 繼續」「停止並釋放」，並自動鎖定受控管的現場推桿、場景與輪替面板
- 空白鍵全域播放 / 暫停快捷鍵（自動略過輸入框與按鈕聚焦）
- Beam 230W 7R 細部控台新增快門關閉警示、「一鍵開啟快門」與「定位開光（開啟快門）」按鈕（`Pan/Tilt/Focus=127, Dimmer=255, Shutter=105`）
- 現場燈具選擇支援 `Ctrl`/`Meta` 複選與 `Shift` 起終點連選

### Fixed

- 將 `<audio>` 播放器與裝置狀態提升至 `App.tsx` 層級，修正切換分頁調整燈光後返回播放會失去音訊的問題
- 修復「全部歸零」場景（`all-off`）無法清除面光燈等手動覆蓋層（`programmer`）的問題，並在觸發一般場景或範圍內燈表 Cue 時清除對應的舊手動覆蓋值
- 現場控制「場景預設」標題精簡為「場景」

## [0.4.0] - 2026-12-23

### Added

- 建立 repo 架構：agent 指引、git hooks、文件規範、spec / ADR 模板
- 整理 CYL-6602 硬體資料（照片、零件表、電路分析、USB 協定假設）
- 引入 unslop skill 作為 UI 設計審查依據
- 實測 CYL-6602 硬體與 USB descriptor（`VID_2008:PID_1066`、Low-Speed、0 endpoint、Serial `USB-DMX512001`）
- 確認硬體細節（無實際電氣隔離、XLR 為標準 DMX512 接腳且 `2↔3=140 Ω`、綠燈 5V / 紅燈接 ATmega8A Pin 23、SS14 跨接 5V–GND、120 Ω 跨接 A–B、TXD→74HC04D Pin 5、DE/RE 常駐發送、V-USB 接腳、修正 `102` 電阻與 LED 直焊誤判）
- 靜態反組譯 `USB-DMX.dll` / `MartinUSB.dll`，解出 `0x11` 握手與 `rand_byte ^ 0x02` DMX 傳送協定
- 將本機原廠光碟 `origin_data_ref/` 加入 `.gitignore` 並建立索引
- 新增 `tools/usb-probe/`（純 Python + 原生 WinUSB），實測通過 `Sun-light` 字串、`0x11` 握手與 512-byte 連續傳輸（`52.5 fps`）
- 新增 `tools/dmx-capture/`（搭配 nanoDLA / `sigrok-cli`）完成 DMX512 閉環驗證：`BREAK≈107 µs`、`MAB≈23.5 µs`、`44.04 fps`、512 slots 精準吻合、`OUT1`/`OUT2` 同步鏡像，並發現韌體支援 `rand^0x01` 單通道寫入
- 拍板技術棧 [ADR-0003](docs/adr/0003-tech-stack.md)（Rust + Tauri 2 + Web 前端）與 [ADR-0004](docs/adr/0004-remote-control-strategy.md)（LAN Web 多點觸控優先）
- 新增 [SPEC-0002](docs/specs/SPEC-0002-core-and-drivers.md)、[SPEC-0003](docs/specs/SPEC-0003-fixtures-patch-and-show.md)、[SPEC-0004](docs/specs/SPEC-0004-desktop-and-lan-remote.md)
- 新增 `fixtures/` JSON schema 與社團預設三款燈具（面光 2ch、RGBW 彩燈 8ch、Beam 230W 7R 16ch）
- 查明 CYL-6602 原裝接法對子板 `3-1-2` 排座極性反相並確認紅燈為下 cmd 時閃一下；對調兩條排線左 / 右端子後複驗通過：`OUT2`（`99.994%`）與 `OUT1`（`99.995%`）皆已符合標準 DMX512（`BREAK=107 µs`、`MAB=23.5 µs`、`44.04 fps`、`0` errors、`0` glitches），[SPEC-0001](docs/specs/SPEC-0001-device-identification.md) 標記為 `done`
- 完成 Phase 1（`dmx-core`、`dmx-driver-api`、`dmx-driver-simulator`、`dmx-driver-cyl-6602`、`dmx-cli`）：純 Rust `nusb` 實機通過 `Sun-light / USBDMX512` 辨識、`0x11` 握手與 512 B 連續傳輸（`avg=18.81 ms / 53.16 fps`），[SPEC-0002](docs/specs/SPEC-0002-core-and-drivers.md) 標記為 `done`
- 完成 Phase 2（燈庫模型、Patch 重疊與越界驗證、Groups / Scenes / Chases、`ShowFile` JSON 讀寫與社團預設場次 `112 ch`），[SPEC-0003](docs/specs/SPEC-0003-fixtures-patch-and-show.md) 標記為 `done`
- 完成 Phase 3 實作（Tauri 2 桌面即時控台、內嵌 `axum` LAN HTTP / WebSocket server、`/remote` 多點觸控平板視圖、unslop 暗色 graphite 介面與膠帶標籤），並成功打包獨立執行檔 `target/release/dmx-desktop.exe`（`11.97 MiB`）
- 修復並強化 Phase 3 實測回饋：統一 `EngineHost` 單調時鐘修復 Chase 與 Scene Fade 不前進的問題、新增區網 IP 手動「重新偵測 IP」按鈕與 5 秒自動偵測、新增「空白場次（空白 Patch）」、平板 `/remote` 新增全螢幕切換、版面縮放（`90%`–`130%`）與自動淡入淡出跟隨（Slew Fade），[SPEC-0004](docs/specs/SPEC-0004-desktop-and-lan-remote.md) 標記為 `done`
- 實作 Phase 4（[SPEC-0005](docs/specs/SPEC-0005-3d-preview-and-timeline.md)）：`core/` 時間碼（`24 / 25 / 29.97df / 30 fps`）與 Cue List / Timeline 狀態機、Three.js 輕量 3D 舞台即時預覽（面光 / RGBW 分區燈珠 / Beam Pan/Tilt/色盤/Strobe）、本機音檔波形對位 Timeline 與琥珀色 `GO` 按鈕，重新打包 `target/release/dmx-desktop.exe`（`12.28 MiB`）
- 新增 [ADR-0005](docs/adr/0005-split-file-formats.md) 與實作 [SPEC-0006](docs/specs/SPEC-0006-custom-stage-fx-and-live-editing.md)：拆分 `*.dmxpatch.json` / `*.dmxstage.json` / `*.dmxtimeline.json` 並新增演出資料夾清單、新增自訂 3D 場景編輯器（支援大三腳架橫桿 4 燈範本與自由座標）、動態 FX 燈表引擎（顏色循環 / 雙色交替 / 呼吸波形 / 爆閃 / 搖頭燈畫圓）、修復播放時 3D 視角鎖定與燈表停止後現場推桿卡死問題、區分波形軸 Playhead（琥珀）與作用中 Cue（青藍），以及現場彩燈複選、自訂群組與自訂場景擷取（`target/release/dmx-desktop.exe`，`12.81 MiB`）
- 強化燈表與時間碼頁面：將「演出資料夾清單」同步放進「時間碼與 3D」分頁（支援記憶上次資料夾）、將音訊波形 peaks 嵌入 `*.dmxtimeline.json` 燈表檔案，並新增電腦音訊輸出開關（靜音 / 開啟）與音訊輸出介面選擇（`setSinkId`，`target/release/dmx-desktop.exe`，`12.77 MiB`）
- 修復 3D 舞台、波形清晰度與音訊裝置名稱問題：修正三腳架倒插並調亮所有鋁架 / 底座顏色、改以世界座標射線精準對齊 Beam 地面光斑、加入每顆燈具的 3D 顯示開關（三腳架 4 燈範本預設隱藏多餘燈具）、波形改用 HiDPI `devicePixelRatio` 與雙排防重疊 Cue 標籤、音訊裝置重新整理支援 `getUserMedia` 解鎖真實介面名稱（如 EVO4），移除現場控制「清除手動」按鈕，並新增 [Windows 安裝與驅動指南](docs/windows-setup.md) 與更新 [README.md](README.md)
