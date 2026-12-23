//! Pure timecode, cue list, parametric FX engine, and timeline data types (zero IO).

use crate::address::DmxAddress;
use crate::fixture::{ChannelRole, FixtureDefinition};
use crate::merger::MergeLayer;
use crate::show::{FixtureGroup, PatchedFixture};
use serde::{Deserialize, Serialize};
use std::f32::consts::TAU;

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

/// Controls how `TimelineScope` selects which patched fixtures are driven by timeline cues/FX.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ScopeMode {
    /// Timeline drives every patched fixture.
    #[default]
    All,
    /// Timeline drives only fixtures belonging to `group_ids` or `fixture_ids`.
    Include,
    /// Timeline drives all fixtures except those in `group_ids` or `fixture_ids`.
    Exclude,
}

/// Dynamic fixture/group mask controlling which lights a timeline owns during playback.
/// Uncovered lights remain completely free for live manual control.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineScope {
    #[serde(default)]
    pub mode: ScopeMode,
    #[serde(default)]
    pub group_ids: Vec<String>,
    #[serde(default)]
    pub fixture_ids: Vec<String>,
}

impl TimelineScope {
    pub fn allows_fixture(&self, fixture_id: &str, groups: &[FixtureGroup]) -> bool {
        match self.mode {
            ScopeMode::All => true,
            ScopeMode::Include => self.matches_target(fixture_id, groups),
            ScopeMode::Exclude => !self.matches_target(fixture_id, groups),
        }
    }

    fn matches_target(&self, fixture_id: &str, groups: &[FixtureGroup]) -> bool {
        if self.fixture_ids.iter().any(|id| id == fixture_id) {
            return true;
        }
        groups.iter().any(|g| {
            self.group_ids.iter().any(|gid| gid == &g.id)
                && g.fixture_ids.iter().any(|fid| fid == fixture_id)
        })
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

/// Built-in parametric dynamic effect generators (inspired by grandMA3 Phasers / MagicQ FX / SoundSwitch).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FxKind {
    StaticColor,
    ColorCycle,
    ColorAlt,
    DimmerPulse,
    StrobeBurst,
    PanTiltSweep,
}

fn default_fx_intensity() -> u8 {
    255
}

fn default_fx_speed_ms() -> u64 {
    2_000
}

fn default_fx_strobe_hz() -> f32 {
    6.0
}

fn default_color_a() -> [u8; 4] {
    [255, 110, 0, 0]
}

fn default_color_b() -> [u8; 4] {
    [0, 200, 255, 0]
}

/// Parametric FX overlay triggered by a timeline Cue or standalone effect playback.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FxConfig {
    pub kind: FxKind,
    /// Empty list applies to all compatible patched fixtures.
    #[serde(default)]
    pub target_fixture_ids: Vec<String>,
    #[serde(default = "default_fx_speed_ms")]
    pub speed_ms: u64,
    /// `0.0` = unison, `1.0` = evenly distributed phase wave across fixtures.
    #[serde(default)]
    pub phase_spread: f32,
    #[serde(default = "default_color_a")]
    pub color_a: [u8; 4],
    #[serde(default = "default_color_b")]
    pub color_b: [u8; 4],
    #[serde(default = "default_fx_intensity")]
    pub intensity: u8,
    #[serde(default = "default_fx_strobe_hz")]
    pub strobe_hz: f32,
}

/// A single cue entry belonging to a show's cue list / timeline.
///
/// A cue can recall a static `sceneId`, launch a looping `chaseId`, and/or
/// run a parametric dynamic `fx` generator.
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
    pub chase_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fx: Option<FxConfig>,
    /// Multi-layer parametric FX stack evaluated in order on top of `fx` (SPEC-0007).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fx_layers: Vec<FxConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
}

impl Cue {
    /// Returns the combined FX layers in evaluation order (legacy `fx` first, then `fx_layers`).
    pub fn resolved_fx_layers(&self) -> Vec<FxConfig> {
        let mut out = Vec::with_capacity(self.fx_layers.len() + usize::from(self.fx.is_some()));
        if let Some(legacy) = &self.fx {
            out.push(legacy.clone());
        }
        out.extend(self.fx_layers.iter().cloned());
        out
    }
}

fn hsv_to_rgb(h: f32, s: f32, v: f32) -> (u8, u8, u8) {
    let h = h.rem_euclid(1.0) * 6.0;
    let i = h.floor() as i32;
    let f = h - i as f32;
    let p = v * (1.0 - s);
    let q = v * (1.0 - s * f);
    let t = v * (1.0 - s * (1.0 - f));
    let (r, g, b) = match i % 6 {
        0 => (v, t, p),
        1 => (q, v, p),
        2 => (p, v, t),
        3 => (p, q, v),
        4 => (t, p, v),
        _ => (v, p, q),
    };
    (
        (r * 255.0).round().clamp(0.0, 255.0) as u8,
        (g * 255.0).round().clamp(0.0, 255.0) as u8,
        (b * 255.0).round().clamp(0.0, 255.0) as u8,
    )
}

/// Evaluates a parametric [`FxConfig`] purely from `elapsed_ms` into `layer`.
pub fn evaluate_fx(
    fx: &FxConfig,
    elapsed_ms: u64,
    patch: &[PatchedFixture],
    library: &[FixtureDefinition],
    layer: &mut MergeLayer,
) {
    let targets: Vec<&PatchedFixture> = if fx.target_fixture_ids.is_empty() {
        patch.iter().collect()
    } else {
        patch
            .iter()
            .filter(|p| fx.target_fixture_ids.contains(&p.id))
            .collect()
    };
    if targets.is_empty() {
        return;
    }

    let speed = fx.speed_ms.max(100) as f32;
    let base_phase = (elapsed_ms as f32) / speed;
    let count = targets.len() as f32;

    for (idx, patched) in targets.iter().enumerate() {
        let Some(def) = library.iter().find(|d| d.id == patched.fixture_id) else {
            continue;
        };
        let Some(mode) = def.mode(&patched.mode_name) else {
            continue;
        };

        let offset_phase = if count > 1.0 {
            (idx as f32 / count) * fx.phase_spread.clamp(0.0, 1.0)
        } else {
            0.0
        };
        let phase = (base_phase + offset_phase).rem_euclid(1.0);

        let set_role = |layer: &mut MergeLayer, role: ChannelRole, val: u8| {
            for ch in &mode.channels {
                if ch.role == role {
                    if let Ok(addr) = patched.channel_address(ch.index) {
                        layer.set(addr, val);
                    }
                }
            }
        };

        match fx.kind {
            FxKind::StaticColor => {
                set_role(layer, ChannelRole::Dimmer, fx.intensity);
                if mode.channels.iter().any(|c| c.role == ChannelRole::Red) {
                    set_role(layer, ChannelRole::Red, fx.color_a[0]);
                    set_role(layer, ChannelRole::Green, fx.color_a[1]);
                    set_role(layer, ChannelRole::Blue, fx.color_a[2]);
                    set_role(layer, ChannelRole::White, fx.color_a[3]);
                }
                if mode.channels.iter().any(|c| c.role == ChannelRole::Pan) {
                    for ch in &mode.channels {
                        if ch.role == ChannelRole::Strobe {
                            if let Ok(addr) = patched.channel_address(ch.index) {
                                layer.set(addr, 105);
                            }
                        }
                    }
                }
            }
            FxKind::ColorCycle => {
                let (r, g, b) = hsv_to_rgb(phase, 1.0, 1.0);
                set_role(layer, ChannelRole::Dimmer, fx.intensity);
                set_role(layer, ChannelRole::Red, r);
                set_role(layer, ChannelRole::Green, g);
                set_role(layer, ChannelRole::Blue, b);
                set_role(layer, ChannelRole::White, 0);
            }
            FxKind::ColorAlt => {
                let blend = if phase < 0.5 { 0.0 } else { 1.0 };
                let mix = |a: u8, b: u8| ((a as f32) * (1.0 - blend) + (b as f32) * blend).round() as u8;
                set_role(layer, ChannelRole::Dimmer, fx.intensity);
                set_role(layer, ChannelRole::Red, mix(fx.color_a[0], fx.color_b[0]));
                set_role(layer, ChannelRole::Green, mix(fx.color_a[1], fx.color_b[1]));
                set_role(layer, ChannelRole::Blue, mix(fx.color_a[2], fx.color_b[2]));
                set_role(layer, ChannelRole::White, mix(fx.color_a[3], fx.color_b[3]));
            }
            FxKind::DimmerPulse => {
                let wave = 0.5 + 0.5 * (phase * TAU).sin();
                let val = (wave * fx.intensity as f32).round().clamp(0.0, 255.0) as u8;
                set_role(layer, ChannelRole::Dimmer, val);
                if mode.channels.iter().any(|c| c.role == ChannelRole::Red) {
                    set_role(layer, ChannelRole::Red, fx.color_a[0]);
                    set_role(layer, ChannelRole::Green, fx.color_a[1]);
                    set_role(layer, ChannelRole::Blue, fx.color_a[2]);
                    set_role(layer, ChannelRole::White, fx.color_a[3]);
                }
            }
            FxKind::StrobeBurst => {
                let hz = fx.strobe_hz.clamp(0.5, 25.0);
                let cycle_ms = 1000.0 / hz;
                let on = ((elapsed_ms as f32) + offset_phase * cycle_ms).rem_euclid(cycle_ms)
                    < (cycle_ms * 0.45);
                let dim = if on { fx.intensity } else { 0 };
                set_role(layer, ChannelRole::Dimmer, dim);
                if mode.channels.iter().any(|c| c.role == ChannelRole::Red) {
                    set_role(layer, ChannelRole::Red, if on { fx.color_a[0] } else { fx.color_b[0] });
                    set_role(layer, ChannelRole::Green, if on { fx.color_a[1] } else { fx.color_b[1] });
                    set_role(layer, ChannelRole::Blue, if on { fx.color_a[2] } else { fx.color_b[2] });
                    set_role(layer, ChannelRole::White, if on { fx.color_a[3] } else { fx.color_b[3] });
                }
            }
            FxKind::PanTiltSweep => {
                let pan = (127.0 + 70.0 * (phase * TAU).cos()).round().clamp(0.0, 255.0) as u8;
                let tilt = (127.0 + 55.0 * (phase * TAU).sin()).round().clamp(0.0, 255.0) as u8;
                if mode.channels.iter().any(|c| c.role == ChannelRole::Pan) {
                    set_role(layer, ChannelRole::Pan, pan);
                    set_role(layer, ChannelRole::Tilt, tilt);
                    set_role(layer, ChannelRole::Dimmer, fx.intensity);
                    // Ensure Beam shutter is open (105 on 230W 7R chart).
                    for ch in &mode.channels {
                        if ch.role == ChannelRole::Strobe {
                            if let Ok(addr) = patched.channel_address(ch.index) {
                                layer.set(addr, 105);
                            }
                        }
                    }
                }
            }
        }
    }

    // Touch unused import check safely when compiling minimal helpers.
    let _ = DmxAddress::MIN;
}

/// Evaluates multiple FX layers in order so later layers override earlier ones on shared channels.
pub fn evaluate_fx_layers(
    layers: &[FxConfig],
    elapsed_ms: u64,
    patch: &[PatchedFixture],
    library: &[FixtureDefinition],
    target_layer: &mut MergeLayer,
) {
    for fx in layers {
        evaluate_fx(fx, elapsed_ms, patch, library, target_layer);
    }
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
            let frames_per_min = 1798u64;
            let frames_per_10_min = 17_982u64;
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
    use crate::show::ShowFile;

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
        let ms_at_1800 = ((1800.0_f64 * 1001.0) / 30.0).ceil() as u64;
        assert_eq!(format_timecode(ms_at_1800, TimecodeFps::Fps2997Df), "00:01:00;02");

        let ms_at_10min = ((17_982.0_f64 * 1001.0) / 30.0).ceil() as u64;
        assert_eq!(format_timecode(ms_at_10min, TimecodeFps::Fps2997Df), "00:10:00;00");
    }

    #[test]
    fn fx_color_cycle_and_dimmer_pulse_vary_across_time_and_phase() {
        let show = ShowFile::default_club_show();
        let par_ids: Vec<String> = show
            .patch
            .iter()
            .filter(|p| p.fixture_id == "generic-par-rgbw-8ch")
            .map(|p| p.id.clone())
            .collect();
        let fx = FxConfig {
            kind: FxKind::ColorCycle,
            target_fixture_ids: par_ids,
            speed_ms: 1000,
            phase_spread: 0.5,
            color_a: [255, 0, 0, 0],
            color_b: [0, 0, 255, 0],
            intensity: 255,
            strobe_hz: 6.0,
        };
        let mut layer_t0 = MergeLayer::new("fx", 10);
        evaluate_fx(&fx, 0, &show.patch, &show.fixture_library, &mut layer_t0);
        let mut layer_t250 = MergeLayer::new("fx", 10);
        evaluate_fx(&fx, 250, &show.patch, &show.fixture_library, &mut layer_t250);
        // Par-1 red is addr 18 (index 17).
        assert_ne!(layer_t0.values[17], layer_t250.values[17]);
        // Phase spread means par-1 (addr 18) and par-5 (addr 50, index 49) differ at t=0.
        assert_ne!(layer_t0.values[17], layer_t0.values[49]);
    }
}
