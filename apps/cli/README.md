# apps/cli/

命令列工具（crate：`dmx-cli`）。驗證 driver、基準測試與免硬體模擬輸出。

## 用法

```powershell
# 掃描裝置
cargo run -p dmx-cli -- devices

# 設定單一通道（預設結束前送 blackout）
cargo run -p dmx-cli -- set 1 128 --hold-ms 1500

# 設定連續通道
cargo run -p dmx-cli -- range 17 255 255 0 0 0 --hold-ms 1500

# 執行簡易跑燈與吞吐基準測試
cargo run -p dmx-cli -- chase --start 1 --count 8 --steps 16 --step-ms 150
cargo run -p dmx-cli -- bench --frames 100

# 免硬體模擬模式
cargo run -p dmx-cli -- --simulator bench --frames 20
```

狀態：Phase 1 完成（[SPEC-0002](../../docs/specs/SPEC-0002-core-and-drivers.md)）。
