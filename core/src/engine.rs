//! Pure runtime lighting engine state machine with injected timestamps (zero IO).

use crate::address::{CoreError, DmxAddress, UniverseId, UNIVERSE_LEN};
use crate::files::{PatchFile, TimelineFile};
use crate::fixture::{ChannelRole, FixtureDefinition};
use crate::merger::{Fade, MergeLayer, MergeMode, Merger};
use crate::show::{Chase, FixtureGroup, PatchedFixture, Scene, SceneKind, SceneValue, ShowFile};
use crate::stage::{FixturePlacement, StageLayout, StageSupport};
use crate::timeline::{
    evaluate_fx_layers, format_timecode, Cue, FxConfig, TimeSource, TimecodeFps, TimelineScope,
};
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
    #[serde(default)]
    pub active_overlay_scene_ids: Vec<String>,
    pub active_chase_id: Option<String>,
    pub chase_step_index: usize,
    pub chase_interval_ms: Option<u64>,
    pub active_cue_id: Option<String>,
    pub active_fx: Option<FxConfig>,
    pub active_fx_layers: Vec<FxConfig>,
    pub timeline_playing: bool,
    pub timeline_position_ms: u64,
    pub timeline_duration_ms: u64,
    pub timecode_fps: TimecodeFps,
    pub timecode_formatted: String,
    pub time_source: TimeSource,
    pub timeline_scope: TimelineScope,
    pub dirty_patch: bool,
    pub dirty_stage: bool,
    pub dirty_timeline: bool,
    pub group_levels: BTreeMap<String, u8>,
    pub output_channels: Vec<u8>,
    pub manual_targets: BTreeMap<u16, u8>,
    pub stage: StageLayout,
    pub show: ShowFile,
}

#[derive(Debug, Clone)]
struct PendingCue {
    cue_id: String,
    scene_id: String,
    fade_ms: u64,
    chase_id: Option<String>,
    fx_layers: Vec<FxConfig>,
    fire_at_ms: u64,
}

/// Single source of truth for lighting state across CLI, desktop, and LAN remote clients.
pub struct EngineState {
    show: ShowFile,
    stage: StageLayout,
    merger: Merger,
    playback: MergeLayer,
    fx_layer: MergeLayer,
    overlay: MergeLayer,
    programmer: MergeLayer,
    programmer_targets: [Option<u8>; UNIVERSE_LEN],
    programmer_actual: [Option<f32>; UNIVERSE_LEN],
    channel_slew_eligible: [bool; UNIVERSE_LEN],
    auto_fade_enabled: bool,
    auto_fade_ms: u64,
    last_tick_ms: Option<u64>,
    group_levels: BTreeMap<String, u8>,
    active_scene_id: Option<String>,
    active_overlay_scene_ids: Vec<String>,
    active_chase_id: Option<String>,
    chase_step_index: usize,
    chase_last_step_ms: u64,
    chase_interval_override_ms: Option<u64>,
    active_fades: BTreeMap<u16, Fade>,
    active_cue_id: Option<String>,
    active_fx_layers: Option<(Vec<FxConfig>, u64)>,
    fx_fade_prev: [Option<u8>; UNIVERSE_LEN],
    fx_fade_window: Option<(u64, u64)>,
    pending_cue: Option<PendingCue>,
    timeline_playing: bool,
    timeline_position_ms: u64,
    timeline_last_wall_ms: Option<u64>,
    time_source: TimeSource,
    timeline_scope: TimelineScope,
    dirty_patch: bool,
    dirty_stage: bool,
    dirty_timeline: bool,
    current_frame: Universe,
}

impl EngineState {
    pub fn new(show: ShowFile) -> Self {
        let stage = show
            .stage
            .clone()
            .unwrap_or_else(|| StageLayout::dual_truss_preset(&show.patch, &show.fixture_library));
        let mut state = Self {
            show,
            stage,
            merger: Merger::new(),
            playback: MergeLayer::new("playback", 10),
            fx_layer: MergeLayer::new("fx", 20),
            overlay: MergeLayer::new("overlay", 40),
            programmer: MergeLayer::new("programmer", 50),
            programmer_targets: [None; UNIVERSE_LEN],
            programmer_actual: [None; UNIVERSE_LEN],
            channel_slew_eligible: [true; UNIVERSE_LEN],
            auto_fade_enabled: false,
            auto_fade_ms: 2_000,
            last_tick_ms: None,
            group_levels: BTreeMap::new(),
            active_scene_id: None,
            active_overlay_scene_ids: Vec::new(),
            active_chase_id: None,
            chase_step_index: 0,
            chase_last_step_ms: 0,
            chase_interval_override_ms: None,
            active_fades: BTreeMap::new(),
            active_cue_id: None,
            active_fx_layers: None,
            fx_fade_prev: [None; UNIVERSE_LEN],
            fx_fade_window: None,
            pending_cue: None,
            timeline_playing: false,
            timeline_position_ms: 0,
            timeline_last_wall_ms: None,
            time_source: TimeSource::Internal,
            timeline_scope: TimelineScope::default(),
            dirty_patch: false,
            dirty_stage: false,
            dirty_timeline: false,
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

    pub fn stage(&self) -> &StageLayout {
        &self.stage
    }

    pub fn set_show(&mut self, show: ShowFile) -> Result<(), CoreError> {
        show.validate()?;
        self.stage = show
            .stage
            .clone()
            .unwrap_or_else(|| StageLayout::dual_truss_preset(&show.patch, &show.fixture_library));
        self.show = show;
        self.release_playback();
        self.clear_programmer();
        self.timeline_playing = false;
        self.timeline_position_ms = 0;
        self.timeline_last_wall_ms = None;
        self.dirty_patch = false;
        self.dirty_stage = false;
        self.dirty_timeline = false;
        self.rebuild_merger_rules();
        self.reset_group_levels();
        self.recompute_frame();
        Ok(())
    }

    // ---- Split File Formats (ADR-0005) ----

    pub fn export_patch_file(&self) -> PatchFile {
        PatchFile::from_show(&self.show)
    }

    pub fn load_patch_file(&mut self, file: PatchFile) -> Result<(), CoreError> {
        file.validate()?;
        self.show.name = file.name;
        self.show.fixture_library = file.fixture_library;
        self.show.patch = file.patch;
        self.show.groups = file.groups;
        self.show.scenes = file.scenes;
        self.show.chases = file.chases;
        for p in &self.show.patch {
            self.stage.ensure_placement(&p.id);
        }
        self.release_playback();
        self.clear_programmer();
        self.dirty_patch = false;
        self.rebuild_merger_rules();
        self.reset_group_levels();
        self.recompute_frame();
        Ok(())
    }

    pub fn export_stage_file(&self) -> StageLayout {
        self.stage.clone()
    }

    pub fn load_stage_file(&mut self, stage: StageLayout) -> Result<(), CoreError> {
        stage.validate()?;
        self.stage = stage.clone();
        self.show.stage = Some(stage);
        self.dirty_stage = false;
        Ok(())
    }

    pub fn export_timeline_file(
        &self,
        name: Option<String>,
        audio_file_name: Option<String>,
    ) -> TimelineFile {
        let mut file = TimelineFile::from_show(&self.show, name, audio_file_name);
        file.scope = self.timeline_scope.clone();
        file
    }

    pub fn load_timeline_file(&mut self, file: TimelineFile) -> Result<(), CoreError> {
        file.validate()?;
        self.release_playback();
        self.timeline_playing = false;
        self.timeline_position_ms = 0;
        self.timeline_last_wall_ms = None;
        self.show.cues = file.cues;
        self.show.timeline_duration_ms = file.duration_ms;
        self.show.timecode_fps = file.timecode_fps;
        self.show.audio_file_name = file.audio_file_name;
        self.show.audio_file_path = file.audio_file_path;
        self.show.waveform_peaks = file.waveform_peaks;
        self.timeline_scope = file.scope;
        self.dirty_timeline = false;
        self.show.sort_cues();
        self.recompute_frame();
        Ok(())
    }

    /// Resets only the timeline section (cues, waveform, audio link, scope) while preserving patch & stage.
    pub fn reset_blank_timeline(&mut self) {
        self.release_playback();
        self.timeline_playing = false;
        self.timeline_position_ms = 0;
        self.timeline_last_wall_ms = None;
        self.show.cues.clear();
        self.show.timeline_duration_ms = 60_000;
        self.show.audio_file_name = None;
        self.show.audio_file_path = None;
        self.show.waveform_peaks.clear();
        self.timeline_scope = TimelineScope::default();
        self.dirty_timeline = false;
        self.recompute_frame();
    }

    fn fixture_in_scope(&self, fixture_id: &str) -> bool {
        self.timeline_scope
            .allows_fixture(fixture_id, &self.show.groups)
    }

    fn clear_layer_outside_scope(&mut self) {
        let scoped_out: Vec<DmxAddress> = self
            .show
            .patch
            .iter()
            .filter(|p| !self.fixture_in_scope(&p.id))
            .flat_map(|p| (1..=p.channel_count).filter_map(|off| p.channel_address(off).ok()))
            .collect();
        for addr in scoped_out {
            self.playback.clear_channel(addr);
            self.fx_layer.clear_channel(addr);
            self.active_fades.remove(&addr.value());
        }
    }

    fn clear_programmer_in_scope(&mut self) {
        let in_scope: Vec<DmxAddress> = self
            .show
            .patch
            .iter()
            .filter(|p| self.fixture_in_scope(&p.id))
            .flat_map(|p| (1..=p.channel_count).filter_map(|off| p.channel_address(off).ok()))
            .collect();
        for addr in in_scope {
            self.programmer.clear_channel(addr);
            self.programmer_targets[addr.index()] = None;
            self.programmer_actual[addr.index()] = None;
        }
        let groups_to_zero: Vec<String> = self
            .show
            .groups
            .iter()
            .filter(|g| g.fixture_ids.iter().any(|fid| self.fixture_in_scope(fid)))
            .map(|g| g.id.clone())
            .collect();
        for gid in groups_to_zero {
            self.group_levels.insert(gid, 0);
        }
    }

    pub fn clear_dirty(&mut self, kind: &str) {
        match kind {
            "patch" => self.dirty_patch = false,
            "stage" => self.dirty_stage = false,
            "timeline" => self.dirty_timeline = false,
            _ => {
                self.dirty_patch = false;
                self.dirty_stage = false;
                self.dirty_timeline = false;
            }
        }
    }

    pub fn set_timeline_scope(&mut self, scope: TimelineScope) {
        self.timeline_scope = scope;
        self.dirty_timeline = true;
        self.clear_layer_outside_scope();
        self.recompute_frame();
    }

    pub fn set_timeline_audio(
        &mut self,
        audio_file_name: Option<String>,
        audio_file_path: Option<String>,
        waveform_peaks: Vec<f32>,
    ) {
        // Clamp and cap embedded peaks so timeline JSON stays compact while showing crisp drum transients.
        self.show.audio_file_name = audio_file_name;
        self.show.audio_file_path = audio_file_path;
        self.show.waveform_peaks = waveform_peaks
            .into_iter()
            .take(2_000)
            .map(|v| {
                if v.is_finite() {
                    (v.clamp(0.0, 1.0) * 1000.0).round() / 1000.0
                } else {
                    0.0
                }
            })
            .collect();
        self.dirty_timeline = true;
    }

    // ---- Stage Layout Mutations ----

    pub fn apply_stage_preset(&mut self, preset: &str) {
        let next = match preset {
            "tripod-4" => StageLayout::club_tripod_4_preset(&self.show.patch),
            _ => StageLayout::dual_truss_preset(&self.show.patch, &self.show.fixture_library),
        };
        self.stage = next.clone();
        self.show.stage = Some(next);
        self.dirty_stage = true;
    }

    pub fn upsert_stage_support(&mut self, support: StageSupport) {
        self.stage.upsert_support(support);
        self.show.stage = Some(self.stage.clone());
        self.dirty_stage = true;
    }

    pub fn delete_stage_support(&mut self, support_id: &str) {
        self.stage.delete_support(support_id);
        self.show.stage = Some(self.stage.clone());
        self.dirty_stage = true;
    }

    pub fn upsert_fixture_placement(&mut self, placement: FixturePlacement) {
        self.stage.upsert_placement(placement);
        self.show.stage = Some(self.stage.clone());
        self.dirty_stage = true;
    }

    fn reset_group_levels(&mut self) {
        let existing = self.group_levels.clone();
        self.group_levels.clear();
        for group in &self.show.groups {
            self.group_levels
                .insert(group.id.clone(), existing.get(&group.id).copied().unwrap_or(0));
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

    fn write_programmer_target(&mut self, address: DmxAddress, value: u8) {
        let index = address.index();
        self.programmer_targets[index] = Some(value);
        self.active_fades.remove(&address.value());

        if !self.auto_fade_enabled || !self.channel_slew_eligible[index] {
            self.programmer_actual[index] = Some(value as f32);
            self.programmer.set(address, value);
        } else if self.programmer_actual[index].is_none() {
            let seed = self.fx_layer.values[index]
                .or(self.playback.values[index])
                .unwrap_or(0) as f32;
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

    pub fn set_fixtures_channel(
        &mut self,
        fixture_ids: &[String],
        channel_offset: u16,
        value: u8,
    ) {
        for fid in fixture_ids {
            if let Some(patched) = self.show.find_patched(fid) {
                if let Ok(addr) = patched.channel_address(channel_offset) {
                    self.write_programmer_target(addr, value);
                }
            }
        }
        self.recompute_frame();
    }

    /// Adjusts every fixture in a group using the group's custom role or explicit channel offset.
    pub fn set_group_level(&mut self, group_id: &str, level: u8) -> Result<(), CoreError> {
        let group = self
            .show
            .find_group(group_id)
            .ok_or_else(|| CoreError::GroupNotFound(group_id.to_string()))?
            .clone();

        self.group_levels.insert(group_id.to_string(), level);

        for fid in group.fixture_ids {
            if let Some(patched) = self.show.find_patched(&fid) {
                if let Some(custom_off) = group.custom_channel_offset {
                    if let Ok(addr) = patched.channel_address(custom_off) {
                        self.write_programmer_target(addr, level);
                    }
                    continue;
                }
                if let Some(def) = self.show.find_fixture_def(&patched.fixture_id) {
                    if let Some(mode) = def.mode(&patched.mode_name) {
                        if let Some(ch) = mode.channels.iter().find(|c| c.role == group.target_role)
                        {
                            if let Ok(addr) = patched.channel_address(ch.index) {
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

    /// Releases all active scenes, overlays, chases, fades, pending cues, and dynamic FX.
    pub fn release_playback(&mut self) {
        self.playback.clear();
        self.fx_layer.clear();
        self.overlay.clear();
        self.active_fades.clear();
        self.active_scene_id = None;
        self.active_overlay_scene_ids.clear();
        self.active_chase_id = None;
        self.active_fx_layers = None;
        self.fx_fade_window = None;
        self.fx_fade_prev = [None; UNIVERSE_LEN];
        self.pending_cue = None;
        self.active_cue_id = None;
        self.recompute_frame();
    }

    fn rebuild_overlay_layer(&mut self) {
        self.overlay.clear();
        let active_ids = self.active_overlay_scene_ids.clone();
        for sid in active_ids {
            if let Some(scene) = self.show.find_scene(&sid) {
                for sv in &scene.values {
                    if let Some(patched) = self.show.find_patched(&sv.fixture_id) {
                        if let Ok(addr) = patched.channel_address(sv.channel_offset) {
                            self.overlay.set(addr, sv.value);
                        }
                    }
                }
                for rv in &scene.raw_values {
                    self.overlay.set(rv.address, rv.value);
                }
            }
        }
    }

    // ---- Custom Groups & Scenes CRUD ----

    pub fn upsert_group(&mut self, group: FixtureGroup) -> Result<(), CoreError> {
        let id = group.id.clone();
        self.show.upsert_group(group)?;
        self.group_levels.entry(id).or_insert(0);
        self.dirty_patch = true;
        Ok(())
    }

    pub fn delete_group(&mut self, group_id: &str) -> Result<(), CoreError> {
        self.show.delete_group(group_id)?;
        self.group_levels.remove(group_id);
        self.dirty_patch = true;
        Ok(())
    }

    pub fn upsert_scene(&mut self, scene: Scene) -> Result<(), CoreError> {
        let sid = scene.id.clone();
        let is_overlay = scene.kind == SceneKind::Overlay;
        self.show.upsert_scene(scene)?;
        if is_overlay && self.active_overlay_scene_ids.iter().any(|x| x == &sid) {
            self.rebuild_overlay_layer();
            self.recompute_frame();
        } else if !is_overlay {
            self.active_overlay_scene_ids.retain(|x| x != &sid);
            self.rebuild_overlay_layer();
            self.recompute_frame();
        }
        self.dirty_patch = true;
        Ok(())
    }

    pub fn delete_scene(&mut self, scene_id: &str) -> Result<(), CoreError> {
        if self.active_scene_id.as_deref() == Some(scene_id) {
            self.active_scene_id = None;
        }
        let had_overlay = self.active_overlay_scene_ids.iter().any(|x| x == scene_id);
        self.active_overlay_scene_ids.retain(|x| x != scene_id);
        self.show.delete_scene(scene_id)?;
        if had_overlay {
            self.rebuild_overlay_layer();
            self.recompute_frame();
        }
        self.dirty_patch = true;
        Ok(())
    }

    pub fn upsert_chase(&mut self, chase: Chase) -> Result<(), CoreError> {
        self.show.upsert_chase(chase)?;
        self.dirty_patch = true;
        Ok(())
    }

    pub fn delete_chase(&mut self, chase_id: &str) -> Result<(), CoreError> {
        if self.active_chase_id.as_deref() == Some(chase_id) {
            self.active_chase_id = None;
        }
        self.show.delete_chase(chase_id)?;
        self.dirty_patch = true;
        Ok(())
    }

    /// Captures the live DMX output of every patched fixture into a new or existing Scene.
    pub fn capture_scene(
        &mut self,
        id: String,
        name: String,
        color_hint: Option<String>,
        color_hint_2: Option<String>,
        fade_ms: u64,
    ) -> Result<Scene, CoreError> {
        let mut values = Vec::new();
        for p in &self.show.patch {
            if p.universe != UniverseId::FIRST {
                continue;
            }
            for offset in 1..=p.channel_count {
                if let Ok(addr) = p.channel_address(offset) {
                    let v = self.current_frame.get(addr);
                    if v > 0 {
                        values.push(SceneValue {
                            fixture_id: p.id.clone(),
                            channel_offset: offset,
                            value: v,
                        });
                    }
                }
            }
        }
        let scene = Scene {
            id,
            name,
            kind: SceneKind::Full,
            color_hint,
            color_hint_2,
            fade_ms,
            values,
            raw_values: Vec::new(),
        };
        self.show.upsert_scene(scene.clone())?;
        self.dirty_patch = true;
        Ok(scene)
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

        // Partial/overlay scenes toggle on/off independently and only override their explicit channels.
        if scene.kind == SceneKind::Overlay {
            if let Some(pos) = self.active_overlay_scene_ids.iter().position(|id| id == &scene.id) {
                self.active_overlay_scene_ids.remove(pos);
            } else {
                // Yield manual programmer overrides only on channels touched by this overlay.
                for sv in &scene.values {
                    if let Some(patched) = self.show.find_patched(&sv.fixture_id) {
                        if let Ok(addr) = patched.channel_address(sv.channel_offset) {
                            self.programmer.clear_channel(addr);
                            self.programmer_targets[addr.index()] = None;
                            self.programmer_actual[addr.index()] = None;
                        }
                    }
                }
                for rv in &scene.raw_values {
                    self.programmer.clear_channel(rv.address);
                    self.programmer_targets[rv.address.index()] = None;
                    self.programmer_actual[rv.address.index()] = None;
                }
                self.active_overlay_scene_ids.push(scene.id);
            }
            self.rebuild_overlay_layer();
            self.recompute_frame();
            return Ok(());
        }

        self.active_chase_id = None;
        self.active_fx_layers = None;
        self.fx_fade_window = None;
        self.fx_layer.clear();
        self.pending_cue = None;

        // If this is a zero/blackout scene (`all-off` or empty values), clear playback, overlays, and programmer
        // so wash lights, pars, and moving heads all truly return to 0.
        if scene.id == "all-off" || (scene.values.is_empty() && scene.raw_values.is_empty()) {
            self.clear_programmer();
            self.playback.clear();
            self.overlay.clear();
            self.active_overlay_scene_ids.clear();
            self.active_fades.clear();
            self.active_scene_id = Some(scene.id);
            self.recompute_frame();
            return Ok(());
        }

        // Clear stale manual overrides on channels touched by the recalled scene so scene recall takes effect immediately.
        for sv in &scene.values {
            if let Some(patched) = self.show.find_patched(&sv.fixture_id) {
                if let Ok(addr) = patched.channel_address(sv.channel_offset) {
                    self.programmer.clear_channel(addr);
                    self.programmer_targets[addr.index()] = None;
                    self.programmer_actual[addr.index()] = None;
                }
            }
        }
        for rv in &scene.raw_values {
            self.programmer.clear_channel(rv.address);
            self.programmer_targets[rv.address.index()] = None;
            self.programmer_actual[rv.address.index()] = None;
        }

        self.apply_scene(&scene, now_ms, override_fade_ms.unwrap_or(scene.fade_ms), false);
        self.active_scene_id = Some(scene.id);
        Ok(())
    }

    fn apply_scene(&mut self, scene: &Scene, now_ms: u64, fade_ms: u64, respect_scope: bool) {
        let mut target = [0u8; UNIVERSE_LEN];
        for sv in &scene.values {
            if respect_scope && !self.fixture_in_scope(&sv.fixture_id) {
                continue;
            }
            if let Some(patched) = self.show.find_patched(&sv.fixture_id) {
                if let Ok(addr) = patched.channel_address(sv.channel_offset) {
                    target[addr.index()] = sv.value;
                }
            }
        }
        for rv in &scene.raw_values {
            target[rv.address.index()] = rv.value;
        }

        let mut allowed = [true; UNIVERSE_LEN];
        if respect_scope {
            for p in &self.show.patch {
                let in_scope = self.fixture_in_scope(&p.id);
                if !in_scope {
                    let start = p.address.index();
                    let end = (p.end_address() as usize).min(UNIVERSE_LEN);
                    for flag in &mut allowed[start..end] {
                        *flag = false;
                    }
                }
            }
        }

        if fade_ms == 0 {
            self.active_fades.clear();
            for (index, &val) in target.iter().enumerate() {
                if !allowed[index] {
                    continue;
                }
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
                if !allowed[index] {
                    continue;
                }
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
        self.active_fx_layers = None;
        self.fx_layer.clear();
        self.active_chase_id = Some(chase.id);
        self.chase_step_index = 0;
        self.chase_last_step_ms = now_ms;
        self.apply_scene(&first_scene, now_ms, chase.fade_ms, self.active_cue_id.is_some());
        self.active_scene_id = Some(first_scene_id);
        Ok(())
    }

    pub fn stop_chase(&mut self) {
        self.active_chase_id = None;
    }

    pub fn set_chase_interval(&mut self, interval_ms: u64) {
        self.chase_interval_override_ms = Some(interval_ms.max(80));
    }

    // ---- Cue List & Timeline ----

    pub fn upsert_cue(&mut self, cue: Cue) -> Result<(), CoreError> {
        self.show.upsert_cue(cue)?;
        self.dirty_timeline = true;
        Ok(())
    }

    pub fn delete_cue(&mut self, cue_id: &str) -> Result<(), CoreError> {
        if self.active_cue_id.as_deref() == Some(cue_id) {
            self.active_cue_id = None;
        }
        self.show.delete_cue(cue_id)?;
        self.show.sort_cues();
        self.dirty_timeline = true;
        Ok(())
    }

    pub fn set_timecode_fps(&mut self, fps: TimecodeFps) {
        self.show.timecode_fps = fps;
        self.dirty_timeline = true;
    }

    pub fn set_timeline_duration(&mut self, duration_ms: u64) {
        self.show.timeline_duration_ms = duration_ms.clamp(5_000, 3_600_000);
        if self.timeline_position_ms > self.show.timeline_duration_ms {
            self.timeline_position_ms = self.show.timeline_duration_ms;
        }
        self.dirty_timeline = true;
    }

    pub fn set_time_source(&mut self, source: TimeSource) {
        self.time_source = source;
    }

    fn activate_cue_content(
        &mut self,
        cue_id: String,
        scene_id: String,
        fade_ms: u64,
        chase_id: Option<String>,
        fx_layers: Vec<FxConfig>,
        now_ms: u64,
    ) -> Result<(), CoreError> {
        let prev_fx_snapshot = self.fx_layer.values;
        self.active_cue_id = Some(cue_id);
        // Yield any stale manual programmer overrides inside the timeline scope so cues take clean control.
        self.clear_programmer_in_scope();
        if let Some(cid) = chase_id {
            self.fx_fade_window = None;
            return self.start_chase(&cid, now_ms);
        }

        self.active_chase_id = None;

        if let Some(scene) = self.show.find_scene(&scene_id).cloned() {
            self.apply_scene(&scene, now_ms, fade_ms, true);
            self.active_scene_id = Some(scene.id);
        }

        if !fx_layers.is_empty() {
            self.fx_layer.clear();
            evaluate_fx_layers(
                &fx_layers,
                0,
                &self.show.patch,
                &self.show.fixture_library,
                &mut self.fx_layer,
            );
            self.active_fx_layers = Some((fx_layers, now_ms));
            if fade_ms > 0 {
                // Capture current FX values (or 0 if previously inactive) so Cue fadeMs smoothly fades FX in/across!
                self.fx_fade_prev = prev_fx_snapshot;
                self.fx_fade_window = Some((now_ms, fade_ms));
                self.apply_fx_fade_blend(now_ms);
            } else {
                self.fx_fade_window = None;
            }
            self.clear_layer_outside_scope();
            self.recompute_frame();
        } else {
            self.active_fx_layers = None;
            self.fx_fade_window = None;
            self.fx_layer.clear();
            self.recompute_frame();
        }
        Ok(())
    }

    fn apply_fx_fade_blend(&mut self, now_ms: u64) {
        let Some((start_ms, fade_ms)) = self.fx_fade_window else {
            return;
        };
        if fade_ms == 0 {
            self.fx_fade_window = None;
            return;
        }
        let elapsed = now_ms.saturating_sub(start_ms);
        let t = (elapsed as f32 / fade_ms as f32).clamp(0.0, 1.0);
        for index in 0..UNIVERSE_LEN {
            let target = self.fx_layer.values[index];
            let prev = self.fx_fade_prev[index];
            match (prev, target) {
                (Some(p), Some(tgt)) => {
                    let v = (p as f32 + (tgt as f32 - p as f32) * t).round().clamp(0.0, 255.0) as u8;
                    self.fx_layer.values[index] = Some(v);
                }
                (None, Some(tgt)) => {
                    let v = (tgt as f32 * t).round().clamp(0.0, 255.0) as u8;
                    self.fx_layer.values[index] = Some(v);
                }
                (Some(p), None) if t < 1.0 => {
                    let v = (p as f32 * (1.0 - t)).round().clamp(0.0, 255.0) as u8;
                    self.fx_layer.values[index] = Some(v);
                }
                _ => {}
            }
        }
        if t >= 1.0 {
            self.fx_fade_window = None;
        }
    }

    fn trigger_cue(&mut self, cue: &Cue, now_ms: u64) -> Result<(), CoreError> {
        if let Some(tc) = cue.timecode_ms {
            self.timeline_position_ms = tc;
        }
        let layers = cue.resolved_fx_layers();
        if cue.delay_ms == 0 {
            self.pending_cue = None;
            self.activate_cue_content(
                cue.id.clone(),
                cue.scene_id.clone(),
                cue.fade_ms,
                cue.chase_id.clone(),
                layers,
                now_ms,
            )
        } else {
            self.pending_cue = Some(PendingCue {
                cue_id: cue.id.clone(),
                scene_id: cue.scene_id.clone(),
                fade_ms: cue.fade_ms,
                chase_id: cue.chase_id.clone(),
                fx_layers: layers,
                fire_at_ms: now_ms.saturating_add(cue.delay_ms),
            });
            Ok(())
        }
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

    /// Stops timeline playback AND fully releases playback/FX/fades so Live controls are immediately free.
    pub fn timeline_stop(&mut self) {
        self.timeline_playing = false;
        self.timeline_last_wall_ms = None;
        self.timeline_position_ms = 0;
        self.release_playback();
    }

    pub fn timeline_seek(&mut self, position_ms: u64, now_ms: u64) {
        let clamped = position_ms.min(self.show.timeline_duration_ms);
        self.timeline_position_ms = clamped;
        self.timeline_last_wall_ms = Some(now_ms);
        self.pending_cue = None;

        let latest = self
            .show
            .cues
            .iter()
            .filter_map(|c| c.timecode_ms.map(|tc| (tc, c)))
            .filter(|(tc, _)| *tc <= clamped)
            .max_by_key(|(tc, _)| *tc)
            .map(|(_, c)| c.clone());

        if let Some(cue) = latest {
            // Avoid resetting FX phase or thrashing playback when scrubbing inside the same active cue.
            if self.active_cue_id.as_deref() != Some(&cue.id) {
                let layers = cue.resolved_fx_layers();
                let _ = self.activate_cue_content(
                    cue.id,
                    cue.scene_id,
                    0,
                    cue.chase_id,
                    layers,
                    now_ms,
                );
            }
        } else if self.active_cue_id.is_some() {
            self.release_playback();
        }
    }

    // ---- Fixture & Patch mutations ----

    pub fn upsert_fixture_def(&mut self, def: FixtureDefinition) -> Result<(), CoreError> {
        self.show.upsert_fixture_def(def)?;
        self.dirty_patch = true;
        self.rebuild_merger_rules();
        self.recompute_frame();
        Ok(())
    }

    pub fn delete_fixture_def(&mut self, fixture_id: &str) -> Result<(), CoreError> {
        self.show.delete_fixture_def(fixture_id)?;
        self.dirty_patch = true;
        Ok(())
    }

    pub fn merge_user_fixture_defs(&mut self, defs: &[FixtureDefinition]) {
        self.show.merge_missing_fixture_defs(defs);
    }

    pub fn add_patch(&mut self, item: PatchedFixture) -> Result<(), CoreError> {
        let id = item.id.clone();
        self.show.add_patch(item)?;
        self.stage.ensure_placement(&id);
        self.show.stage = Some(self.stage.clone());
        self.dirty_patch = true;
        self.rebuild_merger_rules();
        self.recompute_frame();
        Ok(())
    }

    pub fn add_patch_batch(&mut self, items: Vec<PatchedFixture>) -> Result<(), CoreError> {
        let ids: Vec<String> = items.iter().map(|i| i.id.clone()).collect();
        self.show.add_patch_batch(items)?;
        for id in ids {
            self.stage.ensure_placement(&id);
        }
        self.show.stage = Some(self.stage.clone());
        self.dirty_patch = true;
        self.rebuild_merger_rules();
        self.recompute_frame();
        Ok(())
    }

    pub fn update_patch_meta(
        &mut self,
        id: &str,
        name: String,
        icon: Option<String>,
    ) -> Result<(), CoreError> {
        self.show.update_patch_meta(id, name, icon)?;
        self.dirty_patch = true;
        Ok(())
    }

    pub fn remove_patch(&mut self, id: &str) -> Result<(), CoreError> {
        self.show.remove_patch(id)?;
        self.stage.placements.retain(|p| p.fixture_id != id);
        self.show.stage = Some(self.stage.clone());
        self.dirty_patch = true;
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
        self.dirty_patch = true;
        self.rebuild_merger_rules();
        self.recompute_frame();
        Ok(())
    }

    /// Advances timeline playback, delayed cues, chases, fades, FX, and auto-fade slew using `now_ms`.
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
                let _ = self.activate_cue_content(
                    pending.cue_id,
                    pending.scene_id,
                    pending.fade_ms,
                    pending.chase_id,
                    pending.fx_layers,
                    now_ms,
                );
                dirty = true;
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
                        self.apply_scene(&scene, now_ms, chase.fade_ms, self.active_cue_id.is_some());
                        dirty = true;
                    }
                }
            }
        }

        // 4. Multi-layer parametric FX evaluation (with Cue fadeMs crossfade/fade-in support)
        if let Some((fx_layers, start_ms)) = self.active_fx_layers.as_ref() {
            let elapsed = now_ms.saturating_sub(*start_ms);
            self.fx_layer.clear();
            evaluate_fx_layers(
                fx_layers,
                elapsed,
                &self.show.patch,
                &self.show.fixture_library,
                &mut self.fx_layer,
            );
            self.apply_fx_fade_blend(now_ms);
            self.clear_layer_outside_scope();
            dirty = true;
        }

        // 5. Playback scene fades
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

        // 6. Programmer auto-fade slew rate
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
        // Explicit programmer controls win overall; overlay scenes override playback/FX on only their listed channels.
        self.current_frame = self
            .merger
            .merge_with_programmer(&[&self.playback, &self.fx_layer, &self.overlay], &self.programmer);
    }

    pub fn snapshot(&self) -> EngineSnapshot {
        let chase_interval_ms = self.chase_interval_override_ms.or_else(|| {
            self.active_chase_id
                .as_ref()
                .and_then(|cid| self.show.find_chase(cid).map(|c| c.interval_ms))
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
            active_overlay_scene_ids: self.active_overlay_scene_ids.clone(),
            active_chase_id: self.active_chase_id.clone(),
            chase_step_index: self.chase_step_index,
            chase_interval_ms,
            active_cue_id: self.active_cue_id.clone(),
            active_fx: self
                .active_fx_layers
                .as_ref()
                .and_then(|(layers, _)| layers.first().cloned()),
            active_fx_layers: self
                .active_fx_layers
                .as_ref()
                .map_or_else(Vec::new, |(layers, _)| layers.clone()),
            timeline_playing: self.timeline_playing,
            timeline_position_ms: self.timeline_position_ms,
            timeline_duration_ms: self.show.timeline_duration_ms,
            timecode_fps: self.show.timecode_fps,
            timecode_formatted: format_timecode(self.timeline_position_ms, self.show.timecode_fps),
            time_source: self.time_source,
            timeline_scope: self.timeline_scope.clone(),
            dirty_patch: self.dirty_patch,
            dirty_stage: self.dirty_stage,
            dirty_timeline: self.dirty_timeline,
            group_levels: self.group_levels.clone(),
            output_channels: self.current_frame.as_bytes().to_vec(),
            manual_targets,
            stage: self.stage.clone(),
            show: self.show.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::{Clock, FakeClock};

    #[test]
    fn manual_fader_overrides_playing_cue_and_stop_releases_playback_ac2() {
        let clock = FakeClock::new(0);
        let mut engine = EngineState::with_default_club_show();
        engine.timeline_play(clock.now_ms());
        // Seek to cue-4 (color_cycle FX on all pars).
        engine.timeline_seek(12_000, clock.now_ms());
        assert_eq!(engine.current_frame().get(DmxAddress::new(17).unwrap()), 255);

        // Pulling group dimmer DOWN to 40 must immediately take effect instead of locking at 255.
        engine.set_group_level("all-par", 40).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(17).unwrap()), 40);

        // Clear manual & stop timeline releases FX and playback cleanly.
        engine.clear_programmer();
        engine.timeline_stop();
        assert_eq!(engine.current_frame().get(DmxAddress::new(17).unwrap()), 0);
        assert!(engine.snapshot().active_fx.is_none());
        assert!(engine.snapshot().active_cue_id.is_none());
    }

    #[test]
    fn scene_capture_and_custom_role_group_work() {
        let mut engine = EngineState::with_default_club_show();
        engine
            .upsert_group(FixtureGroup {
                id: "par-red-grp".to_string(),
                name: "全場紅光".to_string(),
                fixture_ids: vec!["par-1".to_string(), "par-2".to_string()],
                color_hex: Some("#e04848".to_string()),
                target_role: ChannelRole::Red,
                custom_channel_offset: None,
            })
            .unwrap();
        engine.set_group_level("par-red-grp", 200).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 200);
        assert_eq!(engine.current_frame().get(DmxAddress::new(26).unwrap()), 200);

        let scene = engine
            .capture_scene(
                "cap-1".to_string(),
                "我的紅光".to_string(),
                Some("#e04848".to_string()),
                Some("#3b7ddd".to_string()),
                0,
            )
            .unwrap();
        assert!(scene.values.iter().any(|v| v.fixture_id == "par-1" && v.channel_offset == 2 && v.value == 200));
    }

    #[test]
    fn multi_fixture_batch_updates_all_selected_pars_ac5() {
        let mut engine = EngineState::with_default_club_show();
        engine.set_fixtures_channel(&["par-1".to_string(), "par-3".to_string()], 2, 180);
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 180);
        assert_eq!(engine.current_frame().get(DmxAddress::new(34).unwrap()), 180);
        assert_eq!(engine.current_frame().get(DmxAddress::new(26).unwrap()), 0);
    }

    #[test]
    fn chase_advances_deterministically_with_fake_clock() {
        let clock = FakeClock::new(100);
        let mut engine = EngineState::with_default_club_show();
        engine.start_chase("chase-rgbw", clock.now_ms()).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 255);
        clock.advance_ms(800);
        engine.tick(clock.now_ms());
        assert_eq!(engine.current_frame().get(DmxAddress::new(19).unwrap()), 255);
    }

    #[test]
    fn global_chase_interval_persists_before_starting_chase() {
        let clock = FakeClock::new(0);
        let mut engine = EngineState::with_default_club_show();
        engine.set_chase_interval(350);
        assert_eq!(engine.snapshot().chase_interval_ms, Some(350));
        engine.start_chase("chase-rgbw", clock.now_ms()).unwrap();
        assert_eq!(engine.snapshot().chase_interval_ms, Some(350));
        clock.advance_ms(350);
        engine.tick(clock.now_ms());
        assert_eq!(engine.current_frame().get(DmxAddress::new(19).unwrap()), 255);
        engine.stop_chase();
        assert_eq!(engine.snapshot().chase_interval_ms, Some(350));
    }

    #[test]
    fn recall_all_off_clears_wash_programmer_and_scope_excludes_wash() {
        let clock = FakeClock::new(0);
        let mut engine = EngineState::with_default_club_show();
        // Manually bring up wash lights first.
        engine.set_group_level("all-wash", 220).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(1).unwrap()), 220);

        // Recalling `all-off` must clear BOTH playback and programmer (wash goes to 0).
        engine.recall_scene("all-off", clock.now_ms(), None).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(1).unwrap()), 0);

        // Restrict timeline scope to par group only; wash stays manual even during cue-2.
        engine.set_timeline_scope(TimelineScope {
            mode: crate::timeline::ScopeMode::Include,
            group_ids: vec!["all-par".to_string()],
            fixture_ids: Vec::new(),
        });
        engine.set_group_level("all-wash", 180).unwrap();
        engine.timeline_seek(2_000, clock.now_ms());
        assert_eq!(engine.current_frame().get(DmxAddress::new(1).unwrap()), 180);
    }

    #[test]
    fn multilayer_cue_combines_static_pars_and_beam_sweep() {
        use crate::timeline::{FxConfig, FxKind};
        let clock = FakeClock::new(0);
        let mut engine = EngineState::with_default_club_show();
        engine
            .upsert_cue(Cue {
                id: "multi-1".to_string(),
                number: 99.0,
                name: "雙層測試".to_string(),
                scene_id: "all-off".to_string(),
                timecode_ms: Some(1_000),
                fade_ms: 0,
                delay_ms: 0,
                chase_id: None,
                fx: None,
                fx_layers: vec![
                    FxConfig {
                        kind: FxKind::StaticColor,
                        target_fixture_ids: vec!["par-1".to_string()],
                        speed_ms: 1_000,
                        phase_spread: 0.0,
                        color_a: [255, 110, 0, 20],
                        color_b: [0, 0, 0, 0],
                        intensity: 200,
                        strobe_hz: 4.0,
                    },
                    FxConfig {
                        kind: FxKind::PanTiltSweep,
                        target_fixture_ids: vec!["beam-1".to_string()],
                        speed_ms: 2_000,
                        phase_spread: 0.0,
                        color_a: [255, 255, 255, 255],
                        color_b: [0, 0, 0, 0],
                        intensity: 255,
                        strobe_hz: 4.0,
                    },
                ],
                notes: None,
            })
            .unwrap();
        engine.jump_cue("multi-1", clock.now_ms()).unwrap();
        // Par-1 dimmer=200 (addr 17), red=255 (addr 18); Beam-1 dimmer=255 (addr 86), shutter=105 (addr 87).
        assert_eq!(engine.current_frame().get(DmxAddress::new(17).unwrap()), 200);
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 255);
        assert_eq!(engine.current_frame().get(DmxAddress::new(86).unwrap()), 255);
        assert_eq!(engine.current_frame().get(DmxAddress::new(87).unwrap()), 105);
        assert_eq!(engine.snapshot().active_fx_layers.len(), 2);
    }

    #[test]
    fn static_fx_layer_respects_cue_fade_ms_and_tracks_dirty_flags() {
        use crate::timeline::{FxConfig, FxKind};
        let clock = FakeClock::new(0);
        let mut engine = EngineState::with_default_club_show();
        assert!(!engine.snapshot().dirty_timeline);
        engine
            .upsert_cue(Cue {
                id: "slow-wash".to_string(),
                number: 50.0,
                name: "慢淡入面光".to_string(),
                scene_id: "all-off".to_string(),
                timecode_ms: Some(1_000),
                fade_ms: 10_000,
                delay_ms: 0,
                chase_id: None,
                fx: None,
                fx_layers: vec![FxConfig {
                    kind: FxKind::StaticColor,
                    target_fixture_ids: vec!["wash-1".to_string()],
                    speed_ms: 1_000,
                    phase_spread: 0.0,
                    color_a: [255, 220, 180, 0],
                    color_b: [0, 0, 0, 0],
                    intensity: 255,
                    strobe_hz: 4.0,
                }],
                notes: None,
            })
            .unwrap();
        assert!(engine.snapshot().dirty_timeline);
        engine.jump_cue("slow-wash", clock.now_ms()).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(1).unwrap()), 0);
        clock.advance_ms(5_000);
        engine.tick(clock.now_ms());
        let mid = engine.current_frame().get(DmxAddress::new(1).unwrap());
        assert!((120..=135).contains(&mid), "expected ~128 at 50% of 10s fade, got {mid}");
        clock.advance_ms(5_000);
        engine.tick(clock.now_ms());
        assert_eq!(engine.current_frame().get(DmxAddress::new(1).unwrap()), 255);
        engine.clear_dirty("timeline");
        assert!(!engine.snapshot().dirty_timeline);
    }

    #[test]
    fn cues_auto_renumber_when_reordered_chronologically() {
        let mut engine = EngineState::with_default_club_show();
        engine.reset_blank_timeline();
        assert!(engine.show().cues.is_empty());
        engine
            .upsert_cue(Cue {
                id: "c-a".to_string(),
                number: 1.0,
                name: "first".to_string(),
                scene_id: "all-off".to_string(),
                timecode_ms: Some(5_000),
                fade_ms: 0,
                delay_ms: 0,
                chase_id: None,
                fx: None,
                fx_layers: Vec::new(),
                notes: None,
            })
            .unwrap();
        engine
            .upsert_cue(Cue {
                id: "c-b".to_string(),
                number: 2.0,
                name: "moved-before".to_string(),
                scene_id: "all-off".to_string(),
                timecode_ms: Some(1_000),
                fade_ms: 0,
                delay_ms: 0,
                chase_id: None,
                fx: None,
                fx_layers: Vec::new(),
                notes: None,
            })
            .unwrap();
        let cues = &engine.show().cues;
        assert_eq!(cues[0].name, "moved-before");
        assert_eq!(cues[0].number, 1.0);
        assert_eq!(cues[1].name, "first");
        assert_eq!(cues[1].number, 2.0);
    }

    #[test]
    fn legacy_timeline_scope_and_fx_deserialize_gracefully() {
        let json = r#"{
          "schemaVersion": 1,
          "kind": "dmx-timeline",
          "name": "legacy",
          "durationMs": 10000,
          "timecodeFps": "fps30",
          "scope": { "wash": false, "par": true, "movingHead": true, "other": false },
          "cues": [{
            "id": "c1",
            "number": 1,
            "name": "old",
            "sceneId": "all-off",
            "timecodeMs": 0,
            "fadeMs": 0,
            "delayMs": 0,
            "fx": {
              "kind": "color_cycle",
              "targetFixtureIds": [],
              "speedMs": 2000,
              "phaseSpread": 0.5,
              "colorA": [255, 0, 0, 0],
              "colorB": [0, 0, 255, 0],
              "intensity": 255,
              "strobeHz": 5.0
            }
          }]
        }"#;
        let tl = TimelineFile::from_json(json).expect("legacy timeline must deserialize");
        assert_eq!(tl.scope.mode, crate::timeline::ScopeMode::All);
        assert_eq!(tl.cues[0].resolved_fx_layers().len(), 1);
    }

    #[test]
    fn overlay_scene_toggles_only_listed_channels_without_changing_colors() {
        use crate::show::RawChannelValue;
        let clock = FakeClock::new(0);
        let mut engine = EngineState::with_default_club_show();
        engine.recall_scene("par-red", clock.now_ms(), Some(0)).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(17).unwrap()), 255); // par-1 dim
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 255); // par-1 red
        assert_eq!(engine.current_frame().get(DmxAddress::new(22).unwrap()), 0); // par-1 strobe

        engine
            .upsert_scene(Scene {
                id: "ov-strobe".to_string(),
                name: "爆閃覆蓋".to_string(),
                kind: SceneKind::Overlay,
                color_hint: Some("#d9922e".to_string()),
                color_hint_2: None,
                fade_ms: 0,
                values: vec![SceneValue {
                    fixture_id: "par-1".to_string(),
                    channel_offset: 6,
                    value: 220,
                }],
                raw_values: vec![RawChannelValue {
                    address: DmxAddress::new(2).unwrap(),
                    value: 180,
                }],
            })
            .unwrap();

        // Toggle ON: strobe + raw ch 2 apply, red color untouched.
        engine.recall_scene("ov-strobe", clock.now_ms(), Some(0)).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(18).unwrap()), 255);
        assert_eq!(engine.current_frame().get(DmxAddress::new(22).unwrap()), 220);
        assert_eq!(engine.current_frame().get(DmxAddress::new(2).unwrap()), 180);
        assert_eq!(engine.snapshot().active_overlay_scene_ids, vec!["ov-strobe"]);

        // Switching full color scene keeps overlay running.
        engine.recall_scene("par-blue", clock.now_ms(), Some(0)).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(20).unwrap()), 255);
        assert_eq!(engine.current_frame().get(DmxAddress::new(22).unwrap()), 220);

        // Toggle OFF: returns strobe to 0 while keeping par-blue.
        engine.recall_scene("ov-strobe", clock.now_ms(), Some(0)).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(20).unwrap()), 255);
        assert_eq!(engine.current_frame().get(DmxAddress::new(22).unwrap()), 0);
        assert!(engine.snapshot().active_overlay_scene_ids.is_empty());

        // Toggle ON then recall all-off clears overlays completely.
        engine.recall_scene("ov-strobe", clock.now_ms(), Some(0)).unwrap();
        engine.recall_scene("all-off", clock.now_ms(), Some(0)).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(22).unwrap()), 0);
        assert!(engine.snapshot().active_overlay_scene_ids.is_empty());
    }

    #[test]
    fn auto_fade_slews_at_constant_rate_ac2() {
        let clock = FakeClock::new(0);
        let mut engine = EngineState::with_default_club_show();
        engine.set_auto_fade(true, 2_000);
        engine.tick(clock.now_ms());
        engine.set_group_level("all-wash", 255).unwrap();
        assert_eq!(engine.current_frame().get(DmxAddress::new(1).unwrap()), 0);
        for _ in 0..40 {
            clock.advance_ms(25);
            engine.tick(clock.now_ms());
        }
        let mid = engine.current_frame().get(DmxAddress::new(1).unwrap());
        assert!((120..=135).contains(&mid), "expected ~128, got {mid}");
    }
}
