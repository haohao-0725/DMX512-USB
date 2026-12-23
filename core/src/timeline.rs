//! Pure timecode, cue list, and timeline data types (zero IO).

use serde::{Deserialize, Serialize};

/// Supported SMPTE timecode frame rates.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TimecodeFps {
    Fps24,
    Fps25,
    Fps2997Df,
    #[default]
    Fps30,
}

impl TimecodeFps {
    pub const fn nominal_fps(self) -> u32 {
        match self {
            Self::Fps24 => 24,
            Self::Fps25 => 25,
            Self::Fps2997Df | Self::Fps30 => 30,
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Fps24 => "24 fps",
            Self::Fps25 => "25 fps",
            Self::Fps2997Df => "29.97 df",
            Self::Fps30 => "30 fps",
        }
    }
}

/// Abstract time source feeding the playback engine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TimeSource {
    #[default]
    Internal,
    Audio,
    Ltc,
    Mtc,
}

/// A single cue entry belonging to a show's cue list / timeline.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Cue {
    pub id: String,
    pub number: f32,
    pub name: String,
    pub scene_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timecode_ms: Option<u64>,
    #[serde(default)]
    pub fade_ms: u64,
    #[serde(default)]
    pub delay_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

/// Formats integer milliseconds into SMPTE `HH:MM:SS:FF` (or `HH:MM:SS;FF` for 29.97 drop-frame).
pub fn format_timecode(time_ms: u64, fps: TimecodeFps) -> String {
    match fps {
        TimecodeFps::Fps24 | TimecodeFps::Fps25 | TimecodeFps::Fps30 => {
            let rate = fps.nominal_fps() as u64;
            let total_frames = (time_ms * rate) / 1000;
            let ff = total_frames % rate;
            let total_secs = total_frames / rate;
            let ss = total_secs % 60;
            let mm = (total_secs / 60) % 60;
            let hh = total_secs / 3600;
            format!("{hh:02}:{mm:02}:{ss:02}:{ff:02}")
        }
        TimecodeFps::Fps2997Df => {
            // Exact SMPTE 29.97 drop-frame: drop frame numbers 0 and 1 at the start
            // of every minute except minutes divisible by 10.
            let frames_per_min = 1798u64; // 30*60 - 2
            let frames_per_10_min = 17_982u64; // 30*600 - 18
            let raw_frames = ((time_ms as f64) * 30_000.0 / 1001.0 / 1000.0).floor() as u64;
            let ten_min_blocks = raw_frames / frames_per_10_min;
            let rem = raw_frames % frames_per_10_min;
            let adjusted = if rem < 2 {
                raw_frames + 18 * ten_min_blocks
            } else {
                raw_frames + 18 * ten_min_blocks + 2 * ((rem - 2) / frames_per_min)
            };
            let ff = adjusted % 30;
            let ss = (adjusted / 30) % 60;
            let mm = (adjusted / 1800) % 60;
            let hh = adjusted / 108_000;
            format!("{hh:02}:{mm:02}:{ss:02};{ff:02}")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_non_drop_timecodes_accurately() {
        assert_eq!(format_timecode(0, TimecodeFps::Fps30), "00:00:00:00");
        assert_eq!(format_timecode(1500, TimecodeFps::Fps30), "00:00:01:15");
        assert_eq!(format_timecode(1500, TimecodeFps::Fps24), "00:00:01:12");
        assert_eq!(format_timecode(1200, TimecodeFps::Fps25), "00:00:01:05");
        assert_eq!(format_timecode(3_661_000, TimecodeFps::Fps30), "01:01:01:00");
    }

    #[test]
    fn formats_drop_frame_boundary_accurately() {
        // 1800th real frame (~60.06s at 29.97fps) drops frames 00 and 01 -> 00:01:00;02.
        let ms_at_1800 = ((1800.0_f64 * 1001.0) / 30.0).ceil() as u64;
        assert_eq!(format_timecode(ms_at_1800, TimecodeFps::Fps2997Df), "00:01:00;02");

        // 17982nd real frame (~600.0s) lands on minute 10 without dropping -> 00:10:00;00.
        let ms_at_10min = ((17_982.0_f64 * 1001.0) / 30.0).ceil() as u64;
        assert_eq!(format_timecode(ms_at_10min, TimecodeFps::Fps2997Df), "00:10:00;00");
    }
}
