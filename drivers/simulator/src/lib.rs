//! Simulator DMX output backend that records frames without requiring hardware.

use dmx_driver_api::{
    DeviceCapabilities, DeviceInfo, DmxOutput, DmxOutputProvider, DriverError, OutputState,
    OutputStatus, UNIVERSE_LEN,
};
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::Instant;

const DEFAULT_HISTORY_CAP: usize = 64;

#[derive(Debug)]
pub struct SimulatorSnapshot {
    pub open: bool,
    pub frame_count: u64,
    pub blackout_count: u64,
    pub latest_frame: [u8; UNIVERSE_LEN],
    pub history: VecDeque<[u8; UNIVERSE_LEN]>,
}

impl Default for SimulatorSnapshot {
    fn default() -> Self {
        Self {
            open: false,
            frame_count: 0,
            blackout_count: 0,
            latest_frame: [0u8; UNIVERSE_LEN],
            history: VecDeque::new(),
        }
    }
}

/// Thread-safe handle for inspecting frames written to a [`SimulatorOutput`].
#[derive(Debug, Clone, Default)]
pub struct SimulatorRecorder(Arc<Mutex<SimulatorSnapshot>>);

impl SimulatorRecorder {
    pub fn snapshot(&self) -> SimulatorSnapshot {
        let guard = self.0.lock().expect("simulator recorder lock poisoned");
        SimulatorSnapshot {
            open: guard.open,
            frame_count: guard.frame_count,
            blackout_count: guard.blackout_count,
            latest_frame: guard.latest_frame,
            history: guard.history.clone(),
        }
    }
}

pub struct SimulatorOutput {
    id: String,
    name: String,
    capabilities: DeviceCapabilities,
    status: OutputStatus,
    recorder: SimulatorRecorder,
    history_cap: usize,
    fail_next_write: Option<String>,
    fps_window_start: Option<Instant>,
    fps_window_frames: u32,
}

impl Default for SimulatorOutput {
    fn default() -> Self {
        Self::new("simulator:1", "Simulator U1")
    }
}

impl SimulatorOutput {
    pub fn new(id: impl Into<String>, name: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            capabilities: DeviceCapabilities {
                universes: 1,
                max_fps: 1000.0,
                mirrored_ports: 1,
            },
            status: OutputStatus::default(),
            recorder: SimulatorRecorder::default(),
            history_cap: DEFAULT_HISTORY_CAP,
            fail_next_write: None,
            fps_window_start: None,
            fps_window_frames: 0,
        }
    }

    pub fn recorder(&self) -> SimulatorRecorder {
        self.recorder.clone()
    }

    pub fn inject_write_error(&mut self, message: impl Into<String>) {
        self.fail_next_write = Some(message.into());
    }
}

impl DmxOutput for SimulatorOutput {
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
        let mut guard = self.recorder.0.lock().expect("simulator recorder lock poisoned");
        guard.open = true;
        guard.latest_frame = [0u8; UNIVERSE_LEN];
        self.status.state = OutputState::Connected;
        self.status.last_error = None;
        self.status.measured_fps = 0.0;
        self.fps_window_start = Some(Instant::now());
        self.fps_window_frames = 0;
        Ok(())
    }

    fn close(&mut self) -> Result<(), DriverError> {
        if self.status.state == OutputState::Connected {
            let _ = self.write_universe(1, &[0u8; UNIVERSE_LEN]);
        }
        let mut guard = self.recorder.0.lock().expect("simulator recorder lock poisoned");
        guard.open = false;
        self.status.state = OutputState::Disconnected;
        self.status.measured_fps = 0.0;
        Ok(())
    }

    fn write_universe(&mut self, universe: u16, data: &[u8; UNIVERSE_LEN]) -> Result<(), DriverError> {
        if self.status.state != OutputState::Connected {
            return Err(DriverError::NotConnected);
        }
        if universe != 1 {
            return Err(DriverError::UnsupportedUniverse {
                universe,
                max: self.capabilities.universes,
            });
        }
        if let Some(msg) = self.fail_next_write.take() {
            self.status.state = OutputState::Error;
            self.status.last_error = Some(msg.clone());
            return Err(DriverError::SimulatedFault(msg));
        }

        let mut guard = self.recorder.0.lock().expect("simulator recorder lock poisoned");
        guard.frame_count += 1;
        guard.latest_frame = *data;
        if data.iter().all(|&b| b == 0) {
            guard.blackout_count += 1;
        }
        if guard.history.len() >= self.history_cap {
            guard.history.pop_front();
        }
        guard.history.push_back(*data);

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

#[derive(Debug, Default)]
pub struct SimulatorProvider;

impl SimulatorProvider {
    pub fn device_info() -> DeviceInfo {
        DeviceInfo {
            id: "simulator:1".to_string(),
            name: "Simulator U1".to_string(),
            kind: "simulator".to_string(),
            manufacturer: Some("DMX512-USB".to_string()),
            product: Some("Virtual Output".to_string()),
            serial: Some("SIM-001".to_string()),
            vid: None,
            pid: None,
            capabilities: DeviceCapabilities {
                universes: 1,
                max_fps: 1000.0,
                mirrored_ports: 1,
            },
        }
    }
}

impl DmxOutputProvider for SimulatorProvider {
    fn scan(&self) -> Result<Vec<DeviceInfo>, DriverError> {
        Ok(vec![Self::device_info()])
    }

    fn create(&self, info: &DeviceInfo) -> Result<Box<dyn DmxOutput>, DriverError> {
        Ok(Box::new(SimulatorOutput::new(info.id.clone(), info.name.clone())))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn simulator_records_frames_and_sends_blackout_on_close() {
        let mut out = SimulatorOutput::default();
        let recorder = out.recorder();
        out.open().unwrap();
        let mut frame = [0u8; UNIVERSE_LEN];
        frame[0] = 255;
        frame[15] = 128;
        out.write_universe(1, &frame).unwrap();
        assert_eq!(recorder.snapshot().latest_frame[0], 255);
        assert_eq!(recorder.snapshot().frame_count, 1);

        out.close().unwrap();
        let snap = recorder.snapshot();
        assert!(!snap.open);
        assert_eq!(snap.blackout_count, 1);
        assert!(snap.latest_frame.iter().all(|&b| b == 0));
    }

    #[test]
    fn simulator_reports_injected_fault_without_panicking() {
        let mut out = SimulatorOutput::default();
        out.open().unwrap();
        out.inject_write_error("cable unplugged");
        assert!(out.write_universe(1, &[0u8; UNIVERSE_LEN]).is_err());
        assert_eq!(out.status().state, OutputState::Error);
    }
}
