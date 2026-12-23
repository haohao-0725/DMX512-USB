//! Pure protocol definitions for CYL-6602 (`VID 0x2008`, `PID 0x1066`).
//!
//! Verified on hardware against WinUSB and nanoDLA logic analyzer:
//! see `hardware/cyl-6602/usb-protocol.md`.

use dmx_driver_api::{DriverError, UNIVERSE_LEN};

pub const VENDOR_ID: u16 = 0x2008;
pub const PRODUCT_ID: u16 = 0x1066;

/// Vendor handshake control request (`bmRequestType = 0xC0`, IN).
pub const REQ_HANDSHAKE: u8 = 0x11;
pub const HANDSHAKE_VALUE: u16 = 0x3322;
pub const HANDSHAKE_INDEX_LOW: u16 = 0x0044;
pub const HANDSHAKE_LEN: u16 = 4;

/// XOR masks observed in the 4-byte handshake response `[r^B4, r^A4, r^5A, r^8A]`.
pub const HANDSHAKE_MASKS: [u8; 4] = [0xB4, 0xA4, 0x5A, 0x8A];

/// Avoid any `rand_byte` that yields opcode `0xF8` (legacy uDMX bootloader request).
pub const BOOTLOADER_OPCODE: u8 = 0xF8;
pub const SAFE_FALLBACK_RAND: u8 = 0x5A;

/// Returns a `rand_byte` guaranteed not to collide with bootloader opcode `0xF8`
/// for either range (`^ 0x02`) or single-channel (`^ 0x01`) writes.
pub const fn sanitize_rand_byte(raw: u8) -> u8 {
    if (raw ^ 0x02) == BOOTLOADER_OPCODE || (raw ^ 0x01) == BOOTLOADER_OPCODE {
        SAFE_FALLBACK_RAND
    } else {
        raw
    }
}

/// Computes `wIndex = (rand_byte << 8) | 0x44` for the `0x11` handshake.
pub const fn handshake_windex(rand_byte: u8) -> u16 {
    ((rand_byte as u16) << 8) | HANDSHAKE_INDEX_LOW
}

/// Computes `bRequest` for `SetChannelRange` (`rand_byte ^ 0x02`).
/// See `hardware/cyl-6602/usb-protocol.md#2a-setchannelrange-rand_byte--0x02`.
pub const fn range_request_code(rand_byte: u8) -> u8 {
    rand_byte ^ 0x02
}

/// Computes `bRequest` for `SetSingleChannel` (`rand_byte ^ 0x01`).
/// See `hardware/cyl-6602/usb-protocol.md#2b-setsinglechannel-rand_byte--0x01`.
pub const fn single_request_code(rand_byte: u8) -> u8 {
    rand_byte ^ 0x01
}

/// Verifies the 4-byte response from handshake `0x11`.
///
/// The original `USB-DMX.dll` checks `(resp[3] ^ rand_byte ^ 0x29) == 0xA3`,
/// which is equivalent to `resp[3] == rand_byte ^ 0x8A`.
pub fn verify_handshake_response(rand_byte: u8, resp: &[u8]) -> Result<(), DriverError> {
    if resp.len() != HANDSHAKE_LEN as usize {
        return Err(DriverError::HandshakeFailed(format!(
            "expected {} bytes, got {}",
            HANDSHAKE_LEN,
            resp.len()
        )));
    }
    if (resp[3] ^ rand_byte ^ 0x29) != 0xA3 {
        return Err(DriverError::HandshakeFailed(format!(
            "unexpected signature byte 0x{:02X} for rand=0x{:02X}",
            resp[3], rand_byte
        )));
    }
    Ok(())
}

/// Describes the minimal USB transfer needed to sync `current` with `previous`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FramePatch {
    NoChange,
    Single { index: u16, value: u8 },
    Range { start_index: u16, len: usize },
}

/// Computes the smallest update from `previous` to `current`.
pub fn compute_patch(previous: Option<&[u8; UNIVERSE_LEN]>, current: &[u8; UNIVERSE_LEN]) -> FramePatch {
    let Some(prev) = previous else {
        return FramePatch::Range {
            start_index: 0,
            len: UNIVERSE_LEN,
        };
    };

    let mut first_diff: Option<usize> = None;
    let mut last_diff: usize = 0;
    for (index, (&a, &b)) in prev.iter().zip(current.iter()).enumerate() {
        if a != b {
            if first_diff.is_none() {
                first_diff = Some(index);
            }
            last_diff = index;
        }
    }

    match first_diff {
        None => FramePatch::NoChange,
        Some(start) if start == last_diff => FramePatch::Single {
            index: start as u16,
            value: current[start],
        },
        Some(start) => FramePatch::Range {
            start_index: start as u16,
            len: last_diff - start + 1,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_blocks_bootloader_collisions() {
        assert_eq!(sanitize_rand_byte(0xFA), SAFE_FALLBACK_RAND);
        assert_eq!(sanitize_rand_byte(0xF9), SAFE_FALLBACK_RAND);
        assert_eq!(sanitize_rand_byte(0x3C), 0x3C);
    }

    #[test]
    fn handshake_matches_hardware_captures() {
        for (rand, expected) in [
            (0x00u8, [0xB4u8, 0xA4, 0x5A, 0x8A]),
            (0x3Cu8, [0x88, 0x98, 0x66, 0xB6]),
            (0xA5u8, [0x11, 0x01, 0xFF, 0x2F]),
        ] {
            assert_eq!(handshake_windex(rand), ((rand as u16) << 8) | 0x44);
            assert!(verify_handshake_response(rand, &expected).is_ok());
            assert_eq!(range_request_code(rand), rand ^ 0x02);
            assert_eq!(single_request_code(rand), rand ^ 0x01);
        }
        assert!(verify_handshake_response(0x3C, &[0, 0, 0, 0]).is_err());
        assert!(verify_handshake_response(0x3C, &[0xB6]).is_err());
    }

    #[test]
    fn patch_selects_no_change_single_or_range() {
        let mut prev = [0u8; UNIVERSE_LEN];
        let mut cur = [0u8; UNIVERSE_LEN];
        assert_eq!(compute_patch(None, &cur), FramePatch::Range { start_index: 0, len: 512 });
        assert_eq!(compute_patch(Some(&prev), &cur), FramePatch::NoChange);

        cur[4] = 77;
        assert_eq!(compute_patch(Some(&prev), &cur), FramePatch::Single { index: 4, value: 77 });

        prev[4] = 77;
        cur[4] = 10;
        cur[7] = 20;
        assert_eq!(compute_patch(Some(&prev), &cur), FramePatch::Range { start_index: 4, len: 4 });
    }
}
