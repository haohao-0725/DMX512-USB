//! Show file data model: fixture library, patch table, groups, scenes, and chases.

use crate::address::{CoreError, DmxAddress, UniverseId, UNIVERSE_LEN};
use crate::fixture::{builtin_fixtures, ChannelRole, FixtureDefinition};
use crate::stage::StageLayout;
use crate::timeline::{Cue, FxConfig, FxKind, TimecodeFps};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub const SHOW_SCHEMA_VERSION: u32 = 1;

const fn default_timeline_duration_ms() -> u64 {
    60_000
}

const fn default_group_role() -> ChannelRole {
    ChannelRole::Dimmer
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchedFixture {
    pub id: String,
    pub name: String,
    pub fixture_id: String,
    pub mode_name: String,
    pub universe: UniverseId,
    /// 1-based DMX start address (`1..=512`).
    pub address: DmxAddress,
    pub channel_count: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

impl PatchedFixture {
    pub const fn end_address(&self) -> u16 {
        self.address.value() + self.channel_count.saturating_sub(1)
    }

    /// Returns the 1-based DMX address for a 1-based fixture channel offset.
    pub fn channel_address(&self, channel_offset: u16) -> Result<DmxAddress, CoreError> {
        if channel_offset == 0 || channel_offset > self.channel_count {
            return Err(CoreError::InvalidShow(format!(
                "channel offset {channel_offset} is out of range for fixture '{}' ({} ch)",
                self.id, self.channel_count
            )));
        }
        self.address.offset(channel_offset - 1)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FixtureGroup {
    pub id: String,
    pub name: String,
    pub fixture_ids: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_hex: Option<String>,
    #[serde(default = "default_group_role")]
    pub target_role: ChannelRole,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_channel_offset: Option<u16>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneValue {
    pub fixture_id: String,
    /// 1-based channel offset inside the fixture's patched mode.
    pub channel_offset: u16,
    pub value: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawChannelValue {
    pub address: DmxAddress,
    pub value: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SceneKind {
    /// Normal full scene replacing the playback look.
    #[default]
    Full,
    /// Partial/overlay scene touching only explicitly listed channels (e.g. strobe or raw offsets).
    Overlay,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Scene {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub kind: SceneKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_hint: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_hint_2: Option<String>,
    #[serde(default)]
    pub fade_ms: u64,
    #[serde(default)]
    pub values: Vec<SceneValue>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub raw_values: Vec<RawChannelValue>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chase {
    pub id: String,
    pub name: String,
    pub step_scene_ids: Vec<String>,
    pub interval_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bpm: Option<f32>,
    #[serde(default)]
    pub fade_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowFile {
    pub schema_version: u32,
    pub name: String,
    pub fixture_library: Vec<FixtureDefinition>,
    pub patch: Vec<PatchedFixture>,
    pub groups: Vec<FixtureGroup>,
    pub scenes: Vec<Scene>,
    pub chases: Vec<Chase>,
    #[serde(default)]
    pub cues: Vec<Cue>,
    #[serde(default = "default_timeline_duration_ms")]
    pub timeline_duration_ms: u64,
    #[serde(default)]
    pub timecode_fps: TimecodeFps,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage: Option<StageLayout>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_file_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_file_path: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub waveform_peaks: Vec<f32>,
}

impl ShowFile {
    pub fn find_fixture_def(&self, fixture_id: &str) -> Option<&FixtureDefinition> {
        self.fixture_library.iter().find(|f| f.id == fixture_id)
    }

    pub fn find_patched(&self, id: &str) -> Option<&PatchedFixture> {
        self.patch.iter().find(|p| p.id == id)
    }

    pub fn find_group(&self, id: &str) -> Option<&FixtureGroup> {
        self.groups.iter().find(|g| g.id == id)
    }

    pub fn find_scene(&self, id: &str) -> Option<&Scene> {
        self.scenes.iter().find(|s| s.id == id)
    }

    pub fn find_chase(&self, id: &str) -> Option<&Chase> {
        self.chases.iter().find(|c| c.id == id)
    }

    pub fn find_cue(&self, id: &str) -> Option<&Cue> {
        self.cues.iter().find(|c| c.id == id)
    }

    pub fn upsert_cue(&mut self, cue: Cue) -> Result<(), CoreError> {
        if self.find_scene(&cue.scene_id).is_none() {
            return Err(CoreError::SceneNotFound(cue.scene_id));
        }
        if let Some(existing) = self.cues.iter_mut().find(|c| c.id == cue.id) {
            *existing = cue;
        } else {
            self.cues.push(cue);
        }
        self.sort_cues();
        Ok(())
    }

    pub fn delete_cue(&mut self, cue_id: &str) -> Result<(), CoreError> {
        let pos = self
            .cues
            .iter()
            .position(|c| c.id == cue_id)
            .ok_or_else(|| CoreError::CueNotFound(cue_id.to_string()))?;
        self.cues.remove(pos);
        Ok(())
    }

    pub fn sort_cues(&mut self) {
        self.cues.sort_by(|a, b| match (a.timecode_ms, b.timecode_ms) {
            (Some(ta), Some(tb)) => ta.cmp(&tb).then_with(|| a.number.total_cmp(&b.number)),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => a.number.total_cmp(&b.number),
        });
        // Always keep cue numbers strictly sequential in chronological order (1, 2, 3...).
        for (idx, cue) in self.cues.iter_mut().enumerate() {
            cue.number = (idx + 1) as f32;
        }
    }

    pub fn upsert_group(&mut self, group: FixtureGroup) -> Result<(), CoreError> {
        if group.id.trim().is_empty() || group.name.trim().is_empty() {
            return Err(CoreError::InvalidShow(
                "group id and name must not be empty".to_string(),
            ));
        }
        if let Some(existing) = self.groups.iter_mut().find(|g| g.id == group.id) {
            *existing = group;
        } else {
            self.groups.push(group);
        }
        Ok(())
    }

    pub fn delete_group(&mut self, group_id: &str) -> Result<(), CoreError> {
        let pos = self
            .groups
            .iter()
            .position(|g| g.id == group_id)
            .ok_or_else(|| CoreError::GroupNotFound(group_id.to_string()))?;
        self.groups.remove(pos);
        Ok(())
    }

    pub fn upsert_scene(&mut self, scene: Scene) -> Result<(), CoreError> {
        if scene.id.trim().is_empty() || scene.name.trim().is_empty() {
            return Err(CoreError::InvalidShow(
                "scene id and name must not be empty".to_string(),
            ));
        }
        if let Some(existing) = self.scenes.iter_mut().find(|s| s.id == scene.id) {
            *existing = scene;
        } else {
            self.scenes.push(scene);
        }
        Ok(())
    }

    pub fn delete_scene(&mut self, scene_id: &str) -> Result<(), CoreError> {
        let pos = self
            .scenes
            .iter()
            .position(|s| s.id == scene_id)
            .ok_or_else(|| CoreError::SceneNotFound(scene_id.to_string()))?;
        self.scenes.remove(pos);
        Ok(())
    }

    pub fn upsert_chase(&mut self, chase: Chase) -> Result<(), CoreError> {
        if chase.id.trim().is_empty() || chase.name.trim().is_empty() {
            return Err(CoreError::InvalidShow(
                "chase id and name must not be empty".to_string(),
            ));
        }
        if let Some(existing) = self.chases.iter_mut().find(|c| c.id == chase.id) {
            *existing = chase;
        } else {
            self.chases.push(chase);
        }
        Ok(())
    }

    pub fn delete_chase(&mut self, chase_id: &str) -> Result<(), CoreError> {
        let pos = self
            .chases
            .iter()
            .position(|c| c.id == chase_id)
            .ok_or_else(|| CoreError::ChaseNotFound(chase_id.to_string()))?;
        self.chases.remove(pos);
        Ok(())
    }

    /// Creates a blank show keeping the three built-in club fixture definitions ready to patch.
    pub fn blank_show() -> Self {
        Self {
            schema_version: SHOW_SCHEMA_VERSION,
            name: "空白場次".to_string(),
            fixture_library: builtin_fixtures(),
            patch: Vec::new(),
            groups: Vec::new(),
            scenes: Vec::new(),
            chases: Vec::new(),
            cues: Vec::new(),
            timeline_duration_ms: default_timeline_duration_ms(),
            timecode_fps: TimecodeFps::default(),
            stage: Some(StageLayout::club_tripod_4_preset(&[])),
            audio_file_name: None,
            audio_file_path: None,
            waveform_peaks: Vec::new(),
        }
    }

    pub fn total_patched_channels(&self) -> usize {
        self.patch.iter().map(|p| p.channel_count as usize).sum()
    }

    pub fn validate(&self) -> Result<(), CoreError> {
        if self.schema_version != SHOW_SCHEMA_VERSION {
            return Err(CoreError::InvalidShow(format!(
                "unsupported schemaVersion {} (expected {SHOW_SCHEMA_VERSION})",
                self.schema_version
            )));
        }

        let mut def_ids = BTreeSet::new();
        for def in &self.fixture_library {
            def.validate()?;
            if !def_ids.insert(&def.id) {
                return Err(CoreError::DuplicateId(def.id.clone()));
            }
        }

        let mut seen_patch_ids = BTreeSet::new();
        for (i, item) in self.patch.iter().enumerate() {
            if !seen_patch_ids.insert(&item.id) {
                return Err(CoreError::DuplicateId(item.id.clone()));
            }
            let def = self
                .find_fixture_def(&item.fixture_id)
                .ok_or_else(|| CoreError::FixtureDefNotFound(item.fixture_id.clone()))?;
            let mode = def.mode(&item.mode_name).ok_or_else(|| {
                CoreError::FixtureModeNotFound {
                    fixture_id: item.fixture_id.clone(),
                    mode: item.mode_name.clone(),
                }
            })?;
            let expected_count = mode.channel_count();
            if item.channel_count != expected_count {
                return Err(CoreError::InvalidShow(format!(
                    "patched fixture '{}' channelCount {} does not match mode '{}' ({})",
                    item.id, item.channel_count, mode.name, expected_count
                )));
            }
            let start = item.address.value();
            let end = item.end_address();
            if end as usize > UNIVERSE_LEN {
                return Err(CoreError::RangeOutOfBounds {
                    start,
                    len: item.channel_count as usize,
                });
            }
            for other in &self.patch[..i] {
                if other.universe != item.universe {
                    continue;
                }
                let o_start = other.address.value();
                let o_end = other.end_address();
                let overlap_start = start.max(o_start);
                let overlap_end = end.min(o_end);
                if overlap_start <= overlap_end {
                    return Err(CoreError::PatchConflict {
                        fixture_id: item.id.clone(),
                        existing_id: other.id.clone(),
                        universe: item.universe.value(),
                        start: overlap_start,
                        end: overlap_end,
                    });
                }
            }
        }
        Ok(())
    }

    pub fn add_patch(&mut self, mut item: PatchedFixture) -> Result<(), CoreError> {
        if self.patch.iter().any(|p| p.id == item.id) {
            return Err(CoreError::DuplicateId(item.id));
        }
        let def = self
            .find_fixture_def(&item.fixture_id)
            .ok_or_else(|| CoreError::FixtureDefNotFound(item.fixture_id.clone()))?;
        let mode = def.mode(&item.mode_name).ok_or_else(|| {
            CoreError::FixtureModeNotFound {
                fixture_id: item.fixture_id.clone(),
                mode: item.mode_name.clone(),
            }
        })?;
        item.channel_count = mode.channel_count();

        let start = item.address.value();
        let end = item.end_address();
        if end as usize > UNIVERSE_LEN {
            return Err(CoreError::RangeOutOfBounds {
                start,
                len: item.channel_count as usize,
            });
        }
        for existing in &self.patch {
            if existing.universe != item.universe {
                continue;
            }
            let overlap_start = start.max(existing.address.value());
            let overlap_end = end.min(existing.end_address());
            if overlap_start <= overlap_end {
                return Err(CoreError::PatchConflict {
                    fixture_id: item.id,
                    existing_id: existing.id.clone(),
                    universe: item.universe.value(),
                    start: overlap_start,
                    end: overlap_end,
                });
            }
        }
        self.patch.push(item);
        Ok(())
    }

    /// Atomically validates and appends a batch of patched fixtures (all-or-nothing).
    pub fn add_patch_batch(&mut self, items: Vec<PatchedFixture>) -> Result<(), CoreError> {
        if items.is_empty() {
            return Err(CoreError::InvalidShow(
                "batch patch list must not be empty".to_string(),
            ));
        }
        let mut candidate = self.clone();
        for item in items {
            candidate.add_patch(item)?;
        }
        self.patch = candidate.patch;
        Ok(())
    }

    /// Updates user-visible name and optional icon override without changing the stable `id`.
    pub fn update_patch_meta(
        &mut self,
        id: &str,
        name: String,
        icon: Option<String>,
    ) -> Result<(), CoreError> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidShow(
                "fixture name must not be empty".to_string(),
            ));
        }
        let cleaned_icon = icon.and_then(|s| {
            let t = s.trim().to_string();
            if t.is_empty() { None } else { Some(t) }
        });
        if let Some(ref ic) = cleaned_icon {
            if !ic
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
            {
                return Err(CoreError::InvalidShow(format!(
                    "invalid icon identifier '{ic}'"
                )));
            }
        }
        let item = self
            .patch
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| CoreError::PatchedFixtureNotFound(id.to_string()))?;
        item.name = trimmed.to_string();
        item.icon = cleaned_icon;
        Ok(())
    }

    /// Finds the first contiguous range of `channel_count` free slots on `universe`.
    pub fn next_free_address(&self, universe: UniverseId, channel_count: u16) -> Option<DmxAddress> {
        let len = channel_count as usize;
        if len == 0 || len > UNIVERSE_LEN {
            return None;
        }
        let mut occupied = [false; UNIVERSE_LEN];
        for p in &self.patch {
            if p.universe != universe {
                continue;
            }
            let start = p.address.index();
            let end = (start + p.channel_count as usize).min(UNIVERSE_LEN);
            for slot in &mut occupied[start..end] {
                *slot = true;
            }
        }
        let mut run = 0usize;
        for (idx, used) in occupied.iter().enumerate() {
            if !used {
                run += 1;
                if run == len {
                    return DmxAddress::from_index(idx + 1 - len).ok();
                }
            } else {
                run = 0;
            }
        }
        None
    }

    pub fn remove_patch(&mut self, id: &str) -> Result<(), CoreError> {
        let pos = self
            .patch
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| CoreError::PatchedFixtureNotFound(id.to_string()))?;
        self.patch.remove(pos);
        for group in &mut self.groups {
            group.fixture_ids.retain(|fid| fid != id);
        }
        for scene in &mut self.scenes {
            scene.values.retain(|v| v.fixture_id != id);
        }
        Ok(())
    }

    pub fn update_patch_address(
        &mut self,
        id: &str,
        universe: UniverseId,
        address: DmxAddress,
    ) -> Result<(), CoreError> {
        let pos = self
            .patch
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| CoreError::PatchedFixtureNotFound(id.to_string()))?;
        let count = self.patch[pos].channel_count;
        let start = address.value();
        let end = start + count.saturating_sub(1);
        if end as usize > UNIVERSE_LEN {
            return Err(CoreError::RangeOutOfBounds {
                start,
                len: count as usize,
            });
        }
        for (i, other) in self.patch.iter().enumerate() {
            if i == pos || other.universe != universe {
                continue;
            }
            let overlap_start = start.max(other.address.value());
            let overlap_end = end.min(other.end_address());
            if overlap_start <= overlap_end {
                return Err(CoreError::PatchConflict {
                    fixture_id: id.to_string(),
                    existing_id: other.id.clone(),
                    universe: universe.value(),
                    start: overlap_start,
                    end: overlap_end,
                });
            }
        }
        self.patch[pos].universe = universe;
        self.patch[pos].address = address;
        Ok(())
    }

    pub fn upsert_fixture_def(&mut self, def: FixtureDefinition) -> Result<(), CoreError> {
        def.validate()?;
        for patched in self.patch.iter().filter(|p| p.fixture_id == def.id) {
            let mode = def.mode(&patched.mode_name).ok_or_else(|| {
                CoreError::InvalidShow(format!(
                    "cannot update fixture '{}': patched fixture '{}' requires mode '{}'",
                    def.id, patched.name, patched.mode_name
                ))
            })?;
            if mode.channel_count() != patched.channel_count {
                return Err(CoreError::InvalidShow(format!(
                    "cannot update fixture '{}': mode '{}' changed from {}ch to {}ch while used by '{}'",
                    def.id,
                    patched.mode_name,
                    patched.channel_count,
                    mode.channel_count(),
                    patched.name
                )));
            }
        }
        if let Some(existing) = self.fixture_library.iter_mut().find(|f| f.id == def.id) {
            *existing = def;
        } else {
            self.fixture_library.push(def);
        }
        Ok(())
    }

    /// Adds user-saved fixture definitions that are not already present in this show.
    pub fn merge_missing_fixture_defs(&mut self, defs: &[FixtureDefinition]) {
        for def in defs {
            if def.validate().is_err() {
                continue;
            }
            if !self.fixture_library.iter().any(|existing| existing.id == def.id) {
                self.fixture_library.push(def.clone());
            }
        }
    }

    pub fn delete_fixture_def(&mut self, fixture_id: &str) -> Result<(), CoreError> {
        if self.patch.iter().any(|p| p.fixture_id == fixture_id) {
            return Err(CoreError::FixtureInUse(fixture_id.to_string()));
        }
        let pos = self
            .fixture_library
            .iter()
            .position(|f| f.id == fixture_id)
            .ok_or_else(|| CoreError::FixtureDefNotFound(fixture_id.to_string()))?;
        self.fixture_library.remove(pos);
        Ok(())
    }

    pub fn to_json_pretty(&self) -> Result<String, CoreError> {
        serde_json::to_string_pretty(self).map_err(|e| CoreError::Json(e.to_string()))
    }

    pub fn from_json(json: &str) -> Result<Self, CoreError> {
        let show: Self = serde_json::from_str(json).map_err(|e| CoreError::Json(e.to_string()))?;
        show.validate()?;
        Ok(show)
    }

    /// Creates the default club show:
    /// 8× Wash (2ch, 1–16) + 8× RGBW Par (8ch, 17–80) + 2× Beam (16ch, 81–112) = 112 ch.
    pub fn default_club_show() -> Self {
        let fixture_library = builtin_fixtures();
        let mut patch = Vec::new();
        let mut wash_ids = Vec::new();
        let mut par_ids = Vec::new();
        let mut par_odd_ids = Vec::new();
        let mut par_even_ids = Vec::new();
        let mut beam_ids = Vec::new();

        for n in 1..=8u16 {
            let id = format!("wash-{n}");
            wash_ids.push(id.clone());
            patch.push(PatchedFixture {
                id,
                name: format!("面光 {n}"),
                fixture_id: "generic-wash-2ch".to_string(),
                mode_name: "2CH".to_string(),
                universe: UniverseId::FIRST,
                address: DmxAddress::new(1 + (n - 1) * 2).unwrap(),
                channel_count: 2,
                icon: None,
            });
        }

        for n in 1..=8u16 {
            let id = format!("par-{n}");
            par_ids.push(id.clone());
            if n % 2 == 1 {
                par_odd_ids.push(id.clone());
            } else {
                par_even_ids.push(id.clone());
            }
            patch.push(PatchedFixture {
                id,
                name: format!("彩燈 {n}"),
                fixture_id: "generic-par-rgbw-8ch".to_string(),
                mode_name: "8CH".to_string(),
                universe: UniverseId::FIRST,
                address: DmxAddress::new(17 + (n - 1) * 8).unwrap(),
                channel_count: 8,
                icon: None,
            });
        }

        for n in 1..=2u16 {
            let id = format!("beam-{n}");
            beam_ids.push(id.clone());
            patch.push(PatchedFixture {
                id,
                name: format!("Beam {n}"),
                fixture_id: "generic-beam-230w-7r-16ch".to_string(),
                mode_name: "16CH".to_string(),
                universe: UniverseId::FIRST,
                address: DmxAddress::new(81 + (n - 1) * 16).unwrap(),
                channel_count: 16,
                icon: None,
            });
        }

        let groups = vec![
            FixtureGroup {
                id: "all-wash".to_string(),
                name: "全部面光".to_string(),
                fixture_ids: wash_ids.clone(),
                color_hex: Some("#E8D5B0".to_string()),
                target_role: ChannelRole::Dimmer,
                custom_channel_offset: None,
            },
            FixtureGroup {
                id: "all-par".to_string(),
                name: "全部彩燈".to_string(),
                fixture_ids: par_ids.clone(),
                color_hex: Some("#D9922E".to_string()),
                target_role: ChannelRole::Dimmer,
                custom_channel_offset: None,
            },
            FixtureGroup {
                id: "par-odd".to_string(),
                name: "彩燈單數組".to_string(),
                fixture_ids: par_odd_ids,
                color_hex: Some("#E09A3C".to_string()),
                target_role: ChannelRole::Dimmer,
                custom_channel_offset: None,
            },
            FixtureGroup {
                id: "par-even".to_string(),
                name: "彩燈雙數組".to_string(),
                fixture_ids: par_even_ids,
                color_hex: Some("#38A3B8".to_string()),
                target_role: ChannelRole::Dimmer,
                custom_channel_offset: None,
            },
            FixtureGroup {
                id: "all-beam".to_string(),
                name: "全部 Beam".to_string(),
                fixture_ids: beam_ids.clone(),
                color_hex: Some("#F5F5F0".to_string()),
                target_role: ChannelRole::Dimmer,
                custom_channel_offset: None,
            },
        ];

        let rgbw_scene = |id: &str, name: &str, hint: &str, r: u8, g: u8, b: u8, w: u8| {
            let mut values = Vec::with_capacity(par_ids.len() * 5);
            for fid in &par_ids {
                values.push(SceneValue {
                    fixture_id: fid.clone(),
                    channel_offset: 1,
                    value: 255,
                });
                values.push(SceneValue {
                    fixture_id: fid.clone(),
                    channel_offset: 2,
                    value: r,
                });
                values.push(SceneValue {
                    fixture_id: fid.clone(),
                    channel_offset: 3,
                    value: g,
                });
                values.push(SceneValue {
                    fixture_id: fid.clone(),
                    channel_offset: 4,
                    value: b,
                });
                values.push(SceneValue {
                    fixture_id: fid.clone(),
                    channel_offset: 5,
                    value: w,
                });
                values.push(SceneValue {
                    fixture_id: fid.clone(),
                    channel_offset: 6,
                    value: 0,
                });
                values.push(SceneValue {
                    fixture_id: fid.clone(),
                    channel_offset: 7,
                    value: 0,
                });
                values.push(SceneValue {
                    fixture_id: fid.clone(),
                    channel_offset: 8,
                    value: 0,
                });
            }
            Scene {
                id: id.to_string(),
                name: name.to_string(),
                kind: SceneKind::Full,
                color_hint: Some(hint.to_string()),
                color_hint_2: None,
                fade_ms: 0,
                values,
                raw_values: Vec::new(),
            }
        };

        let wash_scene = |id: &str, name: &str, dim: u8| Scene {
            id: id.to_string(),
            name: name.to_string(),
            kind: SceneKind::Full,
            color_hint: Some("#E8D5B0".to_string()),
            color_hint_2: None,
            fade_ms: 0,
            values: wash_ids
                .iter()
                .flat_map(|fid| {
                    [
                        SceneValue {
                            fixture_id: fid.clone(),
                            channel_offset: 1,
                            value: dim,
                        },
                        SceneValue {
                            fixture_id: fid.clone(),
                            channel_offset: 2,
                            value: 0,
                        },
                    ]
                })
                .collect(),
            raw_values: Vec::new(),
        };

        let beam_home = Scene {
            id: "beam-home".to_string(),
            name: "Beam 定位白光".to_string(),
            kind: SceneKind::Full,
            color_hint: Some("#F5F5F0".to_string()),
            color_hint_2: None,
            fade_ms: 0,
            values: beam_ids
                .iter()
                .flat_map(|fid| {
                    [
                        (1, 127),
                        (3, 127),
                        (6, 255),
                        (7, 105), // open shutter
                        (8, 0),   // white
                        (13, 127),
                    ]
                    .into_iter()
                    .map(move |(offset, value)| SceneValue {
                        fixture_id: fid.clone(),
                        channel_offset: offset,
                        value,
                    })
                })
                .collect(),
            raw_values: Vec::new(),
        };

        let scenes = vec![
            Scene {
                id: "all-off".to_string(),
                name: "全部歸零".to_string(),
                kind: SceneKind::Full,
                color_hint: Some("#2A2A2D".to_string()),
                color_hint_2: None,
                fade_ms: 0,
                values: Vec::new(),
                raw_values: Vec::new(),
            },
            wash_scene("wash-full", "面光全亮", 255),
            wash_scene("wash-half", "面光 50%", 128),
            rgbw_scene("par-red", "彩燈紅", "#D84A4A", 255, 0, 0, 0),
            rgbw_scene("par-green", "彩燈綠", "#3FA363", 0, 255, 0, 0),
            rgbw_scene("par-blue", "彩燈藍", "#3B7DDD", 0, 0, 255, 0),
            rgbw_scene("par-white", "彩燈白", "#F0F0EB", 0, 0, 0, 255),
            rgbw_scene("par-amber", "彩燈暖琥珀", "#E09A3C", 255, 110, 0, 40),
            rgbw_scene("par-cyan", "彩燈青藍", "#38A3B8", 0, 220, 255, 0),
            rgbw_scene("par-magenta", "彩燈洋紅", "#C24B96", 255, 0, 200, 0),
            beam_home,
        ];

        let chases = vec![
            Chase {
                id: "chase-rgbw".to_string(),
                name: "RGBW 四色輪替".to_string(),
                step_scene_ids: vec![
                    "par-red".to_string(),
                    "par-green".to_string(),
                    "par-blue".to_string(),
                    "par-white".to_string(),
                ],
                interval_ms: 800,
                bpm: Some(75.0),
                fade_ms: 0,
            },
            Chase {
                id: "chase-warm-cool".to_string(),
                name: "冷暖緩慢交替".to_string(),
                step_scene_ids: vec!["par-amber".to_string(), "par-cyan".to_string()],
                interval_ms: 1500,
                bpm: Some(40.0),
                fade_ms: 400,
            },
            Chase {
                id: "chase-red-blue".to_string(),
                name: "紅藍快閃切換".to_string(),
                step_scene_ids: vec!["par-red".to_string(), "par-blue".to_string()],
                interval_ms: 400,
                bpm: Some(150.0),
                fade_ms: 0,
            },
        ];

        let cues = vec![
            Cue {
                id: "cue-1".to_string(),
                number: 1.0,
                name: "開場黑場".to_string(),
                scene_id: "all-off".to_string(),
                timecode_ms: Some(0),
                fade_ms: 0,
                delay_ms: 0,
                chase_id: None,
                fx: None,
                fx_layers: Vec::new(),
                notes: None,
            },
            Cue {
                id: "cue-2".to_string(),
                number: 2.0,
                name: "面光呼吸進場".to_string(),
                scene_id: "wash-half".to_string(),
                timecode_ms: Some(2_000),
                fade_ms: 800,
                delay_ms: 0,
                chase_id: None,
                fx: None,
                fx_layers: vec![FxConfig {
                    kind: FxKind::DimmerPulse,
                    target_fixture_ids: wash_ids.clone(),
                    speed_ms: 2_800,
                    phase_spread: 0.35,
                    color_a: [255, 220, 180, 0],
                    color_b: [0, 0, 0, 0],
                    intensity: 230,
                    strobe_hz: 4.0,
                }],
                notes: Some("柔和呼吸波浪".to_string()),
            },
            Cue {
                id: "cue-3".to_string(),
                number: 3.0,
                name: "暖琥珀 / 青藍交替".to_string(),
                scene_id: "par-amber".to_string(),
                timecode_ms: Some(6_000),
                fade_ms: 500,
                delay_ms: 0,
                chase_id: None,
                fx: None,
                fx_layers: vec![FxConfig {
                    kind: FxKind::ColorAlt,
                    target_fixture_ids: par_ids.clone(),
                    speed_ms: 1_200,
                    phase_spread: 0.75,
                    color_a: [255, 110, 0, 30],
                    color_b: [0, 200, 255, 0],
                    intensity: 255,
                    strobe_hz: 6.0,
                }],
                notes: None,
            },
            Cue {
                id: "cue-4".to_string(),
                number: 4.0,
                name: "彩燈彩虹流動".to_string(),
                scene_id: "par-cyan".to_string(),
                timecode_ms: Some(12_000),
                fade_ms: 400,
                delay_ms: 0,
                chase_id: None,
                fx: None,
                fx_layers: vec![FxConfig {
                    kind: FxKind::ColorCycle,
                    target_fixture_ids: par_ids.clone(),
                    speed_ms: 2_400,
                    phase_spread: 0.85,
                    color_a: [255, 0, 0, 0],
                    color_b: [0, 0, 255, 0],
                    intensity: 255,
                    strobe_hz: 6.0,
                }],
                notes: None,
            },
            Cue {
                id: "cue-5".to_string(),
                number: 5.0,
                name: "紅藍頻閃爆閃".to_string(),
                scene_id: "par-magenta".to_string(),
                timecode_ms: Some(18_000),
                fade_ms: 0,
                delay_ms: 0,
                chase_id: None,
                fx: None,
                fx_layers: vec![FxConfig {
                    kind: FxKind::StrobeBurst,
                    target_fixture_ids: par_ids.clone(),
                    speed_ms: 800,
                    phase_spread: 0.5,
                    color_a: [255, 0, 0, 0],
                    color_b: [0, 0, 255, 0],
                    intensity: 255,
                    strobe_hz: 5.0,
                }],
                notes: None,
            },
            Cue {
                id: "cue-6".to_string(),
                number: 6.0,
                name: "Beam 畫圓掃動".to_string(),
                scene_id: "beam-home".to_string(),
                timecode_ms: Some(24_000),
                fade_ms: 300,
                delay_ms: 0,
                chase_id: None,
                fx: None,
                fx_layers: vec![FxConfig {
                    kind: FxKind::PanTiltSweep,
                    target_fixture_ids: beam_ids.clone(),
                    speed_ms: 3_600,
                    phase_spread: 0.5,
                    color_a: [255, 255, 255, 255],
                    color_b: [0, 0, 0, 0],
                    intensity: 255,
                    strobe_hz: 6.0,
                }],
                notes: None,
            },
            Cue {
                id: "cue-7".to_string(),
                number: 7.0,
                name: "RGBW 四色輪替".to_string(),
                scene_id: "par-red".to_string(),
                timecode_ms: Some(30_000),
                fade_ms: 0,
                delay_ms: 0,
                chase_id: Some("chase-rgbw".to_string()),
                fx: None,
                fx_layers: Vec::new(),
                notes: None,
            },
            Cue {
                id: "cue-8".to_string(),
                number: 8.0,
                name: "收尾淡出歸零".to_string(),
                scene_id: "all-off".to_string(),
                timecode_ms: Some(36_000),
                fade_ms: 1_500,
                delay_ms: 0,
                chase_id: None,
                fx: None,
                fx_layers: Vec::new(),
                notes: None,
            },
        ];

        let stage = Some(StageLayout::dual_truss_preset(&patch, &fixture_library));
        let show = Self {
            schema_version: SHOW_SCHEMA_VERSION,
            name: "社團預設場次".to_string(),
            fixture_library,
            patch,
            groups,
            scenes,
            chases,
            cues,
            timeline_duration_ms: 45_000,
            timecode_fps: TimecodeFps::Fps30,
            stage,
            audio_file_name: None,
            audio_file_path: None,
            waveform_peaks: Vec::new(),
        };
        show.validate().expect("default club show must be valid");
        show
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_club_show_matches_spec_ac1() {
        let show = ShowFile::default_club_show();
        assert_eq!(show.patch.len(), 18);
        assert_eq!(show.total_patched_channels(), 112);
        assert!(show.validate().is_ok());
    }

    #[test]
    fn patch_add_rejects_overlap_and_overflow_ac2() {
        let mut show = ShowFile::default_club_show();
        let conflict = PatchedFixture {
            id: "wash-conflict".to_string(),
            name: "衝突面光".to_string(),
            fixture_id: "generic-wash-2ch".to_string(),
            mode_name: "2CH".to_string(),
            universe: UniverseId::FIRST,
            address: DmxAddress::new(16).unwrap(),
            channel_count: 2,
            icon: None,
        };
        let err = show.add_patch(conflict).unwrap_err();
        assert!(matches!(
            err,
            CoreError::PatchConflict {
                universe: 1,
                start: 16,
                end: 16,
                ..
            }
        ));

        let overflow = PatchedFixture {
            id: "par-overflow".to_string(),
            name: "越界彩燈".to_string(),
            fixture_id: "generic-par-rgbw-8ch".to_string(),
            mode_name: "8CH".to_string(),
            universe: UniverseId::FIRST,
            address: DmxAddress::new(510).unwrap(),
            channel_count: 8,
            icon: None,
        };
        assert!(matches!(
            show.add_patch(overflow),
            Err(CoreError::RangeOutOfBounds { .. })
        ));
    }

    #[test]
    fn show_json_round_trip_matches_ac3() {
        let original = ShowFile::default_club_show();
        let json = original.to_json_pretty().unwrap();
        let parsed = ShowFile::from_json(&json).unwrap();
        assert_eq!(parsed, original);
    }

    #[test]
    fn blank_show_has_empty_patch_and_keeps_library() {
        let blank = ShowFile::blank_show();
        assert_eq!(blank.fixture_library.len(), 3);
        assert!(blank.patch.is_empty());
        assert!(blank.groups.is_empty());
        assert!(blank.scenes.is_empty());
        assert!(blank.chases.is_empty());
        assert!(blank.cues.is_empty());
        assert!(blank.validate().is_ok());
    }

    #[test]
    fn legacy_show_json_without_cues_deserializes() {
        let mut value: serde_json::Value =
            serde_json::from_str(&ShowFile::default_club_show().to_json_pretty().unwrap()).unwrap();
        if let Some(obj) = value.as_object_mut() {
            obj.remove("cues");
            obj.remove("timelineDurationMs");
            obj.remove("timecodeFps");
        }
        let parsed = ShowFile::from_json(&value.to_string()).unwrap();
        assert!(parsed.cues.is_empty());
        assert_eq!(parsed.timeline_duration_ms, 60_000);
        assert_eq!(parsed.timecode_fps, TimecodeFps::Fps30);
    }

    #[test]
    fn batch_patch_is_atomic_and_next_free_address_tracks_gaps() {
        let mut show = ShowFile::default_club_show();
        assert_eq!(
            show.next_free_address(UniverseId::FIRST, 2),
            Some(DmxAddress::new(113).unwrap())
        );

        // Removing wash-1 opens a 2-channel gap at 1..=2.
        show.remove_patch("wash-1").unwrap();
        assert_eq!(
            show.next_free_address(UniverseId::FIRST, 2),
            Some(DmxAddress::new(1).unwrap())
        );
        assert_eq!(
            show.next_free_address(UniverseId::FIRST, 8),
            Some(DmxAddress::new(113).unwrap())
        );

        // Batch where the second item collides rejects the entire batch.
        let bad_batch = vec![
            PatchedFixture {
                id: "extra-1".to_string(),
                name: "加燈 1".to_string(),
                fixture_id: "generic-wash-2ch".to_string(),
                mode_name: "2CH".to_string(),
                universe: UniverseId::FIRST,
                address: DmxAddress::new(113).unwrap(),
                channel_count: 2,
                icon: None,
            },
            PatchedFixture {
                id: "extra-2".to_string(),
                name: "加燈 2".to_string(),
                fixture_id: "generic-wash-2ch".to_string(),
                mode_name: "2CH".to_string(),
                universe: UniverseId::FIRST,
                address: DmxAddress::new(16).unwrap(),
                channel_count: 2,
                icon: None,
            },
        ];
        assert!(show.add_patch_batch(bad_batch).is_err());
        assert!(show.find_patched("extra-1").is_none());

        // Valid batch commits atomically.
        let ok_batch = vec![
            PatchedFixture {
                id: "extra-1".to_string(),
                name: "加燈 1".to_string(),
                fixture_id: "generic-wash-2ch".to_string(),
                mode_name: "2CH".to_string(),
                universe: UniverseId::FIRST,
                address: DmxAddress::new(113).unwrap(),
                channel_count: 2,
                icon: Some("focus".to_string()),
            },
            PatchedFixture {
                id: "extra-2".to_string(),
                name: "加燈 2".to_string(),
                fixture_id: "generic-wash-2ch".to_string(),
                mode_name: "2CH".to_string(),
                universe: UniverseId::FIRST,
                address: DmxAddress::new(115).unwrap(),
                channel_count: 2,
                icon: None,
            },
        ];
        show.add_patch_batch(ok_batch).unwrap();
        assert!(show.find_patched("extra-1").is_some());
        assert!(show.find_patched("extra-2").is_some());
    }

    #[test]
    fn update_patch_meta_preserves_id_and_upsert_guards_in_use_channel_count() {
        let mut show = ShowFile::default_club_show();
        show.update_patch_meta(
            "wash-2",
            "主唱左面光".to_string(),
            Some("focus".to_string()),
        )
        .unwrap();
        let w2 = show.find_patched("wash-2").unwrap();
        assert_eq!(w2.name, "主唱左面光");
        assert_eq!(w2.icon.as_deref(), Some("focus"));
        assert!(show.find_group("all-wash").unwrap().fixture_ids.contains(&"wash-2".to_string()));

        // Reject shrinking/changing channel count of an in-use fixture mode.
        let mut changed = show.find_fixture_def("generic-wash-2ch").unwrap().clone();
        changed.modes[0].channels.pop();
        assert!(show.upsert_fixture_def(changed).is_err());

        // Allow metadata/icon update when modes & channel count stay compatible.
        let mut meta_only = show.find_fixture_def("generic-wash-2ch").unwrap().clone();
        meta_only.icon = Some("sun".to_string());
        assert!(show.upsert_fixture_def(meta_only).is_ok());
    }
}
