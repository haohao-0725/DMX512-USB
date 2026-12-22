# scripts/

repo 維護腳本（PowerShell，Windows）。

| 腳本 | 用途 |
| --- | --- |
| [setup-hooks.ps1](setup-hooks.ps1) | 啟用 `.githooks/`，設定 `merge.ff=false` |

執行方式：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\<name>.ps1
```

腳本內容維持 ASCII（Windows PowerShell 5.1 對無 BOM 的 UTF-8 支援不佳）。
