# apps/android/

Android App，透過 USB OTG 直接驅動 CYL-6602，不需要電腦。

- 需先驗證 Android USB Host API 的 `controlTransfer()` 能控制裝置
- 與 core 共用邏輯的方式取決於 [ADR-0003](../../docs/adr/0003-tech-stack.md)

狀態：尚未開始（Phase 6）。
