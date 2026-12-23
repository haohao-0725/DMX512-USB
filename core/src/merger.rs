use crate::address::{DmxAddress, UNIVERSE_LEN};
use crate::universe::Universe;

/// Per-channel merge rule used when combining multiple output sources.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum MergeMode {
    /// Highest Takes Precedence — typically used for intensity / dimmer channels.
    #[default]
    Htp,
    /// Latest (or highest-priority) Takes Precedence — typically used for color, pan/tilt, control.
    Ltp,
}

/// A named source layer feeding into [`Merger`].
#[derive(Debug, Clone)]
pub struct MergeLayer {
    pub id: String,
    /// Higher priority wins for LTP channels when multiple layers set the same channel.
    pub priority: i32,
    pub values: [Option<u8>; UNIVERSE_LEN],
}

impl MergeLayer {
    pub fn new(id: impl Into<String>, priority: i32) -> Self {
        Self {
            id: id.into(),
            priority,
            values: [None; UNIVERSE_LEN],
        }
    }

    pub fn set(&mut self, address: DmxAddress, value: u8) {
        self.values[address.index()] = Some(value);
    }

    pub fn clear_channel(&mut self, address: DmxAddress) {
        self.values[address.index()] = None;
    }

    pub fn clear(&mut self) {
        self.values.fill(None);
    }
}

/// Linear channel fade tracked purely in integer milliseconds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fade {
    pub from: u8,
    pub to: u8,
    pub start_ms: u64,
    pub duration_ms: u64,
}

impl Fade {
    pub const fn new(from: u8, to: u8, start_ms: u64, duration_ms: u64) -> Self {
        Self {
            from,
            to,
            start_ms,
            duration_ms,
        }
    }

    pub fn value_at(&self, now_ms: u64) -> u8 {
        if self.duration_ms == 0 || now_ms >= self.start_ms.saturating_add(self.duration_ms) {
            return self.to;
        }
        if now_ms <= self.start_ms {
            return self.from;
        }
        let elapsed = (now_ms - self.start_ms) as u128;
        let duration = self.duration_ms as u128;
        let from = self.from as i128;
        let to = self.to as i128;
        let interpolated = from + ((to - from) * elapsed as i128) / duration as i128;
        interpolated.clamp(0, 255) as u8
    }

    pub fn is_complete(&self, now_ms: u64) -> bool {
        self.duration_ms == 0 || now_ms >= self.start_ms.saturating_add(self.duration_ms)
    }
}

/// Combines playback/programmer layers using HTP/LTP rules, then applies grand master and blackout.
#[derive(Debug, Clone)]
pub struct Merger {
    modes: [MergeMode; UNIVERSE_LEN],
    scale_by_master: [bool; UNIVERSE_LEN],
    grand_master: u8,
    blackout: bool,
}

impl Default for Merger {
    fn default() -> Self {
        Self {
            modes: [MergeMode::Htp; UNIVERSE_LEN],
            scale_by_master: [true; UNIVERSE_LEN],
            grand_master: 255,
            blackout: false,
        }
    }
}

impl Merger {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_mode(&mut self, address: DmxAddress, mode: MergeMode) {
        self.modes[address.index()] = mode;
    }

    pub fn mode(&self, address: DmxAddress) -> MergeMode {
        self.modes[address.index()]
    }

    /// Controls whether `grand_master` scales this channel (typically true for dimmers, false for pan/tilt/control).
    pub fn set_scaled_by_master(&mut self, address: DmxAddress, scaled: bool) {
        self.scale_by_master[address.index()] = scaled;
    }

    pub fn set_grand_master(&mut self, grand_master: u8) {
        self.grand_master = grand_master;
    }

    pub const fn grand_master(&self) -> u8 {
        self.grand_master
    }

    pub fn set_blackout(&mut self, blackout: bool) {
        self.blackout = blackout;
    }

    pub const fn blackout(&self) -> bool {
        self.blackout
    }

    /// Scales a DMX value by `grand_master` (`0..=255`) using rounded integer math.
    pub const fn apply_master(value: u8, grand_master: u8) -> u8 {
        (((value as u16) * (grand_master as u16) + 127) / 255) as u8
    }

    /// Merges playback layers using HTP/LTP, while allowing an explicit `programmer` override
    /// layer to take precedence on any channel the operator touches manually (so pulling a
    /// fader *down* below a playing cue works immediately instead of snapping back).
    pub fn merge_with_programmer(
        &self,
        playback_layers: &[&MergeLayer],
        programmer: &MergeLayer,
    ) -> Universe {
        if self.blackout {
            return Universe::blackout();
        }

        let mut out = self.merge(playback_layers);
        let bytes = out.as_bytes_mut();
        for (index, slot) in programmer.values.iter().enumerate() {
            if let Some(manual_val) = *slot {
                bytes[index] = if self.scale_by_master[index] {
                    Self::apply_master(manual_val, self.grand_master)
                } else {
                    manual_val
                };
            }
        }
        out
    }

    pub fn merge(&self, layers: &[&MergeLayer]) -> Universe {
        if self.blackout {
            return Universe::blackout();
        }

        let mut out = Universe::blackout();
        let bytes = out.as_bytes_mut();

        for index in 0..UNIVERSE_LEN {
            let merged = match self.modes[index] {
                MergeMode::Htp => {
                    let mut best: u8 = 0;
                    for layer in layers {
                        if let Some(value) = layer.values[index] {
                            if value > best {
                                best = value;
                            }
                        }
                    }
                    best
                }
                MergeMode::Ltp => {
                    let mut best_priority: Option<i32> = None;
                    let mut best_val: u8 = 0;
                    for layer in layers {
                        if let Some(value) = layer.values[index] {
                            match best_priority {
                                None => {
                                    best_priority = Some(layer.priority);
                                    best_val = value;
                                }
                                Some(prio) if layer.priority >= prio => {
                                    best_priority = Some(layer.priority);
                                    best_val = value;
                                }
                                _ => {}
                            }
                        }
                    }
                    best_val
                }
            };

            bytes[index] = if self.scale_by_master[index] {
                Self::apply_master(merged, self.grand_master)
            } else {
                merged
            };
        }

        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::{Clock, FakeClock};

    #[test]
    fn htp_grand_master_and_blackout_match_spec_ac2() {
        let ch1 = DmxAddress::new(1).unwrap();
        let mut a = MergeLayer::new("playback", 10);
        a.set(ch1, 100);
        let mut b = MergeLayer::new("programmer", 20);
        b.set(ch1, 200);

        let mut merger = Merger::new();
        merger.set_mode(ch1, MergeMode::Htp);
        merger.set_grand_master(128);

        let out = merger.merge(&[&a, &b]);
        assert_eq!(out.get(ch1), 100);

        merger.set_blackout(true);
        assert_eq!(merger.merge(&[&a, &b]).get(ch1), 0);
    }

    #[test]
    fn ltp_prefers_higher_priority_and_respects_master_flag() {
        let ch_pan = DmxAddress::new(81).unwrap();
        let mut base = MergeLayer::new("playback", 10);
        base.set(ch_pan, 200);
        let mut manual = MergeLayer::new("programmer", 50);
        manual.set(ch_pan, 40);

        let mut merger = Merger::new();
        merger.set_mode(ch_pan, MergeMode::Ltp);
        merger.set_scaled_by_master(ch_pan, false);
        merger.set_grand_master(128);

        // Even with lower priority passed later, higher priority wins.
        let out = merger.merge(&[&manual, &base]);
        assert_eq!(out.get(ch_pan), 40);
    }

    #[test]
    fn fade_interpolates_with_fake_clock() {
        let clock = FakeClock::new(1000);
        let fade = Fade::new(0, 200, clock.now_ms(), 1000);
        assert_eq!(fade.value_at(clock.now_ms()), 0);
        clock.advance_ms(500);
        assert_eq!(fade.value_at(clock.now_ms()), 100);
        assert!(!fade.is_complete(clock.now_ms()));
        clock.advance_ms(500);
        assert_eq!(fade.value_at(clock.now_ms()), 200);
        assert!(fade.is_complete(clock.now_ms()));
    }
}
