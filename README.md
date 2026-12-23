# DMX512-USB

替 **CYL-6602 USB-DMX512** 燈光介面（`VID 2008:PID 1066`，ATmega8A + V-USB）從零開發的跨平台燈光控制工具：純 Rust 驅動與引擎、Tauri 2 桌面即時控台、簡易 3D 舞台預覽、動態時間碼燈表，以及平板 LAN 多點觸控遙控。

![CYL-6602](hardware/cyl-6602/photos/01-enclosure-top.jpg)

## 快速開始（Windows / macOS）

### Windows（64-bit）
1. 到 [GitHub Releases](https://github.com/haohao-0725/DMX512-USB/releases) 下載最新 **`dmx-desktop.exe`**（單檔免安裝）。
2. 第一次連接 CYL-6602 時，請依 **[Windows 安裝與 CYL-6602 驅動設定指南](docs/windows-setup.md)** 以 [Zadig](https://zadig.akeo.ie/) 將 `USBDMX512`（`2008:1066`）綁定至微軟內建 **WinUSB**。
3. 平板連上同一個 Wi-Fi 後，以瀏覽器開啟軟體顯示的 `http://<區網IP>:17412/remote` 即可多點觸控遙控。

### macOS（Apple Silicon & Intel，macOS 11.0+）
1. 到 [GitHub Releases](https://github.com/haohao-0725/DMX512-USB/releases) 下載最新 **`DMX512-USB_<版本>_universal.dmg`**，將 App 拖入「應用程式」。
2. **免安裝任何 USB 驅動**（底層 `nusb` 直接走 IOKit）；因未簽章，首次開啟請執行 `xattr -cr /Applications/DMX512-USB.app` 或到「系統設定 → 隱私權與安全性」按「仍要打開」。完整步驟見 **[macOS 安裝與使用指南](docs/macos-setup.md)**。

### 範例燈表
- 內建 [`docs/examples/pay-money-to-my-pain-home.dmxtimeline.json`](docs/examples/README.md)（22 個 Cue 與 280 筆波形點，搭配自備音檔 `Pay money To my Pain - Home.mp3` 即可預覽）。

## 主要功能

- **純 Rust 引擎與驅動**：`dmx-core`（零 IO、HTP/LTP、Grand Master、Blackout、參數化 FX）、`dmx-driver-cyl-6602`（`nusb`，實測 `53.16 fps`）、`dmx-driver-simulator`、`dmx-cli`。
- **現場即時控台**：燈具即時輸出色條（支援 `Ctrl`/`Cmd` 複選與 `Shift` 連選、分區固定色 RGBW 燈珠顯示）、自訂群組（含顏色標籤與綁定角色）、自訂場景擷取、彩燈換色輪替（Chase）、Beam 快門關閉提示與一鍵開光。
- **平板 LAN 多點觸控遙控（`/remote`）**：Pointer Events 多指推桿、全螢幕、版面縮放、常駐全黑、自動淡入淡出跟隨（Slew Fade）。
- **自訂 3D 舞台與動態時間碼燈表**：Three.js 即時預覽（支援大三腳架橫桿 4 燈範本、雙層 Truss、自由調整座標與個別顯示開關）、SMPTE `24 / 25 / 29.97df / 30 fps`、覆蓋軌道（`TimelineScope`）、全域浮動播放控制列、空白鍵播放 / 暫停、跨分頁音訊持久化與輸出介面選擇、演出資料夾多首歌快速切換。
- **拆分存檔格式**：`*.dmxpatch.json`（Patch / 燈庫 / 群組 / 場景）、`*.dmxstage.json`（3D 舞台）、`*.dmxtimeline.json`（歌曲燈表、波形與覆蓋軌道），見 [ADR-0005](docs/adr/0005-split-file-formats.md)。

## 文件導覽

- Windows 下載與驅動安裝：[docs/windows-setup.md](docs/windows-setup.md)
- macOS 下載與使用指南：[docs/macos-setup.md](docs/macos-setup.md)
- 範例燈表說明：[docs/examples/README.md](docs/examples/README.md)
- 路線圖與進度：[docs/roadmap.md](docs/roadmap.md)
- 硬體與 USB 協定：[hardware/cyl-6602/](hardware/cyl-6602/README.md)
- 設計規範與架構：[docs/architecture.md](docs/architecture.md)、[docs/design/ui-direction.md](docs/design/ui-direction.md)
- 給 agent 的入口：[AGENTS.md](AGENTS.md)

## 本機開發

```powershell
# 啟用 repo 內建 git hooks
powershell -ExecutionPolicy Bypass -File scripts\setup-hooks.ps1

# 測試 Rust workspace（免硬體全過）
cargo test --workspace

# 建置桌面可執行檔
cd apps/desktop
npm install
npm run tauri build -- --no-bundle
```

## 第三方內容

- `.agents/skills/unslop/`：[unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky（[@heydamir](https://x.com/heydamir)），CC BY 4.0。
