//! Show file data model: fixture library, patch table, groups, scenes, and chases.

use crate::address::{CoreError, DmxAddress, UniverseId, UNIVERSE_LEN};
use crate::fixture::{builtin_fixtures, FixtureDefinition};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub const SHOW_SCHEMA_VERSION: u32 = 1;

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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Scene {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_hint: Option<String>,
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
        if let Some(existing) = self.fixture_library.iter_mut().find(|f| f.id == def.id) {
            *existing = def;
        } else {
            self.fixture_library.push(def);
        }
        Ok(())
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
            });
        }

        let groups = vec![
            FixtureGroup {
                id: "all-wash".to_string(),
                name: "全部面光".to_string(),
                fixture_ids: wash_ids.clone(),
            },
            FixtureGroup {
                id: "all-par".to_string(),
                name: "全部彩燈".to_string(),
                fixture_ids: par_ids.clone(),
            },
            FixtureGroup {
                id: "par-odd".to_string(),
                name: "彩燈單數組".to_string(),
                fixture_ids: par_odd_ids,
            },
            FixtureGroup {
                id: "par-even".to_string(),
                name: "彩燈雙數組".to_string(),
                fixture_ids: par_even_ids,
            },
            FixtureGroup {
                id: "all-beam".to_string(),
                name: "全部 Beam".to_string(),
                fixture_ids: beam_ids.clone(),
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
                color_hint: Some(hint.to_string()),
                fade_ms: 0,
                values,
                raw_values: Vec::new(),
            }
        };

        let wash_scene = |id: &str, name: &str, dim: u8| Scene {
            id: id.to_string(),
            name: name.to_string(),
            color_hint: Some("#E8D5B0".to_string()),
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
            color_hint: Some("#F5F5F0".to_string()),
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
                color_hint: Some("#2A2A2D".to_string()),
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

        let show = Self {
            schema_version: SHOW_SCHEMA_VERSION,
            name: "社團預設場次".to_string(),
            fixture_library,
            patch,
            groups,
            scenes,
            chases,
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
}
