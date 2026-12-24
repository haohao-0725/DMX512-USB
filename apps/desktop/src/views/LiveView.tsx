import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Camera,
  Eraser,
  PanelRight,
  PanelTop,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Unlink,
  X,
  Zap,
  Palette,
} from 'lucide-react';
import { Fader } from '../components/Fader';
import { FixturePreviewStrip } from '../components/FixturePreviewStrip';
import { HoldButton } from '../components/HoldButton';
import { NumericInput } from '../components/NumericInput';
import { SceneSwatch } from '../components/SceneSwatch';
import { Stage3DPreview } from '../components/Stage3DPreview';
import { useTapTempo } from '../hooks/useTapTempo';
import {
  CHANNEL_ROLE_LABELS,
  isFixtureInTimelineScope,
  type ChannelDef,
  type ChannelRole,
  type Chase,
  type ConsoleSnapshot,
  type DisplayUnit,
  type EngineCommand,
  type FixtureGroup,
  type PatchedFixture,
  type RawChannelValue,
  type Scene,
  type SceneValue,
} from '../types';

interface PatchFixtureGroup {
  key: string;
  label: string;
  fixtureId: string;
  modeName: string;
  fixtures: PatchedFixture[];
  channels: ChannelDef[];
}

interface SceneContextMenu {
  scene: Scene;
  x: number;
  y: number;
}

function mergeSceneValues(base: SceneValue[], incoming: SceneValue[]): SceneValue[] {
  const map = new Map<string, SceneValue>();
  for (const sv of base) map.set(`${sv.fixtureId}::${sv.channelOffset}`, sv);
  for (const sv of incoming) map.set(`${sv.fixtureId}::${sv.channelOffset}`, sv);
  return Array.from(map.values());
}

function mergeRawValues(base: RawChannelValue[], incoming: RawChannelValue[]): RawChannelValue[] {
  const map = new Map<number, number>();
  for (const rv of base) map.set(rv.address, rv.value);
  for (const rv of incoming) map.set(rv.address, rv.value);
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([address, value]) => ({ address, value }));
}

function extractManualEntries(
  manualTargets: Record<string, number>,
  patch: PatchedFixture[],
): { values: SceneValue[]; rawValues: RawChannelValue[] } {
  const values: SceneValue[] = [];
  const rawValues: RawChannelValue[] = [];
  const sorted = Object.entries(manualTargets)
    .map(([addrStr, value]) => ({ address: Number(addrStr), value }))
    .filter((x) => Number.isFinite(x.address) && x.address >= 1 && x.address <= 512)
    .sort((a, b) => a.address - b.address);

  for (const { address, value } of sorted) {
    const owner = patch.find(
      (p) =>
        p.universe === 1 && address >= p.address && address < p.address + p.channelCount,
    );
    const clamped = Math.max(0, Math.min(255, Math.round(value)));
    if (owner) {
      values.push({
        fixtureId: owner.id,
        channelOffset: address - owner.address + 1,
        value: clamped,
      });
    } else {
      rawValues.push({ address, value: clamped });
    }
  }
  return { values, rawValues };
}

type Stage3DLayoutMode = 'hidden' | 'top' | 'side';
const STAGE_3D_LAYOUT_KEY = 'dmx512usb-live-3d-layout';

function parseRawChannelSpec(raw: string): RawChannelValue[] {
  const out: RawChannelValue[] = [];
  for (const part of raw.split(/[,，;\s]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(\d+)\s*[:=]\s*(\d+)$/);
    if (!match) continue;
    const address = Number(match[1]);
    const value = Number(match[2]);
    if (address >= 1 && address <= 512 && value >= 0 && value <= 255) {
      out.push({ address, value });
    }
  }
  return out;
}

interface LiveViewProps {
  snapshot: ConsoleSnapshot;
  unit: DisplayUnit;
  onCommand: (cmd: EngineCommand) => void;
}

const GROUP_ROLES: ChannelRole[] = [
  'dimmer',
  'red',
  'green',
  'blue',
  'white',
  'strobe',
  'pan',
  'tilt',
  'speed',
  'generic',
];

function roleColor(role: ChannelRole): string {
  switch (role) {
    case 'red':
      return '#e04848';
    case 'green':
      return '#38a860';
    case 'blue':
      return '#3b7ddd';
    case 'white':
      return '#e8e6e0';
    case 'dimmer':
      return '#d9922e';
    default:
      return '#a1a1a6';
  }
}

export function LiveView({ snapshot, unit, onCommand }: LiveViewProps) {
  const { engine } = snapshot;
  const { show, outputChannels, stage } = engine;
  const [stage3DMode, setStage3DMode] = useState<Stage3DLayoutMode>(() => {
    try {
      const saved = localStorage.getItem(STAGE_3D_LAYOUT_KEY);
      return saved === 'top' || saved === 'side' ? saved : 'hidden';
    } catch {
      return 'hidden';
    }
  });
  const setStage3DModePersist = (mode: Stage3DLayoutMode) => {
    setStage3DMode(mode);
    try {
      localStorage.setItem(STAGE_3D_LAYOUT_KEY, mode);
    } catch {
      // Ignore storage restrictions.
    }
  };
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedFixtureIds, setSelectedFixtureIds] = useState<string[]>(() =>
    show.patch[8] ? [show.patch[8].id] : show.patch[0] ? [show.patch[0].id] : [],
  );
  const anchorFixtureRef = useRef<string | null>(
    show.patch[8]?.id ?? show.patch[0]?.id ?? null,
  );

  // Custom group editor state
  const [showGroupEditor, setShowGroupEditor] = useState(false);
  const [grpName, setGrpName] = useState('新群組');
  const [grpColor, setGrpColor] = useState('#d9922e');
  const [grpRole, setGrpRole] = useState<ChannelRole>('dimmer');
  const [grpFixtureIds, setGrpFixtureIds] = useState<string[]>([]);

  // Custom scene / overlay editor state (single or dual color tag, supports editing any existing scene)
  const [showSceneEditor, setShowSceneEditor] = useState(false);
  const [sceneEditorKind, setSceneEditorKind] = useState<'full' | 'overlay'>('full');
  const [editingSceneId, setEditingSceneId] = useState<string | null>(null);
  const [sceneName, setSceneName] = useState('自訂場景 1');
  const [sceneColor, setSceneColor] = useState('#d9922e');
  const [sceneDualColor, setSceneDualColor] = useState(false);
  const [sceneColor2, setSceneColor2] = useState('#3b7ddd');
  const [sceneFadeMs, setSceneFadeMs] = useState(0);
  const [overlayValues, setOverlayValues] = useState<SceneValue[]>([]);
  const [overlayRawSpec, setOverlayRawSpec] = useState('');
  const [overlayActivateOnSave, setOverlayActivateOnSave] = useState(true);
  const [showManualAdder, setShowManualAdder] = useState(false);
  const [quickTarget, setQuickTarget] = useState('');
  const [quickOffset, setQuickOffset] = useState(1);
  const [quickValue, setQuickValue] = useState(220);
  const [sceneMenu, setSceneMenu] = useState<SceneContextMenu | null>(null);

  // Dismiss right-click scene menu on click, scroll, or Escape.
  useEffect(() => {
    if (!sceneMenu) return;
    const close = () => setSceneMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [sceneMenu]);

  // Group patched fixtures by fixture definition + mode for optional quick batch-adding.
  const patchGroups = useMemo<PatchFixtureGroup[]>(() => {
    const map = new Map<string, PatchFixtureGroup>();
    for (const pf of show.patch) {
      const key = `${pf.fixtureId}::${pf.modeName}`;
      let entry = map.get(key);
      if (!entry) {
        const def = show.fixtureLibrary.find((d) => d.id === pf.fixtureId);
        const mode = def?.modes.find((m) => m.name === pf.modeName);
        entry = {
          key,
          label: def?.model ?? pf.fixtureId,
          fixtureId: pf.fixtureId,
          modeName: pf.modeName,
          fixtures: [],
          channels: mode?.channels ?? [],
        };
        map.set(key, entry);
      }
      entry.fixtures.push(pf);
    }
    return Array.from(map.values());
  }, [show.patch, show.fixtureLibrary]);

  const manualEntries = useMemo(
    () => extractManualEntries(engine.manualTargets, show.patch),
    [engine.manualTargets, show.patch],
  );
  const manualEntryCount = manualEntries.values.length + manualEntries.rawValues.length;

  // Custom chase editor state
  const [showChaseEditor, setShowChaseEditor] = useState(false);
  const [chaseName, setChaseName] = useState('自訂輪替 1');
  const [chaseSteps, setChaseSteps] = useState<string[]>([]);
  const [chaseTransition, setChaseTransition] = useState<'cut' | 'fade'>('fade');
  const [chaseFadeMs, setChaseFadeMs] = useState(400);

  // Color picker -> RGBW converter state
  const [pickedHex, setPickedHex] = useState('#ff8822');
  const [extractWhite, setExtractWhite] = useState(true);

  const handleSelectFixture = (
    id: string,
    mode: 'single' | 'toggle' | 'range',
    orderedIds: string[],
  ) => {
    if (mode === 'range' && anchorFixtureRef.current) {
      const startIdx = orderedIds.indexOf(anchorFixtureRef.current);
      const endIdx = orderedIds.indexOf(id);
      if (startIdx >= 0 && endIdx >= 0) {
        const [lo, hi] = startIdx <= endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        setSelectedFixtureIds(orderedIds.slice(lo, hi + 1));
        return;
      }
    }
    if (mode === 'toggle') {
      anchorFixtureRef.current = id;
      setSelectedFixtureIds((prev) =>
        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
      );
      return;
    }
    anchorFixtureRef.current = id;
    setSelectedFixtureIds([id]);
  };

  const timelineLocked = engine.timelinePlaying;
  const scope = engine.timelineScope;
  const isFixtureLocked = (fixtureId: string) => {
    if (!timelineLocked) return false;
    return isFixtureInTimelineScope(scope, fixtureId, show.groups);
  };

  const activeSelected = selectedFixtureIds.filter((id) => show.patch.some((p) => p.id === id));
  const primaryFixture =
    show.patch.find((p) => p.id === activeSelected[0]) ?? show.patch[0] ?? null;
  const primaryDef = primaryFixture
    ? show.fixtureLibrary.find((f) => f.id === primaryFixture.fixtureId)
    : undefined;
  const primaryMode = primaryDef?.modes.find((m) => m.name === primaryFixture?.modeName);

  // Only batch-apply channels to selected fixtures sharing the same fixture definition/mode.
  const compatibleIds = primaryFixture
    ? activeSelected.filter((id) => {
        const pf = show.patch.find((p) => p.id === id);
        return pf && pf.fixtureId === primaryFixture.fixtureId && pf.modeName === primaryFixture.modeName;
      })
    : [];

  const activeChase = engine.activeChaseId
    ? show.chases.find((c) => c.id === engine.activeChaseId)
    : undefined;
  const chaseInterval = engine.chaseIntervalMs ?? activeChase?.intervalMs ?? 800;
  const chaseBpm = Math.max(24, Math.min(300, Math.round(60000 / Math.max(200, chaseInterval))));
  const setChaseBpm = (bpm: number) => {
    const clamped = Math.max(24, Math.min(300, Math.round(bpm)));
    onCommand({
      type: 'setChaseInterval',
      interval_ms: Math.max(120, Math.min(2500, Math.round(60000 / clamped))),
    });
  };
  const liveTap = useTapTempo((bpm) => setChaseBpm(bpm));

  // Detect closed Beam shutter so the operator immediately knows why Dimmer alone shows no beam.
  const isPrimaryBeam = primaryDef?.category === 'moving-head';
  const beamDimmer =
    isPrimaryBeam && primaryFixture ? (outputChannels[primaryFixture.address - 1 + 5] ?? 0) : 0;
  const beamShutter =
    isPrimaryBeam && primaryFixture ? (outputChannels[primaryFixture.address - 1 + 6] ?? 0) : 0;
  const beamShutterClosed = isPrimaryBeam && beamDimmer > 0 && beamShutter < 4;

  const openBeamHome = () => {
    if (compatibleIds.length === 0) return;
    onCommand({ type: 'setFixturesChannel', fixture_ids: compatibleIds, channel_offset: 1, value: 127 });
    onCommand({ type: 'setFixturesChannel', fixture_ids: compatibleIds, channel_offset: 3, value: 127 });
    onCommand({ type: 'setFixturesChannel', fixture_ids: compatibleIds, channel_offset: 6, value: 255 });
    onCommand({ type: 'setFixturesChannel', fixture_ids: compatibleIds, channel_offset: 7, value: 105 });
    onCommand({ type: 'setFixturesChannel', fixture_ids: compatibleIds, channel_offset: 13, value: 127 });
  };

  const handleSaveGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!grpName.trim() || grpFixtureIds.length === 0) return;
    const group: FixtureGroup = {
      id: `grp-${Date.now()}`,
      name: grpName.trim(),
      fixtureIds: grpFixtureIds,
      colorHex: grpColor,
      targetRole: grpRole,
    };
    onCommand({ type: 'upsertGroup', group });
    setGrpName('新群組');
    setGrpFixtureIds([]);
    setShowGroupEditor(false);
  };

  const resolveQuickTargetInfo = (targetVal: string) => {
    if (targetVal.startsWith('group::')) {
      const key = targetVal.slice('group::'.length);
      const grp = patchGroups.find((g) => g.key === key);
      return grp ? { fixtures: grp.fixtures, channels: grp.channels } : null;
    }
    if (targetVal.startsWith('fix::')) {
      const fid = targetVal.slice('fix::'.length);
      const pf = show.patch.find((p) => p.id === fid);
      if (!pf) return null;
      const def = show.fixtureLibrary.find((d) => d.id === pf.fixtureId);
      const mode = def?.modes.find((m) => m.name === pf.modeName);
      return { fixtures: [pf], channels: mode?.channels ?? [] };
    }
    const fallback = patchGroups[0];
    return fallback ? { fixtures: fallback.fixtures, channels: fallback.channels } : null;
  };

  const quickTargetValue = quickTarget || (patchGroups[0] ? `group::${patchGroups[0].key}` : '');
  const quickTargetInfo = resolveQuickTargetInfo(quickTargetValue);
  const quickChannels = quickTargetInfo?.channels ?? [];
  const activeQuickOffset = quickChannels.some((c) => c.index === quickOffset)
    ? quickOffset
    : (quickChannels[0]?.index ?? 1);

  const groupedOverlayRows = useMemo(() => {
    const byFixture = new Map<string, SceneValue[]>();
    for (const sv of overlayValues) {
      const list = byFixture.get(sv.fixtureId) ?? [];
      list.push(sv);
      byFixture.set(sv.fixtureId, list);
    }
    return Array.from(byFixture.entries()).map(([fixtureId, entries]) => {
      const pf = show.patch.find((p) => p.id === fixtureId);
      const def = pf ? show.fixtureLibrary.find((d) => d.id === pf.fixtureId) : undefined;
      const mode = def?.modes.find((m) => m.name === pf?.modeName);
      return {
        fixtureId,
        name: pf?.name ?? fixtureId,
        channels: mode?.channels ?? [],
        entries: entries.slice().sort((a, b) => a.channelOffset - b.channelOffset),
      };
    });
  }, [overlayValues, show.patch, show.fixtureLibrary]);

  const overlayTotalCount = overlayValues.length + parseRawChannelSpec(overlayRawSpec).length;

  const handleCaptureScene = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sceneName.trim()) return;
    if (sceneEditorKind === 'overlay') {
      const rawValues = parseRawChannelSpec(overlayRawSpec);
      if (overlayValues.length === 0 && rawValues.length === 0) return;
      const id = editingSceneId ?? `ov-${Date.now()}`;
      const scene: Scene = {
        id,
        name: sceneName.trim(),
        kind: 'overlay',
        colorHint: sceneColor,
        colorHint2: sceneDualColor ? sceneColor2 : undefined,
        fadeMs: 0,
        values: overlayValues,
        rawValues: rawValues.length > 0 ? rawValues : undefined,
      };
      onCommand({ type: 'upsertScene', scene });
      // Activate immediately on creation so recallScene clears those exact channels from programmer.
      if (!editingSceneId && overlayActivateOnSave) {
        onCommand({ type: 'recallScene', scene_id: id, fade_ms: 0 });
      }
      setEditingSceneId(null);
      setSceneName(`局部覆蓋 ${show.scenes.filter((s) => s.kind === 'overlay').length + 2}`);
      setOverlayValues([]);
      setOverlayRawSpec('');
      setShowManualAdder(false);
      setShowSceneEditor(false);
      return;
    }

    if (editingSceneId) {
      const existing = show.scenes.find((s) => s.id === editingSceneId);
      if (!existing) return;
      // Preserve captured channel values when only renaming or updating color tag / fade time.
      onCommand({
        type: 'upsertScene',
        scene: {
          ...existing,
          name: sceneName.trim(),
          colorHint: sceneColor,
          colorHint2: sceneDualColor ? sceneColor2 : undefined,
          fadeMs: Math.max(0, Number(sceneFadeMs)),
        },
      });
      setEditingSceneId(null);
      setShowSceneEditor(false);
      return;
    }

    onCommand({
      type: 'captureScene',
      id: `scene-${Date.now()}`,
      name: sceneName.trim(),
      color_hint: sceneColor,
      color_hint_2: sceneDualColor ? sceneColor2 : null,
      fade_ms: Math.max(0, Number(sceneFadeMs)),
    });
    setSceneName(`自訂場景 ${show.scenes.filter((s) => s.kind !== 'overlay').length + 2}`);
    setShowSceneEditor(false);
  };

  const openSceneEditor = (kind: 'full' | 'overlay') => {
    if (showSceneEditor && sceneEditorKind === kind && editingSceneId === null) {
      setShowSceneEditor(false);
      return;
    }
    setSceneEditorKind(kind);
    setEditingSceneId(null);
    if (kind === 'overlay') {
      // Selective capture: pre-populate with every exact channel currently adjusted in programmer.
      setOverlayValues(manualEntries.values);
      setOverlayRawSpec(
        manualEntries.rawValues.map((rv) => `${rv.address}=${rv.value}`).join(', '),
      );
      setOverlayActivateOnSave(true);
      setShowManualAdder(manualEntryCount === 0);
      setSceneName(`局部覆蓋 ${show.scenes.filter((s) => s.kind === 'overlay').length + 1}`);
      setSceneColor('#38bdf8');
      setSceneDualColor(false);
    } else {
      setSceneName(`自訂場景 ${show.scenes.filter((s) => s.kind !== 'overlay').length + 1}`);
      setSceneColor('#d9922e');
      setSceneDualColor(false);
      setSceneFadeMs(0);
    }
    setShowSceneEditor(true);
  };

  const openSceneForEdit = (scene: Scene) => {
    setEditingSceneId(scene.id);
    setSceneName(scene.name);
    setSceneColor(scene.colorHint ?? (scene.kind === 'overlay' ? '#38bdf8' : '#d9922e'));
    setSceneDualColor(Boolean(scene.colorHint2));
    setSceneColor2(scene.colorHint2 ?? '#3b7ddd');
    if (scene.kind === 'overlay') {
      setSceneEditorKind('overlay');
      setOverlayValues(scene.values.map((v) => ({ ...v })));
      setOverlayRawSpec((scene.rawValues ?? []).map((rv) => `${rv.address}=${rv.value}`).join(', '));
      setShowManualAdder(false);
    } else {
      setSceneEditorKind('full');
      setSceneFadeMs(scene.fadeMs ?? 0);
    }
    setShowSceneEditor(true);
  };

  const importManualIntoOverlay = () => {
    setOverlayValues((prev) => mergeSceneValues(prev, manualEntries.values));
    if (manualEntries.rawValues.length > 0) {
      setOverlayRawSpec((prev) =>
        mergeRawValues(parseRawChannelSpec(prev), manualEntries.rawValues)
          .map((rv) => `${rv.address}=${rv.value}`)
          .join(', '),
      );
    }
  };

  const addQuickOverlayEntry = () => {
    if (!quickTargetInfo) return;
    const ch = quickChannels.find((c) => c.index === activeQuickOffset);
    if (!ch) return;
    const clamped = Math.max(0, Math.min(255, Math.round(quickValue)));
    const incoming: SceneValue[] = quickTargetInfo.fixtures
      .filter((pf) => ch.index >= 1 && ch.index <= pf.channelCount)
      .map((pf) => ({ fixtureId: pf.id, channelOffset: ch.index, value: clamped }));
    setOverlayValues((prev) => mergeSceneValues(prev, incoming));
  };

  const handleOpenSceneMenu = (e: React.MouseEvent, scene: Scene) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(e.clientX, Math.max(12, window.innerWidth - 220));
    const y = Math.min(e.clientY, Math.max(12, window.innerHeight - 170));
    setSceneMenu({ scene, x, y });
  };

  const fullScenes = show.scenes.filter((s) => s.kind !== 'overlay');
  const overlayScenes = show.scenes.filter((s) => s.kind === 'overlay');
  const activeOverlayIds = engine.activeOverlaySceneIds ?? [];

  const handleSaveChase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chaseName.trim() || chaseSteps.length < 2) return;
    const chase: Chase = {
      id: `chase-${Date.now()}`,
      name: chaseName.trim(),
      stepSceneIds: chaseSteps,
      intervalMs: chaseInterval,
      bpm: chaseBpm,
      fadeMs: chaseTransition === 'fade' ? Math.max(80, Number(chaseFadeMs)) : 0,
    };
    onCommand({ type: 'upsertChase', chase });
    setChaseName(`自訂輪替 ${show.chases.length + 2}`);
    setChaseSteps([]);
    setShowChaseEditor(false);
  };

  const redCh = primaryMode?.channels.find((c) => c.role === 'red');
  const greenCh = primaryMode?.channels.find((c) => c.role === 'green');
  const blueCh = primaryMode?.channels.find((c) => c.role === 'blue');
  const whiteCh = primaryMode?.channels.find((c) => c.role === 'white');
  const dimmerCh = primaryMode?.channels.find((c) => c.role === 'dimmer');
  const supportsRgbPicker = Boolean(redCh && greenCh && blueCh);

  const convertHexToRgbw = (hex: string, autoW: boolean) => {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) || 0;
    const g = parseInt(clean.slice(2, 4), 16) || 0;
    const b = parseInt(clean.slice(4, 6), 16) || 0;
    if (!autoW || !whiteCh) return { r, g, b, w: 0 };
    const w = Math.min(r, g, b);
    return { r: r - w, g: g - w, b: b - w, w };
  };

  const previewRgbw = convertHexToRgbw(pickedHex, extractWhite);

  const applyPickedColor = (hex = pickedHex, autoW = extractWhite) => {
    if (!supportsRgbPicker || compatibleIds.length === 0) return;
    const { r, g, b, w } = convertHexToRgbw(hex, autoW);
    if (dimmerCh) {
      const firstDim = primaryFixture
        ? (outputChannels[primaryFixture.address - 1 + dimmerCh.index - 1] ?? 0)
        : 0;
      if (firstDim < 10) {
        onCommand({
          type: 'setFixturesChannel',
          fixture_ids: compatibleIds,
          channel_offset: dimmerCh.index,
          value: 255,
        });
      }
    }
    if (redCh) {
      onCommand({ type: 'setFixturesChannel', fixture_ids: compatibleIds, channel_offset: redCh.index, value: r });
    }
    if (greenCh) {
      onCommand({ type: 'setFixturesChannel', fixture_ids: compatibleIds, channel_offset: greenCh.index, value: g });
    }
    if (blueCh) {
      onCommand({ type: 'setFixturesChannel', fixture_ids: compatibleIds, channel_offset: blueCh.index, value: b });
    }
    if (whiteCh) {
      onCommand({ type: 'setFixturesChannel', fixture_ids: compatibleIds, channel_offset: whiteCh.index, value: w });
    }
  };

  if (show.patch.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 p-8 h-[60vh] text-center">
        <h2 className="text-base font-semibold text-[#ededed]">目前是空白場次</h2>
        <p className="text-sm text-[#85858b] max-w-md">
          請到上方「燈庫與 Patch」加入燈具與起始位址，或到「場次與連線」載入現有檔案。
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4 max-w-[1600px] mx-auto w-full">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#a1a1a6]">
          {manualEntryCount > 0 ? (
            <HoldButton
              size="sm"
              holdMs={450}
              label={`按住清空手動記憶（${manualEntryCount} 軌）`}
              holdingLabel="放開取消…"
              icon={<Eraser size={13} strokeWidth={1.5} className="text-[#e5484d]" />}
              onConfirm={() => onCommand({ type: 'clearProgrammer' })}
              className="border-[rgba(229,72,77,0.4)]"
            />
          ) : null}
          {engine.activeCueId || engine.activeFx || engine.activeChaseId || engine.activeSceneId ? (
            <button
              type="button"
              onClick={() => onCommand({ type: 'releasePlayback' })}
              className="h-8 px-3 rounded-lg bg-[#232325] border border-[rgba(217,146,46,0.45)] text-xs text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2d2d30] cursor-pointer"
            >
              <Unlink size={14} strokeWidth={1.5} className="text-[#d9922e]" />
              釋放燈表 / 場景輸出
            </button>
          ) : null}
        </div>

        <div className="inline-flex items-center rounded-lg bg-[#19191b] border border-[rgba(237,237,237,0.1)] p-0.5 gap-0.5 text-xs">
          <button
            type="button"
            onClick={() => setStage3DModePersist('hidden')}
            className={`h-7 px-2.5 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors ${
              stage3DMode === 'hidden'
                ? 'bg-[#232325] text-[#ededed] border border-[rgba(237,237,237,0.14)]'
                : 'text-[#85858b] hover:text-[#ededed] border border-transparent'
            }`}
          >
            <Box size={13} strokeWidth={1.5} />
            隱藏 3D
          </button>
          <button
            type="button"
            onClick={() => setStage3DModePersist('top')}
            className={`h-7 px-2.5 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors ${
              stage3DMode === 'top'
                ? 'bg-[#232325] text-[#ededed] border border-[#d9922e]'
                : 'text-[#85858b] hover:text-[#ededed] border border-transparent'
            }`}
            title="在上方橫幅展開 3D 舞台"
          >
            <PanelTop size={13} strokeWidth={1.5} />
            上方橫幅
          </button>
          <button
            type="button"
            onClick={() => setStage3DModePersist('side')}
            className={`h-7 px-2.5 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors ${
              stage3DMode === 'side'
                ? 'bg-[#232325] text-[#ededed] border-[#d9922e] border'
                : 'text-[#85858b] hover:text-[#ededed] border border-transparent'
            }`}
            title="固定在右側邊欄，方便一邊拉滑桿一邊對位 3D 燈光"
          >
            <PanelRight size={13} strokeWidth={1.5} />
            側邊欄對位
          </button>
        </div>
      </div>

      {stage3DMode === 'top' ? (
        <Stage3DPreview
          stage={stage}
          patch={show.patch}
          library={show.fixtureLibrary}
          channels={outputChannels}
          heightClass="h-[300px]"
        />
      ) : null}

      <div
        className={
          stage3DMode === 'side'
            ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_440px] gap-4 items-start'
            : 'flex flex-col gap-4'
        }
      >
        <div className="flex flex-col gap-4 min-w-0">
          <FixturePreviewStrip
            patch={show.patch}
            library={show.fixtureLibrary}
            channels={outputChannels}
            selectedFixtureIds={activeSelected}
            multiSelectMode={multiSelectMode}
            onToggleMultiMode={() => setMultiSelectMode((v) => !v)}
            onSelectFixture={handleSelectFixture}
            onSetSelection={setSelectedFixtureIds}
          />

          <div
            className={
              stage3DMode === 'side'
                ? 'flex flex-col gap-4 min-w-0'
                : 'grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(360px,1fr)] gap-4'
            }
          >
        {/* Left: Custom Group faders & Multi-fixture detail faders */}
        <div className="flex flex-col gap-4 min-w-0">
          <section className="surface-card p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#ededed]">群組推桿（同步平板）</h2>
              <button
                type="button"
                onClick={() => {
                  setGrpFixtureIds(activeSelected.length > 0 ? activeSelected : []);
                  setShowGroupEditor((v) => !v);
                }}
                className="h-7 px-2.5 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] text-xs text-[#ededed] inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={13} strokeWidth={1.5} />
                {showGroupEditor ? '收合編輯' : '自訂群組'}
              </button>
            </div>

            {showGroupEditor ? (
              <form
                onSubmit={handleSaveGroup}
                className="rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] p-3 flex flex-col gap-2.5 text-xs"
              >
                <div className="grid grid-cols-[1fr_130px_52px] gap-2">
                  <input
                    placeholder="群組名稱（如：前排紅光）"
                    value={grpName}
                    onChange={(e) => setGrpName(e.target.value)}
                    className="h-8 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-[#ededed]"
                    required
                  />
                  <select
                    value={grpRole}
                    onChange={(e) => setGrpRole(e.target.value as ChannelRole)}
                    className="h-8 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-1.5 text-[#ededed]"
                  >
                    {GROUP_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {CHANNEL_ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="color"
                    value={grpColor}
                    onChange={(e) => setGrpColor(e.target.value)}
                    className="h-8 w-full rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] cursor-pointer"
                    title="軌道顏色標籤"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {show.patch.map((p) => {
                    const checked = grpFixtureIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setGrpFixtureIds((prev) =>
                            checked ? prev.filter((x) => x !== p.id) : [...prev, p.id],
                          )
                        }
                        className={`h-7 px-2 rounded border cursor-pointer ${
                          checked
                            ? 'bg-[rgba(217,146,46,0.18)] border-[#d9922e] text-[#ededed]'
                            : 'bg-[#232325] border-[rgba(237,237,237,0.08)] text-[#85858b]'
                        }`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="submit"
                  disabled={grpFixtureIds.length === 0}
                  className="h-8 px-3 rounded bg-[#ededed] text-[#141415] font-medium self-end disabled:opacity-40 cursor-pointer"
                >
                  建立群組（{grpFixtureIds.length} 顆）
                </button>
              </form>
            ) : null}

            <div className="flex flex-wrap gap-3 overflow-x-auto pb-1">
              {show.groups.map((group) => {
                const firstPatch = show.patch.find((p) => group.fixtureIds.includes(p.id));
                const actualVal = firstPatch ? (outputChannels[firstPatch.address - 1] ?? 0) : 0;
                const groupLocked =
                  timelineLocked &&
                  group.fixtureIds.length > 0 &&
                  group.fixtureIds.every((id) => isFixtureLocked(id));
                return (
                  <div
                    key={group.id}
                    className={`relative group/fader ${
                      groupLocked ? 'opacity-50 pointer-events-none' : ''
                    }`}
                  >
                    <Fader
                      label={group.name}
                      sublabel={
                        groupLocked
                          ? '控管中'
                          : `${group.fixtureIds.length}顆 · ${group.targetRole}`
                      }
                      value={engine.groupLevels[group.id] ?? 0}
                      actualValue={engine.autoFadeEnabled ? actualVal : undefined}
                      fillColor={group.colorHex ?? '#d9922e'}
                      unit={unit}
                      heightClass="h-48"
                      widthClass="w-20"
                      onChange={(value) =>
                        onCommand({ type: 'setGroupLevel', group_id: group.id, value })
                      }
                    />
                    <button
                      type="button"
                      onClick={() => onCommand({ type: 'deleteGroup', group_id: group.id })}
                      className="absolute -top-1 -right-1 h-5 w-5 rounded bg-[#232325] border border-[rgba(237,237,237,0.12)] text-[#85858b] hover:text-[#e5484d] hidden group-hover/fader:inline-flex items-center justify-center cursor-pointer"
                      title="刪除群組"
                    >
                      <Trash2 size={11} strokeWidth={1.5} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {primaryFixture && primaryMode ? (
            <section
              className={`surface-card p-4 ${
                isFixtureLocked(primaryFixture.id) ? 'opacity-60 pointer-events-none' : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h2 className="text-sm font-semibold text-[#ededed] truncate">
                    {compatibleIds.length > 1
                      ? `已選 ${compatibleIds.length} 顆 ${primaryDef?.model}（同步控制）`
                      : `${primaryFixture.name} 細部軌道`}
                  </h2>
                  <span className="font-mono-num text-xs text-[#85858b]">
                    {compatibleIds.length > 1
                      ? compatibleIds
                          .map((id) => show.patch.find((p) => p.id === id)?.name)
                          .filter(Boolean)
                          .join('、')
                      : `U${primaryFixture.universe} · ${primaryFixture.address}–${
                          primaryFixture.address + primaryFixture.channelCount - 1
                        }`}
                  </span>
                  {isFixtureLocked(primaryFixture.id) ? (
                    <span className="text-[11px] rounded bg-[rgba(217,146,46,0.2)] text-[#d9922e] px-2 py-0.5">
                      燈表播放控管中
                    </span>
                  ) : null}
                </div>

                {isPrimaryBeam ? (
                  <button
                    type="button"
                    onClick={openBeamHome}
                    className="h-8 px-3 rounded-md bg-[#232325] border border-[rgba(217,146,46,0.45)] text-xs text-[#ededed] hover:bg-[#2d2d30] cursor-pointer"
                  >
                    定位開光（開啟快門）
                  </button>
                ) : null}
              </div>

              {beamShutterClosed ? (
                <div className="mb-3 rounded-lg bg-[rgba(217,146,46,0.14)] border border-[rgba(217,146,46,0.35)] px-3 py-2 text-xs text-[#ededed] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Beam 快門（軌道 7 閃爍）目前為 {beamShutter}，屬於關閉狀態，請設為 104–107 或 251–255 才會透光。
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onCommand({
                        type: 'setFixturesChannel',
                        fixture_ids: compatibleIds,
                        channel_offset: 7,
                        value: 105,
                      })
                    }
                    className="h-7 px-2.5 rounded bg-[#d9922e] text-[#141415] font-medium cursor-pointer"
                  >
                    一鍵開啟快門
                  </button>
                </div>
              ) : null}

              {supportsRgbPicker ? (
                <div className="mb-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Palette size={14} strokeWidth={1.5} className="text-[#a1a1a6]" />
                    <span className="text-[#a1a1a6]">顏色選取器</span>
                    <input
                      type="color"
                      value={pickedHex}
                      onChange={(e) => setPickedHex(e.target.value)}
                      className="h-7 w-9 rounded bg-[#232325] border border-[rgba(237,237,237,0.12)] cursor-pointer"
                      aria-label="選擇 RGBW 目標顏色"
                    />
                    {['#ff4444', '#ff9922', '#ffdd55', '#38d878', '#22ccff', '#3b7ddd', '#cc44ff', '#ffffff'].map((sw) => (
                      <button
                        key={sw}
                        type="button"
                        onClick={() => {
                          setPickedHex(sw);
                          applyPickedColor(sw, extractWhite);
                        }}
                        className="h-5 w-5 rounded-sm border border-[rgba(255,255,255,0.2)] cursor-pointer"
                        style={{ backgroundColor: sw }}
                        title={`直接套用 ${sw}`}
                      />
                    ))}
                    {whiteCh ? (
                      <label className="inline-flex items-center gap-1 text-[11px] text-[#a1a1a6] cursor-pointer ml-1">
                        <input
                          type="checkbox"
                          checked={extractWhite}
                          onChange={(e) => setExtractWhite(e.target.checked)}
                          className="accent-[#d9922e]"
                        />
                        自動換算 W 白光
                      </label>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-[11px] text-[#85858b]">
                      R{previewRgbw.r} G{previewRgbw.g} B{previewRgbw.b}{whiteCh ? ` W${previewRgbw.w}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => applyPickedColor()}
                      className="h-7 px-2.5 rounded bg-[#ededed] text-[#141415] font-medium cursor-pointer"
                    >
                      套用顏色
                    </button>
                  </div>
                </div>
              ) : null}

              <div className="flex gap-3 overflow-x-auto pb-2">
                {primaryMode.channels.map((ch) => {
                  const address = primaryFixture.address + ch.index - 1;
                  const actualVal = outputChannels[address - 1] ?? 0;
                  const targetVal = engine.manualTargets[String(address)] ?? actualVal;
                  return (
                    <Fader
                      key={ch.index}
                      label={ch.name}
                      sublabel={compatibleIds.length > 1 ? `×${compatibleIds.length}` : `${address}`}
                      value={engine.autoFadeEnabled ? targetVal : actualVal}
                      actualValue={engine.autoFadeEnabled ? actualVal : undefined}
                      unit={unit}
                      fillColor={roleColor(ch.role)}
                      heightClass="h-44"
                      widthClass="w-16"
                      onChange={(value) =>
                        onCommand({
                          type: 'setFixturesChannel',
                          fixture_ids: compatibleIds,
                          channel_offset: ch.index,
                          value,
                        })
                      }
                    />
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>

        {/* Right: Custom Scenes, Chases, Safety Clear */}
        <div className="flex flex-col gap-4 min-w-0">
          <section
            className={`surface-card p-4 flex flex-col gap-3 ${
              timelineLocked ? 'opacity-60 pointer-events-none' : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#ededed]">場景</h2>
                {timelineLocked ? (
                  <span className="text-[11px] rounded bg-[rgba(217,146,46,0.2)] text-[#d9922e] px-2 py-0.5">
                    燈表播放控管中
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openSceneEditor('full')}
                  className={`h-8 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1 cursor-pointer ${
                    showSceneEditor && sceneEditorKind === 'full'
                      ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
                      : 'bg-[#232325] border-[rgba(237,237,237,0.12)] text-[#ededed]'
                  }`}
                >
                  <Camera size={13} strokeWidth={1.5} />
                  擷取場景
                </button>
                <button
                  type="button"
                  onClick={() => openSceneEditor('overlay')}
                  className={`h-8 px-2.5 rounded-full border border-dashed text-xs inline-flex items-center gap-1 cursor-pointer ${
                    showSceneEditor && sceneEditorKind === 'overlay'
                      ? 'bg-[rgba(56,189,248,0.16)] border-[#38bdf8] text-[#ededed]'
                      : 'bg-[#141415] border-[rgba(56,189,248,0.45)] text-[#38bdf8] hover:text-[#ededed]'
                  }`}
                  title="建立只覆蓋指定軌道（如閃爍或特定通道）的疊加按鈕，不會改變目前顏色"
                >
                  <Zap size={13} strokeWidth={1.5} />
                  局部覆蓋
                </button>
              </div>
            </div>

            {showSceneEditor ? (
              <form
                onSubmit={handleCaptureScene}
                className={`rounded-lg bg-[#141415] border p-3 flex flex-col gap-2.5 text-xs ${
                  sceneEditorKind === 'overlay'
                    ? 'border-dashed border-[rgba(56,189,248,0.5)]'
                    : 'border-[rgba(237,237,237,0.08)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={sceneEditorKind === 'overlay' ? 'text-[#38bdf8] font-medium' : 'text-[#a1a1a6] font-medium'}>
                    {sceneEditorKind === 'overlay'
                      ? editingSceneId
                        ? '編輯局部覆蓋按鈕（每顆燈具保留獨立數值）'
                        : '差異擷取局部覆蓋（只記錄剛動過的軌道，通用所有燈具）'
                      : editingSceneId
                        ? '編輯場景名稱／標籤顏色／淡入（保留原燈光數值）'
                        : '擷取目前全場狀態為一般場景'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSceneId(null);
                      setShowSceneEditor(false);
                    }}
                    className="text-[11px] text-[#85858b] hover:text-[#ededed] cursor-pointer"
                  >
                    收合
                  </button>
                </div>

                <div className="grid grid-cols-[1fr_76px_auto] gap-2 items-center">
                  <input
                    placeholder={sceneEditorKind === 'overlay' ? '如：雙光束交錯／全場爆閃' : '場景名稱'}
                    value={sceneName}
                    onChange={(e) => setSceneName(e.target.value)}
                    className="h-8 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-[#ededed]"
                    required
                  />
                  {sceneEditorKind === 'full' ? (
                    <NumericInput
                      value={sceneFadeMs}
                      min={0}
                      step={100}
                      decimals={0}
                      title="預設淡入 ms"
                      onCommit={setSceneFadeMs}
                    />
                  ) : (
                    <span className="text-[11px] text-[#85858b] text-center">即時疊加</span>
                  )}
                  <button
                    type="submit"
                    disabled={sceneEditorKind === 'overlay' && overlayTotalCount === 0}
                    className="h-8 px-3 rounded bg-[#ededed] text-[#141415] font-medium cursor-pointer disabled:opacity-40 whitespace-nowrap"
                  >
                    {sceneEditorKind === 'overlay'
                      ? editingSceneId
                        ? '更新覆蓋鈕'
                        : '建立覆蓋鈕'
                      : editingSceneId
                        ? '更新場景'
                        : '存成場景'}
                  </button>
                </div>

                {sceneEditorKind === 'overlay' ? (
                  <div className="flex flex-col gap-2 pt-2 border-t border-[rgba(237,237,237,0.06)]">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={manualEntryCount === 0}
                          onClick={importManualIntoOverlay}
                          className="h-7 px-2.5 rounded bg-[rgba(56,189,248,0.14)] border border-[rgba(56,189,248,0.45)] text-[11px] text-[#ededed] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          title="把目前現場手動調整過的滑桿數值（含不同顆 Beam 各自的 Pan/Tilt）直接匯入"
                        >
                          <RefreshCw size={12} strokeWidth={1.5} className="text-[#38bdf8]" />
                          匯入目前手動調整（{manualEntryCount} 軌）
                        </button>
                        {manualEntryCount > 0 ? (
                          <HoldButton
                            size="xs"
                            holdMs={450}
                            label="清空手動記憶"
                            holdingLabel="按住清空…"
                            icon={<Eraser size={11} strokeWidth={1.5} className="text-[#e5484d]" />}
                            onConfirm={() => onCommand({ type: 'clearProgrammer' })}
                            className="border-[rgba(229,72,77,0.38)]"
                          />
                        ) : null}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {overlayTotalCount > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setOverlayValues([]);
                              setOverlayRawSpec('');
                            }}
                            className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[11px] text-[#a1a1a6] hover:text-[#e5484d] inline-flex items-center gap-1 cursor-pointer"
                            title="只清空目前正在編輯的覆蓋清單，不影響現場輸出"
                          >
                            <Trash2 size={11} strokeWidth={1.5} />
                            清空清單
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setShowManualAdder((v) => !v)}
                          className="h-7 px-2.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-[11px] text-[#a1a1a6] hover:text-[#ededed] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus size={12} strokeWidth={1.5} />
                          {showManualAdder ? '收合手動加入' : '手動加入軌道'}
                        </button>
                      </div>
                    </div>

                    {groupedOverlayRows.length > 0 ? (
                      <div className="flex flex-col gap-1.5 max-h-[240px] overflow-y-auto pr-1">
                        {groupedOverlayRows.map((row) => (
                          <div
                            key={row.fixtureId}
                            className="rounded-md bg-[#19191b] border border-[rgba(237,237,237,0.08)] px-2 py-1.5 flex flex-col gap-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-medium text-[#ededed]">
                                {row.name}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setOverlayValues((prev) =>
                                    prev.filter((sv) => sv.fixtureId !== row.fixtureId),
                                  )
                                }
                                className="text-[10px] text-[#85858b] hover:text-[#e5484d] cursor-pointer"
                              >
                                移除此燈
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {row.entries.map((sv) => {
                                const ch = row.channels.find((c) => c.index === sv.channelOffset);
                                return (
                                  <div
                                    key={sv.channelOffset}
                                    className="inline-flex items-center gap-1 rounded bg-[#141415] border border-[rgba(56,189,248,0.35)] px-1.5 py-0.5"
                                  >
                                    <span className="font-mono-num text-[10px] text-[#85858b]">
                                      {sv.channelOffset}
                                    </span>
                                    <span className="text-[11px] text-[#ededed]">
                                      {ch?.name ?? 'CH'}
                                    </span>
                                    <NumericInput
                                      value={sv.value}
                                      min={0}
                                      max={255}
                                      step={5}
                                      decimals={0}
                                      className="w-12"
                                      onCommit={(v) =>
                                        setOverlayValues((prev) =>
                                          prev.map((item) =>
                                            item.fixtureId === sv.fixtureId &&
                                            item.channelOffset === sv.channelOffset
                                              ? { ...item, value: v }
                                              : item,
                                          ),
                                        )
                                      }
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOverlayValues((prev) =>
                                          prev.filter(
                                            (item) =>
                                              !(
                                                item.fixtureId === sv.fixtureId &&
                                                item.channelOffset === sv.channelOffset
                                              ),
                                          ),
                                        )
                                      }
                                      className="text-[#85858b] hover:text-[#e5484d] cursor-pointer"
                                      title="移除此軌道"
                                    >
                                      <X size={11} strokeWidth={1.75} />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-md bg-[#19191b] border border-[rgba(237,237,237,0.06)] px-2.5 py-2 text-[11px] text-[#85858b]">
                        先在左側調整要鎖定的軌道（例：把 Beam 1 / Beam 2 各自調到目標 Pan/Tilt，或拉起面光與彩燈的閃爍），再點「匯入目前手動調整」即可直接存成一顆按鈕，不必手動翻選單。
                      </div>
                    )}

                    {showManualAdder ? (
                      <div className="rounded-md bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-2 flex flex-col gap-2">
                        <div className="grid grid-cols-[1fr_1fr_56px_auto] gap-1.5 items-center">
                          <select
                            value={quickTargetValue}
                            onChange={(e) => setQuickTarget(e.target.value)}
                            className="h-7 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 text-[11px] text-[#ededed]"
                          >
                            {patchGroups.map((grp) => (
                              <option key={grp.key} value={`group::${grp.key}`}>
                                全選：{grp.label}（{grp.fixtures.length} 顆）
                              </option>
                            ))}
                            {show.patch.map((p) => (
                              <option key={p.id} value={`fix::${p.id}`}>
                                單顆：{p.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={activeQuickOffset}
                            onChange={(e) => {
                              const nextOff = Number(e.target.value);
                              setQuickOffset(nextOff);
                              const ch = quickChannels.find((c) => c.index === nextOff);
                              if (ch?.role === 'strobe') setQuickValue(220);
                            }}
                            className="h-7 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 text-[11px] text-[#ededed]"
                          >
                            {quickChannels.map((ch) => (
                              <option key={ch.index} value={ch.index}>
                                {ch.index} {ch.name}
                              </option>
                            ))}
                          </select>
                          <NumericInput
                            value={quickValue}
                            min={0}
                            max={255}
                            step={5}
                            decimals={0}
                            className="w-full"
                            onCommit={setQuickValue}
                          />
                          <button
                            type="button"
                            onClick={addQuickOverlayEntry}
                            className="h-7 px-2.5 rounded bg-[#232325] border border-[rgba(56,189,248,0.45)] text-[11px] text-[#ededed] hover:bg-[#2d2d30] cursor-pointer whitespace-nowrap"
                          >
                            ＋ 加入
                          </button>
                        </div>
                        <input
                          value={overlayRawSpec}
                          onChange={(e) => setOverlayRawSpec(e.target.value)}
                          placeholder="選填：直接指定 DMX 位址（例：2=255, 4=255, 6=255, 8=255）"
                          className="h-7 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-2 font-mono-num text-[11px] text-[#ededed]"
                        />
                      </div>
                    ) : null}

                    {!editingSceneId ? (
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#a1a1a6] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={overlayActivateOnSave}
                          onChange={(e) => setOverlayActivateOnSave(e.target.checked)}
                          className="accent-[#38bdf8]"
                        />
                        <span>建立後立即啟用（並清除這些已擷取的手動調整，方便直接開關）</span>
                      </label>
                    ) : null}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex items-center gap-1.5 text-[#a1a1a6]">
                    <span>色標 1</span>
                    <input
                      type="color"
                      value={sceneColor}
                      onChange={(e) => setSceneColor(e.target.value)}
                      className="h-7 w-9 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] cursor-pointer"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[#a1a1a6] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sceneDualColor}
                      onChange={(e) => setSceneDualColor(e.target.checked)}
                      className="accent-[#d9922e]"
                    />
                    <span>雙色標籤</span>
                  </label>
                  {sceneDualColor ? (
                    <label className="inline-flex items-center gap-1.5 text-[#a1a1a6]">
                      <span>色標 2</span>
                      <input
                        type="color"
                        value={sceneColor2}
                        onChange={(e) => setSceneColor2(e.target.value)}
                        className="h-7 w-9 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] cursor-pointer"
                      />
                    </label>
                  ) : null}
                  <SceneSwatch
                    color1={sceneColor}
                    color2={sceneDualColor ? sceneColor2 : undefined}
                    sizeClass="h-5 w-5"
                  />
                </div>
              </form>
            ) : null}

            <div className="text-[11px] text-[#85858b]">
              右鍵任一場景按鈕可編輯名稱、標籤顏色與內容
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {fullScenes.map((scene) => {
                const active = engine.activeSceneId === scene.id;
                return (
                  <div key={scene.id} className="relative group/scene">
                    <button
                      type="button"
                      onContextMenu={(e) => handleOpenSceneMenu(e, scene)}
                      onClick={() =>
                        onCommand({
                          type: 'recallScene',
                          scene_id: scene.id,
                          fade_ms: engine.autoFadeEnabled ? engine.autoFadeMs : scene.fadeMs,
                        })
                      }
                      className={`w-full flex items-center gap-2.5 rounded-lg px-3 min-h-[44px] border text-left cursor-pointer ${
                        active
                          ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
                          : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6] hover:text-[#ededed] hover:bg-[#1e1e20]'
                      }`}
                    >
                      <SceneSwatch
                        color1={scene.colorHint}
                        color2={scene.colorHint2}
                        sizeClass="h-4 w-4"
                      />
                      <span className="text-[13px] font-medium truncate">{scene.name}</span>
                    </button>
                    <div className="absolute -top-2 -right-1 hidden group-hover/scene:inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openSceneForEdit(scene)}
                        className="h-5 w-5 rounded bg-[#232325] border border-[rgba(237,237,237,0.14)] text-[#a1a1a6] hover:text-[#d9922e] inline-flex items-center justify-center cursor-pointer"
                        title="編輯場景名稱與標籤顏色"
                      >
                        <Pencil size={10} strokeWidth={1.5} />
                      </button>
                      {scene.id !== 'all-off' ? (
                        <button
                          type="button"
                          onClick={() => onCommand({ type: 'deleteScene', scene_id: scene.id })}
                          className="h-5 w-5 rounded bg-[#232325] border border-[rgba(237,237,237,0.14)] text-[#85858b] hover:text-[#e5484d] inline-flex items-center justify-center cursor-pointer"
                          title="刪除場景"
                        >
                          <Trash2 size={11} strokeWidth={1.5} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {overlayScenes.length > 0 ? (
              <div className="flex flex-col gap-2 pt-2 border-t border-[rgba(237,237,237,0.08)]">
                <div className="text-[11px] text-[#85858b]">
                  局部覆蓋軌道按鈕（不影響其他軌道，可同時疊加／右鍵編輯／再點關閉）
                </div>
                <div className="flex flex-wrap gap-2">
                  {overlayScenes.map((scene) => {
                    const active = activeOverlayIds.includes(scene.id);
                    const count = scene.values.length + (scene.rawValues?.length ?? 0);
                    return (
                      <div key={scene.id} className="relative group/scene">
                        <button
                          type="button"
                          aria-pressed={active}
                          onContextMenu={(e) => handleOpenSceneMenu(e, scene)}
                          onClick={() =>
                            onCommand({ type: 'recallScene', scene_id: scene.id, fade_ms: 0 })
                          }
                          className={`rounded-full px-3.5 min-h-[38px] border border-dashed inline-flex items-center gap-2 text-xs font-medium cursor-pointer ${
                            active
                              ? 'bg-[rgba(217,146,46,0.2)] border-solid border-[#d9922e] text-[#ededed]'
                              : 'bg-[#141415] border-[rgba(56,189,248,0.5)] text-[#ededed] hover:bg-[#1e1e20]'
                          }`}
                        >
                          <Zap
                            size={13}
                            strokeWidth={1.75}
                            className={active ? 'text-[#d9922e]' : 'text-[#38bdf8]'}
                          />
                          <SceneSwatch
                            color1={scene.colorHint}
                            color2={scene.colorHint2}
                            sizeClass="h-3 w-3"
                          />
                          <span>{scene.name}</span>
                          <span className="font-mono-num text-[10px] text-[#85858b]">{count}ch</span>
                        </button>
                        <div className="absolute -top-2 -right-1 hidden group-hover/scene:inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openSceneForEdit(scene)}
                            className="h-5 w-5 rounded-full bg-[#232325] border border-[rgba(237,237,237,0.14)] text-[#a1a1a6] hover:text-[#38bdf8] inline-flex items-center justify-center cursor-pointer"
                            title="編輯局部覆蓋按鈕"
                          >
                            <Pencil size={10} strokeWidth={1.5} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onCommand({ type: 'deleteScene', scene_id: scene.id })}
                            className="h-5 w-5 rounded-full bg-[#232325] border border-[rgba(237,237,237,0.14)] text-[#85858b] hover:text-[#e5484d] inline-flex items-center justify-center cursor-pointer"
                            title="刪除局部覆蓋按鈕"
                          >
                            <Trash2 size={11} strokeWidth={1.5} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>

          <section
            className={`surface-card p-4 ${
              timelineLocked ? 'opacity-60 pointer-events-none' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#ededed]">場景輪替（Chase）</h2>
                {timelineLocked ? (
                  <span className="text-[11px] rounded bg-[rgba(217,146,46,0.2)] text-[#d9922e] px-2 py-0.5">
                    燈表播放控管中
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowChaseEditor((v) => !v)}
                  className="h-8 px-2.5 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} strokeWidth={1.5} />
                  {showChaseEditor ? '收合' : '自訂輪替'}
                </button>
                {engine.activeChaseId ? (
                  <button
                    type="button"
                    onClick={() => onCommand({ type: 'stopChase' })}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] px-3 h-8 text-xs text-[#ededed] hover:bg-[#2c2c2f] transition-colors cursor-pointer"
                  >
                    <Square size={14} strokeWidth={1.5} />
                    <span>停止</span>
                  </button>
                ) : null}
              </div>
            </div>

            {showChaseEditor ? (
              <form
                onSubmit={handleSaveChase}
                className="mb-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] p-3 flex flex-col gap-2 text-xs"
              >
                <div className="grid grid-cols-[1fr_112px_72px] gap-2 items-center">
                  <input
                    placeholder="輪替名稱（如：紅藍漸變）"
                    value={chaseName}
                    onChange={(e) => setChaseName(e.target.value)}
                    className="h-8 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-[#ededed]"
                    required
                  />
                  <select
                    value={chaseTransition}
                    onChange={(e) => setChaseTransition(e.target.value as 'cut' | 'fade')}
                    className="h-8 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-1.5 text-[#ededed]"
                  >
                    <option value="fade">漸變輪替</option>
                    <option value="cut">切換輪替（硬切）</option>
                  </select>
                  <NumericInput
                    value={chaseTransition === 'fade' ? chaseFadeMs : 0}
                    min={0}
                    step={100}
                    decimals={0}
                    title="漸變過渡 ms（硬切時忽略）"
                    onCommit={setChaseFadeMs}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {show.scenes
                    .filter((s) => s.id !== 'all-off')
                    .map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setChaseSteps((prev) => [...prev, s.id])}
                        className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <SceneSwatch color1={s.colorHint} color2={s.colorHint2} sizeClass="h-3 w-3" />
                        <span>{s.name}</span>
                      </button>
                    ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#a1a1a6]">
                  <span className="truncate">
                    步驟順序（{chaseSteps.length}）：
                    {chaseSteps.length === 0
                      ? ' 請點擊上方場景加入（至少 2 步）'
                      : chaseSteps.map((id) => show.scenes.find((s) => s.id === id)?.name ?? id).join(' → ')}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {chaseSteps.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setChaseSteps([])}
                        className="h-7 px-2 rounded bg-[#232325] text-[#85858b] cursor-pointer"
                      >
                        清空
                      </button>
                    ) : null}
                    <button
                      type="submit"
                      disabled={chaseSteps.length < 2}
                      className="h-7 px-3 rounded bg-[#ededed] text-[#141415] font-medium disabled:opacity-40 cursor-pointer"
                    >
                      儲存輪替
                    </button>
                  </div>
                </div>
              </form>
            ) : null}

            <div className="flex flex-col gap-2 mb-4">
              {show.chases.map((chase) => {
                const running = engine.activeChaseId === chase.id;
                return (
                  <div key={chase.id} className="relative group/chase">
                    <button
                      type="button"
                      onClick={() =>
                        running
                          ? onCommand({ type: 'stopChase' })
                          : onCommand({ type: 'startChase', chase_id: chase.id })
                      }
                      className={`w-full flex items-center justify-between gap-3 rounded-lg px-3 min-h-[44px] border transition-colors cursor-pointer ${
                        running
                          ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
                          : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6] hover:text-[#ededed] hover:bg-[#1e1e20]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        {running ? (
                          <Square size={14} strokeWidth={1.5} className="text-[#d9922e] shrink-0" />
                        ) : (
                          <Play size={14} strokeWidth={1.5} className="shrink-0" />
                        )}
                        <span className="text-[13px] font-medium truncate">{chase.name}</span>
                      </span>
                      <span className="font-mono-num text-xs text-[#85858b] shrink-0">
                        {running
                          ? `步驟 ${engine.chaseStepIndex + 1}/${chase.stepSceneIds.length} · ${chaseBpm} BPM`
                          : `${chase.stepSceneIds.length} 步 · ${chase.fadeMs > 0 ? `漸變 ${chase.fadeMs}ms` : '硬切'}`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onCommand({ type: 'deleteChase', chase_id: chase.id })}
                      className="absolute -top-1 -right-1 h-5 w-5 rounded bg-[#232325] border border-[rgba(237,237,237,0.12)] text-[#85858b] hover:text-[#e5484d] hidden group-hover/chase:inline-flex items-center justify-center cursor-pointer"
                      title="刪除輪替"
                    >
                      <Trash2 size={11} strokeWidth={1.5} />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col gap-2 border-t border-[rgba(237,237,237,0.08)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#a1a1a6]">統一輪替速度（開啟前也可預調）</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={liveTap.tap}
                    className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.14)] text-[11px] font-medium text-[#ededed] hover:bg-[#2d2d30] cursor-pointer"
                    title="連續點擊測速並直接套用至輪替速度"
                  >
                    TAP BPM
                  </button>
                  <NumericInput
                    value={chaseBpm}
                    min={24}
                    max={300}
                    step={1}
                    decimals={0}
                    suffix="BPM"
                    className="w-24"
                    ariaLabel="統一輪替 BPM"
                    title={`約 ${chaseInterval} ms / 步`}
                    onCommit={setChaseBpm}
                  />
                </div>
              </div>
              <input
                type="range"
                min={24}
                max={300}
                step={1}
                value={chaseBpm}
                onChange={(e) => setChaseBpm(Number(e.target.value))}
                onWheel={(e) => {
                  e.preventDefault();
                  const mult = e.shiftKey ? 5 : 1;
                  setChaseBpm(chaseBpm + (e.deltaY < 0 ? mult : -mult));
                }}
                aria-label="統一輪替 BPM 推桿"
                className="w-full accent-[#d9922e] cursor-pointer"
              />
              <span className="text-[11px] text-[#85858b] font-mono-num">
                每步間隔 {chaseInterval} ms（支援滾輪微調，Shift+滾輪 5×）
              </span>
            </div>
          </section>
        </div>
        </div>
        </div>

        {stage3DMode === 'side' ? (
          <div className="lg:sticky lg:top-4 self-start">
            <Stage3DPreview
              stage={stage}
              patch={show.patch}
              library={show.fixtureLibrary}
              channels={outputChannels}
              heightClass="h-[360px] lg:h-[calc(100dvh-160px)] min-h-[300px] max-h-[620px]"
            />
          </div>
        ) : null}
      </div>

      {/* Right-click context menu for editing or updating saved scenes & overlay buttons */}
      {sceneMenu ? (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          style={{ left: sceneMenu.x, top: sceneMenu.y }}
          className="fixed z-50 min-w-[200px] rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.16)] p-1 flex flex-col gap-0.5 text-xs text-[#ededed]"
        >
          <div className="px-2.5 py-1.5 text-[11px] text-[#85858b] border-b border-[rgba(237,237,237,0.08)] flex items-center gap-2 truncate">
            <SceneSwatch
              color1={sceneMenu.scene.colorHint}
              color2={sceneMenu.scene.colorHint2}
              sizeClass="h-3 w-3"
            />
            <span className="truncate">{sceneMenu.scene.name}</span>
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = sceneMenu.scene;
              setSceneMenu(null);
              openSceneForEdit(target);
            }}
            className="h-8 px-2.5 rounded-md hover:bg-[#2f2f32] text-left inline-flex items-center gap-2 cursor-pointer"
          >
            <Pencil size={13} strokeWidth={1.5} className="text-[#a1a1a6]" />
            <span>
              {sceneMenu.scene.kind === 'overlay'
                ? '編輯名稱、顏色與軌道'
                : '編輯名稱、顏色與淡入'}
            </span>
          </button>

          {sceneMenu.scene.kind === 'overlay' ? (
            <button
              type="button"
              role="menuitem"
              disabled={manualEntryCount === 0}
              onClick={() => {
                const target = sceneMenu.scene;
                setSceneMenu(null);
                onCommand({
                  type: 'upsertScene',
                  scene: {
                    ...target,
                    values: mergeSceneValues(target.values, manualEntries.values),
                    rawValues: (() => {
                      const merged = mergeRawValues(
                        target.rawValues ?? [],
                        manualEntries.rawValues,
                      );
                      return merged.length > 0 ? merged : undefined;
                    })(),
                  },
                });
              }}
              className="h-8 px-2.5 rounded-md hover:bg-[#2f2f32] text-left inline-flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw size={13} strokeWidth={1.5} className="text-[#38bdf8]" />
              <span>併入目前手動調整（{manualEntryCount} 軌）</span>
            </button>
          ) : sceneMenu.scene.id !== 'all-off' ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = sceneMenu.scene;
                setSceneMenu(null);
                onCommand({
                  type: 'captureScene',
                  id: target.id,
                  name: target.name,
                  color_hint: target.colorHint ?? null,
                  color_hint_2: target.colorHint2 ?? null,
                  fade_ms: target.fadeMs,
                });
              }}
              className="h-8 px-2.5 rounded-md hover:bg-[#2f2f32] text-left inline-flex items-center gap-2 cursor-pointer"
            >
              <Camera size={13} strokeWidth={1.5} className="text-[#d9922e]" />
              <span>以目前輸出覆蓋數值</span>
            </button>
          ) : null}

          {sceneMenu.scene.id !== 'all-off' ? (
            <>
              <div className="my-0.5 h-px bg-[rgba(237,237,237,0.08)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const sid = sceneMenu.scene.id;
                  setSceneMenu(null);
                  onCommand({ type: 'deleteScene', scene_id: sid });
                }}
                className="h-8 px-2.5 rounded-md hover:bg-[rgba(229,72,77,0.16)] text-[#e5484d] text-left inline-flex items-center gap-2 cursor-pointer"
              >
                <Trash2 size={13} strokeWidth={1.5} />
                <span>刪除</span>
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
