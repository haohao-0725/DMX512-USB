//! Custom 3D stage layout model (tripod T-bars, trusses, floor stands, free fixture placements).

use crate::address::CoreError;
use crate::fixture::{FixtureCategory, FixtureDefinition};
use crate::show::PatchedFixture;
use serde::{Deserialize, Serialize};

pub const STAGE_SCHEMA_VERSION: u32 = 1;
pub const STAGE_FILE_KIND: &str = "dmx-stage";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SupportKind {
    /// Speaker/lighting tripod with horizontal T-bar holding fixtures (e.g., 2 fixtures per bar).
    #[default]
    Tripod,
    /// Overhead aluminum truss spanning between upright towers.
    Truss,
    /// Low floor base / wedge placement.
    Floor,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageSupport {
    pub id: String,
    pub name: String,
    pub kind: SupportKind,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    #[serde(default)]
    pub rotation_y_deg: f32,
    /// Horizontal bar / truss width in meters.
    pub width: f32,
    /// Stand height from stage floor (`y = 0`) in meters.
    pub height: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FixturePlacement {
    pub fixture_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub support_id: Option<String>,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    #[serde(default)]
    pub yaw_deg: f32,
    /// Pitch angle in degrees (`0` = straight down, positive tilts toward audience / +Z).
    #[serde(default)]
    pub pitch_deg: f32,
    /// Controls whether this patched fixture is rendered in the 3D preview.
    #[serde(default = "default_visible")]
    pub visible: bool,
}

const fn default_visible() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageLayout {
    pub schema_version: u32,
    pub kind: String,
    pub name: String,
    #[serde(default = "default_stage_width")]
    pub stage_width: f32,
    #[serde(default = "default_stage_depth")]
    pub stage_depth: f32,
    #[serde(default)]
    pub supports: Vec<StageSupport>,
    #[serde(default)]
    pub placements: Vec<FixturePlacement>,
}

const fn default_stage_width() -> f32 {
    12.0
}

const fn default_stage_depth() -> f32 {
    8.0
}

fn spread_x(count: usize, idx: usize, span: f32) -> f32 {
    if count <= 1 {
        0.0
    } else {
        -span / 2.0 + (idx as f32 / (count - 1) as f32) * span
    }
}

impl StageLayout {
    /// Club-friendly preset: two tripod stands with T-bars, 2 fixtures per bar (4 main lights),
    /// plus clean spacing for any extra patched fixtures.
    pub fn club_tripod_4_preset(patch: &[PatchedFixture]) -> Self {
        let supports = vec![
            StageSupport {
                id: "tripod-left".to_string(),
                name: "左三腳架橫桿".to_string(),
                kind: SupportKind::Tripod,
                x: -2.8,
                y: 0.0,
                z: 0.6,
                rotation_y_deg: 18.0,
                width: 1.5,
                height: 2.9,
            },
            StageSupport {
                id: "tripod-right".to_string(),
                name: "右三腳架橫桿".to_string(),
                kind: SupportKind::Tripod,
                x: 2.8,
                y: 0.0,
                z: 0.6,
                rotation_y_deg: -18.0,
                width: 1.5,
                height: 2.9,
            },
        ];

        let mut placements = Vec::with_capacity(patch.len());
        for (idx, p) in patch.iter().enumerate() {
            if idx < 2 {
                // Left tripod bar: two fixtures mounted side by side.
                let offset = if idx == 0 { -0.45 } else { 0.45 };
                placements.push(FixturePlacement {
                    fixture_id: p.id.clone(),
                    support_id: Some("tripod-left".to_string()),
                    x: -2.8 + offset,
                    y: 2.8,
                    z: 0.6,
                    yaw_deg: 22.0,
                    pitch_deg: -28.0,
                    visible: true,
                });
            } else if idx < 4 {
                // Right tripod bar: two fixtures mounted side by side.
                let offset = if idx == 2 { -0.45 } else { 0.45 };
                placements.push(FixturePlacement {
                    fixture_id: p.id.clone(),
                    support_id: Some("tripod-right".to_string()),
                    x: 2.8 + offset,
                    y: 2.8,
                    z: 0.6,
                    yaw_deg: -22.0,
                    pitch_deg: -28.0,
                    visible: true,
                });
            } else {
                // Extra patched fixtures start hidden in the 4-light tripod preset so the stage stays clean.
                let extra_count = patch.len().saturating_sub(4);
                let extra_idx = idx - 4;
                placements.push(FixturePlacement {
                    fixture_id: p.id.clone(),
                    support_id: None,
                    x: spread_x(extra_count, extra_idx, 9.0),
                    y: 3.4,
                    z: -2.2,
                    yaw_deg: 0.0,
                    pitch_deg: 18.0,
                    visible: false,
                });
            }
        }

        Self {
            schema_version: STAGE_SCHEMA_VERSION,
            kind: STAGE_FILE_KIND.to_string(),
            name: "社團三腳架橫桿（每桿 2 燈）".to_string(),
            stage_width: 10.0,
            stage_depth: 7.0,
            supports,
            placements,
        }
    }

    /// Classic overhead dual-truss preset suited for larger halls / 18-fixture default show.
    pub fn dual_truss_preset(patch: &[PatchedFixture], library: &[FixtureDefinition]) -> Self {
        let supports = vec![
            StageSupport {
                id: "truss-front".to_string(),
                name: "前排 Truss".to_string(),
                kind: SupportKind::Truss,
                x: 0.0,
                y: 4.9,
                z: 2.6,
                rotation_y_deg: 0.0,
                width: 11.4,
                height: 4.9,
            },
            StageSupport {
                id: "truss-rear".to_string(),
                name: "後排 Truss".to_string(),
                kind: SupportKind::Truss,
                x: 0.0,
                y: 4.9,
                z: -2.5,
                rotation_y_deg: 0.0,
                width: 11.4,
                height: 4.9,
            },
        ];

        let cat_of = |fid: &str| {
            library
                .iter()
                .find(|d| d.id == fid)
                .map(|d| d.category)
                .unwrap_or(FixtureCategory::Other)
        };

        let washes: Vec<&PatchedFixture> = patch
            .iter()
            .filter(|p| cat_of(&p.fixture_id) == FixtureCategory::Wash)
            .collect();
        let pars: Vec<&PatchedFixture> = patch
            .iter()
            .filter(|p| cat_of(&p.fixture_id) == FixtureCategory::Par)
            .collect();
        let others: Vec<&PatchedFixture> = patch
            .iter()
            .filter(|p| !matches!(cat_of(&p.fixture_id), FixtureCategory::Wash | FixtureCategory::Par))
            .collect();

        let mut placements = Vec::with_capacity(patch.len());
        for (idx, p) in washes.iter().enumerate() {
            placements.push(FixturePlacement {
                fixture_id: p.id.clone(),
                support_id: Some("truss-front".to_string()),
                x: spread_x(washes.len(), idx, 8.8),
                y: 4.72,
                z: 2.6,
                yaw_deg: 0.0,
                pitch_deg: -24.0,
                visible: true,
            });
        }
        for (idx, p) in pars.iter().enumerate() {
            placements.push(FixturePlacement {
                fixture_id: p.id.clone(),
                support_id: Some("truss-rear".to_string()),
                x: spread_x(pars.len(), idx, 8.4),
                y: 4.72,
                z: -2.5,
                yaw_deg: 0.0,
                pitch_deg: 16.0,
                visible: true,
            });
        }
        for (idx, p) in others.iter().enumerate() {
            let x = if others.len() == 1 {
                0.0
            } else {
                spread_x(others.len(), idx, 5.2)
            };
            placements.push(FixturePlacement {
                fixture_id: p.id.clone(),
                support_id: Some("truss-rear".to_string()),
                x,
                y: 4.65,
                z: -1.4,
                yaw_deg: 0.0,
                pitch_deg: 0.0,
                visible: true,
            });
        }

        Self {
            schema_version: STAGE_SCHEMA_VERSION,
            kind: STAGE_FILE_KIND.to_string(),
            name: "雙層 Truss 舞台".to_string(),
            stage_width: 14.0,
            stage_depth: 9.0,
            supports,
            placements,
        }
    }

    pub fn validate(&self) -> Result<(), CoreError> {
        if self.schema_version != STAGE_SCHEMA_VERSION {
            return Err(CoreError::InvalidShow(format!(
                "unsupported stage schemaVersion {} (expected {STAGE_SCHEMA_VERSION})",
                self.schema_version
            )));
        }
        if self.kind != STAGE_FILE_KIND {
            return Err(CoreError::InvalidShow(format!(
                "invalid stage file kind '{}' (expected '{STAGE_FILE_KIND}')",
                self.kind
            )));
        }
        Ok(())
    }

    pub fn ensure_placement(&mut self, fixture_id: &str) {
        if !self.placements.iter().any(|p| p.fixture_id == fixture_id) {
            let n = self.placements.len();
            self.placements.push(FixturePlacement {
                fixture_id: fixture_id.to_string(),
                support_id: None,
                x: ((n % 4) as f32 - 1.5) * 1.2,
                y: 2.8,
                z: 0.0,
                yaw_deg: 0.0,
                pitch_deg: 0.0,
                visible: true,
            });
        }
    }

    pub fn upsert_support(&mut self, support: StageSupport) {
        if let Some(existing) = self.supports.iter_mut().find(|s| s.id == support.id) {
            *existing = support;
        } else {
            self.supports.push(support);
        }
    }

    pub fn delete_support(&mut self, support_id: &str) {
        self.supports.retain(|s| s.id != support_id);
        for p in &mut self.placements {
            if p.support_id.as_deref() == Some(support_id) {
                p.support_id = None;
            }
        }
    }

    pub fn upsert_placement(&mut self, placement: FixturePlacement) {
        if let Some(existing) = self
            .placements
            .iter_mut()
            .find(|p| p.fixture_id == placement.fixture_id)
        {
            *existing = placement;
        } else {
            self.placements.push(placement);
        }
    }

    pub fn to_json_pretty(&self) -> Result<String, CoreError> {
        serde_json::to_string_pretty(self).map_err(|e| CoreError::Json(e.to_string()))
    }

    pub fn from_json(json: &str) -> Result<Self, CoreError> {
        let stage: Self = serde_json::from_str(json).map_err(|e| CoreError::Json(e.to_string()))?;
        stage.validate()?;
        Ok(stage)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::show::ShowFile;

    #[test]
    fn tripod_preset_mounts_two_fixtures_per_bar() {
        let show = ShowFile::default_club_show();
        let stage = StageLayout::club_tripod_4_preset(&show.patch);
        assert_eq!(stage.supports.len(), 2);
        assert_eq!(stage.supports[0].kind, SupportKind::Tripod);
        assert_eq!(stage.placements.len(), show.patch.len());
        let on_left = stage
            .placements
            .iter()
            .filter(|p| p.support_id.as_deref() == Some("tripod-left"))
            .count();
        let on_right = stage
            .placements
            .iter()
            .filter(|p| p.support_id.as_deref() == Some("tripod-right"))
            .count();
        assert_eq!(on_left, 2);
        assert_eq!(on_right, 2);

        let json = stage.to_json_pretty().unwrap();
        let parsed = StageLayout::from_json(&json).unwrap();
        assert_eq!(parsed, stage);
    }
}
