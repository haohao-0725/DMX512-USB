# macOS 安裝與使用指南

本軟體在 macOS 上透過純 Rust `nusb` 直接存取原生 **IOKit** 與 **CYL-6602 USB-DMX512**（`VID 0x2008` / `PID 0x1066`）通訊，**不需要安裝 Zadig 或任何額外 USB 驅動程式**。

---

## 1. 系統需求與下載

- 支援 **macOS 11.0 Big Sur 以上**（**Universal Binary**，同時原生支援 Apple Silicon M1–M4 與 Intel Mac）。
- 前往本 repo 的 GitHub [Releases](https://github.com/haohao-0725/DMX512-USB/releases) 頁面，下載最新版本的 **`DMX512-USB_<版本>_universal.dmg`**。

---

## 2. 安裝與解除未簽章提示（只需做一次）

因個人開源專案目前尚未購買 Apple Developer ID 簽章與公證（Notarization），首次開啟會出現「無法打開，因為無法驗證開發者」或「已損毀」提示，這是 macOS Gatekeeper 的正常機制。

1. 打開下載的 `.dmg`，將 **`DMX512-USB.app`** 拖曳到 **`Applications`（應用程式）** 資料夾。
2. 選擇以下任一種方式放行首次開啟：
   - **方法 A（推薦，最快）**：打開「終端機（Terminal）」，執行：
     ```bash
     xattr -cr /Applications/DMX512-USB.app
     ```
     完成後即可從「啟動台」或「應用程式」正常雙擊開啟。
   - **方法 B（圖形介面）**：先嘗試開啟一次 `DMX512-USB.app`（點「取消」或「完成」關閉警告），再到 **「系統設定」→「隱私權與安全性」**，往下滑找到「已阻擋使用 DMX512-USB」，點選 **「仍要打開」** 並輸入密碼確認。

---

## 3. 連接 CYL-6602 與現場操作

1. 直接用 USB 線將 **CYL-6602** 接上 Mac（若透過 Type-C 轉接頭，建議使用穩定供電的轉接器或 Hub）。
2. 開啟 `DMX512-USB`，頂列狀態應顯示 **綠燈 `CYL-6602`**。
   - `[已驗證]` `v0.5.1` 已於 Apple Silicon Mac（`AppleT8103USBXHCI` 經 USB 2.1 Hub）實測免驅動自動連線，實測約 **`35 fps`**（Windows 約 `39 fps`，皆接近標準 DMX512 線路 `44 fps` 上限；此連線修正為通用 macOS IOKit 機制，適用所有支援的 Apple Silicon / Intel Mac）。
3. **快速上手操作**：
   - **空白鍵**：全域播放 / 暫停時間碼燈表（焦點在輸入框或按鈕時會自動略過）。
   - **覆蓋軌道**：在「時間碼與 3D」工具列勾選本曲燈表要接管的燈種（`面光` / `彩燈` / `Beam` / `其他`），未勾選的燈種可維持手動即時控制。
   - **浮動播放控制列**：燈表播放或暫停於曲中時，畫面下方會疊加浮動列，可跨分頁隨時拖曳進度、暫停 / 繼續或「停止並釋放」。
   - **燈具多選**：在「現場控制」按 `Cmd` + 點擊可複選，`Shift` + 點擊可從起點連選到終點。
   - **Beam 230W 7R**：軌道 7（閃爍 / 快門）預設 `0` 為關閉快門；調亮無光束時可按警示列「一鍵開啟快門」或「定位開光（開啟快門）」。

---

## 4. 平板 LAN 多點觸控遙控設定

1. 讓 Mac 與平板連上**同一個 Wi-Fi 路由器**，或開啟 Mac 的 Wi-Fi 熱點。
2. 第一次啟動時，macOS 可能會詢問「是否允許尋找區域網路上的裝置」或防火牆允許傳入連線（TCP **`17412`**），請點選 **「允許」**。
3. 切換到軟體內的「**場次與連線**」分頁（若先開軟體才連 Wi-Fi，按 **「重新偵測 IP」**）。
4. 在平板瀏覽器打開顯示的網址：`http://<Mac區網IP>:17412/remote`。

---

## 5. 音訊輸出注意事項（macOS WKWebView）

- 在「**時間碼與 3D**」載入 MP3 / WAV / M4A / OGG 後，波形 peaks 會嵌入 `*.dmxtimeline.json`；本機音訊僅在當次開啟時播放，切換分頁不會中斷。
- macOS 的 WKWebView 對網頁 `setSinkId`（指定外接音訊介面，例如 EVO4）的支援度較 Windows WebView2 受限；**建議直接於 macOS「系統設定 → 聲音 → 輸出」（或按住 `Option` 點選右上角喇叭圖示）切換預設輸出裝置**。

---

## 6. 硬體安全提醒

- `[已驗證]` **CYL-6602 本體無實際電氣隔離**（USB 電源與 DMX 輸出共地）。正式演出或接到大型燈具系統時，強烈建議於 XLR 輸出端串接**光耦隔離 DMX 分路器（Opto-Splitter）**。
- `[已驗證]` 原裝 CYL-6602 內部排線可能存在極性反相；如接燈沒反應或亂閃，請參閱 [hardware/cyl-6602/](../hardware/cyl-6602/README.md)。
- 軟體啟動預設為全黑（blackout），正常關閉前會自動送出 blackout。
