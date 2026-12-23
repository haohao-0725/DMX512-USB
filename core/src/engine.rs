//! Pure runtime lighting engine state machine with injected timestamps (zero IO).

use crate::address::{CoreError, DmxAddress, UniverseId, UNIVERSE_LEN};
use crate::fixture::{ChannelRole, FixtureDefinition};
use crate::merger::{Fade, MergeLayer, MergeMode, Merger};
use crate::show::{PatchedFixture, Scene, ShowFile};
use crate::timeline::{format_timecode, Cue, TimeSource, TimecodeFps};
use crate::universe::Universe;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Serializable view of the engine state pushed to desktop and tablet UIs.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineSnapshot {
    pub blackout: bool,
    pub grand_master: u8,
    pub auto_fade_enabled: bool,
    pub auto_fade_ms: u64,
    pub active_scene_id: Option<String>,
    pub active_chase_id: Option<String>,
    pub chase_step_index: usize,
    pub chase_interval_ms: Option<u64>,
    pub active_cue_id: Option<String>,
    pub timeline_playing: bool,
    pub timeline_position_ms: u64,
    pub timeline_duration_ms: u64,
    pub timecode_fps: TimecodeFps,
    pub timecode_formatted: String,
    pub time_source: TimeSource,
    /// Target positions requested by group faders (0–255).
    pub group_levels: BTreeMap<String, u8>,
    /// Actual live DMX output per channel (0–255, after slew fade, merge, master, and blackout).
    pub output_channels: Vec<u8>,
    /// Raw target values requested by manual controls (1-based address string -> 0–255).
    pub manual_targets: BTreeMap<u16, u8>,
    pub show: ShowFile,
}

#[derive(Debug, Clone)]
struct PendingCue {
    cue_id: String,
    scene_id: String,
    fade_ms: u64,
    fire_at_ms: u64,
}

/// Single source of truth for lighting state across CLI, desktop, and LAN remote clients.
pub struct EngineState {
    show: ShowFile,
    merger: Merger,
    playback: MergeLayer,
    programmer: MergeLayer,
    programmer_targets: [Option<u8>; UNIVERSE_LEN],
    programmer_actual: [Option<f32>; UNIVERSE_LEN],
    channel_slew_eligible: [bool; UNIVERSE_LEN],
    auto_fade_enabled: bool,
    auto_fade_ms: u64,
    last_tick_ms: Option<u64>,
    group_levels: BTreeMap<String, u8>,
    active_scene_id: Option<String>,
    active_chase_id: Option<String>,
    chase_step_index: usize,
    chase_last_step_ms: u64,
    chase_interval_override_ms: Option<u64>,
    active_fades: BTreeMap<u16, Fade>,
    active_cue_id: Option<String>,
    pending_cue: Option<PendingCue>,
    timeline_playing: bool,
    timeline_position_ms: u64,
    timeline_last_wall_ms: Option<u64>,
    time_source: TimeSource,
    current_frame: Universe,
}

impl EngineState {
    pub fn new(show: ShowFile) -> Self {
        let mut state = Self {
            show,
            merger: Merger::new(),
            playback: MergeLayer::new("playback", 10),
            programmer: MergeLayer::new("programmer", 50),
            programmer_targets: [None; UNIVERSE_LEN],
            programmer_actual: [None; UNIVERSE_LEN],
            channel_slew_eligible: [true; UNIVERSE_LEN],
            auto_fade_enabled: false,
            auto_fade_ms: 2_000,
            last_tick_ms: None,
            group_levels: BTreeMap::new(),
            active_scene_id: None,
            active_chase_id: None,
            chase_step_index: 0,
            chase_last_step_ms: 0,
            chase_interval_override_ms: None,
            active_fades: BTreeMap::new(),
            active_cue_id: None,
            pending_cue: None,
            timeline_playing: false,
            timeline_position_ms: 0,
            timeline_last_wall_ms: None,
            time_source: TimeSource::Internal,
            current_frame: Universe::blackout(),
        };
        state.rebuild_merger_rules();
        state.reset_group_levels();
        state
    }

    pub fn with_default_club_show() -> Self {
        Self::new(ShowFile::default_club_show())
    }

    pub fn show(&self) -> &ShowFile {
        &self.show
    }

    pub fn set_show(&mut self, show: ShowFile) -> Result<(), CoreError> {
        show.validate()?;
        self.show = show;
        self.playback.clear();
        self.programmer.clear();
        self.programmer_targets = [None; UNIVERSE_LEN];
        self.programmer_actual = [None; UNIVERSE_LEN];
        self.active_fades.clear();
        self.active_scene_id = None;
        self.active_chase_id = None;
        self.chase_step_index = 0;
        self.chase_interval_override_ms = None;
        self.active_cue_id = None;
        self.pending_cue = None;
        self.timeline_playing = false;
        self.timeline_position_ms = 0;
        self.timeline_last_wall_ms = None;
        self.rebuild_merger_rules();
        self.reset_group_levels();
        self.recompute_frame();
        Ok(())
    }

    fn reset_group_levels(&mut self) {
        self.group_levels.clear();
        for group in &self.show.groups {
            self.group_levels.insert(group.id.clone(), 0);
        }
    }

    fn rebuild_merger_rules(&mut self) {
        let mut merger = Merger::new();
        merger.set_grand_master(self.merger.grand_master());
        merger.set_blackout(self.merger.blackout());
        let mut slew = [true; UNIVERSE_LEN];

        for patched in &self.show.patch {
            if patched.universe != UniverseId::FIRST {
                continue;
            }
            if let Some(def) = self.show.find_fixture_def(&patched.fixture_id) {
                if let Some(mode) = def.mode(&patched.mode_name) {
                    for ch in &mode.channels {
                        if let Ok(addr) = patched.channel_address(ch.index) {
                            merger.set_mode(
                                addr,
                                if ch.is_htp() {
                                    MergeMode::Htp
                                } else {
                                    MergeMode::Ltp
                                },
                            );
                            merger.set_scaled_by_master(addr, ch.role.scaled_by_grand_master());
                            // Slew intensity and color channels smoothly; keep discrete control/strobe instant.
                            slew[addr.index()] = matches!(
                                ch.role,
                                ChannelRole::Dimmer
                                    | ChannelRole::Red
                                    | ChannelRole::Green
                                    | ChannelRole::Blue
                                    | ChannelRole::White
                                    | ChannelRole::Amber
                                    | ChannelRole::Uv
                                    | ChannelRole::Generic
                            );
                        }
                    }
                }
            }
        }
        self.merger = merger;
        self.channel_slew_eligible = slew;
    }

    pub fn set_blackout(&mut self, blackout: bool) {
        self.merger.set_blackout(blackout);
        self.recompute_frame();
    }

    pub fn set_grand_master(&mut self, grand_master: u8) {
        self.merger.set_grand_master(grand_master);
        self.recompute_frame();
    }

    pub fn set_auto_fade(&mut self, enabled: bool, full_travel_ms: u64) {
        self.auto_fade_enabled = enabled;
        self.auto_fade_ms = full_travel_ms.clamp(100, 15_000);
        if !enabled {
            // Snap actual programmer outputs to their target positions immediately.
            for index in 0..UNIVERSE_LEN {
                if let Some(target) = self.programmer_targets[index] {
                    self.programmer_actual[index] = Some(target as f32);
                    let addr = DmxAddress::from_index(index).expect("valid index");
                    self.programmer.set(addr, target);
                }
            }
            self.recompute_frame();
        }
    }

    pub const fn auto_fade_enabled(&self) -> bool {
        self.auto_fade_enabled
    }

    pub const fn auto_fade_ms(&self) -> u64 {
        self.auto_fade_ms
    }

    fn write_programmer_target(&mut self, address: DmxAddress, value: u8) {
        let index = address.index();
        self.programmer_targets[index] = Some(value);
        self.active_fades.remove(&address.value());

        if !self.auto_fade_enabled || !self.channel_slew_eligible[index] {
            self.programmer_actual[index] = Some(value as f32);
            self.programmer.set(address, value);
        } else if self.programmer_actual[index].is_none() {
            // Start ramping from the channel's current live output so it chases smoothly.
            let seed = self.playback.values[index].unwrap_or(0) as f32;
            self.programmer_actual[index] = Some(seed);
            self.programmer.set(address, seed.round() as u8);
        }
    }

    pub fn set_raw_channel(&mut self, address: DmxAddress, value: u8) {
        self.write_programmer_target(address, value);
        self.recompute_frame();
    }

    pub fn clear_raw_override(&mut self, address: DmxAddress) {
        let index = address.index();
        self.programmer_targets[index] = None;
        self.programmer_actual[index] = None;
        self.programmer.clear_channel(address);
        self.recompute_frame();
    }

    pub fn set_fixture_channel(
        &mut self,
        fixture_id: &str,
        channel_offset: u16,
        value: u8,
    ) -> Result<DmxAddress, CoreError> {
        let patched = self
            .show
            .find_patched(fixture_id)
            .ok_or_else(|| CoreError::PatchedFixtureNotFound(fixture_id.to_string()))?;
        let addr = patched.channel_address(channel_offset)?;
        self.write_programmer_target(addr, value);
        self.recompute_frame();
        Ok(addr)
    }

    /// Adjusts the dimmer target of every fixture in a group simultaneously.
    pub fn set_group_level(&mut self, group_id: &str, level: u8) -> Result<(), CoreError> {
        let group = self
            .show
            .find_group(group_id)
            .ok_or_else(|| CoreError::GroupNotFound(group_id.to_string()))?
            .clone();

        self.group_levels.insert(group_id.to_string(), level);

        for fid in group.fixture_ids {
            if let Some(patched) = self.show.find_patched(&fid) {
                if let Some(def) = self.show.find_fixture_def(&patched.fixture_id) {
                    if let Some(mode) = def.mode(&patched.mode_name) {
                        if let Some(dim_ch) =
                            mode.channels.iter().find(|c| c.role == ChannelRole::Dimmer)
                        {
                            if let Ok(addr) = patched.channel_address(dim_ch.index) {
                                self.write_programmer_target(addr, level);
                            }
                        }
                    }
                }
            }
        }
        self.recompute_frame();
        Ok(())
    }

    pub fn clear_programmer(&mut self) {
        self.programmer.clear();
        self.programmer_targets = [None; UNIVERSE_LEN];
        self.programmer_actual = [None; UNIVERSE_LEN];
        for val in self.group_levels.values_mut() {
            *val = 0;
        }
        self.recompute_frame();
    }

    pub fn recall_scene(
        &mut self,
        scene_id: &str,
        now_ms: u64,
        override_fade_ms: Option<u64>,
    ) -> Result<(), CoreError> {
        let scene = self
            .show
            .find_scene(scene_id)
            .ok_or_else(|| CoreError::SceneNotFound(scene_id.to_string()))?
            .clone();
        self.active_chase_id = None;
        self.chase_interval_override_ms = None;
        self.pending_cue = None;
        self.apply_scene(&scene, now_ms, override_fade_ms.unwrap_or(scene.fade_ms));
        self.active_scene_id = Some(scene.id);
        Ok(())
    }

    fn apply_scene(&mut self, scene: &Scene, now_ms: u64, fade_ms: u64) {
        let mut target = [0u8; UNIVERSE_LEN];
        for sv in &scene.values {
            if let Some(patched) = self.show.find_patched(&sv.fixture_id) {
                if let Ok(addr) = patched.channel_address(sv.channel_offset) {
                    target[addr.index()] = sv.value;
                }
            }
        }
        for rv in &scene.raw_values {
            target[rv.address.index()] = rv.value;
        }

        if fade_ms == 0 {
            self.active_fades.clear();
            for (index, &val) in target.iter().enumerate() {
                let addr = DmxAddress::from_index(index).expect("valid index");
                if val == 0 {
                    self.playback.clear_channel(addr);
                } else {
                    self.playback.set(addr, val);
                }
            }
        } else {
            self.active_fades.clear();
            for (index, &to) in target.iter().enumerate() {
                let addr = DmxAddress::from_index(index).expect("valid index");
                let from = self.playback.values[index].unwrap_or(0);
                if from != to {
                    self.active_fades
                        .insert(addr.value(), Fade::new(from, to, now_ms, fade_ms));
                }
            }
        }
        self.recompute_frame();
    }

    pub fn start_chase(&mut self, chase_id: &str, now_ms: u64) -> Result<(), CoreError> {
        let chase = self
            .show
            .find_chase(chase_id)
            .ok_or_else(|| CoreError::ChaseNotFound(chase_id.to_string()))?
            .clone();
        if chase.step_scene_ids.is_empty() {
            return Err(CoreError::InvalidShow(format!(
                "chase '{chase_id}' has no steps"
            )));
        }
        let first_scene_id = chase.step_scene_ids[0].clone();
        let first_scene = self
            .show
            .find_scene(&first_scene_id)
            .ok_or_else(|| CoreError::SceneNotFound(first_scene_id.clone()))?
            .clone();
        self.active_chase_id = Some(chase.id);
        self.chase_step_index = 0;
        self.chase_last_step_ms = now_ms;
        self.chase_interval_override_ms = None;
        self.apply_scene(&first_scene, now_ms, chase.fade_ms);
        self.active_scene_id = Some(first_scene_id);
        Ok(())
    }

    pub fn stop_chase(&mut self) {
        self.active_chase_id = None;
        self.chase_interval_override_ms = None;
    }

    pub fn set_chase_interval(&mut self, interval_ms: u64) {
        self.chase_interval_override_ms = Some(interval_ms.max(80));
    }

    // ---- Cue List & Timeline ----

    pub fn upsert_cue(&mut self, cue: Cue) -> Result<(), CoreError> {
        self.show.upsert_cue(cue)
    }

    pub fn delete_cue(&mut self, cue_id: &str) -> Result<(), CoreError> {
        if self.active_cue_id.as_deref() == Some(cue_id) {
            self.active_cue_id = None;
        }
        self.show.delete_cue(cue_id)
    }

    pub fn set_timecode_fps(&mut self, fps: TimecodeFps) {
        self.show.timecode_fps = fps;
    }

    pub fn set_timeline_duration(&mut self, duration_ms: u64) {
        self.show.timeline_duration_ms = duration_ms.clamp(5_000, 3_600_000);
        if self.timeline_position_ms > self.show.timeline_duration_ms {
            self.timeline_position_ms = self.show.timeline_duration_ms;
        }
    }

    pub fn set_time_source(&mut self, source: TimeSource) {
        self.time_source = source;
    }

    fn trigger_cue(&mut self, cue: &Cue, now_ms: u64) -> Result<(), CoreError> {
        self.active_chase_id = None;
        self.chase_interval_override_ms = None;
        self.active_cue_id = Some(cue.id.clone());
        if let Some(tc) = cue.timecode_ms {
            self.timeline_position_ms = tc;
        }
        if cue.delay_ms == 0 {
            self.pending_cue = None;
            let scene = self
                .show
                .find_scene(&cue.scene_id)
                .ok_or_else(|| CoreError::SceneNotFound(cue.scene_id.clone()))?
                .clone();
            self.apply_scene(&scene, now_ms, cue.fade_ms);
            self.active_scene_id = Some(scene.id);
        } else {
            self.pending_cue = Some(PendingCue {
                cue_id: cue.id.clone(),
                scene_id: cue.scene_id.clone(),
                fade_ms: cue.fade_ms,
                fire_at_ms: now_ms.saturating_add(cue.delay_ms),
            });
        }
        Ok(())
    }

    pub fn cue_go(&mut self, now_ms: u64) -> Result<(), CoreError> {
        if self.show.cues.is_empty() {
            return Ok(());
        }
        let next_idx = match &self.active_cue_id {
            None => 0,
            Some(id) => self
                .show
                .cues
                .iter()
                .position(|c| &c.id == id)
                .map_or(0, |i| (i + 1) % self.show.cues.len()),
        };
        let cue = self.show.cues[next_idx].clone();
        self.trigger_cue(&cue, now_ms)
    }

    pub fn cue_back(&mut self, now_ms: u64) -> Result<(), CoreError> {
        if self.show.cues.is_empty() {
            return Ok(());
        }
        let prev_idx = match &self.active_cue_id {
            None => self.show.cues.len() - 1,
            Some(id) => self
                .show
                .cues
                .iter()
                .position(|c| &c.id == id)
                .map_or(0, |i| if i == 0 { self.show.cues.len() - 1 } else { i - 1 }),
        };
        let cue = self.show.cues[prev_idx].clone();
        self.trigger_cue(&cue, now_ms)
    }

    pub fn jump_cue(&mut self, cue_id: &str, now_ms: u64) -> Result<(), CoreError> {
        let cue = self
            .show
            .find_cue(cue_id)
            .ok_or_else(|| CoreError::CueNotFound(cue_id.to_string()))?
            .clone();
        self.trigger_cue(&cue, now_ms)
    }

    pub fn timeline_play(&mut self, now_ms: u64) {
        self.timeline_playing = true;
        self.timeline_last_wall_ms = Some(now_ms);
        // If starting right at 0 and a cue sits at 0 ms, fire it immediately.
        if self.timeline_position_ms == 0 {
            if let Some(cue) = self.show.cues.iter().find(|c| c.timecode_ms == Some(0)).cloned() {
                let _ = self.trigger_cue(&cue, now_ms);
            }
        }
    }

    pub fn timeline_pause(&mut self) {
        self.timeline_playing = false;
        self.timeline_last_wall_ms = None;
    }

    pub fn timeline_stop(&mut self) {
        self.timeline_playing = false;
        self.timeline_last_wall_ms = None;
        self.timeline_position_ms = 0;
        self.pending_cue = None;
        self.active_cue_id = None;
    }

    pub fn timeline_seek(&mut self, position_ms: u64, now_ms: u64) {
        let clamped = position_ms.min(self.show.timeline_duration_ms);
        self.timeline_position_ms = clamped;
        self.timeline_last_wall_ms = Some(now_ms);
        self.pending_cue = None;

        // Immediately apply the latest cue at or before `clamped` so scrubbing previews accurately.
        let latest = self
            .show
            .cues
            .iter()
            .filter_map(|c| c.timecode_ms.map(|tc| (tc, c)))
            .filter(|(tc, _)| *tc <= clamped)
            .max_by_key(|(tc, _)| *tc)
            .map(|(_, c)| c.clone());

        if let Some(cue) = latest {
            if let Some(scene) = self.show.find_scene(&cue.scene_id).cloned() {
                self.active_cue_id = Some(cue.id);
                self.active_scene_id = Some(scene.id.clone());
                self.active_chase_id = None;
                self.apply_scene(&scene, now_ms, 0);
            }
        }
    }

    // ---- Fixture & Patch mutations ----

    pub fn upsert_fixture_def(&mut self, def: FixtureDefinition) -> Result<(), CoreError> {
        self.show.upsert_fixture_def(def)?;
        self.rebuild_merger_rules();
        self.recompute_frame();
        Ok(())
    }

    pub fn delete_fixture_def(&mut self, fixture_id: &str) -> Result<(), CoreError> {
        self.show.delete_fixture_def(fixture_id)
    }

    pub fn add_patch(&mut self, item: PatchedFixture) -> Result<(), CoreError> {
        self.show.add_patch(item)?;
        self.rebuild_merger_rules();
        self.recompute_frame();
        Ok(())
    }

    pub fn remove_patch(&mut self, id: &str) -> Result<(), CoreError> {
        self.show.remove_patch(id)?;
        self.rebuild_merger_rules();
        self.recompute_frame();
        Ok(())
    }

    pub fn update_patch_address(
        &mut self,
        id: &str,
        universe: UniverseId,
        address: DmxAddress,
    ) -> Result<(), CoreError> {
        self.show.update_patch_address(id, universe, address)?;
        self.rebuild_merger_rules();
        self.recompute_frame();
        Ok(())
    }

    /// Advances timeline playback, delayed cues, chases, fades, and auto-fade slew using `now_ms`.
    pub fn tick(&mut self, now_ms: u64) -> &Universe {
        let mut dirty = false;
        let dt_ms = self
            .last_tick_ms
            .map_or(0, |prev| now_ms.saturating_sub(prev));
        self.last_tick_ms = Some(now_ms);

        // 1. Timeline clock progression
        if self.timeline_playing {
            let prev_pos = self.timeline_position_ms;
            let wall_dt = self
                .timeline_last_wall_ms
                .map_or(dt_ms, |prev| now_ms.saturating_sub(prev));
            self.timeline_last_wall_ms = Some(now_ms);
            let next_pos = (prev_pos + wall_dt).min(self.show.timeline_duration_ms);
            self.timeline_position_ms = next_pos;

            let crossed: Vec<Cue> = self
                .show
                .cues
                .iter()
                .filter_map(|c| {
                    let tc = c.timecode_ms?;
                    if tc > prev_pos && tc <= next_pos {
                        Some(c.clone())
                    } else {
                        None
                    }
                })
                .collect();

            if let Some(last_cue) = crossed.last() {
                let _ = self.trigger_cue(last_cue, now_ms);
                self.timeline_position_ms = next_pos;
                dirty = true;
            }

            if next_pos >= self.show.timeline_duration_ms {
                self.timeline_playing = false;
                self.timeline_last_wall_ms = None;
            }
        }

        // 2. Delayed cue firing
        if let Some(pending) = self.pending_cue.as_ref() {
            if now_ms >= pending.fire_at_ms {
                let pending = self.pending_cue.take().expect("checked");
                if let Some(scene) = self.show.find_scene(&pending.scene_id).cloned() {
                    self.active_cue_id = Some(pending.cue_id);
                    self.active_scene_id = Some(scene.id.clone());
                    self.apply_scene(&scene, now_ms, pending.fade_ms);
                    dirty = true;
                }
            }
        }

        // 3. Chase stepping
        if let Some(chase_id) = self.active_chase_id.clone() {
            if let Some(chase) = self.show.find_chase(&chase_id).cloned() {
                let interval = self
                    .chase_interval_override_ms
                    .unwrap_or(chase.interval_ms)
                    .max(80);
                if !chase.step_scene_ids.is_empty()
                    && now_ms.saturating_sub(self.chase_last_step_ms) >= interval
                {
                    let next_step = (self.chase_step_index + 1) % chase.step_scene_ids.len();
                    let next_scene_id = chase.step_scene_ids[next_step].clone();
                    if let Some(scene) = self.show.find_scene(&next_scene_id).cloned() {
                        self.chase_step_index = next_step;
                        self.chase_last_step_ms = now_ms;
                        self.active_scene_id = Some(next_scene_id);
                        self.apply_scene(&scene, now_ms, chase.fade_ms);
                        dirty = true;
                    }
                }
            }
        }

        // 4. Playback scene fades
        if !self.active_fades.is_empty() {
            let mut finished = Vec::new();
            for (&addr_raw, fade) in &self.active_fades {
                if let Ok(addr) = DmxAddress::new(addr_raw) {
                    let val = fade.value_at(now_ms);
                    if val == 0 && fade.is_complete(now_ms) {
                        self.playback.clear_channel(addr);
                    } else {
                        self.playback.set(addr, val);
                    }
                    if fade.is_complete(now_ms) {
                        finished.push(addr_raw);
                    }
                    dirty = true;
                }
            }
            for addr_raw in finished {
                self.active_fades.remove(&addr_raw);
            }
        }

        // 5. Programmer auto-fade slew rate (constant speed chasing fader target)
        if self.auto_fade_enabled && dt_ms > 0 {
            let max_step = (255.0 * dt_ms as f32) / (self.auto_fade_ms.max(100) as f32);
            for index in 0..UNIVERSE_LEN {
                if let Some(target) = self.programmer_targets[index] {
                    let target_f = target as f32;
                    let current_f = self.programmer_actual[index].unwrap_or(target_f);
                    let diff = target_f - current_f;
                    if diff.abs() > 0.001 {
                        let next_f = if diff.abs() <= max_step {
                            target_f
                        } else {
                            current_f + diff.signum() * max_step
                        };
                        self.programmer_actual[index] = Some(next_f);
                        let rounded = next_f.round().clamp(0.0, 255.0) as u8;
                        let addr = DmxAddress::from_index(index).expect("valid index");
                        self.programmer.set(addr, rounded);
                        dirty = true;
                    }
                }
            }
        }

        if dirty {
            self.recompute_frame();
        }
        &self.current_frame
    }

    pub fn current_frame(&self) -> &Universe {
        &self.current_frame
    }

    fn recompute_frame(&mut self) {
        self.current_frame = self.merger.merge(&[&self.playback, &self.programmer]);
    }

    pub fn snapshot(&self) -> EngineSnapshot {
        let chase_interval_ms = self.active_chase_id.as_ref().and_then(|cid| {
            self.chase_interval_override_ms
                .or_else(|| self.show.find_chase(cid).map(|c| c.interval_ms))
        });
        let mut manual_targets = BTreeMap::new();
        for (index, val) in self.programmer_targets.iter().enumerate() {
            if let Some(v) = val {
                manual_targets.insert((index + 1) as u16, *v);
            }
        }
        EngineSnapshot {
            blackout: self.merger.blackout(),
            grand_master: self.merger.grand_master(),
            auto_fade_enabled: self.auto_fade_enabled,
            auto_fade_ms: self.auto_fade_ms,
            active_scene_id: self.active_scene_id.clone(),
            active_chase_id: self.active_chase_id.clone(),
            chase_step_index: self.chase_step_index,
            chase_interval_ms,
            active_cue_id: self.active_cue_id.clone(),
            timeline_playing: self.timeline_playing,
            timeline_position_ms: self.timeline_position_ms,
            timeline_duration_ms: self.show.timeline_duration_ms,
            timecode_fps: self.show.timecode_fps,
            timecode_formatted: format_timecode(self.timeline_position_ms, self.show.timecode_fps),
            time_source: self.time_source,
            group_levels: self.group_levels.clone(),
            output_channels: self.current_frame.as_bytes().to_vec(),
            manual_targets,
            show: self.show.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::{Clock, FakeClock};

    #[test]
    fn scene_recall_and_blackout_update_output() {
        let clock = FakeClock::new(0);
        let mut engine = EngineState::with_default_club_show();
        engine.recall_scene("par-red", clock.now_ms(), None).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(17).unwrap()), 255);
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 255);
        assert_eq!(engine.current_frame().get(DmxAddress::new(19).unwrap()), 0);

        engine.set_blackout(true);
        assert_eq!(engine.current_frame().get(DmxAddress::new(17).unwrap()), 0);
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 0);
    }

    #[test]
    fn chase_advances_deterministically_with_fake_clock() {
        let clock = FakeClock::new(100);
        let mut engine = EngineState::with_default_club_show();
        engine.start_chase("chase-rgbw", clock.now_ms()).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 255);

        clock.advance_ms(800);
        engine.tick(clock.now_ms());
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 0);
        assert_eq!(engine.current_frame().get(DmxAddress::new(19).unwrap()), 255);

        clock.advance_ms(800);
        engine.tick(clock.now_ms());
        assert_eq!(engine.current_frame().get(DmxAddress::new(20).unwrap()), 255);
    }

    #[test]
    fn grand_master_scales_dimmer_without_distorting_rgb_ratio() {
        let mut engine = EngineState::with_default_club_show();
        engine.recall_scene("par-amber", 0, None).unwrap();
        engine.set_grand_master(128);
        assert_eq!(engine.current_frame().get(DmxAddress::new(17).unwrap()), 128);
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 255);
        assert_eq!(engine.current_frame().get(DmxAddress::new(19).unwrap()), 110);
    }

    #[test]
    fn auto_fade_slews_at_constant_rate_ac2() {
        let clock = FakeClock::new(0);
        let mut engine = EngineState::with_default_club_show();
        engine.set_auto_fade(true, 2_000);
        engine.tick(clock.now_ms());
        engine.set_group_level("all-wash", 255).unwrap();
        // Immediately after moving fader target, output has not jumped.
        assert_eq!(engine.current_frame().get(DmxAddress::new(1).unwrap()), 0);
        assert_eq!(engine.snapshot().group_levels["all-wash"], 255);

        // Advance in 25 ms steps to 1000 ms (half travel -> ~128).
        for _ in 0..40 {
            clock.advance_ms(25);
            engine.tick(clock.now_ms());
        }
        let mid = engine.current_frame().get(DmxAddress::new(1).unwrap());
        assert!((120..=135).contains(&mid), "expected ~128, got {mid}");

        for _ in 0..45 {
            clock.advance_ms(25);
            engine.tick(clock.now_ms());
        }
        assert_eq!(engine.current_frame().get(DmxAddress::new(1).unwrap()), 255);
    }

    #[test]
    fn timeline_playback_triggers_cues_automatically() {
        let clock = FakeClock::new(0);
        let mut engine = EngineState::with_default_club_show();
        engine.timeline_play(clock.now_ms());

        // Advance past cue-2 (2000ms, wash-half, fade 1500ms) and its fade completion.
        for _ in 0..160 {
            clock.advance_ms(25);
            engine.tick(clock.now_ms());
        }
        assert_eq!(engine.snapshot().active_cue_id.as_deref(), Some("cue-2"));
        assert_eq!(engine.current_frame().get(DmxAddress::new(1).unwrap()), 128);

        // Seek directly to cue-5 (18000ms, par-magenta).
        engine.timeline_seek(18_000, clock.now_ms());
        assert_eq!(engine.snapshot().active_cue_id.as_deref(), Some("cue-5"));
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 255);
        assert_eq!(engine.current_frame().get(DmxAddress::new(20).unwrap()), 200);
    }
}
