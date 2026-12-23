//! Shared output interface implemented by every DMX512 driver backend.

use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const UNIVERSE_LEN: usize = 512;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCapabilities {
    pub universes: u16,
    pub max_fps: f32,
    pub mirrored_ports: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub manufacturer: Option<String>,
    pub product: Option<String>,
    pub serial: Option<String>,
    pub vid: Option<u16>,
    pub pid: Option<u16>,
    pub capabilities: DeviceCapabilities,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OutputState {
    Disconnected,
    Connected,
    Error,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputStatus {
    pub state: OutputState,
    pub last_error: Option<String>,
    pub measured_fps: f32,
}

impl Default for OutputStatus {
    fn default() -> Self {
        Self {
            state: OutputState::Disconnected,
            last_error: None,
            measured_fps: 0.0,
        }
    }
}

#[derive(Debug, Error)]
pub enum DriverError {
    #[error("device not found: {0}")]
    DeviceNotFound(String),

    #[error("device is not connected")]
    NotConnected,

    #[error("unsupported universe {universe} (supported: 1..={max})")]
    UnsupportedUniverse { universe: u16, max: u16 },

    #[error("handshake failed: {0}")]
    HandshakeFailed(String),

    #[error("USB IO error on {operation}: {detail}")]
    UsbIo { operation: &'static str, detail: String },

    #[error("simulated fault: {0}")]
    SimulatedFault(String),
}

/// Output backend that pushes one 512-byte DMX frame at a time.
///
/// Refresh cadence is controlled by the caller's output loop, not the driver.
/// Implementations must send blackout (all zeros) before releasing the device in `close()`.
pub trait DmxOutput: Send {
    fn id(&self) -> &str;
    fn name(&self) -> &str;
    fn capabilities(&self) -> &DeviceCapabilities;

    fn open(&mut self) -> Result<(), DriverError>;

    /// Sends blackout and releases the output handle.
    fn close(&mut self) -> Result<(), DriverError>;

    /// Writes a full 512-byte universe frame (1-based `universe`).
    fn write_universe(&mut self, universe: u16, data: &[u8; UNIVERSE_LEN]) -> Result<(), DriverError>;

    fn status(&self) -> OutputStatus;
}

/// Discovers and constructs DMX output devices for a given backend.
pub trait DmxOutputProvider: Send + Sync {
    fn scan(&self) -> Result<Vec<DeviceInfo>, DriverError>;
    fn create(&self, info: &DeviceInfo) -> Result<Box<dyn DmxOutput>, DriverError>;
}
