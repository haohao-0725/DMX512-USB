# apps/desktop/

Tauri 2 桌面即時控台（`dmx-desktop`）：內建獨立 40 fps DMX 輸出執行緒、內嵌 `axum` LAN HTTP / WebSocket server，以及以 React / TypeScript / Tailwind CSS 實作的桌面與平板共用介面。

- 設計規範：[ui-direction.md](../../docs/design/ui-direction.md)（`unslop`）
- 規格：[SPEC-0004](../../docs/specs/SPEC-0004-desktop-and-lan-remote.md)

## 建置

```powershell
cd apps/desktop
npm install
npm run build
npm run tauri build -- --no-bundle   # 產出 target/release/dmx-desktop.exe
```

平板瀏覽器只需連上同一個 Wi-Fi 或筆電熱點，開啟桌面「場次與連線」頁面顯示的 `http://<LAN-IP>:17412/remote` 網址即可操作。

狀態：Phase 3 實作完成。
