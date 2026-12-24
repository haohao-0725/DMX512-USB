use dmx_core::{
    Chase, Cue, DmxAddress, EngineSnapshot, FixtureDefinition, FixtureGroup, FixturePlacement,
    PatchFile, PatchedFixture, Scene, ShowFile, StageLayout, StageSupport, TimeSource, TimecodeFps,
    TimelineFile, TimelineScope, UniverseId,
};
use dmx_driver_api::{DeviceInfo, OutputStatus};
use serde::{Deserialize, Serialize};

/// Unified command envelope accepted from both desktop UI and LAN tablet browsers.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum EngineCommand {
    SetBlackout {
        enabled: bool,
    },
    SetGrandMaster {
        value: u8,
    },
    SetAutoFade {
        enabled: bool,
        full_travel_ms: u64,
    },
    SetRawChannel {
        address: u16,
        value: u8,
    },
    ClearRawOverride {
        address: u16,
    },
    ClearProgrammer,
    ReleasePlayback,
    SetFixtureChannel {
        fixture_id: String,
        channel_offset: u16,
        value: u8,
    },
    SetFixturesChannel {
        fixture_ids: Vec<String>,
        channel_offset: u16,
        value: u8,
    },
    SetGroupLevel {
        group_id: String,
        value: u8,
    },
    UpsertGroup {
        group: FixtureGroup,
    },
    DeleteGroup {
        group_id: String,
    },
    RecallScene {
        scene_id: String,
        fade_ms: Option<u64>,
    },
    CaptureScene {
        id: String,
        name: String,
        color_hint: Option<String>,
        #[serde(default)]
        color_hint_2: Option<String>,
        fade_ms: u64,
    },
    UpsertScene {
        scene: Scene,
    },
    DeleteScene {
        scene_id: String,
    },
    UpsertChase {
        chase: Chase,
    },
    DeleteChase {
        chase_id: String,
    },
    ClearDirty {
        kind: String,
    },
    StartChase {
        chase_id: String,
    },
    StopChase,
    SetChaseInterval {
        interval_ms: u64,
    },
    CueGo,
    CueBack,
    JumpCue {
        cue_id: String,
    },
    UpsertCue {
        cue: Cue,
    },
    DeleteCue {
        cue_id: String,
    },
    TimelinePlay,
    TimelinePause,
    TimelineStop,
    TimelineSeek {
        position_ms: u64,
    },
    SetTimecodeFps {
        fps: TimecodeFps,
    },
    SetTimelineDuration {
        duration_ms: u64,
    },
    SetTimeSource {
        source: TimeSource,
    },
    SetTimelineAudio {
        audio_file_name: Option<String>,
        #[serde(default)]
        audio_file_path: Option<String>,
        waveform_peaks: Vec<f32>,
    },
    SetTimelineScope {
        scope: TimelineScope,
    },
    ApplyStagePreset {
        preset: String,
    },
    UpsertStageSupport {
        support: StageSupport,
    },
    DeleteStageSupport {
        support_id: String,
    },
    UpsertFixturePlacement {
        placement: FixturePlacement,
    },
    UpsertFixtureDef {
        fixture: FixtureDefinition,
    },
    DeleteFixtureDef {
        fixture_id: String,
    },
    AddPatch {
        item: PatchedFixture,
    },
    RemovePatch {
        id: String,
    },
    UpdatePatchAddress {
        id: String,
        universe: u16,
        address: u16,
    },
    LoadShow {
        show: ShowFile,
    },
    LoadPatchFile {
        file: PatchFile,
    },
    LoadStageFile {
        file: StageLayout,
    },
    LoadTimelineFile {
        file: TimelineFile,
    },
    ResetDefaultShow,
    ResetBlankShow,
    ResetBlankTimeline,
    RefreshLanUrls,
    RescanDevices,
    SwitchDevice {
        device_id: String,
    },
}

/// Complete state payload pushed to desktop and remote-web clients.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsoleSnapshot {
    pub engine: EngineSnapshot,
    pub active_device: Option<DeviceInfo>,
    pub available_devices: Vec<DeviceInfo>,
    pub device_status: OutputStatus,
    pub target_fps: f32,
    pub server_port: u16,
    pub lan_urls: Vec<String>,
    pub remote_client_count: usize,
    pub last_command_error: Option<String>,
}

/// Entry returned by the project folder scanner.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileEntry {
    pub name: String,
    pub path: String,
    /// `"patch"` | `"stage"` | `"timeline"` | `"show"`
    pub kind: String,
}

/// Server-to-client WebSocket message.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ServerMessage {
    State { snapshot: ConsoleSnapshot },
}

pub fn parse_address(raw: u16) -> Result<DmxAddress, String> {
    DmxAddress::new(raw).map_err(|e| e.to_string())
}

pub fn parse_universe(raw: u16) -> Result<UniverseId, String> {
    UniverseId::new(raw).map_err(|e| e.to_string())
}
