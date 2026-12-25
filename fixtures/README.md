# fixtures/

燈庫：燈具定義檔（JSON，帶 `schemaVersion: 1`）。

- Schema：[schema/fixture.schema.json](schema/fixture.schema.json)
- 預設內建三款社團常用燈具：

| 檔案 | 燈具 | Channel 數 | 備註 |
| --- | --- | --- | --- |
| [generic/wash-2ch.json](generic/wash-2ch.json) | 面光燈 2ch | 2 | 亮度、閃爍 |
| [generic/par-rgbw-8ch.json](generic/par-rgbw-8ch.json) | RGBW 彩光燈 8ch | 8 | 亮度、紅、綠、藍、白、閃爍、自動變色速度、變色巨集（`discrete-rgbw` 分區固定色燈珠） |
| [generic/beam-230w-7r-16ch.json](generic/beam-230w-7r-16ch.json) | Beam 230W 7R 16ch | 16 | 常見 Sharpy 風格標準 16ch 配置（實燈接入後可微調） |

桌面軟體內可直接新增、編輯、刪除自訂燈庫，支援獨立匯入／匯出 `*.dmxfixture.json`（向下相容不含 `kind` 的舊式 JSON），並可將常用燈具保存至本機個人燈庫目錄跨場次共用。
