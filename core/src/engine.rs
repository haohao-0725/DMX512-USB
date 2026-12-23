//! Pure runtime lighting engine state machine with injected timestamps (zero IO).

use crate::address::{CoreError, DmxAddress, UniverseId, UNIVERSE_LEN};
use crate::fixture::FixtureDefinition;
use crate::merger::{Fade, MergeLayer, MergeMode, Merger};
use crate::show::{PatchedFixture, Scene, ShowFile};
use crate::universe::Universe;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Serializable view of the engine state pushed to desktop and tablet UIs.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineSnapshot {
    pub blackout: bool,
    pub grand_master: u8,
    pub active_scene_id: Option<String>,
    pub active_chase_id: Option<String>,
    pub chase_step_index: usize,
    pub chase_interval_ms: Option<u64>,
    pub group_levels: BTreeMap<String, u8>,
    pub output_channels: Vec<u8>,
    pub show: ShowFile,
}

/// Single source of truth for lighting state across CLI, desktop, and LAN remote clients.
pub struct EngineState {
    show: ShowFile,
    merger: Merger,
    playback: MergeLayer,
    programmer: MergeLayer,
    group_levels: BTreeMap<String, u8>,
    raw_overrides: BTreeMap<u16, u8>,
    active_scene_id: Option<String>,
    active_chase_id: Option<String>,
    chase_step_index: usize,
    chase_last_step_ms: u64,
    chase_interval_override_ms: Option<u64>,
    active_fades: BTreeMap<u16, Fade>,
    current_frame: Universe,
}

impl EngineState {
    pub fn new(show: ShowFile) -> Self {
        let mut state = Self {
            show,
            merger: Merger::new(),
            playback: MergeLayer::new("playback", 10),
            programmer: MergeLayer::new("programmer", 50),
            group_levels: BTreeMap::new(),
            raw_overrides: BTreeMap::new(),
            active_scene_id: None,
            active_chase_id: None,
            chase_step_index: 0,
            chase_last_step_ms: 0,
            chase_interval_override_ms: None,
            active_fades: BTreeMap::new(),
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
        self.raw_overrides.clear();
        self.active_fades.clear();
        self.active_scene_id = None;
        self.active_chase_id = None;
        self.chase_step_index = 0;
        self.chase_interval_override_ms = None;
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
                        }
                    }
                }
            }
        }
        self.merger = merger;
    }

    pub fn set_blackout(&mut self, blackout: bool) {
        self.merger.set_blackout(blackout);
        self.recompute_frame();
    }

    pub fn set_grand_master(&mut self, grand_master: u8) {
        self.merger.set_grand_master(grand_master);
        self.recompute_frame();
    }

    pub const fn blackout(&self) -> bool {
        self.merger.blackout()
    }

    pub const fn grand_master(&self) -> u8 {
        self.merger.grand_master()
    }

    pub fn set_raw_channel(&mut self, address: DmxAddress, value: u8) {
        self.raw_overrides.insert(address.value(), value);
        self.programmer.set(address, value);
        self.active_fades.remove(&address.value());
        self.recompute_frame();
    }

    pub fn clear_raw_override(&mut self, address: DmxAddress) {
        self.raw_overrides.remove(&address.value());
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
        self.raw_overrides.insert(addr.value(), value);
        self.programmer.set(addr, value);
        self.active_fades.remove(&addr.value());
        self.recompute_frame();
        Ok(addr)
    }

    /// Adjusts the dimmer channel of every fixture in a group simultaneously.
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
                        if let Some(dim_ch) = mode
                            .channels
                            .iter()
                            .find(|c| c.role == crate::fixture::ChannelRole::Dimmer)
                        {
                            if let Ok(addr) = patched.channel_address(dim_ch.index) {
                                self.programmer.set(addr, level);
                                self.active_fades.remove(&addr.value());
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
        self.raw_overrides.clear();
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

    /// Advances active fades and chase timers using the injected monotonic `now_ms`.
    pub fn tick(&mut self, now_ms: u64) -> &Universe {
        let mut dirty = false;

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
        EngineSnapshot {
            blackout: self.merger.blackout(),
            grand_master: self.merger.grand_master(),
            active_scene_id: self.active_scene_id.clone(),
            active_chase_id: self.active_chase_id.clone(),
            chase_step_index: self.chase_step_index,
            chase_interval_ms,
            group_levels: self.group_levels.clone(),
            output_channels: self.current_frame.as_bytes().to_vec(),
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
        // Par 1 starts at addr 17 (dimmer) and addr 18 (red).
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
        // Step 2 is green (par-1 addr 19).
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 0);
        assert_eq!(engine.current_frame().get(DmxAddress::new(19).unwrap()), 255);

        clock.advance_ms(800);
        engine.tick(clock.now_ms());
        // Step 3 is blue (par-1 addr 20).
        assert_eq!(engine.current_frame().get(DmxAddress::new(20).unwrap()), 255);
    }

    #[test]
    fn grand_master_scales_dimmer_without_distorting_rgb_ratio() {
        let mut engine = EngineState::with_default_club_show();
        engine.recall_scene("par-amber", 0, None).unwrap();
        engine.set_grand_master(128);
        // Par 1 dimmer (17) is scaled; red (18) and green (19) remain 255 / 110.
        assert_eq!(engine.current_frame().get(DmxAddress::new(17).unwrap()), 128);
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 255);
        assert_eq!(engine.current_frame().get(DmxAddress::new(19).unwrap()), 110);
    }
}
