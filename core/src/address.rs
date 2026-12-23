use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::fmt;
use thiserror::Error;

/// Standard DMX512 slot count per universe.
pub const UNIVERSE_LEN: usize = 512;

/// Errors produced by pure core validation and state operations.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum CoreError {
    #[error("DMX address {0} is out of range (expected 1..=512)")]
    AddressOutOfRange(u16),

    #[error("DMX channel index {0} is out of range (expected 0..=511)")]
    IndexOutOfRange(usize),

    #[error("universe {0} is out of range (expected >= 1)")]
    InvalidUniverse(u16),

    #[error("channel range starting at address {start} with length {len} exceeds 512")]
    RangeOutOfBounds { start: u16, len: usize },

    #[error("invalid fixture definition: {0}")]
    InvalidFixture(String),

    #[error("invalid show file: {0}")]
    InvalidShow(String),

    #[error("fixture definition not found: {0}")]
    FixtureDefNotFound(String),

    #[error("fixture mode '{mode}' not found in '{fixture_id}'")]
    FixtureModeNotFound { fixture_id: String, mode: String },

    #[error("patched fixture not found: {0}")]
    PatchedFixtureNotFound(String),

    #[error("duplicate ID: {0}")]
    DuplicateId(String),

    #[error("patch conflict on U{universe}: '{fixture_id}' overlaps '{existing_id}' at addresses {start}..={end}")]
    PatchConflict {
        fixture_id: String,
        existing_id: String,
        universe: u16,
        start: u16,
        end: u16,
    },

    #[error("scene not found: {0}")]
    SceneNotFound(String),

    #[error("chase not found: {0}")]
    ChaseNotFound(String),

    #[error("group not found: {0}")]
    GroupNotFound(String),

    #[error("cue not found: {0}")]
    CueNotFound(String),

    #[error("fixture definition '{0}' is still used by patched fixtures")]
    FixtureInUse(String),

    #[error("JSON serialization error: {0}")]
    Json(String),
}

/// User-facing 1-based DMX address (`1..=512`).
///
/// Conversion to 0-based buffer indices (`0..=511`) is centralized through
/// [`DmxAddress::index`] and [`DmxAddress::from_index`] so address and index
/// conventions are never mixed across modules.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct DmxAddress(u16);

impl DmxAddress {
    pub const MIN: u16 = 1;
    pub const MAX: u16 = UNIVERSE_LEN as u16;

    pub fn new(address: u16) -> Result<Self, CoreError> {
        if (Self::MIN..=Self::MAX).contains(&address) {
            Ok(Self(address))
        } else {
            Err(CoreError::AddressOutOfRange(address))
        }
    }

    pub fn from_index(index: usize) -> Result<Self, CoreError> {
        if index < UNIVERSE_LEN {
            Ok(Self((index + 1) as u16))
        } else {
            Err(CoreError::IndexOutOfRange(index))
        }
    }

    /// Returns the 1-based DMX address (`1..=512`).
    pub const fn value(self) -> u16 {
        self.0
    }

    /// Returns the 0-based array index (`0..=511`).
    pub const fn index(self) -> usize {
        (self.0 - 1) as usize
    }

    /// Offsets this address by `delta` channels (`0` returns `self`).
    pub fn offset(self, delta: u16) -> Result<Self, CoreError> {
        let next = self.0.checked_add(delta).ok_or(CoreError::AddressOutOfRange(u16::MAX))?;
        Self::new(next)
    }
}

impl fmt::Display for DmxAddress {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl Serialize for DmxAddress {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u16(self.0)
    }
}

impl<'de> Deserialize<'de> for DmxAddress {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = u16::deserialize(deserializer)?;
        Self::new(raw).map_err(serde::de::Error::custom)
    }
}

/// 1-based DMX universe identifier (`>= 1`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct UniverseId(u16);

impl UniverseId {
    pub const FIRST: Self = Self(1);

    pub fn new(universe: u16) -> Result<Self, CoreError> {
        if universe >= 1 {
            Ok(Self(universe))
        } else {
            Err(CoreError::InvalidUniverse(universe))
        }
    }

    /// Returns the 1-based universe number.
    pub const fn value(self) -> u16 {
        self.0
    }

    /// Returns the 0-based universe index for internal indexing.
    pub const fn universe_index(self) -> usize {
        (self.0 - 1) as usize
    }
}

impl Default for UniverseId {
    fn default() -> Self {
        Self::FIRST
    }
}

impl fmt::Display for UniverseId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "U{}", self.0)
    }
}

impl Serialize for UniverseId {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u16(self.0)
    }
}

impl<'de> Deserialize<'de> for UniverseId {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = u16::deserialize(deserializer)?;
        Self::new(raw).map_err(serde::de::Error::custom)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn address_converts_between_one_based_and_zero_based() {
        let first = DmxAddress::new(1).unwrap();
        assert_eq!(first.value(), 1);
        assert_eq!(first.index(), 0);

        let last = DmxAddress::new(512).unwrap();
        assert_eq!(last.value(), 512);
        assert_eq!(last.index(), 511);

        assert_eq!(DmxAddress::from_index(0).unwrap(), first);
        assert_eq!(DmxAddress::from_index(511).unwrap(), last);
        assert!(DmxAddress::new(0).is_err());
        assert!(DmxAddress::new(513).is_err());
        assert!(DmxAddress::from_index(512).is_err());
    }

    #[test]
    fn address_offset_rejects_overflow() {
        let addr = DmxAddress::new(511).unwrap();
        assert_eq!(addr.offset(1).unwrap().value(), 512);
        assert!(addr.offset(2).is_err());
    }

    #[test]
    fn universe_id_starts_at_one() {
        assert_eq!(UniverseId::FIRST.value(), 1);
        assert_eq!(UniverseId::FIRST.universe_index(), 0);
        assert!(UniverseId::new(0).is_err());
        assert_eq!(UniverseId::new(2).unwrap().universe_index(), 1);
    }

    #[test]
    fn serde_validates_dmx_address() {
        let ok: DmxAddress = serde_json::from_str("33").unwrap();
        assert_eq!(ok.index(), 32);
        assert!(serde_json::from_str::<DmxAddress>("0").is_err());
        assert!(serde_json::from_str::<DmxAddress>("513").is_err());
    }
}
