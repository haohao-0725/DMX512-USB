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
  id: string;
  manufacturer: string;
  model: string;
  category: FixtureCategory;
  emitterType: EmitterType;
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
}

export interface FixtureGroup {
  id: string;
  name: string;
  fixtureIds: string[];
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

export interface Scene {
  id: string;
  name: string;
  colorHint?: string;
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

export interface ShowFile {
  schemaVersion: number;
  name: string;
  fixtureLibrary: FixtureDefinition[];
  patch: PatchedFixture[];
  groups: FixtureGroup[];
  scenes: Scene[];
  chases: Chase[];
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
  activeSceneId?: string;
  activeChaseId?: string;
  chaseStepIndex: number;
  chaseIntervalMs?: number;
  groupLevels: Record<string, number>;
  outputChannels: number[];
  show: ShowFile;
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
  lastCommandError?: string;
}

export type EngineCommand =
  | { type: 'setBlackout'; enabled: boolean }
  | { type: 'setGrandMaster'; value: number }
  | { type: 'setRawChannel'; address: number; value: number }
  | { type: 'clearRawOverride'; address: number }
  | { type: 'clearProgrammer' }
  | { type: 'setFixtureChannel'; fixture_id: string; channel_offset: number; value: number }
  | { type: 'setGroupLevel'; group_id: string; value: number }
  | { type: 'recallScene'; scene_id: string; fade_ms?: number | null }
  | { type: 'startChase'; chase_id: string }
  | { type: 'stopChase' }
  | { type: 'setChaseInterval'; interval_ms: number }
  | { type: 'upsertFixtureDef'; fixture: FixtureDefinition }
  | { type: 'deleteFixtureDef'; fixture_id: string }
  | { type: 'addPatch'; item: PatchedFixture }
  | { type: 'removePatch'; id: string }
  | { type: 'updatePatchAddress'; id: string; universe: number; address: number }
  | { type: 'loadShow'; show: ShowFile }
  | { type: 'resetDefaultShow' }
  | { type: 'rescanDevices' }
  | { type: 'switchDevice'; device_id: string };

export type DisplayUnit = 'dmx' | 'percent';

export function formatDmxValue(value: number, unit: DisplayUnit): string {
  const clamped = Math.max(0, Math.min(255, Math.round(value)));
  if (unit === 'percent') {
    return `${Math.round((clamped / 255) * 100)}%`;
  }
  return String(clamped);
}
