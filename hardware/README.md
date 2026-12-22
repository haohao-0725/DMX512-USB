# hardware/

硬體知識庫。每台裝置一個子資料夾，所有跟這台實體裝置有關的資料都放在一起：照片、零件、電路分析、USB 協定、抓包、原廠檔案。

| 裝置 | 說明 | 狀態 |
| --- | --- | --- |
| [cyl-6602/](cyl-6602/README.md) | CYL-6602 USB-DMX512 介面（主要目標硬體） | Phase 0：辨識中 |

## 每台裝置資料夾的標準結構

```
<device>/
├── README.md            # 摘要：規格、外部接口、已知事實、文件索引
├── components.md        # 零件表（IC 型號、用途、datasheet）
├── circuit.md           # 電路區塊分析
├── usb-protocol.md      # 通訊協定（已驗證 / 推測分開標記）
├── usb-descriptors.md   # USB descriptor 實測結果（Phase 0 產出）
├── photos/              # 照片，檔名有編號與內容描述
├── captures/            # USB 抓包、邏輯分析儀波形等原始資料
└── vendor/              # 原廠驅動、軟體、說明書（歸檔用）
```

通用協定（DMX512 本身）放在 [docs/protocols/](../docs/protocols/dmx512.md)，不放這裡。
