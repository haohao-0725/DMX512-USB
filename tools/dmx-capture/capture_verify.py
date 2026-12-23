"""DMX512 capture and protocol verifier using nanoDLA (sigrok-cli fx2lafw).

Captures packed binary samples via sigrok-cli, detects DMX512 BREAK / MAB /
mark-between-slots / stop bits, decodes every slot (start code + up to 512
channels), verifies ANSI E1.11 timing requirements, and optionally drives
CYL-6602 through tools/usb-probe/probe.py for closed-loop hardware verification.

See docs/protocols/dmx512.md and hardware/cyl-6602/usb-protocol.md.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import numpy as np

DEFAULT_SIGROK_PATHS = [
    Path(r"Z:\VScode\nanoDLA\runtime\sigrok-cli\sigrok-cli.exe"),
    Path(r"C:\Program Files\sigrok\sigrok-cli\sigrok-cli.exe"),
    Path(r"C:\Program Files (x86)\sigrok\sigrok-cli\sigrok-cli.exe"),
]

# ANSI E1.11 (DMX512-A) timing specs (microseconds)
MIN_BREAK_TX_US = 92.0
MIN_BREAK_RX_US = 88.0
MIN_MAB_TX_US = 12.0
MIN_MAB_RX_US = 8.0
MIN_BREAK_TO_BREAK_US = 1204.0
MAX_UPDATE_INTERVAL_MS = 1250.0
NOMINAL_BIT_US = 4.0  # 250 kbps


@dataclass
class DmxFrame:
    break_start_s: float
    break_us: float
    mab_us: float
    start_code: int
    slots: list[int]
    framing_errors: int
    frame_end_s: float
    break_to_break_us: float | None = None


def resolve_sigrok_cli() -> Path:
    env_path = os.environ.get("SIGROK_CLI")
    if env_path and Path(env_path).is_file():
        return Path(env_path)
    which = shutil.which("sigrok-cli")
    if which:
        return Path(which)
    for p in DEFAULT_SIGROK_PATHS:
        if p.is_file():
            return p
    raise FileNotFoundError(
        "sigrok-cli.exe not found. Set SIGROK_CLI or install sigrok-cli."
    )


def capture_raw(
    sigrok_cli: Path,
    channels: list[str],
    samplerate_hz: int,
    duration_ms: float,
    save_path: Path | None = None,
) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    rate_str = f"{samplerate_hz // 1_000_000}m" if samplerate_hz % 1_000_000 == 0 else f"{samplerate_hz}"
    samples = max(2, int(round(samplerate_hz * duration_ms / 1000.0)))

    with tempfile.TemporaryDirectory(prefix="dmx_cap_") as tmp:
        out_file = save_path if save_path else (Path(tmp) / "capture.bin")
        if save_path:
            save_path.parent.mkdir(parents=True, exist_ok=True)
        cmd = [
            str(sigrok_cli),
            "--driver", "fx2lafw",
            "--config", f"samplerate={rate_str}",
            "--samples", str(samples),
            "--channels", ",".join(channels),
            "--output-format", "binary",
            "--output-file", str(out_file),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=15)
        if res.returncode != 0:
            raise RuntimeError(f"sigrok-cli failed: {(res.stderr or res.stdout).strip()}")
        raw = out_file.read_bytes()

    marker = raw.find(b"FRAME-")
    if marker >= 0:
        raw = raw[:marker]
    packed = np.frombuffer(raw, dtype=np.uint8)
    if packed.size == 0:
        raise RuntimeError("No samples captured.")

    # sigrok binary output packs requested channels tightly into LSB-first bits!
    # Wait: verify against fx2lafw behavior — when D0,D1 are passed, bit0=D0, bit1=D1.
    # For safety when non-contiguous channels are passed, map by position vs bit index:
    # In Z:\VScode\nanoDLA\src\nanodla\acquisition.py, bit index = D<n> index!
    by_ch: dict[str, np.ndarray] = {}
    for ch in channels:
        bit = int(ch[1:])
        by_ch[ch] = ((packed >> bit) & 1).astype(np.uint8, copy=False)
    return packed, by_ch


def _state_at(edge_idx: np.ndarray, edge_val: np.ndarray, idx: int, init: int) -> int:
    pos = int(np.searchsorted(edge_idx, idx, side="right")) - 1
    return init if pos < 0 else int(edge_val[pos])


def deglitch_stream(samples: np.ndarray, samplerate_hz: int, min_pulse_us: float) -> tuple[np.ndarray, int]:
    """Remove pulses shorter than min_pulse_us (e.g. ringing bounces at edges)."""
    if min_pulse_us <= 0:
        return samples, 0
    min_samps = max(1, int(round(min_pulse_us * samplerate_hz / 1_000_000.0)))
    out = samples.copy()
    removed = 0
    while True:
        diff = np.diff(out.astype(np.int8))
        edges = np.flatnonzero(diff != 0) + 1
        if edges.size < 2:
            break
        starts = np.concatenate(([0], edges))
        ends = np.concatenate((edges, [out.size]))
        lengths = ends - starts
        short_idxs = [i for i in range(1, len(lengths) - 1) if lengths[i] <= min_samps]
        if not short_idxs:
            break
        for i in short_idxs:
            out[starts[i]:ends[i]] = out[starts[i] - 1]
            removed += 1
    return out, removed


def decode_dmx_stream(
    samples: np.ndarray,
    samplerate_hz: int,
    *,
    inverted: bool = False,
    deglitch_us: float = 0.0,
) -> tuple[list[DmxFrame], dict[str, float]]:
    """Decode DMX512 frames from a digital stream (0/1).

    If inverted=False, expects normal non-inverted TTL/A polarity:
    idle=1, BREAK=0 (>= 80 us), MAB=1 (>= 4 us), UART 250 kbps 8N2.
    """
    sig = (1 - samples) if inverted else samples
    glitches_removed = 0
    if deglitch_us > 0:
        sig, glitches_removed = deglitch_stream(sig, samplerate_hz, deglitch_us)
    dt_us = 1_000_000.0 / samplerate_hz
    diff = np.diff(sig.astype(np.int8))
    edges = np.flatnonzero(diff != 0) + 1
    if edges.size < 4:
        return [], {"edges": float(edges.size), "high_pct": float(np.mean(sig) * 100.0)}

    vals = sig[edges]
    # Run-length encoding of (start_idx, length_samples, level)
    starts = np.concatenate(([0], edges))
    ends = np.concatenate((edges, [sig.size]))
    lengths = ends - starts
    levels = np.concatenate(([int(sig[0])], vals))

    # Find BREAK pulses: low runs >= 75 us (use slightly lower threshold to catch out-of-spec BREAKs)
    min_break_samples = int(round(75.0 / dt_us))
    # Skip index 0 if the capture started mid-BREAK
    break_run_indices = [
        i for i in range(1, len(levels) - 1)
        if levels[i] == 0 and lengths[i] >= min_break_samples and levels[i + 1] == 1
    ]

    frames: list[DmxFrame] = []
    bit_samps = samplerate_hz / 250_000.0  # e.g. 16.0 @ 4 MHz, 32.0 @ 8 MHz

    for bi in break_run_indices:
        break_start = int(starts[bi])
        break_us = float(lengths[bi] * dt_us)
        mab_idx = bi + 1
        mab_start = int(starts[mab_idx])
        mab_us = float(lengths[mab_idx] * dt_us)

        # Next falling edge after MAB is the start bit of slot 0 (Start Code)
        cur_run = mab_idx + 1
        if cur_run >= len(levels):
            continue
        cursor = int(starts[cur_run])  # should be falling edge (level==0)
        slot_bytes: list[int] = []
        framing_err = 0
        last_end = cursor

        for _ in range(513):  # start code + up to 512 slots
            # Advance to next falling edge (start bit) from cursor if currently high
            while cur_run < len(levels) and levels[cur_run] == 1:
                # Stop if idle gap before next byte is huge (>= 100 us) or another BREAK follows
                cur_run += 1
            if cur_run >= len(levels):
                break
            b_start = int(starts[cur_run])
            # Stop if this low pulse is the next BREAK
            if lengths[cur_run] >= min_break_samples:
                break
            # Sample start bit center
            sb_pos = int(round(b_start + 0.5 * bit_samps))
            if b_start + int(round(10.5 * bit_samps)) >= sig.size:
                break  # truncated at end of capture

            val = 0
            for b in range(8):
                pos = int(round(b_start + (1.5 + b) * bit_samps))
                if sig[pos]:
                    val |= 1 << b
            stop1 = int(sig[int(round(b_start + 9.5 * bit_samps))])
            stop2 = int(sig[int(round(b_start + 10.5 * bit_samps))])
            if not (stop1 == 1 and stop2 == 1):
                framing_err += 1
            slot_bytes.append(val)
            last_end = b_start + int(round(11.0 * bit_samps))

            # Advance cur_run past last_end - 0.5*bit_samps to find next start bit falling edge
            search_from = b_start + int(round(10.0 * bit_samps))
            while cur_run < len(levels) and ends[cur_run] <= search_from:
                cur_run += 1
            # Ensure we move to the next falling edge strictly after the stop bits start
            if cur_run < len(levels) and levels[cur_run] == 0:
                cur_run += 1
            # If next high run is short (MTBF/MTBP), loop will skip it; if it spans into end, done.
            if cur_run < len(levels) and levels[cur_run] == 1 and lengths[cur_run] >= min_break_samples * 5:
                break

        if not slot_bytes:
            continue
        frames.append(
            DmxFrame(
                break_start_s=break_start / samplerate_hz,
                break_us=break_us,
                mab_us=mab_us,
                start_code=slot_bytes[0],
                slots=slot_bytes[1:],
                framing_errors=framing_err,
                frame_end_s=last_end / samplerate_hz,
            )
        )

    for i in range(1, len(frames)):
        frames[i].break_to_break_us = (frames[i].break_start_s - frames[i - 1].break_start_s) * 1e6

    stats = {
        "edges": float(edges.size),
        "high_pct": float(np.mean(sig) * 100.0),
        "raw_high_pct": float(np.mean(samples) * 100.0),
        "duration_ms": samples.size * dt_us / 1000.0,
        "frames": float(len(frames)),
        "glitches_removed": float(glitches_removed),
    }
    return frames, stats


def summarize_frames(label: str, frames: list[DmxFrame], stats: dict[str, float], inverted: bool) -> None:
    pol = "inverted (e.g. XLR 2 / B)" if inverted else "normal (e.g. XLR 3 / A)"
    print(f"--- {label} [{pol}] ---")
    g_note = f"  glitches_filtered={int(stats['glitches_removed'])}" if stats.get("glitches_removed") else ""
    print(
        f"  edges={int(stats['edges'])}  raw_high={stats.get('raw_high_pct', stats['high_pct']):.2f}%  "
        f"decoded_frames={len(frames)}  capture={stats.get('duration_ms', 0):.1f} ms{g_note}"
    )
    if not frames:
        print("  NO DMX512 FRAMES DETECTED")
        return

    breaks = [f.break_us for f in frames]
    mabs = [f.mab_us for f in frames]
    b2bs = [f.break_to_break_us for f in frames if f.break_to_break_us is not None]
    lens = [len(f.slots) for f in frames]
    scs = sorted(set(f.start_code for f in frames))
    ferrs = sum(f.framing_errors for f in frames)

    print(f"  BREAK: min={min(breaks):.1f} us  avg={sum(breaks)/len(breaks):.1f} us  max={max(breaks):.1f} us  (TX spec >= 92 us)")
    print(f"  MAB:   min={min(mabs):.1f} us  avg={sum(mabs)/len(mabs):.1f} us  max={max(mabs):.1f} us  (TX spec >= 12 us)")
    if b2bs:
        avg_b2b = sum(b2bs) / len(b2bs)
        print(
            f"  B2B:   min={min(b2bs):.1f} us  avg={avg_b2b:.1f} us  max={max(b2bs):.1f} us  "
            f"-> {1e6 / avg_b2b:.2f} fps  (spec >= 1204 us)"
        )
    print(f"  Slots: min={min(lens)} max={max(lens)}  StartCodes={[hex(x) for x in scs]}  FramingErrors={ferrs}")

    # Print first 12 channels and non-zero channels of the last complete frame
    last = frames[-1]
    head = " ".join(f"{v:02x}" for v in last.slots[:12])
    nonzero = [(i + 1, v) for i, v in enumerate(last.slots) if v != 0]
    print(f"  Last frame ({len(last.slots)} slots) ch1..12: [{head}]")
    if nonzero:
        preview = ", ".join(f"ch{a}={v}({v:#04x})" for a, v in nonzero[:24])
        extra = f" ... (+{len(nonzero)-24} more)" if len(nonzero) > 24 else ""
        print(f"  Non-zero channels ({len(nonzero)}): {preview}{extra}")
    else:
        print("  Non-zero channels: NONE (all zero / blackout)")

    # Compliance checks
    checks = [
        ("BREAK >= 92 us (TX)", min(breaks) >= MIN_BREAK_TX_US),
        ("MAB >= 12 us (TX)", min(mabs) >= MIN_MAB_TX_US),
        ("Start code == 0x00", scs == [0]),
        ("Framing errors == 0", ferrs == 0),
        ("512 slots present", max(lens) == 512),
    ]
    if b2bs:
        checks.append(("B2B >= 1204 us", min(b2bs) >= MIN_BREAK_TO_BREAK_US))
        checks.append(("Update interval <= 1250 ms", max(b2bs) / 1000.0 <= MAX_UPDATE_INTERVAL_MS))
    print("  ANSI E1.11 checks: " + " | ".join(f"{name}: {'PASS' if ok else 'FAIL'}" for name, ok in checks))


def auto_decode(label: str, samples: np.ndarray, samplerate_hz: int) -> tuple[list[DmxFrame], bool]:
    fn, sn = decode_dmx_stream(samples, samplerate_hz, inverted=False)
    fi, si = decode_dmx_stream(samples, samplerate_hz, inverted=True)
    # Pick whichever polarity yields more valid frames (tie-break by fewer framing errors)
    score_n = (len(fn), -sum(f.framing_errors for f in fn), sum(len(f.slots) for f in fn))
    score_i = (len(fi), -sum(f.framing_errors for f in fi), sum(len(f.slots) for f in fi))
    if score_i > score_n:
        summarize_frames(label, fi, si, inverted=True)
        return fi, True
    summarize_frames(label, fn, sn, inverted=False)
    return fn, False


def main() -> int:
    ap = argparse.ArgumentParser(description="Capture and verify DMX512 signal with nanoDLA")
    ap.add_argument("--channels", default="D0,D1", help="Comma-separated channels (default: D0,D1)")
    ap.add_argument("--samplerate", type=int, default=4_000_000, help="Sample rate in Hz (default: 4000000)")
    ap.add_argument("--duration", type=float, default=200.0, help="Capture duration in ms (default: 200)")
    ap.add_argument("--save", type=Path, default=None, help="Optional path to save raw packed binary capture")
    ap.add_argument("--suite", action="store_true", help="Run full closed-loop CYL-6602 + nanoDLA test suite")
    args = ap.parse_args()

    sigrok_cli = resolve_sigrok_cli()
    channels = [c.strip() for c in args.channels.split(",") if c.strip()]

    if not args.suite:
        _, by_ch = capture_raw(sigrok_cli, channels, args.samplerate, args.duration, args.save)
        for ch in channels:
            auto_decode(ch, by_ch[ch], args.samplerate)
        return 0

    # Closed-loop suite driving CYL-6602 via tools/usb-probe/probe.py
    probe_dir = Path(__file__).resolve().parents[1] / "usb-probe"
    sys.path.insert(0, str(probe_dir))
    import probe  # type: ignore[import-not-found]

    paths = probe.discover_cyl6602_paths()
    if not paths:
        print("CYL-6602 WinUSB device not found.")
        return 1

    rand_byte = 0x3C
    with probe.WinUsbDevice(paths[0]) as dev:
        dev.set_ep0_timeout(2000)
        print("=== Handshake ===")
        if not probe.do_handshake(dev, rand_byte):
            print("Handshake failed!")
            return 2

        try:
            print("\n=== TEST 1: Blackout (all 0) ===")
            probe.send_range(dev, rand_byte, 0, bytes(512))
            time.sleep(0.08)
            _, by_ch = capture_raw(sigrok_cli, channels, args.samplerate, 180.0, args.save)
            invs = {}
            t1_frames = {}
            for ch in channels:
                fr, inv = auto_decode(ch, by_ch[ch], args.samplerate)
                invs[ch] = inv
                t1_frames[ch] = fr

            print("\n=== TEST 2: Known 512-byte pattern ===")
            pattern = bytearray(512)
            expected = {1: 255, 2: 128, 3: 64, 4: 17, 5: 85, 6: 170, 7: 1, 8: 254, 100: 42, 256: 123, 512: 233}
            for addr, val in expected.items():
                pattern[addr - 1] = val
            probe.send_range(dev, rand_byte, 0, bytes(pattern))
            time.sleep(0.08)
            _, by_ch2 = capture_raw(sigrok_cli, channels, args.samplerate, 150.0, None)
            t2_frames = {}
            for ch in channels:
                fr, inv = decode_dmx_stream(by_ch2[ch], args.samplerate, inverted=invs[ch])
                summarize_frames(ch, fr, {"edges": 0, "duration_ms": 150.0, "high_pct": float(np.mean(by_ch2[ch])*100)}, inv)
                t2_frames[ch] = fr
                if fr:
                    last = fr[-1].slots
                    mismatches = [
                        (i + 1, pattern[i], last[i])
                        for i in range(min(512, len(last)))
                        if pattern[i] != last[i]
                    ]
                    print(f"  Pattern verify ({ch}): {'PASS (all 512 exact match!)' if not mismatches else f'FAIL ({len(mismatches)} mismatches, first 5: {mismatches[:5]})'}")

            # Check OUT1 vs OUT2 mirror match & timing skew
            if len(channels) >= 2:
                c0, c1 = channels[0], channels[1]
                s0 = (1 - by_ch2[c0]) if invs[c0] else by_ch2[c0]
                s1 = (1 - by_ch2[c1]) if invs[c1] else by_ch2[c1]
                equal_pct = float(np.mean(s0 == s1) * 100.0)
                print(f"  Mirror check ({c0} vs {c1}, polarity-normalized): {equal_pct:.3f}% sample-identical")

            print("\n=== TEST 3: Non-zero wIndex partial write (start_index=4 -> ch5..8) ===")
            probe.send_range(dev, rand_byte, 4, bytes([0x11, 0x22, 0x33, 0x44]))
            time.sleep(0.08)
            _, by_ch3 = capture_raw(sigrok_cli, channels, args.samplerate, 120.0, None)
            expected3 = bytearray(pattern)
            expected3[4:8] = bytes([0x11, 0x22, 0x33, 0x44])
            fr3, _ = decode_dmx_stream(by_ch3[channels[0]], args.samplerate, inverted=invs[channels[0]])
            if fr3:
                last3 = fr3[-1].slots
                mm = [(i + 1, expected3[i], last3[i]) for i in range(min(512, len(last3))) if expected3[i] != last3[i]]
                print(f"  ch1..10: {[last3[i] for i in range(10)]}")
                print(f"  Partial write verify: {'PASS (exact match!)' if not mm else f'MISMATCHES ({len(mm)}, first 6: {mm[:6]})'}")

            print("\n=== TEST 4: Wrong bRequest (0x02 instead of 0x3e) ===")
            dev.control_transfer(0x40, 0x02, 4, 0, bytes([99, 99, 99, 99]))
            time.sleep(0.08)
            _, by_ch4 = capture_raw(sigrok_cli, channels, args.samplerate, 100.0, None)
            fr4, _ = decode_dmx_stream(by_ch4[channels[0]], args.samplerate, inverted=invs[channels[0]])
            if fr4:
                print(f"  ch1..6 after wrong bRequest(0x02): {fr4[-1].slots[:6]}  (expected unchanged: {list(expected3[:6])})")

            print("\n=== TEST 5: uDMX-style SetSingleChannel (bRequest=rand^0x01, ch1=77) ===")
            dev.control_transfer(0x40, rand_byte ^ 0x01, 77, 0, b"")
            time.sleep(0.08)
            _, by_ch5 = capture_raw(sigrok_cli, channels, args.samplerate, 100.0, None)
            fr5, _ = decode_dmx_stream(by_ch5[channels[0]], args.samplerate, inverted=invs[channels[0]])
            if fr5:
                print(f"  ch1..6 after SetSingleChannel(ch1=77): {fr5[-1].slots[:6]}  (ch1 was {fr4[-1].slots[0] if fr4 else '?'})")

            print("\n=== TEST 6: Re-verify refresh without USB updates (autonomous hold) ===")
            time.sleep(0.5)
            _, by_ch6 = capture_raw(sigrok_cli, channels, args.samplerate, 120.0, None)
            fr6, _ = decode_dmx_stream(by_ch6[channels[0]], args.samplerate, inverted=invs[channels[0]])
            print(f"  Frames after 0.5 s idle (no USB traffic): {len(fr6)} frames; ch1..6={fr6[-1].slots[:6] if fr6 else '?'}")

        finally:
            print("\n=== Cleanup: Blackout & verify ===")
            probe.send_range(dev, rand_byte, 0, bytes(512))
            time.sleep(0.08)
            _, by_ch_end = capture_raw(sigrok_cli, channels, args.samplerate, 100.0, None)
            fr_end, _ = decode_dmx_stream(by_ch_end[channels[0]], args.samplerate, inverted=invs[channels[0]])
            if fr_end:
                nz = [(i + 1, v) for i, v in enumerate(fr_end[-1].slots) if v != 0]
                print(f"  Blackout verify: {'PASS (all 512 zeros)' if not nz else f'FAIL ({nz[:5]})'}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
