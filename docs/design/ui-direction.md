# UI 方向

所有 UI（desktop、remote-web、android）共用的設計方向。以 [unslop](../../.agents/skills/unslop/SKILL.md)（Damir Sokolovsky，CC BY 4.0）為基礎，加上燈光控台的現場需求。

**做任何 UI 前**：讀本檔 → 讀 unslop 的 `SKILL.md` 與 `references/tokens.md`、`references/signs.md`、`references/cjk.md` → 動手 → 用 unslop 的 checklist 自我審查。

## Direction（unslop 的五行）

| 項目 | 內容 |
| --- | --- |
| **Product** | 讓一個人在小型演出中，既能依時間碼事先排好燈光，也能在現場隨時手動接手的燈光控制工具 |
| **Character** | 準確、沉著、帶一點劇場的溫度 |
| **World** | 劇場控台席：黑暗中的控台、推桿、貼在推桿下方手寫的白膠帶、色紙（gel）樣本、時間碼讀數 |
| **Moments** | 1）燈具預覽：每顆燈的色塊以**實際輸出值**上色，這是畫面上唯一大量用色的地方　2）timeline：音訊波形與 cue 的對位 |
| **Signature** | 「膠帶標籤」：推桿、燈具、群組名稱以類似控台 scribble strip 的淺色標籤呈現，全產品一致使用，其他地方不用 |

這是起點，不是定案；第一次實作 UI 時可以跟使用者確認後調整，調整後更新本表。

## 控台的現場規則（優先於一般美學）

1. **暗色為預設**。控台席很暗，亮面會干擾視線與觀眾。中性灰階（unslop 的 graphite ramp），不要偏藍或偏紫。
2. **Blackout 與 grand master 永遠可見**，任何畫面都能一步觸及，不被對話框遮住。
3. **GO 是唯一的主要強調色按鈕**。強調色只用在 GO、目前選取、正在執行的 cue。
4. **顏色只代表意義**：燈具實際顏色、live / 錯誤狀態。介面裝飾不用色。
5. **輸出狀態誠實**：顯示的數值就是正在送出的值。裝置斷線要立即且明顯地顯示，不能讓人以為燈還在受控。
6. **觸控尺寸**：平板上可操作元件 ≥ 44 px；推桿寬 ≥ 48 px；相鄰的危險按鈕之間要有間距。
7. **防誤觸**：會清空或大幅改變輸出的操作（清除 programmer、release all）需要按住或二次確認；GO 不需要。
8. **數字**：DMX 值、時間碼、位址一律 tabular 等寬數字（mono）。DMX 值可切換 0–255 / 0–100%。
9. **零延遲回饋**：推桿與按鈕回應不加動畫延遲；動畫只用於輔助理解（例如 cue 進度），不用於裝飾。
10. **字體**：介面為繁體中文時使用為 CJK 設計的字體（例如 Noto Sans TC），`lang="zh-Hant"`，全形標點，依 unslop `cjk.md` 的字重與行高規則。

## 禁止（節錄自 unslop，控台情境特別容易犯的）

- 紫藍漸層、發光邊框、彩色陰影、霓虹
- emoji 當圖示或標籤
- 全大寫加寬字距的標籤（`CHANNELS`、`LIVE`）
- 每張卡片一樣大、一樣格式的「儀表板」排版
- 不斷閃爍 / 呼吸的元素（除了真正代表即時狀態的指示，例如 DMX 輸出心跳）
- 「AI-powered」、「✨ New」之類的徽章與 hype 文案

## 參考與授權

- unslop：https://github.com/heydamir/unslop，CC BY 4.0，作者 Damir Sokolovsky（[@heydamir](https://x.com/heydamir)）。本 repo 的副本在 `.agents/skills/unslop/`，保留原始授權與署名。
