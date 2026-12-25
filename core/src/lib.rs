//! Pure-logic DMX512 lighting engine.
//!
//! This crate intentionally performs no USB, network, filesystem, wall-clock,
//! or UI IO so it can be unit-tested deterministically and reused across CLI,
//! desktop, and future mobile targets.

pub mod address;
pub mod clock;
pub mod engine;
pub mod files;
pub mod fixture;
pub mod merger;
pub mod show;
pub mod stage;
pub mod timeline;
pub mod universe;

pub use address::{CoreError, DmxAddress, UniverseId, UNIVERSE_LEN};
pub use clock::{Clock, FakeClock};
pub use engine::{EngineSnapshot, EngineState};
pub use files::{PatchFile, TimelineFile, PATCH_FILE_KIND, TIMELINE_FILE_KIND};
pub use fixture::{
    builtin_fixtures, CapabilityRange, ChannelDef, ChannelRole, EmitterType, FixtureCategory,
    FixtureDefinition, FixtureMode, FIXTURE_FILE_KIND, FIXTURE_SCHEMA_VERSION,
};
pub use merger::{Fade, MergeLayer, MergeMode, Merger};
pub use show::{
    Chase, FixtureGroup, PatchedFixture, RawChannelValue, Scene, SceneKind, SceneValue, ShowFile,
    SHOW_SCHEMA_VERSION,
};
pub use stage::{
    FixturePlacement, StageLayout, StageSupport, SupportKind, STAGE_FILE_KIND, STAGE_SCHEMA_VERSION,
};
pub use timeline::{
    evaluate_fx, evaluate_fx_layers, format_timecode, Cue, FxConfig, FxKind, ScopeMode, TimeSource,
    TimecodeFps, TimelineScope,
};
pub use universe::Universe;
