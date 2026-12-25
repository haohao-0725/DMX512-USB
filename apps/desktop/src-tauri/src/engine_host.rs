use crate::commands::{
    parse_address, parse_universe, ConsoleSnapshot, ConsoleTick, EngineCommand, EngineTick,
    RemotePage, ServerMessage,
};
use crate::server::discover_lan_urls;
use dmx_core::{
    EngineState, FixtureDefinition, PatchFile, ShowFile, StageLayout, TimelineFile, UNIVERSE_LEN,
};
use dmx_driver_api::{DeviceInfo, DmxOutput, DmxOutputProvider, OutputState, OutputStatus};
use dmx_driver_cyl_6602::{Cyl6602Output, Cyl6602Provider};
use dmx_driver_simulator::{SimulatorOutput, SimulatorProvider};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use tokio::sync::broadcast;
use tracing::{info, warn};

const DEFAULT_FPS: f32 = 40.0;
const WS_THROTTLE: Duration = Duration::from_millis(66);
const LAN_POLL_INTERVAL: Duration = Duration::from_secs(5);

enum OutputControl {
    Rescan,
    SwitchDevice(String),
    Stop,
}

#[derive(Debug, Clone)]
struct OutputRuntimeState {
    active_device: Option<DeviceInfo>,
    available_devices: Vec<DeviceInfo>,
    device_status: OutputStatus,
    target_fps: f32,
    last_hardware_error: Option<String>,
}

pub struct EngineHost {
    engine: Arc<Mutex<EngineState>>,
    output_state: Arc<Mutex<OutputRuntimeState>>,
    control_tx: mpsc::Sender<OutputControl>,
    shutdown: Arc<AtomicBool>,
    worker: Mutex<Option<JoinHandle<()>>>,
    ws_tx: broadcast::Sender<String>,
    remote_clients: Arc<AtomicUsize>,
    remote_pages: Arc<Mutex<Vec<RemotePage>>>,
    remote_pages_path: Mutex<Option<PathBuf>>,
    user_fixtures: Arc<Mutex<Vec<FixtureDefinition>>>,
    user_fixtures_dir: Mutex<Option<PathBuf>>,
    server_port: u16,
    lan_urls: Arc<Mutex<Vec<String>>>,
    /// Shared monotonic origin used by BOTH `execute()` and the 40 fps `tick()` loop.
    start_instant: Instant,
}

fn load_remote_pages_from_disk(path: &Path) -> Vec<RemotePage> {
    let Ok(raw) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<RemotePage>>(&raw).unwrap_or_default()
}

fn save_remote_pages_to_disk(path: &Path, pages: &[RemotePage]) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(pages) {
        if let Err(err) = fs::write(path, json) {
            warn!(error = %err, path = %path.display(), "failed to persist remote pages");
        }
    }
}

fn is_safe_fixture_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn load_user_fixtures_from_dir(dir: &Path) -> Vec<FixtureDefinition> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut loaded = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if !name.ends_with(".dmxfixture.json") && !name.ends_with(".json") {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        match FixtureDefinition::from_json(&raw) {
            Ok(def) => {
                if !loaded.iter().any(|d: &FixtureDefinition| d.id == def.id) {
                    loaded.push(def);
                }
            }
            Err(err) => {
                warn!(error = %err, path = %path.display(), "skipping invalid user fixture file");
            }
        }
    }
    loaded.sort_by(|a, b| a.id.cmp(&b.id));
    loaded
}

fn save_user_fixture_to_dir(dir: &Path, fixture: &FixtureDefinition) -> Result<(), String> {
    fixture.validate().map_err(|e| e.to_string())?;
    if !is_safe_fixture_id(&fixture.id) {
        return Err("無效的燈庫 ID".to_string());
    }
    fs::create_dir_all(dir).map_err(|e| format!("無法建立個人燈庫目錄：{e}"))?;
    let json = fixture
        .to_fixture_file_json_pretty()
        .map_err(|e| e.to_string())?;
    let target = dir.join(format!("{}.dmxfixture.json", fixture.id));
    fs::write(&target, json).map_err(|e| format!("無法寫入個人燈庫檔案：{e}"))
}

fn delete_user_fixture_from_dir(dir: &Path, fixture_id: &str) -> Result<(), String> {
    if !is_safe_fixture_id(fixture_id) {
        return Err("無效的燈庫 ID".to_string());
    }
    let target = dir.join(format!("{fixture_id}.dmxfixture.json"));
    if target.is_file() {
        fs::remove_file(&target).map_err(|e| format!("無法刪除個人燈庫檔案：{e}"))?;
    }
    Ok(())
}

fn build_engine_tick(eng: &EngineState) -> EngineTick {
    let s = eng.snapshot();
    EngineTick {
        blackout: s.blackout,
        grand_master: s.grand_master,
        auto_fade_enabled: s.auto_fade_enabled,
        auto_fade_ms: s.auto_fade_ms,
        active_scene_id: s.active_scene_id,
        active_overlay_scene_ids: s.active_overlay_scene_ids,
        active_chase_id: s.active_chase_id,
        chase_step_index: s.chase_step_index,
        chase_interval_ms: s.chase_interval_ms,
        active_cue_id: s.active_cue_id,
        active_fx: s.active_fx,
        active_fx_layers: s.active_fx_layers,
        timeline_playing: s.timeline_playing,
        timeline_position_ms: s.timeline_position_ms,
        timeline_duration_ms: s.timeline_duration_ms,
        timecode_fps: s.timecode_fps,
        timecode_formatted: s.timecode_formatted,
        time_source: s.time_source,
        timeline_scope: s.timeline_scope,
        dirty_patch: s.dirty_patch,
        dirty_stage: s.dirty_stage,
        dirty_timeline: s.dirty_timeline,
        group_levels: s.group_levels,
        output_channels: s.output_channels,
        manual_targets: s.manual_targets,
    }
}

fn scan_all_devices() -> (Vec<DeviceInfo>, Option<String>) {
    let mut devices = Vec::new();
    let mut scan_error = None;
    match Cyl6602Provider.scan() {
        Ok(cyl) => devices.extend(cyl),
        Err(err) => {
            warn!(error = %err, "failed to scan CYL-6602 devices");
            scan_error = Some(format!("USB 掃描失敗：{err}"));
        }
    }
    if let Ok(sim) = SimulatorProvider.scan() {
        devices.extend(sim);
    }
    (devices, scan_error)
}

fn open_device_by_info(info: &DeviceInfo) -> Result<Box<dyn DmxOutput>, String> {
    let mut out: Box<dyn DmxOutput> = if info.kind == "cyl-6602" {
        Box::new(Cyl6602Output::from_info(info))
    } else {
        Box::new(SimulatorOutput::new(info.id.clone(), info.name.clone()))
    };
    out.open().map_err(|e| e.to_string())?;
    Ok(out)
}

fn pick_initial_output(
    devices: &[DeviceInfo],
    scan_error: Option<String>,
) -> (Option<DeviceInfo>, Box<dyn DmxOutput>, Option<String>) {
    if let Some(cyl) = devices.iter().find(|d| d.kind == "cyl-6602") {
        match open_device_by_info(cyl) {
            Ok(out) => {
                info!(device = %cyl.id, "auto-connected CYL-6602");
                return (Some(cyl.clone()), out, None);
            }
            Err(err) => {
                warn!(device = %cyl.id, error = %err, "detected CYL-6602 but failed to open");
                let sim_info = SimulatorProvider::device_info();
                let mut sim = SimulatorOutput::new(sim_info.id.clone(), sim_info.name.clone());
                let _ = sim.open();
                return (
                    Some(sim_info),
                    Box::new(sim),
                    Some(format!("偵測到 CYL-6602（{}）但無法開啟：{err}", cyl.id)),
                );
            }
        }
    }
    let sim_info = SimulatorProvider::device_info();
    let mut sim = SimulatorOutput::new(sim_info.id.clone(), sim_info.name.clone());
    let _ = sim.open();
    info!("no CYL-6602 attached; running in Simulator mode");
    (Some(sim_info), Box::new(sim), scan_error)
}

impl EngineHost {
    pub fn start(server_port: u16, lan_urls: Vec<String>) -> Self {
        Self::start_inner(server_port, lan_urls, true)
    }

    #[cfg(test)]
    pub fn start_simulator_only(server_port: u16, lan_urls: Vec<String>) -> Self {
        Self::start_inner(server_port, lan_urls, false)
    }

    fn start_inner(server_port: u16, initial_lan_urls: Vec<String>, probe_hardware: bool) -> Self {
        let start_instant = Instant::now();
        let engine = Arc::new(Mutex::new(EngineState::with_default_club_show()));
        let (devices, initial_scan_error) = if probe_hardware {
            scan_all_devices()
        } else {
            (SimulatorProvider.scan().unwrap_or_default(), None)
        };
        let output_state = Arc::new(Mutex::new(OutputRuntimeState {
            active_device: None,
            available_devices: devices.clone(),
            device_status: OutputStatus::default(),
            target_fps: DEFAULT_FPS,
            last_hardware_error: initial_scan_error.clone(),
        }));
        let (control_tx, control_rx) = mpsc::channel();
        let shutdown = Arc::new(AtomicBool::new(false));
        let (ws_tx, _) = broadcast::channel(64);
        let remote_clients = Arc::new(AtomicUsize::new(0));
        let remote_pages = Arc::new(Mutex::new(Vec::new()));
        let user_fixtures = Arc::new(Mutex::new(Vec::new()));
        let lan_urls = Arc::new(Mutex::new(initial_lan_urls));

        let engine_ref = Arc::clone(&engine);
        let output_ref = Arc::clone(&output_state);
        let shutdown_ref = Arc::clone(&shutdown);
        let ws_tx_ref = ws_tx.clone();
        let remote_ref = Arc::clone(&remote_clients);
        let remote_pages_ref = Arc::clone(&remote_pages);
        let user_fixtures_ref = Arc::clone(&user_fixtures);
        let lan_urls_ref = Arc::clone(&lan_urls);

        let worker = thread::Builder::new()
            .name("dmx-output-loop".to_string())
            .spawn(move || {
                let initial_devices = devices;
                let (mut active_info, mut output, mut last_hw_err) = if probe_hardware {
                    pick_initial_output(&initial_devices, initial_scan_error)
                } else {
                    let sim_info = SimulatorProvider::device_info();
                    let mut sim = SimulatorOutput::new(sim_info.id.clone(), sim_info.name.clone());
                    let _ = sim.open();
                    (Some(sim_info), Box::new(sim) as Box<dyn DmxOutput>, None)
                };
                let mut available = initial_devices;
                let period = Duration::from_secs_f32(1.0 / DEFAULT_FPS);
                let mut last_broadcast = Instant::now();
                let mut last_lan_poll = Instant::now();
                let mut last_frame = [0u8; UNIVERSE_LEN];
                let mut last_state_sent = OutputState::Disconnected;
                let mut last_scene_id: Option<String> = None;
                let mut last_cue_id: Option<String> = None;
                let mut last_timeline_playing = false;

                {
                    let mut st = output_ref.lock().expect("output state lock poisoned");
                    st.active_device = active_info.clone();
                    st.available_devices = available.clone();
                    st.device_status = output.status();
                    st.last_hardware_error = last_hw_err.clone();
                }

                while !shutdown_ref.load(Ordering::Relaxed) {
                    let loop_start = Instant::now();
                    let mut status_changed = false;

                    while let Ok(ctrl) = control_rx.try_recv() {
                        match ctrl {
                            OutputControl::Stop => {
                                shutdown_ref.store(true, Ordering::Relaxed);
                            }
                            OutputControl::Rescan => {
                                let (devs, err) = scan_all_devices();
                                available = devs;
                                if err.is_some() {
                                    last_hw_err = err;
                                }
                                status_changed = true;
                            }
                            OutputControl::SwitchDevice(target_id) => {
                                let (devs, scan_err) = scan_all_devices();
                                available = devs;
                                last_hw_err = scan_err;
                                let desired = if target_id == "auto" {
                                    available
                                        .iter()
                                        .find(|d| d.kind == "cyl-6602")
                                        .or_else(|| available.first())
                                        .cloned()
                                } else {
                                    available.iter().find(|d| d.id == target_id).cloned()
                                };
                                if let Some(info) = desired {
                                    let _ = output.close();
                                    match open_device_by_info(&info) {
                                        Ok(next) => {
                                            output = next;
                                            active_info = Some(info);
                                            last_hw_err = None;
                                        }
                                        Err(err) => {
                                            warn!(error = %err, "failed to switch device");
                                            last_hw_err =
                                                Some(format!("切換至 {} 失敗：{err}", info.id));
                                            let sim_info = SimulatorProvider::device_info();
                                            let mut sim = SimulatorOutput::new(
                                                sim_info.id.clone(),
                                                sim_info.name.clone(),
                                            );
                                            let _ = sim.open();
                                            output = Box::new(sim);
                                            active_info = Some(sim_info);
                                        }
                                    }
                                    status_changed = true;
                                }
                            }
                        }
                    }

                    if shutdown_ref.load(Ordering::Relaxed) {
                        break;
                    }

                    // Periodically re-check LAN interfaces so connecting Wi-Fi after launch updates URLs.
                    if probe_hardware && last_lan_poll.elapsed() >= LAN_POLL_INTERVAL {
                        last_lan_poll = Instant::now();
                        let fresh = discover_lan_urls(server_port);
                        let mut urls_guard = lan_urls_ref.lock().expect("lan_urls lock poisoned");
                        if *urls_guard != fresh {
                            *urls_guard = fresh;
                            status_changed = true;
                        }
                    }

                    let now_ms = start_instant.elapsed().as_millis() as u64;
                    let (frame, scene_id, cue_id, playing) = {
                        let mut eng = engine_ref.lock().expect("engine lock poisoned");
                        let f = *eng.tick(now_ms).as_bytes();
                        let s = eng.snapshot();
                        (f, s.active_scene_id, s.active_cue_id, s.timeline_playing)
                    };

                    if let Err(err) = output.write_universe(1, &frame) {
                        let st = output.status();
                        if st.state != last_state_sent {
                            warn!(error = %err, "DMX output write error");
                        }
                    }

                    let dev_status = output.status();
                    if dev_status.state != last_state_sent {
                        last_state_sent = dev_status.state;
                        status_changed = true;
                    }

                    {
                        let mut st = output_ref.lock().expect("output state lock poisoned");
                        st.active_device = active_info.clone();
                        st.available_devices = available.clone();
                        st.device_status = dev_status;
                        st.last_hardware_error = last_hw_err.clone();
                    }

                    let frame_changed = frame != last_frame;
                    let timeline_changed = playing
                        || playing != last_timeline_playing
                        || scene_id != last_scene_id
                        || cue_id != last_cue_id;
                    last_frame = frame;
                    last_scene_id = scene_id;
                    last_cue_id = cue_id;
                    last_timeline_playing = playing;

                    if (status_changed || frame_changed || timeline_changed)
                        && last_broadcast.elapsed() >= WS_THROTTLE
                    {
                        let st = output_ref.lock().expect("output state lock poisoned").clone();
                        if status_changed {
                            // Full snapshot when hardware/LAN status changes so device lists stay fresh.
                            let eng_snap = {
                                let eng = engine_ref.lock().expect("engine lock poisoned");
                                eng.snapshot()
                            };
                            let urls = lan_urls_ref.lock().expect("lan_urls lock poisoned").clone();
                            let pages = remote_pages_ref
                                .lock()
                                .expect("remote_pages lock poisoned")
                                .clone();
                            let u_fixtures = user_fixtures_ref
                                .lock()
                                .expect("user_fixtures lock poisoned")
                                .clone();
                            let snap = ConsoleSnapshot {
                                engine: eng_snap,
                                active_device: st.active_device,
                                available_devices: st.available_devices,
                                device_status: st.device_status,
                                target_fps: st.target_fps,
                                server_port,
                                lan_urls: urls,
                                remote_client_count: remote_ref.load(Ordering::Relaxed),
                                remote_pages: pages,
                                user_fixtures: u_fixtures,
                                last_command_error: st.last_hardware_error.clone(),
                            };
                            if let Ok(json) = serde_json::to_string(&ServerMessage::State {
                                snapshot: Box::new(snap),
                            }) {
                                let _ = ws_tx_ref.send(json);
                            }
                        } else {
                            // Compact tick omits waveformPeaks/library/patch/stage (~95% smaller payload).
                            let eng_tick = {
                                let eng = engine_ref.lock().expect("engine lock poisoned");
                                build_engine_tick(&eng)
                            };
                            let tick = ConsoleTick {
                                engine: eng_tick,
                                active_device: st.active_device,
                                device_status: st.device_status,
                                remote_client_count: remote_ref.load(Ordering::Relaxed),
                                last_command_error: st.last_hardware_error.clone(),
                            };
                            if let Ok(json) = serde_json::to_string(&ServerMessage::Tick {
                                tick: Box::new(tick),
                            }) {
                                let _ = ws_tx_ref.send(json);
                            }
                        }
                        last_broadcast = Instant::now();
                    }

                    let elapsed = loop_start.elapsed();
                    if elapsed < period {
                        thread::sleep(period - elapsed);
                    }
                }

                // Always send blackout before closing on shutdown.
                let _ = output.close();
                info!("DMX output loop stopped cleanly");
            })
            .expect("failed to spawn DMX output thread");

        Self {
            engine,
            output_state,
            control_tx,
            shutdown,
            worker: Mutex::new(Some(worker)),
            ws_tx,
            remote_clients,
            remote_pages,
            remote_pages_path: Mutex::new(None),
            user_fixtures,
            user_fixtures_dir: Mutex::new(None),
            server_port,
            lan_urls,
            start_instant,
        }
    }

    /// Attaches a host disk path for persisting tablet custom fader tabs and loads any existing file.
    pub fn attach_remote_pages_path(&self, path: PathBuf) {
        let loaded = load_remote_pages_from_disk(&path);
        *self
            .remote_pages
            .lock()
            .expect("remote_pages lock poisoned") = loaded;
        *self
            .remote_pages_path
            .lock()
            .expect("remote_pages_path lock poisoned") = Some(path);
        self.broadcast_state();
    }

    /// Attaches a local user fixture library folder and merges missing definitions without dirtying the patch.
    pub fn attach_user_fixtures_dir(&self, dir: PathBuf) {
        let loaded = load_user_fixtures_from_dir(&dir);
        *self
            .user_fixtures
            .lock()
            .expect("user_fixtures lock poisoned") = loaded.clone();
        *self
            .user_fixtures_dir
            .lock()
            .expect("user_fixtures_dir lock poisoned") = Some(dir);
        if !loaded.is_empty() {
            let mut eng = self.engine.lock().expect("engine lock poisoned");
            eng.merge_user_fixture_defs(&loaded);
        }
        self.broadcast_state();
    }

    fn now_ms(&self) -> u64 {
        self.start_instant.elapsed().as_millis() as u64
    }

    pub fn subscribe(&self) -> broadcast::Receiver<String> {
        self.ws_tx.subscribe()
    }

    pub fn increment_remote_clients(&self) -> usize {
        let count = self.remote_clients.fetch_add(1, Ordering::Relaxed) + 1;
        self.broadcast_state();
        count
    }

    pub fn decrement_remote_clients(&self) -> usize {
        let prev = self.remote_clients.load(Ordering::Relaxed);
        let next = prev.saturating_sub(1);
        self.remote_clients.store(next, Ordering::Relaxed);
        self.broadcast_state();
        next
    }

    pub fn snapshot(&self, last_command_error: Option<String>) -> ConsoleSnapshot {
        let eng_snap = {
            let eng = self.engine.lock().expect("engine lock poisoned");
            eng.snapshot()
        };
        let st = self
            .output_state
            .lock()
            .expect("output state lock poisoned")
            .clone();
        let urls = self.lan_urls.lock().expect("lan_urls lock poisoned").clone();
        let pages = self
            .remote_pages
            .lock()
            .expect("remote_pages lock poisoned")
            .clone();
        let u_fixtures = self
            .user_fixtures
            .lock()
            .expect("user_fixtures lock poisoned")
            .clone();
        ConsoleSnapshot {
            engine: eng_snap,
            active_device: st.active_device,
            available_devices: st.available_devices,
            device_status: st.device_status,
            target_fps: st.target_fps,
            server_port: self.server_port,
            lan_urls: urls,
            remote_client_count: self.remote_clients.load(Ordering::Relaxed),
            remote_pages: pages,
            user_fixtures: u_fixtures,
            last_command_error: last_command_error.or(st.last_hardware_error),
        }
    }

    pub fn broadcast_tick(&self) {
        let eng_tick = {
            let eng = self.engine.lock().expect("engine lock poisoned");
            build_engine_tick(&eng)
        };
        let st = self
            .output_state
            .lock()
            .expect("output state lock poisoned")
            .clone();
        let tick = ConsoleTick {
            engine: eng_tick,
            active_device: st.active_device,
            device_status: st.device_status,
            remote_client_count: self.remote_clients.load(Ordering::Relaxed),
            last_command_error: st.last_hardware_error,
        };
        if let Ok(json) = serde_json::to_string(&ServerMessage::Tick {
            tick: Box::new(tick),
        }) {
            let _ = self.ws_tx.send(json);
        }
    }

    pub fn broadcast_state(&self) {
        let snap = self.snapshot(None);
        if let Ok(json) = serde_json::to_string(&ServerMessage::State {
            snapshot: Box::new(snap),
        }) {
            let _ = self.ws_tx.send(json);
        }
    }

    pub fn export_show_json(&self) -> Result<String, String> {
        let eng = self.engine.lock().expect("engine lock poisoned");
        eng.show().to_json_pretty().map_err(|e| e.to_string())
    }

    pub fn export_patch_json(&self) -> Result<String, String> {
        let eng = self.engine.lock().expect("engine lock poisoned");
        eng.export_patch_file()
            .to_json_pretty()
            .map_err(|e| e.to_string())
    }

    pub fn export_stage_json(&self) -> Result<String, String> {
        let eng = self.engine.lock().expect("engine lock poisoned");
        eng.export_stage_file()
            .to_json_pretty()
            .map_err(|e| e.to_string())
    }

    pub fn export_timeline_json(
        &self,
        name: Option<String>,
        audio_file_name: Option<String>,
    ) -> Result<String, String> {
        let eng = self.engine.lock().expect("engine lock poisoned");
        eng.export_timeline_file(name, audio_file_name)
            .to_json_pretty()
            .map_err(|e| e.to_string())
    }

    pub fn export_fixture_json(&self, fixture_id: &str) -> Result<String, String> {
        let eng = self.engine.lock().expect("engine lock poisoned");
        let def = eng
            .show()
            .find_fixture_def(fixture_id)
            .ok_or_else(|| format!("找不到燈庫定義：{fixture_id}"))?;
        def.to_fixture_file_json_pretty()
            .map_err(|e| e.to_string())
    }

    pub fn import_any_json(&self, json: &str) -> Result<(String, ConsoleSnapshot), String> {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(json) {
            if let Some(kind) = val.get("kind").and_then(|v| v.as_str()) {
                match kind {
                    "dmx-patch" => {
                        let file = PatchFile::from_json(json).map_err(|e| e.to_string())?;
                        {
                            let mut eng = self.engine.lock().expect("engine lock poisoned");
                            eng.load_patch_file(file).map_err(|e| e.to_string())?;
                        }
                        self.broadcast_state();
                        return Ok(("patch".to_string(), self.snapshot(None)));
                    }
                    "dmx-stage" => {
                        let file = StageLayout::from_json(json).map_err(|e| e.to_string())?;
                        {
                            let mut eng = self.engine.lock().expect("engine lock poisoned");
                            eng.load_stage_file(file).map_err(|e| e.to_string())?;
                        }
                        self.broadcast_state();
                        return Ok(("stage".to_string(), self.snapshot(None)));
                    }
                    "dmx-timeline" => {
                        let file = TimelineFile::from_json(json).map_err(|e| e.to_string())?;
                        {
                            let mut eng = self.engine.lock().expect("engine lock poisoned");
                            eng.load_timeline_file(file).map_err(|e| e.to_string())?;
                        }
                        self.broadcast_state();
                        return Ok(("timeline".to_string(), self.snapshot(None)));
                    }
                    "dmx-fixture" => {
                        let def = FixtureDefinition::from_json(json).map_err(|e| e.to_string())?;
                        {
                            let mut eng = self.engine.lock().expect("engine lock poisoned");
                            eng.upsert_fixture_def(def).map_err(|e| e.to_string())?;
                        }
                        self.broadcast_state();
                        return Ok(("fixture".to_string(), self.snapshot(None)));
                    }
                    _ => {}
                }
            } else if val.get("modes").is_some()
                && val.get("emitterType").is_some()
                && val.get("category").is_some()
                && val.get("patch").is_none()
            {
                // Backward compatibility with legacy standalone fixture files lacking `"kind"`.
                let def = FixtureDefinition::from_json(json).map_err(|e| e.to_string())?;
                {
                    let mut eng = self.engine.lock().expect("engine lock poisoned");
                    eng.upsert_fixture_def(def).map_err(|e| e.to_string())?;
                }
                self.broadcast_state();
                return Ok(("fixture".to_string(), self.snapshot(None)));
            }
        }
        let snap = self.import_show_json(json)?;
        Ok(("show".to_string(), snap))
    }

    pub fn import_show_json(&self, json: &str) -> Result<ConsoleSnapshot, String> {
        let show = ShowFile::from_json(json).map_err(|e| e.to_string())?;
        {
            let mut eng = self.engine.lock().expect("engine lock poisoned");
            eng.set_show(show).map_err(|e| e.to_string())?;
        }
        self.broadcast_state();
        Ok(self.snapshot(None))
    }

    pub fn execute(&self, cmd: EngineCommand) -> Result<ConsoleSnapshot, String> {
        self.execute_inner(cmd, true)
            .map(|snap| snap.expect("snapshot requested"))
    }

    /// Executes a command from WebSocket without cloning the full `ShowFile` on high-frequency ticks.
    pub fn execute_no_snapshot(&self, cmd: EngineCommand) -> Result<(), String> {
        self.execute_inner(cmd, false).map(|_| ())
    }

    fn execute_inner(
        &self,
        cmd: EngineCommand,
        return_snapshot: bool,
    ) -> Result<Option<ConsoleSnapshot>, String> {
        let now_ms = self.now_ms();
        let is_tick_only = matches!(
            &cmd,
            EngineCommand::SetBlackout { .. }
                | EngineCommand::SetGrandMaster { .. }
                | EngineCommand::SetAutoFade { .. }
                | EngineCommand::SetRawChannel { .. }
                | EngineCommand::ClearRawOverride { .. }
                | EngineCommand::ClearProgrammer
                | EngineCommand::ReleasePlayback
                | EngineCommand::SetFixtureChannel { .. }
                | EngineCommand::SetFixturesChannel { .. }
                | EngineCommand::SetGroupLevel { .. }
                | EngineCommand::RecallScene { .. }
                | EngineCommand::StartChase { .. }
                | EngineCommand::StopChase
                | EngineCommand::SetChaseInterval { .. }
                | EngineCommand::CueGo
                | EngineCommand::CueBack
                | EngineCommand::JumpCue { .. }
                | EngineCommand::TimelinePlay
                | EngineCommand::TimelinePause
                | EngineCommand::TimelineStop
                | EngineCommand::TimelineSeek { .. }
        );

        match cmd {
            EngineCommand::UpsertRemotePage { page } => {
                if page.id.trim().is_empty() || page.name.trim().is_empty() {
                    return Err("分頁名稱不可空白".to_string());
                }
                let snapshot_pages = {
                    let mut pages = self
                        .remote_pages
                        .lock()
                        .expect("remote_pages lock poisoned");
                    if let Some(existing) = pages.iter_mut().find(|p| p.id == page.id) {
                        *existing = page;
                    } else {
                        pages.push(page);
                    }
                    pages.clone()
                };
                if let Some(path) = self
                    .remote_pages_path
                    .lock()
                    .expect("remote_pages_path lock poisoned")
                    .clone()
                {
                    save_remote_pages_to_disk(&path, &snapshot_pages);
                }
            }
            EngineCommand::DeleteRemotePage { page_id } => {
                let snapshot_pages = {
                    let mut pages = self
                        .remote_pages
                        .lock()
                        .expect("remote_pages lock poisoned");
                    pages.retain(|p| p.id != page_id);
                    pages.clone()
                };
                if let Some(path) = self
                    .remote_pages_path
                    .lock()
                    .expect("remote_pages_path lock poisoned")
                    .clone()
                {
                    save_remote_pages_to_disk(&path, &snapshot_pages);
                }
            }
            EngineCommand::SaveUserFixture { mut fixture } => {
                fixture.kind = Some(dmx_core::FIXTURE_FILE_KIND.to_string());
                fixture.validate().map_err(|e| e.to_string())?;
                if let Some(dir) = self
                    .user_fixtures_dir
                    .lock()
                    .expect("user_fixtures_dir lock poisoned")
                    .clone()
                {
                    save_user_fixture_to_dir(&dir, &fixture)?;
                }
                {
                    let mut list = self
                        .user_fixtures
                        .lock()
                        .expect("user_fixtures lock poisoned");
                    if let Some(existing) = list.iter_mut().find(|d| d.id == fixture.id) {
                        *existing = fixture.clone();
                    } else {
                        list.push(fixture.clone());
                        list.sort_by(|a, b| a.id.cmp(&b.id));
                    }
                }
                // Keep current show synchronized when compatible (do not fail personal save if in-use).
                let mut eng = self.engine.lock().expect("engine lock poisoned");
                if eng.show().find_fixture_def(&fixture.id).is_none() {
                    eng.merge_user_fixture_defs(&[fixture]);
                } else {
                    let _ = eng.upsert_fixture_def(fixture);
                }
            }
            EngineCommand::DeleteUserFixture { fixture_id } => {
                if let Some(dir) = self
                    .user_fixtures_dir
                    .lock()
                    .expect("user_fixtures_dir lock poisoned")
                    .clone()
                {
                    delete_user_fixture_from_dir(&dir, &fixture_id)?;
                }
                self.user_fixtures
                    .lock()
                    .expect("user_fixtures lock poisoned")
                    .retain(|d| d.id != fixture_id);
            }
            EngineCommand::RefreshLanUrls => {
                let fresh = discover_lan_urls(self.server_port);
                *self.lan_urls.lock().expect("lan_urls lock poisoned") = fresh;
            }
            EngineCommand::RescanDevices => {
                let fresh = discover_lan_urls(self.server_port);
                *self.lan_urls.lock().expect("lan_urls lock poisoned") = fresh;
                let _ = self.control_tx.send(OutputControl::Rescan);
            }
            EngineCommand::SwitchDevice { device_id } => {
                let _ = self.control_tx.send(OutputControl::SwitchDevice(device_id));
            }
            other => {
                let mut eng = self.engine.lock().expect("engine lock poisoned");
                match other {
                    EngineCommand::SetBlackout { enabled } => eng.set_blackout(enabled),
                    EngineCommand::SetGrandMaster { value } => eng.set_grand_master(value),
                    EngineCommand::SetAutoFade {
                        enabled,
                        full_travel_ms,
                    } => eng.set_auto_fade(enabled, full_travel_ms),
                    EngineCommand::SetRawChannel { address, value } => {
                        let addr = parse_address(address)?;
                        eng.set_raw_channel(addr, value);
                    }
                    EngineCommand::ClearRawOverride { address } => {
                        let addr = parse_address(address)?;
                        eng.clear_raw_override(addr);
                    }
                    EngineCommand::ClearProgrammer => eng.clear_programmer(),
                    EngineCommand::ReleasePlayback => eng.release_playback(),
                    EngineCommand::SetFixtureChannel {
                        fixture_id,
                        channel_offset,
                        value,
                    } => {
                        eng.set_fixture_channel(&fixture_id, channel_offset, value)
                            .map_err(|e| e.to_string())?;
                    }
                    EngineCommand::SetFixturesChannel {
                        fixture_ids,
                        channel_offset,
                        value,
                    } => {
                        eng.set_fixtures_channel(&fixture_ids, channel_offset, value);
                    }
                    EngineCommand::SetGroupLevel { group_id, value } => {
                        eng.set_group_level(&group_id, value)
                            .map_err(|e| e.to_string())?;
                    }
                    EngineCommand::UpsertGroup { group } => {
                        eng.upsert_group(group).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::DeleteGroup { group_id } => {
                        eng.delete_group(&group_id).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::RecallScene { scene_id, fade_ms } => {
                        eng.recall_scene(&scene_id, now_ms, fade_ms)
                            .map_err(|e| e.to_string())?;
                    }
                    EngineCommand::CaptureScene {
                        id,
                        name,
                        color_hint,
                        color_hint_2,
                        fade_ms,
                    } => {
                        eng.capture_scene(id, name, color_hint, color_hint_2, fade_ms)
                            .map_err(|e| e.to_string())?;
                    }
                    EngineCommand::UpsertScene { scene } => {
                        eng.upsert_scene(scene).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::DeleteScene { scene_id } => {
                        eng.delete_scene(&scene_id).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::UpsertChase { chase } => {
                        eng.upsert_chase(chase).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::DeleteChase { chase_id } => {
                        eng.delete_chase(&chase_id).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::ClearDirty { kind } => {
                        eng.clear_dirty(&kind);
                    }
                    EngineCommand::StartChase { chase_id } => {
                        eng.start_chase(&chase_id, now_ms)
                            .map_err(|e| e.to_string())?;
                    }
                    EngineCommand::StopChase => eng.stop_chase(),
                    EngineCommand::SetChaseInterval { interval_ms } => {
                        eng.set_chase_interval(interval_ms);
                    }
                    EngineCommand::CueGo => eng.cue_go(now_ms).map_err(|e| e.to_string())?,
                    EngineCommand::CueBack => eng.cue_back(now_ms).map_err(|e| e.to_string())?,
                    EngineCommand::JumpCue { cue_id } => {
                        eng.jump_cue(&cue_id, now_ms).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::UpsertCue { cue } => {
                        eng.upsert_cue(cue).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::DeleteCue { cue_id } => {
                        eng.delete_cue(&cue_id).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::TimelinePlay => eng.timeline_play(now_ms),
                    EngineCommand::TimelinePause => eng.timeline_pause(),
                    EngineCommand::TimelineStop => eng.timeline_stop(),
                    EngineCommand::TimelineSeek { position_ms } => {
                        eng.timeline_seek(position_ms, now_ms);
                    }
                    EngineCommand::SetTimecodeFps { fps } => eng.set_timecode_fps(fps),
                    EngineCommand::SetTimelineDuration { duration_ms } => {
                        eng.set_timeline_duration(duration_ms);
                    }
                    EngineCommand::SetTimeSource { source } => eng.set_time_source(source),
                    EngineCommand::SetTimelineAudio {
                        audio_file_name,
                        audio_file_path,
                        waveform_peaks,
                    } => eng.set_timeline_audio(audio_file_name, audio_file_path, waveform_peaks),
                    EngineCommand::SetTimelineScope { scope } => eng.set_timeline_scope(scope),
                    EngineCommand::ApplyStagePreset { preset } => eng.apply_stage_preset(&preset),
                    EngineCommand::UpsertStageSupport { support } => {
                        eng.upsert_stage_support(support);
                    }
                    EngineCommand::DeleteStageSupport { support_id } => {
                        eng.delete_stage_support(&support_id);
                    }
                    EngineCommand::UpsertFixturePlacement { placement } => {
                        eng.upsert_fixture_placement(placement);
                    }
                    EngineCommand::UpsertFixtureDef { fixture } => {
                        eng.upsert_fixture_def(fixture)
                            .map_err(|e| e.to_string())?;
                    }
                    EngineCommand::DeleteFixtureDef { fixture_id } => {
                        eng.delete_fixture_def(&fixture_id)
                            .map_err(|e| e.to_string())?;
                    }
                    EngineCommand::AddPatch { item } => {
                        eng.add_patch(item).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::AddPatchBatch { items } => {
                        eng.add_patch_batch(items).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::UpdatePatchMeta { id, name, icon } => {
                        eng.update_patch_meta(&id, name, icon)
                            .map_err(|e| e.to_string())?;
                    }
                    EngineCommand::RemovePatch { id } => {
                        eng.remove_patch(&id).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::UpdatePatchAddress {
                        id,
                        universe,
                        address,
                    } => {
                        let u = parse_universe(universe)?;
                        let addr = parse_address(address)?;
                        eng.update_patch_address(&id, u, addr)
                            .map_err(|e| e.to_string())?;
                    }
                    EngineCommand::LoadShow { show } => {
                        eng.set_show(show).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::LoadPatchFile { file } => {
                        eng.load_patch_file(file).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::LoadStageFile { file } => {
                        eng.load_stage_file(file).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::LoadTimelineFile { file } => {
                        eng.load_timeline_file(file).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::ResetDefaultShow => {
                        eng.set_show(ShowFile::default_club_show())
                            .map_err(|e| e.to_string())?;
                    }
                    EngineCommand::ResetBlankShow => {
                        let mut blank = ShowFile::blank_show();
                        let u_fixtures = self
                            .user_fixtures
                            .lock()
                            .expect("user_fixtures lock poisoned")
                            .clone();
                        blank.merge_missing_fixture_defs(&u_fixtures);
                        eng.set_show(blank).map_err(|e| e.to_string())?;
                    }
                    EngineCommand::ResetBlankTimeline => {
                        eng.reset_blank_timeline();
                    }
                    EngineCommand::UpsertRemotePage { .. }
                    | EngineCommand::DeleteRemotePage { .. }
                    | EngineCommand::SaveUserFixture { .. }
                    | EngineCommand::DeleteUserFixture { .. }
                    | EngineCommand::RefreshLanUrls
                    | EngineCommand::RescanDevices
                    | EngineCommand::SwitchDevice { .. } => unreachable!(),
                }
            }
        }

        if is_tick_only {
            self.broadcast_tick();
            if return_snapshot {
                Ok(Some(self.snapshot(None)))
            } else {
                Ok(None)
            }
        } else {
            let snap = self.snapshot(None);
            if let Ok(json) = serde_json::to_string(&ServerMessage::State {
                snapshot: Box::new(snap.clone()),
            }) {
                let _ = self.ws_tx.send(json);
            }
            Ok(if return_snapshot { Some(snap) } else { None })
        }
    }

    pub fn shutdown(&self) {
        self.shutdown.store(true, Ordering::Relaxed);
        let _ = self.control_tx.send(OutputControl::Stop);
        if let Some(worker) = self.worker.lock().expect("worker lock poisoned").take() {
            let _ = worker.join();
        }
    }
}

impl Drop for EngineHost {
    fn drop(&mut self) {
        self.shutdown();
    }
}
