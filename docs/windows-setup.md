# Windows 安裝與 CYL-6602 驅動設定指南

本軟體使用純 Rust `nusb` 直接透過 Windows 內建 **WinUSB** 與 **CYL-6602 USB-DMX512**（`VID 0x2008` / `PID 0x1066`）通訊，**不需要安裝原廠未簽章的舊版 `libusb-win32` 驅動**。

---

## 1. 下載執行檔

前往本 repo 的 GitHub **Releases** 頁面，下載最新版本的 **`dmx-desktop.exe`**（單一可執行檔，無須安裝）。

- 系統需求：Windows 10 / 11（64-bit）與 Microsoft Edge WebView2 Runtime（Windows 11 與最新 Windows 10 已內建）。
- 如果 Windows SmartScreen 跳出提示（因個人專案尚未購買程式碼簽章憑證），點選「其他資訊」→「仍要執行」。

---

## 2. 綁定 WinUSB 驅動（每台電腦只需做一次）

原廠光碟提供的 `Sun-light.inf` 是 2010 年的未簽章 `libusb-win32 1.2.2.0`，在現代 Windows 10 / 11 上無法正常載入。改綁微軟內建的 **WinUSB** 最穩定：

1. 將 **CYL-6602** 插上電腦 USB 連接埠。
2. 前往官方網站下載 **Zadig**（免費開源，作者 Pete Batard / Akeo Consulting）：
   - 官方下載頁：https://zadig.akeo.ie/
   - GitHub Releases：https://github.com/pbatard/libwdi/releases
3. 以系統管理員身分開啟 `zadig-2.9.exe`（或最新版本）。
4. 頂部選單勾選 **`Options` → `List All Devices`**。
5. 在下拉選單中找到 **`USBDMX512`**，**務必核對 USB ID 為 `2008 1066`**（避免誤改到鍵盤、滑鼠或錄音介面！）。
6. 將右側目標驅動選為 **`WinUSB (v6.1.7600.16385)`**（微軟內建簽章驅動）。
7. 點擊 **`Replace Driver`**（或 `Install Driver`），等待顯示成功訊息。
8. 拔插一次 CYL-6602，再開啟 `dmx-desktop.exe`，頂列狀態應顯示 **綠燈 `CYL-6602`**（約 `40 fps`）。

> [!NOTE]
> 若要還原，可在「裝置管理員」對 `USBDMX512` 按右鍵 →「解除安裝裝置」並勾選刪除此裝置驅動。

---

## 3. 平板 LAN 多點觸控遙控設定

1. 讓筆電與平板連上**同一個 Wi-Fi 路由器**，或開啟筆電的 **行動熱點**。
2. 第一次啟動 `dmx-desktop.exe` 時，若 Windows 防火牆跳出存取提示，請勾選 **「私人網路」** 並按 **允許存取**（通訊埠為 TCP **`17412`**）。
3. 進入軟體內的「**場次與連線**」分頁（若先開軟體才連 Wi-Fi，按 **「重新偵測 IP」**）。
4. 在平板瀏覽器開啟顯示的網址：`http://<筆電區網IP>:17412/remote`。
5. 若仍無法連線，確認路由器未開啟「AP 隔離（Client Isolation）」。

---

## 4. 音訊輸出介面選擇（如 EVO4）

- 在「**時間碼與 3D**」分頁載入 MP3 / WAV / OGG / M4A 後，軟體會把輕量波形 peaks 嵌入 `*.dmxtimeline.json` 燈表檔。
- WebView2（Chromium）基於隱私政策預設會隱藏外接音訊裝置名稱。若下拉選單只出現「音訊輸出介面 1」，請點選右側**重新整理圖示**並允許權限，即可列出 **EVO4**、耳機、喇叭等所有真實裝置名稱。
- 也可點擊 **「電腦音訊輸出：靜音」** 僅同步時間軸波形而不播放聲音（例如音樂改由現場 PA 控台輸出時）。

---

## 5. 硬體安全提醒

- `[已驗證]` **CYL-6602 本體無實際電氣隔離**（USB 電源與 DMX 輸出共地）。正式演出或接到大型燈具系統時，強烈建議於 XLR 輸出端串接**光耦隔離 DMX 分路器（Opto-Splitter）**，保護筆電 USB 埠。
- `[已驗證]` 我們實測本批原裝 CYL-6602 的內部排線對子板 `3-1-2` 接腳極性反相；如接燈沒反應或亂閃，請參閱 [hardware/cyl-6602/](../hardware/cyl-6602/README.md) 檢查排線極性。
- 軟體啟動預設為全黑（blackout），正常關閉前會自動送出 blackout。

---

## 6. 快速操作與範例燈表

- **空白鍵**：全域播放 / 暫停時間碼燈表（焦點在輸入框或按鈕時自動略過）。
- **覆蓋軌道**：在「時間碼與 3D」工具列勾選本曲燈表要接管的燈種（`面光` / `彩燈` / `Beam` / `其他`），未勾選的燈種可維持手動即時控制。
- **浮動播放控制列**：燈表播放或暫停於曲中時，畫面下方會疊加浮動列，可跨分頁隨時拖曳進度、暫停 / 繼續或「停止並釋放」。
- **燈具多選**：在「現場控制」按 `Ctrl` + 點擊可複選，`Shift` + 點擊可從起點連選到終點。
- **Beam 230W 7R**：軌道 7（閃爍 / 快門）預設 `0` 為關閉快門；調亮無光束時可按警示列「一鍵開啟快門」或「定位開光（開啟快門）」。
- **範例燈表**：下載 repo 內的 [`docs/examples/pay-money-to-my-pain-home.dmxtimeline.json`](examples/README.md) 即可直接載入 22 個 Cue 的完整動態燈表範例。

---

## 7. macOS 版本

請參閱 [macOS 安裝與使用指南](macos-setup.md)（免安裝 Zadig / USB 驅動，提供 Universal `.dmg`）。
