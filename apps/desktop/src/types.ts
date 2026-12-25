export type FixtureCategory =
  | 'wash'
  | 'par'
  | 'moving-head'
  | 'strobe'
  | 'dimmer'
  | 'other';

export type EmitterType =
  | 'single-color'
  | 'discrete-rgbw'
  | 'mixed-rgb'
  | 'discharge-beam';

export type ChannelRole =
  | 'dimmer'
  | 'strobe'
  | 'red'
  | 'green'
  | 'blue'
  | 'white'
  | 'amber'
  | 'uv'
  | 'pan'
  | 'pan_fine'
  | 'tilt'
  | 'tilt_fine'
  | 'pt_speed'
  | 'color_wheel'
  | 'color_macro'
  | 'gobo'
  | 'prism'
  | 'prism_rot'
  | 'frost'
  | 'focus'
  | 'zoom'
  | 'speed'
  | 'macro'
  | 'control'
  | 'generic';

export interface CapabilityRange {
  min: number;
  max: number;
  label: string;
  colorHex?: string;
}

export interface ChannelDef {
  index: number;
  name: string;
  role: ChannelRole;
  default: number;
  htp?: boolean;
  capabilities?: CapabilityRange[];
}

export interface FixtureMode {
  name: string;
  channels: ChannelDef[];
}

export interface FixtureDefinition {
  schemaVersion: number;
  kind?: string;
  id: string;
  manufacturer: string;
  model: string;
  category: FixtureCategory;
  emitterType: EmitterType;
  icon?: string;
  notes?: string;
  modes: FixtureMode[];
}

export interface PatchedFixture {
  id: string;
  name: string;
  fixtureId: string;
  modeName: string;
  universe: number;
  address: number;
  channelCount: number;
  icon?: string;
}

export interface FixtureGroup {
  id: string;
  name: string;
  fixtureIds: string[];
  colorHex?: string;
  targetRole: ChannelRole;
  customChannelOffset?: number;
}

export interface SceneValue {
  fixtureId: string;
  channelOffset: number;
  value: number;
}

export interface RawChannelValue {
  address: number;
  value: number;
}

export type SceneKind = 'full' | 'overlay';

export interface Scene {
  id: string;
  name: string;
  kind?: SceneKind;
  colorHint?: string;
  colorHint2?: string;
  fadeMs: number;
  values: SceneValue[];
  rawValues?: RawChannelValue[];
}

export interface Chase {
  id: string;
  name: string;
  stepSceneIds: string[];
  intervalMs: number;
  bpm?: number;
  fadeMs: number;
}

export type TimecodeFps = 'fps24' | 'fps25' | 'fps2997Df' | 'fps30';
export type TimeSource = 'internal' | 'audio' | 'ltc' | 'mtc';

export type ScopeMode = 'all' | 'include' | 'exclude';

export interface TimelineScope {
  mode: ScopeMode;
  groupIds: string[];
  fixtureIds: string[];
}

export function isFixtureInTimelineScope(
  scope: TimelineScope,
  fixtureId: string,
  groups: FixtureGroup[],
): boolean {
  if (scope.mode === 'all') return true;
  const matched =
    scope.fixtureIds.includes(fixtureId) ||
    groups.some(
      (g) => scope.groupIds.includes(g.id) && g.fixtureIds.includes(fixtureId),
    );
  return scope.mode === 'include' ? matched : !matched;
}

export function summarizeTimelineScope(
  scope: TimelineScope,
  groups: FixtureGroup[],
  patch: PatchedFixture[],
): string {
  if (scope.mode === 'all') return '全部燈具';
  const names: string[] = [];
  for (const gid of scope.groupIds) {
    const g = groups.find((x) => x.id === gid);
    if (g) names.push(g.name);
  }
  for (const fid of scope.fixtureIds) {
    const p = patch.find((x) => x.id === fid);
    if (p) names.push(p.name);
  }
  if (names.length === 0) {
    return scope.mode === 'include' ? '無控管燈具' : '全部燈具';
  }
  const prefix = scope.mode === 'include' ? '僅' : '排除';
  const body = names.length <= 3 ? names.join('、') : `${names.slice(0, 2).join('、')} 等 ${names.length} 項`;
  return `${prefix}：${body}`;
}

export type FxKind =
  | 'static_color'
  | 'color_cycle'
  | 'color_alt'
  | 'dimmer_pulse'
  | 'strobe_burst'
  | 'pan_tilt_sweep';

export interface FxConfig {
  kind: FxKind;
  targetFixtureIds: string[];
  speedMs: number;
  phaseSpread: number;
  colorA: [number, number, number, number];
  colorB: [number, number, number, number];
  intensity: number;
  strobeHz: number;
}

export interface Cue {
  id: string;
  number: number;
  name: string;
  sceneId: string;
  timecodeMs?: number;
  fadeMs: number;
  delayMs: number;
  chaseId?: string;
  fx?: FxConfig;
  fxLayers?: FxConfig[];
  notes?: string;
}

export function resolveCueFxLayers(cue: Cue): FxConfig[] {
  const layers: FxConfig[] = [];
  if (cue.fx) layers.push(cue.fx);
  if (cue.fxLayers) layers.push(...cue.fxLayers);
  return layers;
}

export type SupportKind = 'tripod' | 'truss' | 'floor';

export interface StageSupport {
  id: string;
  name: string;
  kind: SupportKind;
  x: number;
  y: number;
  z: number;
  rotationYDeg: number;
  width: number;
  height: number;
}

export interface FixturePlacement {
  fixtureId: string;
  supportId?: string;
  x: number;
  y: number;
  z: number;
  yawDeg: number;
  pitchDeg: number;
  visible?: boolean;
}

export interface StageLayout {
  schemaVersion: number;
  kind: string;
  name: string;
  stageWidth: number;
  stageDepth: number;
  supports: StageSupport[];
  placements: FixturePlacement[];
}

export interface ShowFile {
  schemaVersion: number;
  name: string;
  fixtureLibrary: FixtureDefinition[];
  patch: PatchedFixture[];
  groups: FixtureGroup[];
  scenes: Scene[];
  chases: Chase[];
  cues: Cue[];
  timelineDurationMs: number;
  timecodeFps: TimecodeFps;
  stage?: StageLayout;
  audioFileName?: string;
  audioFilePath?: string;
  waveformPeaks?: number[];
}

export interface ProjectFileEntry {
  name: string;
  path: string;
  kind: 'patch' | 'stage' | 'timeline' | 'fixture' | 'show';
}

export interface DeviceCapabilities {
  universes: number;
  maxFps: number;
  mirroredPorts: number;
}

export interface DeviceInfo {
  id: string;
  name: string;
  kind: string;
  manufacturer?: string;
  product?: string;
  serial?: string;
  vid?: number;
  pid?: number;
  capabilities: DeviceCapabilities;
}

export type OutputState = 'disconnected' | 'connected' | 'error';

export interface OutputStatus {
  state: OutputState;
  lastError?: string;
  measuredFps: number;
}

export interface EngineSnapshot {
  blackout: boolean;
  grandMaster: number;
  autoFadeEnabled: boolean;
  autoFadeMs: number;
  activeSceneId?: string;
  activeOverlaySceneIds?: string[];
  activeChaseId?: string;
  chaseStepIndex: number;
  chaseIntervalMs?: number;
  activeCueId?: string;
  activeFx?: FxConfig;
  activeFxLayers?: FxConfig[];
  timelinePlaying: boolean;
  timelinePositionMs: number;
  timelineDurationMs: number;
  timecodeFps: TimecodeFps;
  timecodeFormatted: string;
  timeSource: TimeSource;
  timelineScope: TimelineScope;
  dirtyPatch: boolean;
  dirtyStage: boolean;
  dirtyTimeline: boolean;
  groupLevels: Record<string, number>;
  outputChannels: number[];
  manualTargets: Record<string, number>;
  stage: StageLayout;
  show: ShowFile;
}

export interface RemotePage {
  id: string;
  name: string;
  groupIds: string[];
  fixtureIds: string[];
}

export interface ConsoleSnapshot {
  engine: EngineSnapshot;
  activeDevice?: DeviceInfo;
  availableDevices: DeviceInfo[];
  deviceStatus: OutputStatus;
  targetFps: number;
  serverPort: number;
  lanUrls: string[];
  remoteClientCount: number;
  remotePages: RemotePage[];
  userFixtures?: FixtureDefinition[];
  lastCommandError?: string;
}

export interface EngineTick {
  blackout: boolean;
  grandMaster: number;
  autoFadeEnabled: boolean;
  autoFadeMs: number;
  activeSceneId?: string;
  activeOverlaySceneIds?: string[];
  activeChaseId?: string;
  chaseStepIndex: number;
  chaseIntervalMs?: number;
  activeCueId?: string;
  activeFx?: FxConfig;
  activeFxLayers?: FxConfig[];
  timelinePlaying: boolean;
  timelinePositionMs: number;
  timelineDurationMs: number;
  timecodeFps: TimecodeFps;
  timecodeFormatted: string;
  timeSource: TimeSource;
  timelineScope: TimelineScope;
  dirtyPatch: boolean;
  dirtyStage: boolean;
  dirtyTimeline: boolean;
  groupLevels: Record<string, number>;
  outputChannels: number[];
  manualTargets: Record<string, number>;
}

export interface ConsoleTick {
  engine: EngineTick;
  activeDevice?: DeviceInfo;
  deviceStatus: OutputStatus;
  remoteClientCount: number;
  lastCommandError?: string;
}

export type EngineCommand =
  | { type: 'setBlackout'; enabled: boolean }
  | { type: 'setGrandMaster'; value: number }
  | { type: 'setAutoFade'; enabled: boolean; full_travel_ms: number }
  | { type: 'setRawChannel'; address: number; value: number }
  | { type: 'clearRawOverride'; address: number }
  | { type: 'clearProgrammer' }
  | { type: 'releasePlayback' }
  | { type: 'setFixtureChannel'; fixture_id: string; channel_offset: number; value: number }
  | { type: 'setFixturesChannel'; fixture_ids: string[]; channel_offset: number; value: number }
  | { type: 'setGroupLevel'; group_id: string; value: number }
  | { type: 'upsertGroup'; group: FixtureGroup }
  | { type: 'deleteGroup'; group_id: string }
  | { type: 'recallScene'; scene_id: string; fade_ms?: number | null }
  | {
      type: 'captureScene';
      id: string;
      name: string;
      color_hint?: string | null;
      color_hint_2?: string | null;
      fade_ms: number;
    }
  | { type: 'upsertScene'; scene: Scene }
  | { type: 'deleteScene'; scene_id: string }
  | { type: 'upsertChase'; chase: Chase }
  | { type: 'deleteChase'; chase_id: string }
  | { type: 'clearDirty'; kind: string }
  | { type: 'startChase'; chase_id: string }
  | { type: 'stopChase' }
  | { type: 'setChaseInterval'; interval_ms: number }
  | { type: 'cueGo' }
  | { type: 'cueBack' }
  | { type: 'jumpCue'; cue_id: string }
  | { type: 'upsertCue'; cue: Cue }
  | { type: 'deleteCue'; cue_id: string }
  | { type: 'timelinePlay' }
  | { type: 'timelinePause' }
  | { type: 'timelineStop' }
  | { type: 'timelineSeek'; position_ms: number }
  | { type: 'setTimecodeFps'; fps: TimecodeFps }
  | { type: 'setTimelineDuration'; duration_ms: number }
  | { type: 'setTimeSource'; source: TimeSource }
  | {
      type: 'setTimelineAudio';
      audio_file_name?: string | null;
      audio_file_path?: string | null;
      waveform_peaks: number[];
    }
  | { type: 'setTimelineScope'; scope: TimelineScope }
  | { type: 'applyStagePreset'; preset: string }
  | { type: 'upsertStageSupport'; support: StageSupport }
  | { type: 'deleteStageSupport'; support_id: string }
  | { type: 'upsertFixturePlacement'; placement: FixturePlacement }
  | { type: 'upsertFixtureDef'; fixture: FixtureDefinition }
  | { type: 'deleteFixtureDef'; fixture_id: string }
  | { type: 'addPatch'; item: PatchedFixture }
  | { type: 'addPatchBatch'; items: PatchedFixture[] }
  | { type: 'updatePatchMeta'; id: string; name: string; icon?: string | null }
  | { type: 'removePatch'; id: string }
  | { type: 'updatePatchAddress'; id: string; universe: number; address: number }
  | { type: 'loadShow'; show: ShowFile }
  | { type: 'resetDefaultShow' }
  | { type: 'resetBlankShow' }
  | { type: 'resetBlankTimeline' }
  | { type: 'upsertRemotePage'; page: RemotePage }
  | { type: 'deleteRemotePage'; page_id: string }
  | { type: 'saveUserFixture'; fixture: FixtureDefinition }
  | { type: 'deleteUserFixture'; fixture_id: string }
  | { type: 'refreshLanUrls' }
  | { type: 'rescanDevices' }
  | { type: 'switchDevice'; device_id: string };

export type DisplayUnit = 'dmx' | 'percent';

export const FIXTURE_CATEGORY_LABELS: Record<FixtureCategory, string> = {
  wash: '面光燈',
  par: '彩光燈（Par）',
  'moving-head': '搖頭燈 / Beam',
  strobe: '頻閃燈',
  dimmer: '調光器',
  other: '其他 / 效果機',
};

export const EMITTER_TYPE_LABELS: Record<EmitterType, string> = {
  'single-color': '單色光源',
  'discrete-rgbw': '分區固定色燈珠（RGBW）',
  'mixed-rgb': '全彩混光（RGB）',
  'discharge-beam': '氣體放電光束（Beam）',
};

export const CHANNEL_ROLE_LABELS: Record<ChannelRole, string> = {
  dimmer: '亮度 (dimmer)',
  strobe: '閃爍 (strobe)',
  red: '紅 (red)',
  green: '綠 (green)',
  blue: '藍 (blue)',
  white: '白 (white)',
  amber: '琥珀 (amber)',
  uv: 'UV',
  pan: 'Pan',
  pan_fine: 'Pan Fine',
  tilt: 'Tilt',
  tilt_fine: 'Tilt Fine',
  pt_speed: 'P/T 速度',
  color_wheel: '色盤',
  color_macro: '變色巨集',
  gobo: '圖案盤',
  prism: '稜鏡',
  prism_rot: '稜鏡旋轉',
  frost: '霧化',
  focus: '對焦',
  zoom: '變焦',
  speed: '速度',
  macro: '巨集',
  control: '控制',
  generic: '通用',
};

export const FX_KIND_LABELS: Record<FxKind, string> = {
  static_color: '固定單色／定光',
  color_cycle: '彩虹顏色循環',
  color_alt: '雙色交替切換',
  dimmer_pulse: '亮度呼吸波形',
  strobe_burst: '頻閃爆閃脈衝',
  pan_tilt_sweep: '搖頭燈畫圓掃動',
};

export function formatDmxValue(value: number, unit: DisplayUnit): string {
  const clamped = Math.max(0, Math.min(255, Math.round(value)));
  if (unit === 'percent') {
    return `${Math.round((clamped / 255) * 100)}%`;
  }
  return String(clamped);
}

export function formatTimeMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  const tenths = Math.floor((ms % 1000) / 100);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${tenths}`;
}
