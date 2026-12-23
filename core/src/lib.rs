//! Pure-logic DMX512 lighting engine.
//!
//! This crate intentionally performs no USB, network, filesystem, wall-clock,
//! or UI IO so it can be unit-tested deterministically and reused across CLI,
//! desktop, and future mobile targets.

pub mod address;
pub mod clock;
pub mod merger;
pub mod universe;

pub use address::{CoreError, DmxAddress, UniverseId, UNIVERSE_LEN};
pub use clock::{Clock, FakeClock};
pub use merger::{Fade, MergeLayer, MergeMode, Merger};
pub use universe::Universe;
