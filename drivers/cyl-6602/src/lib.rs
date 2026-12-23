//! Pure-Rust USB driver for the CYL-6602 USB-DMX512 interface (`2008:1066`).
//!
//! Uses `nusb` (WinUSB on Windows, IOKit on macOS, usbfs on Linux) with zero C
//! library dependencies. Both physical XLR-3 outputs mirror universe 1.

pub mod protocol;

use dmx_driver_api::{
    DeviceCapabilities, DeviceInfo, DmxOutput, DmxOutputProvider, DriverError, OutputState,
    OutputStatus, UNIVERSE_LEN,
};
use nusb::transfer::{ControlIn, ControlOut, ControlType, Recipient};
#[cfg(not(target_os = "windows"))]
use nusb::Device;
use nusb::{Interface, MaybeFuture};
use protocol::{
    compute_patch, handshake_windex, range_request_code, sanitize_rand_byte, single_request_code,
    verify_handshake_response, FramePatch, HANDSHAKE_LEN, HANDSHAKE_VALUE, PRODUCT_ID,
    REQ_HANDSHAKE, VENDOR_ID,
};
use std::sync::atomic::{AtomicU8, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tracing::{debug, info, warn};

const HANDSHAKE_TIMEOUT: Duration = Duration::from_millis(2000);
const WRITE_TIMEOUT: Duration = Duration::from_millis(1000);
const RECONNECT_INTERVAL: Duration = Duration::from_secs(1);
const FORCE_FULL_REFRESH_EVERY: Duration = Duration::from_secs(2);

static RAND_COUNTER: AtomicU8 = AtomicU8::new(0x3C);

fn next_rand_byte() -> u8 {
    let time_byte = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| (d.subsec_nanos() & 0xFF) as u8)
        .unwrap_or(0x42);
    let step = RAND_COUNTER.fetch_add(17, Ordering::Relaxed);
    sanitize_rand_byte(time_byte ^ step)
}

fn capabilities() -> DeviceCapabilities {
    DeviceCapabilities {
        universes: 1,
        max_fps: 44.0,
        mirrored_ports: 2,
    }
}

enum ControlHandle {
    Interface(Interface),
    #[cfg(not(target_os = "windows"))]
    Device(Device),
}

impl ControlHandle {
    fn control_in(&self, req: ControlIn, timeout: Duration) -> Result<Vec<u8>, DriverError> {
        let res = match self {
            Self::Interface(intf) => intf.control_in(req, timeout).wait(),
            #[cfg(not(target_os = "windows"))]
            Self::Device(dev) => dev.control_in(req, timeout).wait(),
        };
        res.map_err(|e| DriverError::UsbIo {
            operation: "control_in",
            detail: e.to_string(),
        })
    }

    fn control_out(&self, req: ControlOut<'_>, timeout: Duration) -> Result<(), DriverError> {
        let res = match self {
            Self::Interface(intf) => intf.control_out(req, timeout).wait(),
            #[cfg(not(target_os = "windows"))]
            Self::Device(dev) => dev.control_out(req, timeout).wait(),
        };
        res.map_err(|e| DriverError::UsbIo {
            operation: "control_out",
            detail: e.to_string(),
        })
    }
}

#[cfg(target_os = "windows")]
fn read_string_descriptor(device: &nusb::Device, index: u8) -> Option<String> {
    let interface = device.claim_interface(0).wait().ok()?;
    let buf = interface
        .control_in(
            ControlIn {
                control_type: ControlType::Standard,
                recipient: Recipient::Device,
                request: 0x06, // GET_DESCRIPTOR
                value: (0x03u16 << 8) | index as u16,
                index: 0x0409, // English (United States)
                length: 64,
            },
            Duration::from_millis(500),
        )
        .wait()
        .ok()?;
    if buf.len() < 2 || buf[1] != 0x03 {
        return None;
    }
    let end = (buf[0] as usize).min(buf.len());
    let utf16: Vec<u16> = buf[2..end]
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&pair| u16::from_le_bytes(pair))
        .collect();
    String::from_utf16(&utf16).ok().filter(|s| !s.is_empty())
}

fn info_from_nusb(dev: &nusb::DeviceInfo) -> DeviceInfo {
    #[allow(unused_mut)]
    let mut manufacturer = dev.manufacturer_string().map(str::to_string);
    #[allow(unused_mut)]
    let mut product = dev.product_string().map(str::to_string);
    #[allow(unused_mut)]
    let mut serial = dev.serial_number().map(str::to_string);

    // On Windows, SetupAPI may not cache iManufacturer without querying the device directly.
    // Skip opening/claiming during enumeration on macOS/Linux to avoid IOKit busy races.
    #[cfg(target_os = "windows")]
    if manufacturer.is_none() {
        if let Ok(device) = dev.open().wait() {
            let desc = device.device_descriptor();
            if let Some(idx) = desc.manufacturer_string_index() {
                manufacturer = read_string_descriptor(&device, idx.get());
            }
            if product.is_none() {
                if let Some(idx) = desc.product_string_index() {
                    product = read_string_descriptor(&device, idx.get());
                }
            }
            if serial.is_none() {
                if let Some(idx) = desc.serial_number_string_index() {
                    serial = read_string_descriptor(&device, idx.get());
                }
            }
        }
    }

    let id = match &serial {
        Some(s) if !s.is_empty() => format!("cyl-6602:{s}"),
        _ => format!("cyl-6602:{:04x}:{:04x}", dev.vendor_id(), dev.product_id()),
    };
    let name = product
        .clone()
        .unwrap_or_else(|| "CYL-6602 USB-DMX512".to_string());
    DeviceInfo {
        id,
        name,
        kind: "cyl-6602".to_string(),
        manufacturer,
        product,
        serial,
        vid: Some(dev.vendor_id()),
        pid: Some(dev.product_id()),
        capabilities: capabilities(),
    }
}

fn find_matching_device(serial_filter: Option<&str>) -> Result<nusb::DeviceInfo, DriverError> {
    let devices = nusb::list_devices().wait().map_err(|e| DriverError::UsbIo {
        operation: "list_devices",
        detail: e.to_string(),
    })?;
    let mut fallback: Option<nusb::DeviceInfo> = None;
    for dev in devices {
        if dev.vendor_id() != VENDOR_ID || dev.product_id() != PRODUCT_ID {
            continue;
        }
        if let Some(target) = serial_filter {
            if dev.serial_number() == Some(target) {
                return Ok(dev);
            }
        } else {
            return Ok(dev);
        }
        if fallback.is_none() {
            fallback = Some(dev);
        }
    }
    if let Some(target) = serial_filter {
        return Err(DriverError::DeviceNotFound(format!(
            "CYL-6602 serial={target} ({VENDOR_ID:04x}:{PRODUCT_ID:04x})"
        )));
    }
    fallback.ok_or_else(|| {
        DriverError::DeviceNotFound(format!("CYL-6602 ({VENDOR_ID:04x}:{PRODUCT_ID:04x})"))
    })
}

pub struct Cyl6602Output {
    id: String,
    name: String,
    serial_filter: Option<String>,
    capabilities: DeviceCapabilities,
    handle: Option<ControlHandle>,
    rand_byte: u8,
    status: OutputStatus,
    last_sent: Option<[u8; UNIVERSE_LEN]>,
    last_full_sync: Option<Instant>,
    last_reconnect_attempt: Option<Instant>,
    fps_window_start: Option<Instant>,
    fps_window_frames: u32,
    auto_reconnect: bool,
    force_full_frame: bool,
}

impl Cyl6602Output {
    pub fn from_info(info: &DeviceInfo) -> Self {
        Self {
            id: info.id.clone(),
            name: info.name.clone(),
            serial_filter: info.serial.clone(),
            capabilities: capabilities(),
            handle: None,
            rand_byte: 0,
            status: OutputStatus::default(),
            last_sent: None,
            last_full_sync: None,
            last_reconnect_attempt: None,
            fps_window_start: None,
            fps_window_frames: 0,
            auto_reconnect: true,
            force_full_frame: false,
        }
    }

    pub fn set_auto_reconnect(&mut self, enabled: bool) {
        self.auto_reconnect = enabled;
    }

    /// Forces every `write_universe` call to transmit all 512 bytes (useful for benchmarking).
    pub fn set_force_full_frame(&mut self, enabled: bool) {
        self.force_full_frame = enabled;
    }

    fn connect_and_handshake(&mut self) -> Result<(), DriverError> {
        let dev_info = find_matching_device(self.serial_filter.as_deref())?;
        let device = dev_info.open().wait().map_err(|e| DriverError::UsbIo {
            operation: "open",
            detail: e.to_string(),
        })?;

        #[cfg(target_os = "windows")]
        let handle = {
            let interface = device.claim_interface(0).wait().map_err(|e| DriverError::UsbIo {
                operation: "claim_interface(0)",
                detail: e.to_string(),
            })?;
            ControlHandle::Interface(interface)
        };

        // On macOS/Linux, vendor-specific 0-endpoint V-USB devices may not be auto-configured yet
        // or may not expose an interface claimable before set_configuration(1).
        // `nusb::Device::control_{in,out}` also works directly over EP0 on macOS/Linux.
        #[cfg(not(target_os = "windows"))]
        let (handle, setup_note) = {
            let mut note: Option<String> = None;
            if device.active_configuration().is_err() {
                if let Err(err) = device.set_configuration(1).wait() {
                    warn!(device = %self.id, error = %err, "set_configuration(1) returned error; continuing");
                    note = Some(format!("set_configuration(1): {err}"));
                }
            }
            match device.claim_interface(0).wait() {
                Ok(interface) => (ControlHandle::Interface(interface), note),
                Err(err) => {
                    warn!(
                        device = %self.id,
                        error = %err,
                        "claim_interface(0) failed on non-Windows host; falling back to Device EP0 control handle"
                    );
                    let extra = format!("claim_interface(0): {err}");
                    let merged = match note {
                        Some(prev) => format!("{prev}; {extra}"),
                        None => extra,
                    };
                    (ControlHandle::Device(device), Some(merged))
                }
            }
        };
        #[cfg(target_os = "windows")]
        let setup_note: Option<String> = None;

        let rand_byte = next_rand_byte();
        let resp = handle
            .control_in(
                ControlIn {
                    control_type: ControlType::Vendor,
                    recipient: Recipient::Device,
                    request: REQ_HANDSHAKE,
                    value: HANDSHAKE_VALUE,
                    index: handshake_windex(rand_byte),
                    length: HANDSHAKE_LEN,
                },
                HANDSHAKE_TIMEOUT,
            )
            .map_err(|e| {
                let detail = match &setup_note {
                    Some(n) => format!("{e} [{n}]"),
                    None => e.to_string(),
                };
                DriverError::UsbIo {
                    operation: "handshake(0x11)",
                    detail,
                }
            })?;

        verify_handshake_response(rand_byte, &resp)?;
        debug!(
            device = %self.id,
            rand = format_args!("0x{rand_byte:02X}"),
            "CYL-6602 handshake succeeded"
        );

        self.rand_byte = rand_byte;
        self.handle = Some(handle);
        self.last_sent = None;
        self.last_full_sync = None;
        self.fps_window_start = Some(Instant::now());
        self.fps_window_frames = 0;
        self.status.state = OutputState::Connected;
        self.status.last_error = None;
        info!(device = %self.id, "CYL-6602 connected");
        Ok(())
    }

    fn send_range(
        handle: &ControlHandle,
        rand_byte: u8,
        start_index: u16,
        data: &[u8],
    ) -> Result<(), DriverError> {
        handle
            .control_out(
                ControlOut {
                    control_type: ControlType::Vendor,
                    recipient: Recipient::Device,
                    request: range_request_code(rand_byte),
                    value: data.len() as u16,
                    index: start_index,
                    data,
                },
                WRITE_TIMEOUT,
            )
            .map_err(|e| DriverError::UsbIo {
                operation: "set_channel_range",
                detail: e.to_string(),
            })
    }

    fn send_single(
        handle: &ControlHandle,
        rand_byte: u8,
        index: u16,
        value: u8,
    ) -> Result<(), DriverError> {
        handle
            .control_out(
                ControlOut {
                    control_type: ControlType::Vendor,
                    recipient: Recipient::Device,
                    request: single_request_code(rand_byte),
                    value: value as u16,
                    index,
                    data: &[],
                },
                WRITE_TIMEOUT,
            )
            .map_err(|e| DriverError::UsbIo {
                operation: "set_single_channel",
                detail: e.to_string(),
            })
    }

    fn handle_disconnect(&mut self, err: &DriverError) {
        self.handle = None;
        self.last_sent = None;
        self.status.state = OutputState::Error;
        self.status.last_error = Some(err.to_string());
        self.status.measured_fps = 0.0;
        self.last_reconnect_attempt = Some(Instant::now());
        warn!(device = %self.id, error = %err, "CYL-6602 write failed; marked disconnected");
    }

    fn send_blackout_best_effort(&mut self) {
        if let Some(handle) = self.handle.as_ref() {
            let zeros = [0u8; UNIVERSE_LEN];
            if let Err(err) = Self::send_range(handle, self.rand_byte, 0, &zeros) {
                warn!(device = %self.id, error = %err, "failed to send blackout before close");
            } else {
                self.last_sent = Some(zeros);
            }
        }
    }
}

impl DmxOutput for Cyl6602Output {
    fn id(&self) -> &str {
        &self.id
    }

    fn name(&self) -> &str {
        &self.name
    }

    fn capabilities(&self) -> &DeviceCapabilities {
        &self.capabilities
    }

    fn open(&mut self) -> Result<(), DriverError> {
        self.connect_and_handshake()?;
        let zeros = [0u8; UNIVERSE_LEN];
        if let Some(handle) = self.handle.as_ref() {
            Self::send_range(handle, self.rand_byte, 0, &zeros)?;
            self.last_sent = Some(zeros);
            self.last_full_sync = Some(Instant::now());
        }
        Ok(())
    }

    fn close(&mut self) -> Result<(), DriverError> {
        self.send_blackout_best_effort();
        self.handle = None;
        self.status.state = OutputState::Disconnected;
        self.status.measured_fps = 0.0;
        info!(device = %self.id, "CYL-6602 closed");
        Ok(())
    }

    fn write_universe(&mut self, universe: u16, data: &[u8; UNIVERSE_LEN]) -> Result<(), DriverError> {
        if universe != 1 {
            return Err(DriverError::UnsupportedUniverse {
                universe,
                max: self.capabilities.universes,
            });
        }

        if self.handle.is_none() {
            if !self.auto_reconnect {
                return Err(DriverError::NotConnected);
            }
            let should_retry = self
                .last_reconnect_attempt
                .is_none_or(|t| t.elapsed() >= RECONNECT_INTERVAL);
            if !should_retry {
                return Err(DriverError::NotConnected);
            }
            self.last_reconnect_attempt = Some(Instant::now());
            self.connect_and_handshake()?;
        }

        let needs_full_sync = self.force_full_frame
            || self
                .last_full_sync
                .is_none_or(|t| t.elapsed() >= FORCE_FULL_REFRESH_EVERY);

        let patch = if needs_full_sync {
            FramePatch::Range {
                start_index: 0,
                len: UNIVERSE_LEN,
            }
        } else {
            compute_patch(self.last_sent.as_ref(), data)
        };

        let result = if let Some(handle) = self.handle.as_ref() {
            match patch {
                FramePatch::NoChange => Ok(()),
                FramePatch::Single { index, value } => {
                    Self::send_single(handle, self.rand_byte, index, value)
                }
                FramePatch::Range { start_index, len } => {
                    let start = start_index as usize;
                    Self::send_range(
                        handle,
                        self.rand_byte,
                        start_index,
                        &data[start..start + len],
                    )
                }
            }
        } else {
            Err(DriverError::NotConnected)
        };

        if let Err(err) = result {
            self.handle_disconnect(&err);
            return Err(err);
        }

        if needs_full_sync {
            self.last_full_sync = Some(Instant::now());
        }
        self.last_sent = Some(*data);

        self.fps_window_frames += 1;
        if let Some(start) = self.fps_window_start {
            let elapsed = start.elapsed().as_secs_f32();
            if elapsed >= 0.25 {
                self.status.measured_fps = self.fps_window_frames as f32 / elapsed;
                self.fps_window_start = Some(Instant::now());
                self.fps_window_frames = 0;
            }
        }
        Ok(())
    }

    fn status(&self) -> OutputStatus {
        self.status.clone()
    }
}

impl Drop for Cyl6602Output {
    fn drop(&mut self) {
        if self.handle.is_some() {
            self.send_blackout_best_effort();
            self.handle = None;
        }
    }
}

#[derive(Debug, Default)]
pub struct Cyl6602Provider;

impl DmxOutputProvider for Cyl6602Provider {
    fn scan(&self) -> Result<Vec<DeviceInfo>, DriverError> {
        let devices = nusb::list_devices().wait().map_err(|e| DriverError::UsbIo {
            operation: "list_devices",
            detail: e.to_string(),
        })?;
        Ok(devices
            .filter(|d| d.vendor_id() == VENDOR_ID && d.product_id() == PRODUCT_ID)
            .map(|d| info_from_nusb(&d))
            .collect())
    }

    fn create(&self, info: &DeviceInfo) -> Result<Box<dyn DmxOutput>, DriverError> {
        Ok(Box::new(Cyl6602Output::from_info(info)))
    }
}
