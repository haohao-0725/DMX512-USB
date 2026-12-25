//! Human-readable fixture library models matching `fixtures/schema/fixture.schema.json`.

use crate::address::{CoreError, UNIVERSE_LEN};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

pub const FIXTURE_SCHEMA_VERSION: u32 = 1;
pub const FIXTURE_FILE_KIND: &str = "dmx-fixture";

const WASH_2CH_JSON: &str = include_str!("../../fixtures/generic/wash-2ch.json");
const PAR_RGBW_8CH_JSON: &str = include_str!("../../fixtures/generic/par-rgbw-8ch.json");
const BEAM_230W_16CH_JSON: &str = include_str!("../../fixtures/generic/beam-230w-7r-16ch.json");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FixtureCategory {
    Wash,
    Par,
    MovingHead,
    Strobe,
    Dimmer,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EmitterType {
    SingleColor,
    DiscreteRgbw,
    MixedRgb,
    DischargeBeam,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChannelRole {
    Dimmer,
    Strobe,
    Red,
    Green,
    Blue,
    White,
    Amber,
    Uv,
    Pan,
    PanFine,
    Tilt,
    TiltFine,
    PtSpeed,
    ColorWheel,
    ColorMacro,
    Gobo,
    Prism,
    PrismRot,
    Frost,
    Focus,
    Zoom,
    Speed,
    Macro,
    Control,
    Generic,
}

impl ChannelRole {
    pub const fn default_htp(self) -> bool {
        matches!(
            self,
            Self::Dimmer | Self::Red | Self::Green | Self::Blue | Self::White | Self::Amber | Self::Uv
        )
    }

    pub const fn scaled_by_grand_master(self) -> bool {
        matches!(self, Self::Dimmer)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapabilityRange {
    pub min: u8,
    pub max: u8,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color_hex: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelDef {
    /// 1-based channel offset within the fixture mode (`1..=512`).
    pub index: u16,
    pub name: String,
    pub role: ChannelRole,
    pub default: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub htp: Option<bool>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub capabilities: Vec<CapabilityRange>,
}

impl ChannelDef {
    pub fn is_htp(&self) -> bool {
        self.htp.unwrap_or_else(|| self.role.default_htp())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FixtureMode {
    pub name: String,
    pub channels: Vec<ChannelDef>,
}

impl FixtureMode {
    pub fn channel_count(&self) -> u16 {
        self.channels
            .iter()
            .map(|c| c.index)
            .max()
            .unwrap_or(self.channels.len() as u16)
    }

    pub fn channel_by_offset(&self, offset: u16) -> Option<&ChannelDef> {
        self.channels.iter().find(|c| c.index == offset)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FixtureDefinition {
    pub schema_version: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    pub id: String,
    pub manufacturer: String,
    pub model: String,
    pub category: FixtureCategory,
    pub emitter_type: EmitterType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    pub modes: Vec<FixtureMode>,
}

fn is_kebab_slug(s: &str) -> bool {
    !s.is_empty()
        && s.chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

impl FixtureDefinition {
    pub fn mode(&self, name: &str) -> Option<&FixtureMode> {
        self.modes.iter().find(|m| m.name == name)
    }

    pub fn validate(&self) -> Result<(), CoreError> {
        if self.schema_version != FIXTURE_SCHEMA_VERSION {
            return Err(CoreError::InvalidFixture(format!(
                "unsupported schemaVersion {} (expected {FIXTURE_SCHEMA_VERSION})",
                self.schema_version
            )));
        }
        if let Some(kind) = &self.kind {
            if kind != FIXTURE_FILE_KIND {
                return Err(CoreError::InvalidFixture(format!(
                    "invalid fixture file kind '{kind}' (expected '{FIXTURE_FILE_KIND}')"
                )));
            }
        }
        if !is_kebab_slug(&self.id) {
            return Err(CoreError::InvalidFixture(format!(
                "id '{}' must match ^[a-z0-9-]+$",
                self.id
            )));
        }
        if let Some(icon) = &self.icon {
            if !is_kebab_slug(icon) {
                return Err(CoreError::InvalidFixture(format!(
                    "icon '{icon}' must match ^[a-z0-9-]+$"
                )));
            }
        }
        if self.manufacturer.trim().is_empty() || self.model.trim().is_empty() {
            return Err(CoreError::InvalidFixture(
                "manufacturer and model must not be empty".to_string(),
            ));
        }
        if self.modes.is_empty() {
            return Err(CoreError::InvalidFixture(format!(
                "fixture '{}' must define at least one mode",
                self.id
            )));
        }

        let mut mode_names = BTreeSet::new();
        for mode in &self.modes {
            if mode.name.trim().is_empty() {
                return Err(CoreError::InvalidFixture(format!(
                    "fixture '{}' has a mode with an empty name",
                    self.id
                )));
            }
            if !mode_names.insert(&mode.name) {
                return Err(CoreError::InvalidFixture(format!(
                    "fixture '{}' has duplicate mode '{}'",
                    self.id, mode.name
                )));
            }
            if mode.channels.is_empty() {
                return Err(CoreError::InvalidFixture(format!(
                    "fixture '{}' mode '{}' must contain at least one channel",
                    self.id, mode.name
                )));
            }
            let mut offsets = BTreeSet::new();
            for ch in &mode.channels {
                if ch.index == 0 || ch.index as usize > UNIVERSE_LEN {
                    return Err(CoreError::InvalidFixture(format!(
                        "fixture '{}' channel index {} must be within 1..=512",
                        self.id, ch.index
                    )));
                }
                if !offsets.insert(ch.index) {
                    return Err(CoreError::InvalidFixture(format!(
                        "fixture '{}' mode '{}' has duplicate channel index {}",
                        self.id, mode.name, ch.index
                    )));
                }
                if ch.name.trim().is_empty() {
                    return Err(CoreError::InvalidFixture(format!(
                        "fixture '{}' channel {} has an empty name",
                        self.id, ch.index
                    )));
                }
                for cap in &ch.capabilities {
                    if cap.min > cap.max {
                        return Err(CoreError::InvalidFixture(format!(
                            "fixture '{}' channel {} has capability min {} > max {}",
                            self.id, ch.index, cap.min, cap.max
                        )));
                    }
                }
            }
        }
        Ok(())
    }

    pub fn from_json(json: &str) -> Result<Self, CoreError> {
        let def: Self = serde_json::from_str(json).map_err(|e| CoreError::Json(e.to_string()))?;
        def.validate()?;
        Ok(def)
    }

    pub fn to_json_pretty(&self) -> Result<String, CoreError> {
        serde_json::to_string_pretty(self).map_err(|e| CoreError::Json(e.to_string()))
    }

    /// Serializes as a standalone `*.dmxfixture.json` file with `"kind": "dmx-fixture"`.
    pub fn to_fixture_file_json_pretty(&self) -> Result<String, CoreError> {
        let mut envelope = self.clone();
        envelope.kind = Some(FIXTURE_FILE_KIND.to_string());
        envelope.validate()?;
        envelope.to_json_pretty()
    }
}

/// Loads the repository's three default club fixtures embedded at compile time (zero IO).
pub fn builtin_fixtures() -> Vec<FixtureDefinition> {
    [WASH_2CH_JSON, PAR_RGBW_8CH_JSON, BEAM_230W_16CH_JSON]
        .into_iter()
        .map(|raw| FixtureDefinition::from_json(raw).expect("built-in fixture JSON must be valid"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_fixtures_parse_and_validate() {
        let fixtures = builtin_fixtures();
        assert_eq!(fixtures.len(), 3);
        let wash = fixtures.iter().find(|f| f.id == "generic-wash-2ch").unwrap();
        assert_eq!(wash.modes[0].channel_count(), 2);

        let par = fixtures
            .iter()
            .find(|f| f.id == "generic-par-rgbw-8ch")
            .unwrap();
        assert_eq!(par.emitter_type, EmitterType::DiscreteRgbw);
        assert_eq!(par.modes[0].channel_count(), 8);

        let beam = fixtures
            .iter()
            .find(|f| f.id == "generic-beam-230w-7r-16ch")
            .unwrap();
        assert_eq!(beam.modes[0].channel_count(), 16);
    }

    #[test]
    fn invalid_fixture_id_and_duplicate_channel_are_rejected() {
        let mut def = builtin_fixtures().into_iter().next().unwrap();
        def.id = "Bad ID!".to_string();
        assert!(def.validate().is_err());

        let mut dup = builtin_fixtures().into_iter().next().unwrap();
        dup.modes[0].channels[1].index = 1;
        assert!(dup.validate().is_err());
    }

    #[test]
    fn standalone_fixture_envelope_round_trips_and_validates_kind_and_icon() {
        let mut def = builtin_fixtures().into_iter().next().unwrap();
        assert!(def.kind.is_none());
        def.icon = Some("sun".to_string());
        let json = def.to_fixture_file_json_pretty().unwrap();
        assert!(json.contains("\"kind\": \"dmx-fixture\""));
        let parsed = FixtureDefinition::from_json(&json).unwrap();
        assert_eq!(parsed.kind.as_deref(), Some(FIXTURE_FILE_KIND));
        assert_eq!(parsed.icon.as_deref(), Some("sun"));

        let mut bad_kind = def.clone();
        bad_kind.kind = Some("dmx-patch".to_string());
        assert!(bad_kind.validate().is_err());

        let mut bad_icon = def;
        bad_icon.icon = Some("Bad Icon!".to_string());
        assert!(bad_icon.validate().is_err());
    }
}
