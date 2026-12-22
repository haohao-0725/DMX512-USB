# vendor/

原廠提供的驅動、軟體、說明書歸檔索引。

- 大型檔案不進 git；本機原廠光碟副本放在 repo 根目錄的 `origin_data_ref/`（已加入 `.gitignore`，約 **569 MiB**）。
- 裡面包含第三方商業軟體安裝檔與序號文字檔，**切勿提交進 git 或對外分享**。

## `origin_data_ref/` 主要內容（本機）

| 路徑 | 類型 | 說明 / 版本 |
| --- | --- | --- |
| `hardware Driver/Sun-light.inf` | 驅動 INF | libusb-win32 `1.2.2.0`（2010-10-02），綁定 `USB\VID_2008&PID_1066` |
| `hardware Driver/{x86,amd64,ia64}/libusb0.*` | 驅動二進位 | libusb-win32 核心與使用者態函式庫（未在系統安裝） |
| `hardware Driver/Sun-light.cat` | 驅動簽章檔 | 僅 164 bytes，純文字佔位內容，**無數位簽章** |
| `Easy lighting control/USB-DMX.dll` | 原廠 DLL | 156,160 bytes，Borland C++，靜態分析已解出 `0x11` 握手與 `rand_byte ^ 0x02` 協定 |
| `Easy lighting control/Lighting control.exe` | 原廠小工具 | 69,632 bytes（未執行） |
| `Easy lighting control/Description.doc` | 說明書 | Easy lighting control 操作說明 |
| `CYL-6602中文说明.doc` / `CYL-6602.doc` | 說明書 | 宣稱光電隔離、支援 512 ch、列舉相容軟體與 Windows 98SE–7 |
| `Software/Martin Lightjockey/MartinUSB.dll` | 插件 DLL | 45,056 bytes，與 `USB-DMX.dll` 同協定，另有 `wIndex = start_index` 呼叫 |
| `Software/{For Avolites,For Daslight,For grandMA onPC,For LumiDesk,For Sunlite,FreeStyler,Martin Lightjockey}/` | 第三方套件 | 原廠附贈的各軟體安裝包與外掛（`FreeStyler/UDMX.dll` 等） |

datasheet PDF 若日後下載，放在 `vendor/datasheets/`（單檔 ≤ 5 MiB）。
