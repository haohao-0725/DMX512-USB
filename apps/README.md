# apps/

使用者介面。每種介面一個子資料夾，只負責組裝 `core/` 與 `drivers/`、處理 UI 與設定。

| 資料夾 | 介面 | Phase |
| --- | --- | --- |
| [cli/](cli/README.md) | 命令列，測試與腳本用 | 1 |
| [desktop/](desktop/README.md) | 桌面主程式：live 控制、燈庫、timeline | 3–4 |
| [remote-web/](remote-web/README.md) | 平板瀏覽器遙控（Wi-Fi 區網） | 5 |
| [android/](android/README.md) | Android App，USB OTG 直連 | 6 |

UI 規則見 [AGENTS.md](AGENTS.md)。
