# 架構

狀態：**Accepted**（對應 [ADR-0003](adr/0003-tech-stack.md) 與 [ADR-0004](adr/0004-remote-control-strategy.md)）。

## 技術棧對應

| 層 | 技術 |
| --- | --- |
| `core/` | 純 Rust library crate（零 IO、假時鐘可測） |
| `drivers/` | Rust traits（`dmx-driver-api`）+ `cyl-6602`（`nusb`）+ `simulator` |
| `apps/cli/` | Rust binary crate |
| `apps/desktop/` | Tauri 2（`src-tauri` 內嵌引擎與 `axum` LAN HTTP/WebSocket）+ React / TypeScript / Vite / Tailwind |
| `apps/remote-web/` | 與桌面共用 React UI 觸控視圖，由 `axum` 同源提供給平板瀏覽器 |

## 分層

```mermaid
flowchart TD
  subgraph UI["apps/（使用者介面）"]
    DESK["desktop"]
    WEB["remote-web（平板瀏覽器）"]
    AND["android"]
    CLI["cli"]
  end

  subgraph CORE["core/（純邏輯，無 IO）"]
    SHOW["show model<br/>patch / fixtures / cues"]
    PROG["programmer<br/>live 手動控制"]
    PLAY["playback<br/>cue list / timeline"]
    TC["timecode<br/>時間來源抽象"]
    MERGE["merger<br/>HTP / LTP / grand master"]
  end

  subgraph OUT["drivers/（輸出後端）"]
    CYL["cyl-6602（USB）"]
    SIM["simulator"]
    NET["artnet / sacn（未來）"]
  end

  FIX[("fixtures/<br/>燈庫資料")]

  DESK --> CORE
  WEB -->|"區網 API"| DESK
  AND --> CORE
  CLI --> CORE
  FIX --> SHOW
  SHOW --> PROG
  SHOW --> PLAY
  TC --> PLAY
  PROG --> MERGE
  PLAY --> MERGE
  MERGE -->|"每幀 512 bytes × N universe"| OUT
```

## 原則

1. **Engine 是唯一事實來源**。所有 UI 都只是檢視與指令來源。
2. **Core 無 IO**。時間、檔案、硬體都從外部注入，因此可以完整測試、可以搬到 Android。
3. **輸出迴圈獨立**。固定頻率送出 merger 的結果，不等待 UI。
4. **Driver 可替換**。所有輸出後端實作同一個介面；開發時用 simulator。
5. **資料格式人類可讀**。燈庫與 show 檔用文字格式（JSON / YAML 等），帶 schema 版本號，可以 diff、可以讓 agent 編輯。

## 輸出介面草案

語言無關的描述，實作時依技術棧調整語法，但語意不變：

```text
interface DmxOutput {
  id: string                      // e.g. "cyl-6602:<serial-or-port>"
  name: string                    // human readable
  capabilities: {
    universes: int                // 此裝置可輸出的 universe 數
    maxFps: float                 // 實測上限
    mirroredPorts: int            // 同一 universe 鏡像到幾個實體接口
  }

  open() -> Result
  close() -> Result               // MUST send blackout before closing
  writeUniverse(universe: int, data: bytes[512]) -> Result
  status() -> { state: connected | disconnected | error, lastError?, measuredFps }
}

interface DmxOutputProvider {
  scan() -> list<DeviceInfo>      // enumerate attached devices
  create(info: DeviceInfo) -> DmxOutput
}
```

- `writeUniverse` 只負責把一幀送出去，**頻率由 engine 的輸出迴圈決定**。
- driver 內部若需要拆成多個 USB transfer（例如 low-speed 裝置），由 driver 自己處理。
- driver 失敗時回傳錯誤，不得 throw 到輸出迴圈外造成整個 engine 停止。

## 部署拓樸

```mermaid
flowchart LR
  subgraph A["A：電腦 + 平板遙控"]
    PC1["PC（engine + desktop UI）"] -->|USB| D1["CYL-6602"]
    TAB["平板瀏覽器"] -->|"Wi-Fi 區網"| PC1
  end
  subgraph B["B：Android 單機"]
    PH["Android（engine + UI）"] -->|"USB OTG"| D2["CYL-6602"]
  end
```

拓樸 A 優先（Phase 5），拓樸 B 之後（Phase 6）。決策紀錄見 [ADR-0004](adr/0004-remote-control-strategy.md)。
