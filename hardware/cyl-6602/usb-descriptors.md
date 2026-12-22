# CYL-6602 USB Descriptors

實測日期：2026-12-22。來源：Windows `Get-PnpDeviceProperty` 與 `USBHUB3` IOCTL 唯讀查詢（見 [研究紀錄](../../docs/research/2026-12-22-cyl6602-phase0-analysis.md)）。

## Device Descriptor

| 欄位 | 值 | 說明 | 可信度 |
| --- | --- | --- | --- |
| `bcdUSB` | `0x0110` | USB 1.1 | [已驗證] |
| 連線速度 | Low Speed | 1.5 Mbit/s（`speed=0`） | [已驗證] |
| `bDeviceClass` | `0xFF` | Vendor Specific | [已驗證] |
| `bDeviceSubClass` | `0x00` | — | [已驗證] |
| `bDeviceProtocol` | `0x00` | — | [已驗證] |
| `bMaxPacketSize0` | `8` | EP0 max packet size 8 bytes | [已驗證] |
| `idVendor` | `0x2008` | — | [已驗證] |
| `idProduct` | `0x1066` | — | [已驗證] |
| `bcdDevice` | `0x0505` | `REV_0505` | [已驗證] |
| `iManufacturer` | `1` | 預期 `"Sun-light"`（`USB-DMX.dll` 比對值；hub IOCTL 回 `ERR 31`） | [待確認] |
| `iProduct` | `2` | Windows `BusReportedDeviceDesc` 回報 `"USBDMX512"`（`USB-DMX.dll` 比對值同；hub IOCTL 回 `ERR 31`） | [已驗證]（經 PnP） |
| `iSerialNumber` | `3` | `"USB-DMX512001"`（UTF-16LE 原始讀取） | [已驗證] |
| `bNumConfigurations` | `1` | — | [已驗證] |

## Configuration / Interface Descriptor

原始 bytes（18 bytes）：

```text
09 02 12 00 01 01 00 80 fa
09 04 00 00 00 00 00 00 00
```

| 欄位 | 值 | 說明 | 可信度 |
| --- | --- | --- | --- |
| `wTotalLength` | `18` | 僅含 config + interface descriptor | [已驗證] |
| `bNumInterfaces` | `1` | — | [已驗證] |
| `bConfigurationValue` | `1` | — | [已驗證] |
| `bmAttributes` | `0x80` | Bus powered | [已驗證] |
| `bMaxPower` | `0xFA`（500 mA） | 宣告值（實際功耗未量測） | [已驗證] |
| Interface 0 `bAlternateSetting` | `0` | — | [已驗證] |
| Interface 0 `bNumEndpoints` | `0` | **只有 EP0 control transfer** | [已驗證] |
| Interface 0 `bInterfaceClass` | `0x00` | — | [已驗證] |
| Interface 0 `bInterfaceSubClass` | `0x00` | — | [已驗證] |
| Interface 0 `bInterfaceProtocol` | `0x00` | — | [已驗證] |

## Windows PnP 資訊

| 項目 | 值 |
| --- | --- |
| `InstanceId` | `USB\VID_2008&PID_1066\USB-DMX512001` |
| `HardwareIds` | `USB\VID_2008&PID_1066&REV_0505`, `USB\VID_2008&PID_1066` |
| `CompatibleIds` | `USB\Class_00&SubClass_00&Prot_00`, `USB\Class_00&SubClass_00`, `USB\Class_00` |
| 綁定 driver | 無（Problem Code `28`；原廠 `.inf` 為 `libusb-win32 1.2.2.0`） |
