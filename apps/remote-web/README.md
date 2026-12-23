# apps/remote-web/

平板多點觸控遙控介面。依 [ADR-0004](../../docs/adr/0004-remote-control-strategy.md)，為了避免複製貼上並確保桌面與平板共用同一套元件與 WebSocket 狀態流，平板視圖（`/remote`）直接實作於 [apps/desktop/src/views/RemoteView.tsx](../desktop/src/views/RemoteView.tsx)，並由桌面端內嵌的 `axum` HTTP / WebSocket server 同源提供（預設埠 `17412`）。

- 觸控元件 ≥ `44 px`、推桿寬 ≥ `48 px`（Pointer Events 依 `pointerId` 追蹤 + `touch-action: none`）
- 斷線時筆電端持續維持 DMX 輸出；重連立即同步完整快照

狀態：Phase 3 已整合完成（[SPEC-0004](../../docs/specs/SPEC-0004-desktop-and-lan-remote.md)）。
