use dmx_core::{
    Chase, Cue, DmxAddress, EngineSnapshot, FixtureDefinition, FixtureGroup, FixturePlacement,
    PatchFile, PatchedFixture, Scene, ShowFile, StageLayout, StageSupport, TimeSource, TimecodeFps,
    TimelineFile, TimelineScope, UniverseId,
};
use dmx_driver_api::{DeviceInfo, OutputStatus};
use serde::{Deserialize, Serialize};

/// User-configured tablet remote fader tab persisted on the host computer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemotePage {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub group_ids: Vec<String>,
    #[serde(default)]
    pub fixture_ids: Vec<String>,
}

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
    AddPatchBatch {
        items: Vec<PatchedFixture>,
    },
    UpdatePatchMeta {
        id: String,
        name: String,
        #[serde(default)]
        icon: Option<String>,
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
    UpsertRemotePage {
        page: RemotePage,
    },
    DeleteRemotePage {
        page_id: String,
    },
    SaveUserFixture {
        fixture: FixtureDefinition,
    },
    DeleteUserFixture {
        fixture_id: String,
    },
    RefreshLanUrls,
    RescanDevices,
    SwitchDevice {
        device_id: String,
    },
}

/// Complete state payload pushed on connect, REST responses, and structural edits.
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
    pub remote_pages: Vec<RemotePage>,
    pub user_fixtures: Vec<FixtureDefinition>,
    pub last_command_error: Option<String>,
}

/// Compact runtime update pushed over WebSocket during playback/fading/scrubbing
/// (omits bulky static `show.waveformPeaks`, `fixtureLibrary`, `patch`, and `stage`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineTick {
    pub blackout: bool,
    pub grand_master: u8,
    pub auto_fade_enabled: bool,
    pub auto_fade_ms: u64,
    pub active_scene_id: Option<String>,
    #[serde(default)]
    pub active_overlay_scene_ids: Vec<String>,
    pub active_chase_id: Option<String>,
    pub chase_step_index: usize,
    pub chase_interval_ms: Option<u64>,
    pub active_cue_id: Option<String>,
    pub active_fx: Option<dmx_core::FxConfig>,
    pub active_fx_layers: Vec<dmx_core::FxConfig>,
    pub timeline_playing: bool,
    pub timeline_position_ms: u64,
    pub timeline_duration_ms: u64,
    pub timecode_fps: TimecodeFps,
    pub timecode_formatted: String,
    pub time_source: TimeSource,
    pub timeline_scope: TimelineScope,
    pub dirty_patch: bool,
    pub dirty_stage: bool,
    pub dirty_timeline: bool,
    pub group_levels: std::collections::BTreeMap<String, u8>,
    pub output_channels: Vec<u8>,
    pub manual_targets: std::collections::BTreeMap<u16, u8>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsoleTick {
    pub engine: EngineTick,
    pub active_device: Option<DeviceInfo>,
    pub device_status: OutputStatus,
    pub remote_client_count: usize,
    pub last_command_error: Option<String>,
}

/// Entry returned by the project folder scanner.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileEntry {
    pub name: String,
    pub path: String,
    /// `"patch"` | `"stage"` | `"timeline"` | `"fixture"` | `"show"`
    pub kind: String,
}

/// Server-to-client WebSocket message.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ServerMessage {
    State { snapshot: Box<ConsoleSnapshot> },
    Tick { tick: Box<ConsoleTick> },
}

pub fn parse_address(raw: u16) -> Result<DmxAddress, String> {
    DmxAddress::new(raw).map_err(|e| e.to_string())
}

pub fn parse_universe(raw: u16) -> Result<UniverseId, String> {
    UniverseId::new(raw).map_err(|e| e.to_string())
}
