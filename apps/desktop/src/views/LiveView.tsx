import { useRef, useState } from 'react';
import { Box, Camera, Play, Plus, Square, Trash2, Unlink } from 'lucide-react';
import { Fader } from '../components/Fader';
import { FixturePreviewStrip } from '../components/FixturePreviewStrip';
import { NumericInput } from '../components/NumericInput';
import { Stage3DPreview } from '../components/Stage3DPreview';
import { useTapTempo } from '../hooks/useTapTempo';
import {
  CHANNEL_ROLE_LABELS,
  isFixtureInTimelineScope,
  type ChannelRole,
  type ConsoleSnapshot,
  type DisplayUnit,
  type EngineCommand,
  type FixtureGroup,
} from '../types';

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
  const [show3D, setShow3D] = useState(false);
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

  // Custom scene capture state
  const [showSceneEditor, setShowSceneEditor] = useState(false);
  const [sceneName, setSceneName] = useState('自訂場景 1');
  const [sceneColor, setSceneColor] = useState('#d9922e');
  const [sceneFadeMs, setSceneFadeMs] = useState(0);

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

  const handleCaptureScene = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sceneName.trim()) return;
    onCommand({
      type: 'captureScene',
      id: `scene-${Date.now()}`,
      name: sceneName.trim(),
      color_hint: sceneColor,
      fade_ms: Number(sceneFadeMs),
    });
    setSceneName(`自訂場景 ${show.scenes.length + 1}`);
    setShowSceneEditor(false);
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
        <div className="flex items-center gap-2 text-xs text-[#a1a1a6]">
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

        <button
          type="button"
          onClick={() => setShow3D((v) => !v)}
          className={`h-8 px-3 rounded-lg border text-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            show3D
              ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
              : 'bg-[#19191b] border-[rgba(237,237,237,0.1)] text-[#a1a1a6] hover:text-[#ededed]'
          }`}
        >
          <Box size={14} strokeWidth={1.5} />
          {show3D ? '隱藏 3D 舞台' : '展開 3D 舞台預覽'}
        </button>
      </div>

      {show3D ? (
        <Stage3DPreview
          stage={stage}
          patch={show.patch}
          library={show.fixtureLibrary}
          channels={outputChannels}
          heightClass="h-[300px]"
        />
      ) : null}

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

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(360px,1fr)] gap-4">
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
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSceneEditor((v) => !v)}
                  className="h-9 px-2.5 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Camera size={14} strokeWidth={1.5} />
                  {showSceneEditor ? '收合' : '擷取新場景'}
                </button>
              </div>
            </div>

            {showSceneEditor ? (
              <form
                onSubmit={handleCaptureScene}
                className="rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] p-3 grid grid-cols-[1fr_76px_48px_auto] gap-2 items-center text-xs"
              >
                <input
                  placeholder="場景名稱"
                  value={sceneName}
                  onChange={(e) => setSceneName(e.target.value)}
                  className="h-8 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-[#ededed]"
                  required
                />
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={sceneFadeMs}
                  onChange={(e) => setSceneFadeMs(Number(e.target.value))}
                  title="預設淡入 ms"
                  className="h-8 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
                />
                <input
                  type="color"
                  value={sceneColor}
                  onChange={(e) => setSceneColor(e.target.value)}
                  className="h-8 w-full rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] cursor-pointer"
                  title="場景色標"
                />
                <button
                  type="submit"
                  className="h-8 px-3 rounded bg-[#ededed] text-[#141415] font-medium cursor-pointer"
                >
                  存成場景
                </button>
              </form>
            ) : null}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {show.scenes.map((scene) => {
                const active = engine.activeSceneId === scene.id;
                return (
                  <div key={scene.id} className="relative group/scene">
                    <button
                      type="button"
                      onClick={() =>
                        onCommand({
                          type: 'recallScene',
                          scene_id: scene.id,
                          fade_ms: scene.fadeMs,
                        })
                      }
                      className={`w-full flex items-center gap-2.5 rounded-lg px-3 min-h-[44px] border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
                          : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6] hover:text-[#ededed] hover:bg-[#1e1e20]'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 rounded-sm border border-[rgba(255,255,255,0.16)] shrink-0"
                        style={{ backgroundColor: scene.colorHint ?? '#52525b' }}
                      />
                      <span className="text-[13px] font-medium truncate">{scene.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onCommand({ type: 'deleteScene', scene_id: scene.id })}
                      className="absolute -top-1 -right-1 h-5 w-5 rounded bg-[#232325] border border-[rgba(237,237,237,0.12)] text-[#85858b] hover:text-[#e5484d] hidden group-hover/scene:inline-flex items-center justify-center cursor-pointer"
                      title="刪除場景"
                    >
                      <Trash2 size={11} strokeWidth={1.5} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <section
            className={`surface-card p-4 ${
              timelineLocked ? 'opacity-60 pointer-events-none' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#ededed]">彩燈換色輪替</h2>
                {timelineLocked ? (
                  <span className="text-[11px] rounded bg-[rgba(217,146,46,0.2)] text-[#d9922e] px-2 py-0.5">
                    燈表播放控管中
                  </span>
                ) : null}
              </div>
              {engine.activeChaseId ? (
                <button
                  type="button"
                  onClick={() => onCommand({ type: 'stopChase' })}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] px-3 h-9 text-xs text-[#ededed] hover:bg-[#2c2c2f] transition-colors cursor-pointer"
                >
                  <Square size={14} strokeWidth={1.5} />
                  <span>停止</span>
                </button>
              ) : null}
            </div>

            <div className="flex flex-col gap-2 mb-4">
              {show.chases.map((chase) => {
                const running = engine.activeChaseId === chase.id;
                return (
                  <button
                    key={chase.id}
                    type="button"
                    onClick={() =>
                      running
                        ? onCommand({ type: 'stopChase' })
                        : onCommand({ type: 'startChase', chase_id: chase.id })
                    }
                    className={`flex items-center justify-between gap-3 rounded-lg px-3 min-h-[44px] border transition-colors cursor-pointer ${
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
                        : `${chase.stepSceneIds.length} 步`}
                    </span>
                  </button>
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
  );
}
