# DMX512-USB

替一台老舊的 **CYL-6602 USB-DMX512** 燈光介面從零打造軟體：driver、燈光控制引擎、桌面 GUI，以及平板 / Android 控制。

目標是同一套工具既能依時間碼預先排好燈表，也能在現場即時手動控制。

![CYL-6602](hardware/cyl-6602/photos/01-enclosure-top.jpg)

## 快速導覽

- 要做什麼、做到哪：[docs/roadmap.md](docs/roadmap.md)
- 為什麼要做：[docs/vision.md](docs/vision.md)
- 硬體資料：[hardware/cyl-6602/](hardware/cyl-6602/README.md)
- 所有文件索引：[docs/README.md](docs/README.md)
- 給 agent 的入口：[AGENTS.md](AGENTS.md)

## 第一次設定

```powershell
# 啟用 repo 內建的 git hooks（commit 訊息格式、保護 main）
powershell -ExecutionPolicy Bypass -File scripts\setup-hooks.ps1
```

## 狀態

Phase 0：硬體辨識中。技術棧尚未決定（[ADR-0003](docs/adr/0003-tech-stack.md)）。

## 第三方內容

- `.agents/skills/unslop/`：[unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky（[@heydamir](https://x.com/heydamir)），CC BY 4.0。
