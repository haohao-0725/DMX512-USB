"""Minimal WinUSB probe tool for CYL-6602 (VID 0x2008, PID 0x1066).

Uses only Python standard library + Windows built-in setupapi.dll / winusb.dll.
Defaults to read-only descriptor queries. Active requests require explicit flags.

See hardware/cyl-6602/usb-protocol.md and docs/specs/SPEC-0001-device-identification.md.
"""

from __future__ import annotations

import argparse
import ctypes
from ctypes import wintypes
import random
import struct
import sys
import time
import winreg

VID = 0x2008
PID = 0x1066
BOOTLOADER_CMD = 0xF8  # Never send (see hardware/AGENTS.md)

GENERIC_READ = 0x80000000
GENERIC_WRITE = 0x40000000
FILE_SHARE_READ = 0x00000001
FILE_SHARE_WRITE = 0x00000002
OPEN_EXISTING = 3
FILE_FLAG_OVERLAPPED = 0x40000000
DIGCF_PRESENT = 0x00000002
DIGCF_DEVICEINTERFACE = 0x00000010
INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value
SHORT_PACKET_TIMEOUT_MS = 2000


class GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", wintypes.DWORD),
        ("Data2", wintypes.WORD),
        ("Data3", wintypes.WORD),
        ("Data4", ctypes.c_ubyte * 8),
    ]

    @classmethod
    def from_str(cls, text: str) -> "GUID":
        cleaned = text.strip().strip("{}")
        parts = cleaned.split("-")
        if len(parts) != 5:
            raise ValueError(f"Invalid GUID: {text!r}")
        d1 = int(parts[0], 16)
        d2 = int(parts[1], 16)
        d3 = int(parts[2], 16)
        tail = bytes.fromhex(parts[3] + parts[4])
        arr = (ctypes.c_ubyte * 8)(*tail)
        return cls(d1, d2, d3, arr)


class SP_DEVICE_INTERFACE_DATA(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("InterfaceClassGuid", GUID),
        ("Flags", wintypes.DWORD),
        ("Reserved", ctypes.c_size_t),
    ]


class WINUSB_SETUP_PACKET(ctypes.Structure):
    _pack_ = 1
    _fields_ = [
        ("RequestType", ctypes.c_ubyte),
        ("Request", ctypes.c_ubyte),
        ("Value", ctypes.c_ushort),
        ("Index", ctypes.c_ushort),
        ("Length", ctypes.c_ushort),
    ]


class USB_INTERFACE_DESCRIPTOR(ctypes.Structure):
    _pack_ = 1
    _fields_ = [
        ("bLength", ctypes.c_ubyte),
        ("bDescriptorType", ctypes.c_ubyte),
        ("bInterfaceNumber", ctypes.c_ubyte),
        ("bAlternateSetting", ctypes.c_ubyte),
        ("bNumEndpoints", ctypes.c_ubyte),
        ("bInterfaceClass", ctypes.c_ubyte),
        ("bInterfaceSubClass", ctypes.c_ubyte),
        ("bInterfaceProtocol", ctypes.c_ubyte),
        ("iInterface", ctypes.c_ubyte),
    ]


class WinUsbDevice:
    def __init__(self, path: str) -> None:
        self.path = path
        self.k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        self.winusb = ctypes.WinDLL("winusb", use_last_error=True)
        self._configure_prototypes()

        self.dev_handle = self.k32.CreateFileW(
            path,
            GENERIC_READ | GENERIC_WRITE,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            None,
            OPEN_EXISTING,
            FILE_FLAG_OVERLAPPED,
            None,
        )
        if self.dev_handle == INVALID_HANDLE_VALUE:
            err = ctypes.get_last_error()
            raise OSError(err, f"CreateFileW failed on {path}: {ctypes.FormatError(err)}")

        self.usb_handle = wintypes.HANDLE()
        if not self.winusb.WinUsb_Initialize(self.dev_handle, ctypes.byref(self.usb_handle)):
            err = ctypes.get_last_error()
            self.k32.CloseHandle(self.dev_handle)
            raise OSError(err, f"WinUsb_Initialize failed: {ctypes.FormatError(err)}")

    def _configure_prototypes(self) -> None:
        self.k32.CreateFileW.argtypes = [
            wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p,
            wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE,
        ]
        self.k32.CreateFileW.restype = wintypes.HANDLE
        self.k32.CloseHandle.argtypes = [wintypes.HANDLE]
        self.k32.CloseHandle.restype = wintypes.BOOL

        self.winusb.WinUsb_Initialize.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.HANDLE)]
        self.winusb.WinUsb_Initialize.restype = wintypes.BOOL
        self.winusb.WinUsb_Free.argtypes = [wintypes.HANDLE]
        self.winusb.WinUsb_Free.restype = wintypes.BOOL
        self.winusb.WinUsb_ControlTransfer.argtypes = [
            wintypes.HANDLE, WINUSB_SETUP_PACKET, ctypes.c_void_p,
            wintypes.ULONG, ctypes.POINTER(wintypes.ULONG), ctypes.c_void_p,
        ]
        self.winusb.WinUsb_ControlTransfer.restype = wintypes.BOOL
        self.winusb.WinUsb_GetDescriptor.argtypes = [
            wintypes.HANDLE, ctypes.c_ubyte, ctypes.c_ubyte, ctypes.c_ushort,
            ctypes.c_void_p, wintypes.ULONG, ctypes.POINTER(wintypes.ULONG),
        ]
        self.winusb.WinUsb_GetDescriptor.restype = wintypes.BOOL
        self.winusb.WinUsb_QueryInterfaceSettings.argtypes = [
            wintypes.HANDLE, ctypes.c_ubyte, ctypes.POINTER(USB_INTERFACE_DESCRIPTOR),
        ]
        self.winusb.WinUsb_QueryInterfaceSettings.restype = wintypes.BOOL
        self.winusb.WinUsb_SetPipePolicy.argtypes = [
            wintypes.HANDLE, ctypes.c_ubyte, wintypes.ULONG, wintypes.ULONG, ctypes.c_void_p,
        ]
        self.winusb.WinUsb_SetPipePolicy.restype = wintypes.BOOL

    def set_ep0_timeout(self, timeout_ms: int) -> None:
        PIPE_TRANSFER_TIMEOUT = 0x03
        val = wintypes.ULONG(timeout_ms)
        self.winusb.WinUsb_SetPipePolicy(self.usb_handle, 0x00, PIPE_TRANSFER_TIMEOUT, ctypes.sizeof(val), ctypes.byref(val))

    def close(self) -> None:
        if getattr(self, "usb_handle", None):
            self.winusb.WinUsb_Free(self.usb_handle)
            self.usb_handle = None
        if getattr(self, "dev_handle", None) and self.dev_handle != INVALID_HANDLE_VALUE:
            self.k32.CloseHandle(self.dev_handle)
            self.dev_handle = None

    def __enter__(self) -> "WinUsbDevice":
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def get_descriptor(self, desc_type: int, index: int = 0, lang: int = 0, length: int = 255) -> bytes:
        buf = ctypes.create_string_buffer(length)
        transferred = wintypes.ULONG(0)
        ok = self.winusb.WinUsb_GetDescriptor(
            self.usb_handle, desc_type, index, lang, buf, length, ctypes.byref(transferred)
        )
        if not ok:
            err = ctypes.get_last_error()
            raise OSError(err, f"WinUsb_GetDescriptor(type={desc_type:#x}, idx={index}, lang={lang:#x}) failed: {ctypes.FormatError(err)}")
        return buf.raw[: transferred.value]

    def get_string(self, index: int, lang: int = 0x0409) -> str:
        raw = self.get_descriptor(0x03, index, lang, 255)
        if len(raw) < 2:
            return ""
        b_len = min(raw[0], len(raw))
        return raw[2:b_len].decode("utf-16le", errors="replace")

    def control_transfer(
        self,
        bm_request_type: int,
        b_request: int,
        w_value: int,
        w_index: int,
        data_or_len: bytes | int = 0,
    ) -> bytes:
        if b_request == BOOTLOADER_CMD:
            raise ValueError("Refusing to send forbidden bootloader command 0xF8")

        is_in = bool(bm_request_type & 0x80)
        if is_in:
            length = int(data_or_len)
            buf = ctypes.create_string_buffer(max(length, 1))
        else:
            payload = bytes(data_or_len) if isinstance(data_or_len, (bytes, bytearray)) else b""
            length = len(payload)
            buf = ctypes.create_string_buffer(payload, max(length, 1))

        pkt = WINUSB_SETUP_PACKET(bm_request_type, b_request, w_value, w_index, length)
        transferred = wintypes.ULONG(0)
        ok = self.winusb.WinUsb_ControlTransfer(
            self.usb_handle, pkt, buf, length, ctypes.byref(transferred), None
        )
        if not ok:
            err = ctypes.get_last_error()
            raise OSError(
                err,
                f"WinUsb_ControlTransfer(type={bm_request_type:#x}, req={b_request:#x}, "
                f"val={w_value:#x}, idx={w_index:#x}, len={length}) failed: {ctypes.FormatError(err)}",
            )
        return buf.raw[: transferred.value] if is_in else b""


def find_interface_guids_from_registry(vid: int, pid: int) -> list[str]:
    guids: list[str] = []
    enum_key_path = rf"SYSTEM\CurrentControlSet\Enum\USB\VID_{vid:04X}&PID_{pid:04X}"
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, enum_key_path) as base_key:
            i = 0
            while True:
                try:
                    instance = winreg.EnumKey(base_key, i)
                    i += 1
                except OSError:
                    break
                params_path = rf"{enum_key_path}\{instance}\Device Parameters"
                try:
                    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, params_path) as pkey:
                        for name in ("DeviceInterfaceGUIDs", "DeviceInterfaceGUID"):
                            try:
                                val, _ = winreg.QueryValueEx(pkey, name)
                            except FileNotFoundError:
                                continue
                            if isinstance(val, list):
                                guids.extend(v for v in val if v)
                            elif isinstance(val, str) and val:
                                guids.append(val)
                except FileNotFoundError:
                    continue
    except FileNotFoundError:
        pass
    # Deduplicate preserving order
    return list(dict.fromkeys(guids))


def find_device_paths_by_guid(guid_str: str, vid: int, pid: int) -> list[str]:
    setupapi = ctypes.WinDLL("setupapi", use_last_error=True)
    setupapi.SetupDiGetClassDevsW.argtypes = [ctypes.POINTER(GUID), wintypes.LPCWSTR, wintypes.HWND, wintypes.DWORD]
    setupapi.SetupDiGetClassDevsW.restype = wintypes.HANDLE
    setupapi.SetupDiEnumDeviceInterfaces.argtypes = [
        wintypes.HANDLE, ctypes.c_void_p, ctypes.POINTER(GUID), wintypes.DWORD,
        ctypes.POINTER(SP_DEVICE_INTERFACE_DATA),
    ]
    setupapi.SetupDiEnumDeviceInterfaces.restype = wintypes.BOOL
    setupapi.SetupDiGetDeviceInterfaceDetailW.argtypes = [
        wintypes.HANDLE, ctypes.POINTER(SP_DEVICE_INTERFACE_DATA),
        ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD), ctypes.c_void_p,
    ]
    setupapi.SetupDiGetDeviceInterfaceDetailW.restype = wintypes.BOOL
    setupapi.SetupDiDestroyDeviceInfoList.argtypes = [wintypes.HANDLE]
    setupapi.SetupDiDestroyDeviceInfoList.restype = wintypes.BOOL

    guid = GUID.from_str(guid_str)
    hdev = setupapi.SetupDiGetClassDevsW(ctypes.byref(guid), None, None, DIGCF_PRESENT | DIGCF_DEVICEINTERFACE)
    if hdev == INVALID_HANDLE_VALUE:
        return []

    target_token = f"vid_{vid:04x}&pid_{pid:04x}"
    paths: list[str] = []
    try:
        idx = 0
        while True:
            if_data = SP_DEVICE_INTERFACE_DATA()
            if_data.cbSize = ctypes.sizeof(SP_DEVICE_INTERFACE_DATA)
            if not setupapi.SetupDiEnumDeviceInterfaces(hdev, None, ctypes.byref(guid), idx, ctypes.byref(if_data)):
                break
            idx += 1

            req_size = wintypes.DWORD(0)
            setupapi.SetupDiGetDeviceInterfaceDetailW(hdev, ctypes.byref(if_data), None, 0, ctypes.byref(req_size), None)
            if req_size.value == 0:
                continue
            detail_buf = ctypes.create_string_buffer(req_size.value)
            # SP_DEVICE_INTERFACE_DETAIL_DATA_W.cbSize is 8 on 64-bit Windows, 6 on 32-bit
            cb_size = 8 if ctypes.sizeof(ctypes.c_void_p) == 8 else 6
            struct.pack_into("<I", detail_buf, 0, cb_size)
            if not setupapi.SetupDiGetDeviceInterfaceDetailW(
                hdev, ctypes.byref(if_data), detail_buf, req_size.value, None, None
            ):
                continue
            dev_path = ctypes.wstring_at(ctypes.addressof(detail_buf) + 4)
            if target_token in dev_path.lower():
                paths.append(dev_path)
    finally:
        setupapi.SetupDiDestroyDeviceInfoList(hdev)
    return paths


def discover_cyl6602_paths() -> list[str]:
    guids = find_interface_guids_from_registry(VID, PID)
    guids.append("{A5DCBF10-6530-11D2-901F-00C04FB951ED}")  # GUID_DEVINTERFACE_USB_DEVICE fallback
    paths: list[str] = []
    for g in dict.fromkeys(guids):
        paths.extend(find_device_paths_by_guid(g, VID, PID))
    return list(dict.fromkeys(paths))


def safe_rand_byte(requested: int | None) -> int:
    if requested is not None:
        val = requested & 0xFF
        if (val ^ 0x02) == BOOTLOADER_CMD:
            raise ValueError("rand_byte 0xFA is forbidden because (0xFA ^ 0x02) == 0xF8")
        return val
    while True:
        val = random.randint(0, 255)
        if (val ^ 0x02) != BOOTLOADER_CMD:
            return val


def do_handshake(dev: WinUsbDevice, rand_byte: int) -> bool:
    w_value = 0x3322
    w_index = ((rand_byte & 0xFF) << 8) | 0x44
    resp = dev.control_transfer(0xC0, 0x11, w_value, w_index, 4)
    expected = rand_byte ^ 0x8A
    ok = len(resp) == 4 and resp[3] == expected
    print(
        f"  handshake rand={rand_byte:#04x} wIndex={w_index:#06x} -> "
        f"resp={resp.hex(' ')} expected_resp3={expected:#04x} [{'OK' if ok else 'FAIL'}]"
    )
    return ok


def send_range(dev: WinUsbDevice, rand_byte: int, start_index: int, payload: bytes) -> None:
    count = len(payload)
    if not (1 <= count <= 512) or not (0 <= start_index <= 512 - count):
        raise ValueError(f"Invalid range start_index={start_index}, count={count}")
    b_req = rand_byte ^ 0x02
    dev.control_transfer(0x40, b_req, count, start_index, payload)


def dump_descriptors(dev: WinUsbDevice) -> None:
    raw_dev = dev.get_descriptor(0x01, 0, 0, 18)
    print(f"DeviceDescriptor ({len(raw_dev)} B): {raw_dev.hex(' ')}")
    _, _, bcd_usb, cls, sub, prot, max_pkt, vid, pid, bcd_dev, i_mfg, i_prod, i_ser, n_cfg = struct.unpack(
        "<BBHBBBBHHHBBBB", raw_dev
    )
    print(
        f"  bcdUSB={bcd_usb:#06x} class={cls:#04x}/{sub:#04x}/{prot:#04x} maxPkt0={max_pkt} "
        f"VID={vid:#06x} PID={pid:#06x} bcdDev={bcd_dev:#06x} numCfg={n_cfg}"
    )

    lang = 0x0409
    try:
        lang_raw = dev.get_descriptor(0x03, 0, 0, 64)
        print(f"String[0] LangIDs: {lang_raw.hex(' ')}")
        if len(lang_raw) >= 4:
            lang = struct.unpack_from("<H", lang_raw, 2)[0]
    except OSError as exc:
        print(f"String[0] LangIDs: ERROR {exc}")

    for label, idx in (("Manufacturer", i_mfg), ("Product", i_prod), ("Serial", i_ser)):
        if idx == 0:
            continue
        try:
            s = dev.get_string(idx, lang)
            print(f"  String[{idx}] {label} (lang={lang:#06x}): {s!r}")
        except OSError as exc:
            print(f"  String[{idx}] {label}: ERROR {exc}")

    raw_cfg = dev.get_descriptor(0x02, 0, 0, 64)
    print(f"ConfigDescriptor ({len(raw_cfg)} B): {raw_cfg.hex(' ')}")

    iface = USB_INTERFACE_DESCRIPTOR()
    if dev.winusb.WinUsb_QueryInterfaceSettings(dev.usb_handle, 0, ctypes.byref(iface)):
        print(
            f"  Interface 0 alt={iface.bAlternateSetting} endpoints={iface.bNumEndpoints} "
            f"class={iface.bInterfaceClass:#04x}/{iface.bInterfaceSubClass:#04x}/{iface.bInterfaceProtocol:#04x}"
        )


def parse_set_args(items: list[str]) -> list[tuple[int, int]]:
    pairs: list[tuple[int, int]] = []
    for item in items:
        addr_s, val_s = item.split("=", 1)
        addr = int(addr_s)
        val = int(val_s)
        if not (1 <= addr <= 512):
            raise ValueError(f"DMX address must be 1..512, got {addr}")
        if not (0 <= val <= 255):
            raise ValueError(f"DMX value must be 0..255, got {val}")
        pairs.append((addr, val))
    return pairs


def main() -> int:
    ap = argparse.ArgumentParser(description="Read-only-by-default WinUSB probe for CYL-6602")
    ap.add_argument("--handshake", action="store_true", help="Test 0xC0 / bRequest=0x11 challenge-response")
    ap.add_argument("--write", action="store_true", help="Send DMX frames (always sends blackout before exit)")
    ap.add_argument("--partial", action="store_true", help="With --write, test non-zero wIndex range write")
    ap.add_argument("--benchmark", type=int, default=0, metavar="N", help="With --write, time N full 512-byte frames")
    ap.add_argument("--set", action="append", default=[], metavar="ADDR=VAL", help="1-based DMX channel, e.g. --set 1=255")
    ap.add_argument("--hold", type=float, default=0.0, metavar="SEC", help="Hold frame for SEC seconds before blackout")
    ap.add_argument("--rand-byte", type=lambda s: int(s, 0), default=None, help="Override handshake rand_byte (0..255, not 0xFA)")
    args = ap.parse_args()

    paths = discover_cyl6602_paths()
    if not paths:
        print("CYL-6602 (VID_2008&PID_1066) WinUSB interface not found.")
        print("Bind WinUSB using Zadig first, then re-run this script.")
        return 1

    print(f"Found device path: {paths[0]}")
    with WinUsbDevice(paths[0]) as dev:
        dev.set_ep0_timeout(SHORT_PACKET_TIMEOUT_MS)
        print("\n=== Descriptors ===")
        dump_descriptors(dev)

        if not (args.handshake or args.write):
            return 0

        print("\n=== Handshake (bRequest=0x11) ===")
        test_rands = [safe_rand_byte(args.rand_byte)] if args.rand_byte is not None else [0x00, 0x3C, 0xA5]
        active_rand = test_rands[-1]
        all_ok = True
        for rb in test_rands:
            if not do_handshake(dev, rb):
                all_ok = False
        if not all_ok:
            print("Handshake failed; stopping before any write.")
            return 2

        if not args.write:
            return 0

        frame = bytearray(512)
        for addr, val in parse_set_args(args.set):
            frame[addr - 1] = val  # 1-based address -> 0-based index

        try:
            print(f"\n=== DMX Write (bRequest={active_rand ^ 0x02:#04x}, rand={active_rand:#04x}) ===")
            t0 = time.perf_counter()
            send_range(dev, active_rand, 0, bytes(frame))
            dt_ms = (time.perf_counter() - t0) * 1000.0
            print(f"  Full 512-byte frame sent in {dt_ms:.2f} ms")

            if args.partial:
                sub = bytes([0xAA, 0x55, 0xF0, 0x0F])
                send_range(dev, active_rand, 4, sub)
                print("  Partial write (start_index=4, count=4, data=aa 55 f0 0f) succeeded")
                # Restore requested frame after partial test
                send_range(dev, active_rand, 0, bytes(frame))

            if args.benchmark > 0:
                print(f"  Benchmarking {args.benchmark} full 512-byte frames...")
                t_start = time.perf_counter()
                for i in range(args.benchmark):
                    test_buf = bytearray(frame)
                    if not args.set:
                        test_buf[0] = i & 0xFF
                    send_range(dev, active_rand, 0, bytes(test_buf))
                total = time.perf_counter() - t_start
                fps = args.benchmark / total if total > 0 else 0.0
                print(f"  Sent {args.benchmark} frames in {total:.3f} s -> {total*1000/args.benchmark:.2f} ms/frame ({fps:.2f} fps)")

            if args.hold > 0:
                print(f"  Holding current frame for {args.hold:.1f} s...")
                time.sleep(args.hold)
        finally:
            print("  Sending blackout (512 zeros) before closing...")
            send_range(dev, active_rand, 0, bytes(512))

    return 0


if __name__ == "__main__":
    sys.exit(main())
