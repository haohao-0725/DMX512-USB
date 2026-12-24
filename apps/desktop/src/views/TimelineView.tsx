import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FilePlus2,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  Unlink,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { SharedAudioState } from '../App';
import { isTauriRuntime, type ConsoleConnection } from '../client';
import { FolderPanel } from '../components/FolderPanel';
import { FxLayersEditor, makeDefaultFxLayer } from '../components/FxLayersEditor';
import { NumericInput } from '../components/NumericInput';
import { Stage3DPreview } from '../components/Stage3DPreview';
import { useTapTempo } from '../hooks/useTapTempo';
import {
  FX_KIND_LABELS,
  formatTimeMs,
  resolveCueFxLayers,
  summarizeTimelineScope,
  type ConsoleSnapshot,
  type Cue,
  type EngineCommand,
  type FxConfig,
  type ProjectFileEntry,
  type ScopeMode,
  type TimecodeFps,
} from '../types';

interface TimelineViewProps {
  snapshot: ConsoleSnapshot;
  connection: ConsoleConnection;
  onCommand: (cmd: EngineCommand) => void;
  audio: SharedAudioState;
  folderPath: string | null;
  folderFiles: ProjectFileEntry[];
  onPickFolder: () => void;
  onRefreshFolder: () => void;
  onOpenFolderFile: (entry: ProjectFileEntry) => void;
}

const FPS_OPTIONS: { id: TimecodeFps; label: string }[] = [
  { id: 'fps24', label: '24 fps' },
  { id: 'fps25', label: '25 fps' },
  { id: 'fps2997Df', label: '29.97 df' },
  { id: 'fps30', label: '30 fps' },
];

type CueMode = 'scene' | 'chase' | 'fx';

const SCOPE_MODE_OPTIONS: { id: ScopeMode; label: string }[] = [
  { id: 'all', label: '全部燈具' },
  { id: 'include', label: '僅控管所選' },
  { id: 'exclude', label: '排除所選' },
];

export function TimelineView({
  snapshot,
  connection,
  onCommand,
  audio,
  folderPath,
  folderFiles,
  onPickFolder,
  onRefreshFolder,
  onOpenFolderFile,
}: TimelineViewProps) {
  const { engine } = snapshot;
  const { show, stage, timelineScope } = engine;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const waveWrapRef = useRef<HTMLDivElement>(null);
  const waveBaseCanvasRef = useRef<HTMLCanvasElement>(null);
  const waveOverlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 1200, h: 124 });
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const peaks = show.waveformPeaks ?? [];
  const displayedAudioName = audio.audioName ?? show.audioFileName ?? null;

  // Add / Edit Cue form (hidden by default so replaying never accidentally creates a duplicate cue)
  const [cueFormMode, setCueFormMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingCueId, setEditingCueId] = useState<string | null>(null);
  const [cueNumber, setCueNumber] = useState<string>('');
  const [cueName, setCueName] = useState('新 Cue');
  const [cueMode, setCueMode] = useState<CueMode>('fx');
  const [cueSceneId, setCueSceneId] = useState(show.scenes[0]?.id ?? '');
  const [cueChaseId, setCueChaseId] = useState(show.chases[0]?.id ?? '');
  const [fxLayers, setFxLayers] = useState<FxConfig[]>(() => [makeDefaultFxLayer()]);
  const [cueTimeSec, setCueTimeSec] = useState((engine.timelinePositionMs / 1000).toFixed(1));
  const [cueTimeDirty, setCueTimeDirty] = useState(false);
  const [cueFadeMs, setCueFadeMs] = useState(400);
  const [cueDelayMs, setCueDelayMs] = useState(0);
  const [showScopeFixtures, setShowScopeFixtures] = useState(false);

  // Waveform zoom & drag state
  const [waveZoom, setWaveZoom] = useState(1);
  const [dragCueState, setDragCueState] = useState<{ cueId: string; previewMs: number } | null>(null);
  const [dragPlayheadMs, setDragPlayheadMs] = useState<number | null>(null);
  const lastSeekPushRef = useRef(0);
  const dragModeRef = useRef<{ kind: 'playhead' } | { kind: 'cue'; cue: Cue } | null>(null);
  const cueHitboxesRef = useRef<{ cue: Cue; x1: number; y1: number; x2: number; y2: number }[]>([]);
  const timelineTap = useTapTempo();

  const effectivePlayheadMs = dragPlayheadMs ?? engine.timelinePositionMs;
  const displayedCueTimeSec =
    editingCueId || cueTimeDirty
      ? Number(cueTimeSec) || 0
      : Number((engine.timelinePositionMs / 1000).toFixed(1));

  // Track canvas container size once (never torn down during playback ticks).
  useEffect(() => {
    const wrap = waveWrapRef.current;
    if (!wrap) return;
    const measure = () => {
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(300, Math.round(rect.width || 1200));
      const h = Math.max(108, Math.round(rect.height || 124));
      setCanvasSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [waveZoom]);

  // Layer 1 (Static Base): grid ticks + all 1200 RMS/Peak waveform bars. Zero redraws during playback or scrubbing!
  useEffect(() => {
    const canvas = waveBaseCanvasRef.current;
    if (!canvas) return;
    const { w: cssW, h: cssH } = canvasSize;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0f0f10';
    ctx.fillRect(0, 0, cssW, cssH);

    const dur = Math.max(1, engine.timelineDurationMs);
    const tickSec = waveZoom >= 8 ? 2 : waveZoom >= 4 ? 5 : waveZoom >= 2 ? 10 : 30;
    ctx.strokeStyle = 'rgba(237,237,237,0.05)';
    ctx.fillStyle = '#6f6f76';
    ctx.font = '10px Consolas, ui-monospace, monospace';
    for (let tMs = 0; tMs <= dur; tMs += tickSec * 1000) {
      const tx = Math.round((tMs / dur) * cssW) + 0.5;
      ctx.beginPath();
      ctx.moveTo(tx, 34);
      ctx.lineTo(tx, cssH);
      ctx.stroke();
      const m = Math.floor(tMs / 60000);
      const s = Math.floor((tMs % 60000) / 1000);
      ctx.fillText(`${m}:${String(s).padStart(2, '0')}`, tx + 3, cssH - 4);
    }

    ctx.strokeStyle = 'rgba(237,237,237,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, cssH / 2 + 12);
    ctx.lineTo(cssW, cssH / 2 + 12);
    ctx.stroke();

    const waveTop = 36;
    const waveH = cssH - waveTop - 16;
    if (peaks.length > 0) {
      const barStep = cssW / peaks.length;
      const barW = Math.max(0.9, barStep > 2 ? barStep - 0.8 : barStep);
      ctx.fillStyle = 'rgba(161,161,166,0.55)';
      for (let i = 0; i < peaks.length; i++) {
        const amp = Math.max(1.5, peaks[i] * waveH);
        const x = i * barStep;
        const y = waveTop + (waveH - amp) / 2;
        ctx.fillRect(x, y, barW, amp);
      }
    }
  }, [peaks, engine.timelineDurationMs, waveZoom, canvasSize]);

  // Layer 2 (Lightweight Overlay): cue markers + amber playhead line only.
  useEffect(() => {
    const canvas = waveOverlayCanvasRef.current;
    if (!canvas) return;
    const { w: cssW, h: cssH } = canvasSize;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const dur = Math.max(1, engine.timelineDurationMs);
    const hitboxes: { cue: Cue; x1: number; y1: number; x2: number; y2: number }[] = [];
    let lastXRow0 = -999;
    let lastXRow1 = -999;
    for (const cue of show.cues) {
      if (cue.timecodeMs === undefined) continue;
      const effectiveMs =
        dragCueState && dragCueState.cueId === cue.id
          ? dragCueState.previewMs
          : cue.timecodeMs;
      const x = (effectiveMs / dur) * cssW;
      const active = engine.activeCueId === cue.id;
      const dragging = dragCueState?.cueId === cue.id;
      ctx.strokeStyle = dragging ? '#f59e0b' : active ? '#38bdf8' : 'rgba(232,230,224,0.42)';
      ctx.lineWidth = active || dragging ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, 18);
      ctx.lineTo(Math.round(x) + 0.5, cssH);
      ctx.stroke();

      const tag = String(cue.number);
      const tagW = Math.max(20, tag.length * 7 + 8);
      let rowY = 3;
      if (x - lastXRow0 >= tagW + 3) {
        rowY = 3;
        lastXRow0 = x;
      } else if (x - lastXRow1 >= tagW + 3) {
        rowY = 19;
        lastXRow1 = x;
      } else {
        rowY = 3;
        lastXRow0 = x;
      }
      const boxX = Math.min(cssW - tagW, Math.max(0, Math.round(x - tagW / 2)));
      ctx.fillStyle = dragging ? '#f59e0b' : active ? '#38bdf8' : '#2c2c30';
      ctx.beginPath();
      ctx.roundRect(boxX, rowY, tagW, 14, 3);
      ctx.fill();
      ctx.fillStyle = active || dragging ? '#0f0f10' : '#ededed';
      ctx.font = '600 10px Consolas, ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, boxX + tagW / 2, rowY + 7.5);
      hitboxes.push({ cue, x1: boxX - 3, y1: rowY - 2, x2: boxX + tagW + 3, y2: rowY + 16 });
    }
    cueHitboxesRef.current = hitboxes;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const px = Math.round((effectivePlayheadMs / dur) * cssW) + 0.5;
    ctx.strokeStyle = '#d9922e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, cssH);
    ctx.stroke();
    ctx.fillStyle = '#d9922e';
    ctx.beginPath();
    ctx.moveTo(px - 6, 0);
    ctx.lineTo(px + 6, 0);
    ctx.lineTo(px, 10);
    ctx.closePath();
    ctx.fill();
  }, [
    show.cues,
    engine.timelineDurationMs,
    effectivePlayheadMs,
    engine.activeCueId,
    dragCueState,
    canvasSize,
  ]);

  const posMsFromPointer = (e: React.PointerEvent<HTMLCanvasElement>): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    return Math.round(ratio * engine.timelineDurationMs);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    // Hit-test cue badges first so dragging a cue badge moves that cue horizontally.
    const hit = [...cueHitboxesRef.current]
      .reverse()
      .find((h) => x >= h.x1 && x <= h.x2 && y >= h.y1 && y <= h.y2);

    e.currentTarget.setPointerCapture(e.pointerId);
    if (hit) {
      dragModeRef.current = { kind: 'cue', cue: hit.cue };
      setDragCueState({ cueId: hit.cue.id, previewMs: hit.cue.timecodeMs ?? 0 });
    } else {
      dragModeRef.current = { kind: 'playhead' };
      const posMs = posMsFromPointer(e);
      setDragPlayheadMs(posMs);
      setCueTimeDirty(false);
      // Throttle DMX/engine seek during drag; commit `<audio>` seek cleanly on pointerup to avoid decoder stutter.
      audio.onSeekAudio(posMs, false);
      lastSeekPushRef.current = performance.now();
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    const posMs = posMsFromPointer(e);
    if (mode.kind === 'cue') {
      setDragCueState({ cueId: mode.cue.id, previewMs: posMs });
    } else {
      setDragPlayheadMs(posMs);
      const now = performance.now();
      if (now - lastSeekPushRef.current >= 40) {
        lastSeekPushRef.current = now;
        audio.onSeekAudio(posMs, false);
      }
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const mode = dragModeRef.current;
    dragModeRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const finalMs = posMsFromPointer(e);
    if (mode?.kind === 'cue') {
      onCommand({
        type: 'upsertCue',
        cue: { ...mode.cue, timecodeMs: finalMs },
      });
      setDragCueState(null);
    } else if (mode?.kind === 'playhead') {
      setDragPlayheadMs(null);
      setCueTimeDirty(false);
      audio.onSeekAudio(finalMs, true);
    }
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const levels = [1, 2, 4, 8];
      const idx = levels.indexOf(waveZoom);
      const nextIdx =
        e.deltaY < 0
          ? Math.min(levels.length - 1, idx + 1)
          : Math.max(0, idx - 1);
      setWaveZoom(levels[nextIdx]);
    }
  };

  const resetCueForm = () => {
    setCueFormMode('closed');
    setEditingCueId(null);
    setCueNumber('');
    setCueName(`新 Cue ${show.cues.length + 1}`);
    setCueMode('fx');
    setFxLayers([makeDefaultFxLayer()]);
    setCueTimeDirty(false);
    setCueTimeSec((engine.timelinePositionMs / 1000).toFixed(1));
    setCueFadeMs(400);
    setCueDelayMs(0);
  };

  const openNewCueForm = () => {
    setCueFormMode('create');
    setEditingCueId(null);
    setCueNumber('');
    setCueName(`新 Cue ${show.cues.length + 1}`);
    setCueMode('fx');
    setFxLayers([makeDefaultFxLayer()]);
    setCueTimeDirty(false);
    setCueTimeSec((engine.timelinePositionMs / 1000).toFixed(1));
    setCueFadeMs(400);
    setCueDelayMs(0);
  };

  const handleEditCue = (cue: Cue) => {
    setCueFormMode('edit');
    setEditingCueId(cue.id);
    setCueNumber(String(cue.number));
    setCueName(cue.name);
    setCueSceneId(cue.sceneId);
    setCueTimeDirty(true);
    setCueTimeSec(cue.timecodeMs !== undefined ? (cue.timecodeMs / 1000).toFixed(1) : '0.0');
    setCueFadeMs(cue.fadeMs);
    setCueDelayMs(cue.delayMs);
    const resolved = resolveCueFxLayers(cue);
    if (resolved.length > 0) {
      setCueMode('fx');
      setFxLayers(resolved);
    } else if (cue.chaseId) {
      setCueMode('chase');
      setCueChaseId(cue.chaseId);
      setFxLayers([]);
    } else {
      setCueMode('scene');
      setFxLayers([]);
    }
  };

  const handleSubmitCue = (e: React.FormEvent) => {
    e.preventDefault();
    const fallbackScene = show.scenes[0]?.id ?? '';
    const parsedNum = Number(cueNumber);
    const nextNum =
      editingCueId && Number.isFinite(parsedNum) && parsedNum > 0
        ? parsedNum
        : show.cues.length + 1;
    // New cues default to the exact current playhead position unless manually edited.
    const timeMs =
      editingCueId || cueTimeDirty
        ? Math.max(0, Math.round(Number(cueTimeSec) * 1000))
        : engine.timelinePositionMs;
    const cue: Cue = {
      id: editingCueId ?? `cue-${Date.now()}`,
      number: nextNum,
      name: cueName.trim() || `Cue ${nextNum}`,
      sceneId: cueSceneId || fallbackScene,
      timecodeMs: timeMs,
      fadeMs: Math.max(0, Number(cueFadeMs)),
      delayMs: Math.max(0, Number(cueDelayMs)),
      chaseId: cueMode === 'chase' ? cueChaseId || show.chases[0]?.id : undefined,
      fx: undefined,
      fxLayers: cueMode === 'fx' ? fxLayers : [],
    };
    onCommand({ type: 'upsertCue', cue });
    resetCueForm();
  };

  const handleNewTimeline = async () => {
    if (engine.dirtyTimeline) {
      if (isTauriRuntime()) {
        const { confirm } = await import('@tauri-apps/plugin-dialog');
        const ok = await confirm('目前燈表尚有未儲存的變更，確定要清空並開啟新空白燈表嗎？', {
          title: '開新空白燈表',
          kind: 'warning',
          okLabel: '清空開新燈表',
          cancelLabel: '取消',
        });
        if (!ok) return;
      } else if (!window.confirm('目前燈表尚有未儲存的變更，確定要清空並開啟新空白燈表嗎？')) {
        return;
      }
    }
    audio.onClearAudio();
    onCommand({ type: 'resetBlankTimeline' });
    resetCueForm();
    setSaveNotice('已開啟新的空白燈表（保留目前 Patch 與 3D 舞台）。');
  };

  const handleSaveTimeline = async () => {
    setSaveNotice(null);
    const res = await connection.saveSplitWithDialog('timeline', 'song.dmxtimeline.json', {
      name: displayedAudioName ?? show.name,
      audioFileName: displayedAudioName ?? undefined,
    });
    if (res.ok) {
      setSaveNotice(`已另存燈表（含波形、覆蓋目標與音檔路徑）：${res.path}`);
      if (folderPath) onRefreshFolder();
    } else if (res.error) {
      setSaveNotice(res.error);
    }
  };

  const setScopeMode = (mode: ScopeMode) => {
    onCommand({
      type: 'setTimelineScope',
      scope: { ...timelineScope, mode },
    });
  };

  const toggleScopeGroup = (groupId: string) => {
    const cur = timelineScope.groupIds;
    const nextGroups = cur.includes(groupId)
      ? cur.filter((id) => id !== groupId)
      : [...cur, groupId];
    onCommand({
      type: 'setTimelineScope',
      scope: { ...timelineScope, mode: timelineScope.mode === 'all' ? 'include' : timelineScope.mode, groupIds: nextGroups },
    });
  };

  const toggleScopeFixture = (fixtureId: string) => {
    const cur = timelineScope.fixtureIds;
    const nextFixtures = cur.includes(fixtureId)
      ? cur.filter((id) => id !== fixtureId)
      : [...cur, fixtureId];
    onCommand({
      type: 'setTimelineScope',
      scope: { ...timelineScope, mode: timelineScope.mode === 'all' ? 'include' : timelineScope.mode, fixtureIds: nextFixtures },
    });
  };

  const triggerPickAudio = () => {
    if (isTauriRuntime()) {
      audio.onPickAudioNative();
    } else {
      fileInputRef.current?.click();
    }
  };

  return (
    <div className="flex flex-col gap-4 p-4 max-w-[1640px] mx-auto w-full">
      {/* Transport, Scope & Timecode Bar — GO is the sole amber primary button */}
      <section className="surface-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onCommand({ type: 'cueBack' })}
            className="h-11 px-3.5 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-sm text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2d2d30] cursor-pointer"
          >
            <SkipBack size={16} strokeWidth={1.5} />
            BACK
          </button>

          <button
            type="button"
            onClick={() => onCommand({ type: 'cueGo' })}
            className="h-11 px-6 rounded-lg bg-[#d9922e] text-[#141415] text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#e3a040] transition-colors cursor-pointer"
          >
            <SkipForward size={16} strokeWidth={1.75} />
            GO
          </button>

          <div className="w-px h-7 bg-[rgba(237,237,237,0.1)] mx-1" />

          <button
            type="button"
            onClick={() =>
              onCommand({ type: engine.timelinePlaying ? 'timelinePause' : 'timelinePlay' })
            }
            className="h-10 px-3.5 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2d2d30] cursor-pointer"
            title="空白鍵也可播放 / 暫停"
          >
            {engine.timelinePlaying ? (
              <>
                <Pause size={15} strokeWidth={1.5} />
                暫停
              </>
            ) : (
              <>
                <Play size={15} strokeWidth={1.5} />
                播放
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onCommand({ type: 'timelineStop' })}
            className="h-10 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2d2d30] cursor-pointer"
          >
            <Square size={14} strokeWidth={1.5} />
            停止並釋放
          </button>

          <button
            type="button"
            onClick={() => onCommand({ type: 'releasePlayback' })}
            className="h-10 px-3 rounded-lg bg-[#19191b] border border-[rgba(237,237,237,0.1)] text-xs text-[#a1a1a6] hover:text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Unlink size={14} strokeWidth={1.5} />
            釋放目前效果
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={timelineTap.tap}
            className="h-9 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.14)] text-xs text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2d2d30] cursor-pointer"
            title="連續點擊測速，可在效果層中一鍵套用"
          >
            <span>TAP BPM</span>
            <span className="font-mono-num text-[#d9922e]">
              {timelineTap.bpm ?? '--'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleNewTimeline()}
            className="h-9 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2d2d30] cursor-pointer"
            title="清空目前 Cue 與音檔並開啟新空白燈表（保留 Patch 與 3D 舞台）"
          >
            <FilePlus2 size={14} strokeWidth={1.5} />
            開新燈表
          </button>

          <button
            type="button"
            onClick={handleSaveTimeline}
            className={`h-9 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              engine.dirtyTimeline
                ? 'bg-[#ededed] text-[#141415] border border-[#d9922e] hover:bg-[#d8d8da]'
                : 'bg-[#ededed] text-[#141415] hover:bg-[#d8d8da]'
            }`}
            title={engine.dirtyTimeline ? '燈表有未儲存的變更' : '另存目前燈表 (.dmxtimeline.json)'}
          >
            <Save size={14} strokeWidth={1.5} />
            <span>另存燈表</span>
            {engine.dirtyTimeline ? (
              <span className="h-2 w-2 rounded-full bg-[#d9922e] shrink-0" />
            ) : null}
          </button>

          <div className="font-mono-num text-2xl font-medium text-[#ededed] bg-[#0f0f10] border border-[rgba(237,237,237,0.08)] rounded-lg px-3 py-1">
            {engine.timecodeFormatted}
          </div>

          <select
            value={engine.timecodeFps}
            onChange={(e) =>
              onCommand({ type: 'setTimecodeFps', fps: e.target.value as TimecodeFps })
            }
            aria-label="時間碼影格率"
            className="h-9 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2.5 text-xs font-mono-num text-[#ededed]"
          >
            {FPS_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Dynamic Scope Bar driven by current Patch's Groups & Fixtures (SPEC-0007) */}
      <section className="surface-card px-4 py-2.5 flex flex-col gap-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[#85858b]">覆蓋目標</span>
            <div className="inline-flex rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] p-0.5 gap-0.5">
              {SCOPE_MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={timelineScope.mode === opt.id}
                  onClick={() => setScopeMode(opt.id)}
                  className={`h-7 px-2.5 rounded-md cursor-pointer transition-colors ${
                    timelineScope.mode === opt.id
                      ? 'bg-[#232325] text-[#ededed] border border-[rgba(217,146,46,0.5)]'
                      : 'text-[#85858b] hover:text-[#ededed] border border-transparent'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[#a1a1a6]">
              目前：{summarizeTimelineScope(timelineScope, show.groups, show.patch)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowScopeFixtures((v) => !v)}
            className="h-7 px-2.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-[11px] text-[#a1a1a6] hover:text-[#ededed] inline-flex items-center gap-1 cursor-pointer"
          >
            {showScopeFixtures ? <ChevronUp size={13} strokeWidth={1.5} /> : <ChevronDown size={13} strokeWidth={1.5} />}
            個別燈具（{timelineScope.fixtureIds.length}）
          </button>
        </div>

        {timelineScope.mode !== 'all' || show.groups.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {show.groups.map((g) => {
              const selected = timelineScope.groupIds.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleScopeGroup(g.id)}
                  className={`h-7 px-2.5 rounded-md border inline-flex items-center gap-1.5 cursor-pointer ${
                    selected
                      ? 'bg-[rgba(217,146,46,0.16)] border-[#d9922e] text-[#ededed]'
                      : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6] hover:text-[#ededed]'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: g.colorHex ?? '#85858b' }}
                  />
                  <span>{g.name}</span>
                  <span className="font-mono-num text-[10px] text-[#85858b]">
                    {g.fixtureIds.length}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}

        {showScopeFixtures ? (
          <div className="flex flex-wrap gap-1 pt-1 border-t border-[rgba(237,237,237,0.06)]">
            {show.patch.map((p) => {
              const selected = timelineScope.fixtureIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleScopeFixture(p.id)}
                  className={`h-6 px-2 rounded border text-[11px] cursor-pointer ${
                    selected
                      ? 'bg-[#232325] border-[#38bdf8] text-[#ededed]'
                      : 'bg-[#141415] border-[rgba(237,237,237,0.06)] text-[#85858b] hover:text-[#ededed]'
                  }`}
                >
                  {p.name}
                </button>
              );
            })}
          </div>
        ) : null}
      </section>

      {saveNotice ? (
        <div className="rounded-lg bg-[rgba(76,195,138,0.14)] border border-[rgba(76,195,138,0.4)] px-4 py-2 text-xs text-[#ededed]">
          {saveNotice}
        </div>
      ) : null}

      {/* Main Split: Folder Quick-Switch | 3D Stage Preview | Dynamic Cue List */}
      <div className="grid grid-cols-1 xl:grid-cols-[260px_minmax(0,1.15fr)_minmax(380px,1fr)] gap-4">
        <FolderPanel
          title="演出資料夾清單"
          folderPath={folderPath}
          files={folderFiles}
          onPickFolder={onPickFolder}
          onRefreshFolder={onRefreshFolder}
          onOpenFile={onOpenFolderFile}
          filterKind="timeline"
          maxHeightClass="max-h-[300px]"
        />

        <Stage3DPreview
          stage={stage}
          patch={show.patch}
          library={show.fixtureLibrary}
          channels={engine.outputChannels}
          heightClass="h-[400px]"
        />

        <section className="surface-card p-4 flex flex-col gap-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#ededed]">動態 Cue 燈表</h2>
              <span className="font-mono-num text-xs text-[#85858b]">
                {engine.activeFxLayers && engine.activeFxLayers.length > 0
                  ? `${engine.activeFxLayers.length} 層 FX`
                  : engine.activeFx
                    ? FX_KIND_LABELS[engine.activeFx.kind]
                    : `${show.cues.length} 個 Cue`}
              </span>
            </div>
            <button
              type="button"
              onClick={openNewCueForm}
              className="h-7 px-2.5 rounded-md bg-[#ededed] text-[#141415] text-xs font-medium inline-flex items-center gap-1 hover:bg-[#d8d8da] cursor-pointer"
            >
              <Plus size={13} strokeWidth={1.75} />
              新增 Cue
            </button>
          </div>

          <div className={`overflow-y-auto ${cueFormMode === 'closed' ? 'max-h-[340px]' : 'max-h-[210px]'}`}>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[rgba(237,237,237,0.08)] text-[#85858b]">
                  <th className="py-1.5 pr-2 font-medium">#</th>
                  <th className="py-1.5 pr-2 font-medium">時間</th>
                  <th className="py-1.5 pr-2 font-medium">名稱 / 類型</th>
                  <th className="py-1.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {show.cues.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-[#85858b]">
                      目前無 Cue。可在下方新增靜態場景、循環輪替或動態 FX。
                    </td>
                  </tr>
                ) : (
                  show.cues.map((cue) => {
                    const active = engine.activeCueId === cue.id;
                    const editing = editingCueId === cue.id;
                    const layers = resolveCueFxLayers(cue);
                    const badge =
                      layers.length > 1
                        ? `${layers.length} 層：${layers.map((l) => FX_KIND_LABELS[l.kind]).slice(0, 2).join(' + ')}`
                        : layers.length === 1
                          ? FX_KIND_LABELS[layers[0].kind]
                          : cue.chaseId
                            ? 'Chase 輪替'
                            : '靜態場景';
                    return (
                      <tr
                        key={cue.id}
                        className={`border-b border-[rgba(237,237,237,0.06)] ${
                          active
                            ? 'bg-[rgba(56,189,248,0.14)]'
                            : editing
                              ? 'bg-[rgba(217,146,46,0.12)]'
                              : 'hover:bg-[#1e1e20]'
                        }`}
                      >
                        <td className="py-2 pr-2 font-mono-num text-[#ededed]">{cue.number}</td>
                        <td className="py-2 pr-2 font-mono-num text-[#a1a1a6]">
                          {cue.timecodeMs !== undefined ? formatTimeMs(cue.timecodeMs) : '--'}
                        </td>
                        <td className="py-2 pr-2">
                          <div className="text-[#ededed]">{cue.name}</div>
                          <div className="text-[11px] text-[#85858b]">
                            {badge} · Fade {cue.fadeMs} ms（{(cue.fadeMs / 1000).toFixed(1)} s）
                          </div>
                        </td>
                        <td className="py-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onCommand({ type: 'jumpCue', cue_id: cue.id })}
                            className={`h-7 px-2 rounded border text-xs mr-1 cursor-pointer ${
                              active
                                ? 'bg-[#38bdf8] text-[#0f0f10] border-[#38bdf8] font-medium'
                                : 'bg-[#232325] border-[rgba(237,237,237,0.1)] text-[#ededed]'
                            }`}
                          >
                            跳轉
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditCue(cue)}
                            className="h-7 w-7 inline-flex items-center justify-center rounded text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                            title="編輯 Cue"
                          >
                            <Pencil size={13} strokeWidth={1.5} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onCommand({ type: 'deleteCue', cue_id: cue.id })}
                            className="h-7 w-7 inline-flex items-center justify-center rounded text-[#85858b] hover:text-[#e5484d] cursor-pointer"
                            title="刪除 Cue"
                          >
                            <Trash2 size={13} strokeWidth={1.5} />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {cueFormMode === 'closed' ? (
            <div className="border-t border-[rgba(237,237,237,0.08)] pt-2.5 text-[11px] text-[#85858b]">
              點選各 Cue 右側的鉛筆圖示進行編輯，或按右上角「＋ 新增 Cue」在目前播放位置建立新 Cue。
            </div>
          ) : (
          <form
            onSubmit={handleSubmitCue}
            onKeyDown={(e) => {
              // Prevent Enter inside text/number inputs from prematurely closing editing or triggering cues.
              if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            className={`flex flex-col gap-2 border-t pt-3 text-xs ${
              cueFormMode === 'edit' ? 'border-[rgba(217,146,46,0.45)]' : 'border-[rgba(237,237,237,0.08)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[11px] font-medium ${
                  cueFormMode === 'edit' ? 'text-[#d9922e]' : 'text-[#a1a1a6]'
                }`}
              >
                {cueFormMode === 'edit'
                  ? `正在編輯 Cue ${cueNumber}：${cueName}`
                  : '新增 Cue（預設放在目前播放位置）'}
              </span>
              <button
                type="button"
                onClick={resetCueForm}
                className="text-[11px] text-[#85858b] hover:text-[#ededed] cursor-pointer"
              >
                關閉
              </button>
            </div>
            <div className="grid grid-cols-[1fr_92px_68px_68px] gap-1.5">
              <input
                value={cueName}
                onChange={(e) => setCueName(e.target.value)}
                placeholder="Cue 名稱"
                className="h-7 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-2 text-[#ededed]"
                required
              />
              <select
                value={cueMode}
                onChange={(e) => {
                  const next = e.target.value as CueMode;
                  setCueMode(next);
                  if (next === 'fx' && fxLayers.length === 0) {
                    setFxLayers([makeDefaultFxLayer()]);
                  }
                }}
                className="h-7 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 text-[#ededed]"
              >
                <option value="fx">多層 FX</option>
                <option value="chase">Chase 輪替</option>
                <option value="scene">靜態場景</option>
              </select>
              <NumericInput
                value={displayedCueTimeSec}
                min={0}
                step={0.1}
                decimals={1}
                title="觸發秒數（新增時預設跟隨目前播放位置）"
                onCommit={(nextSec) => {
                  setCueTimeDirty(true);
                  setCueTimeSec(nextSec.toFixed(1));
                }}
              />
              <NumericInput
                value={cueFadeMs}
                min={0}
                step={100}
                decimals={0}
                title="此 Cue 啟動時的淡入／交叉過渡時間 Fade ms（同時套用到底層場景與 FX 效果層）"
                onCommit={setCueFadeMs}
              />
            </div>

            <p className="text-[10px] text-[#85858b] leading-snug">
              目前淡入：<span className="font-mono-num text-[#ededed]">{cueFadeMs} ms（{(cueFadeMs / 1000).toFixed(1)} s）</span> — 同時套用至底層場景與 FX 效果層（10 秒請輸入 <span className="font-mono-num">10000</span>）。
            </p>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-[#85858b] shrink-0">底層場景</span>
              <select
                value={cueSceneId || show.scenes[0]?.id || ''}
                onChange={(e) => setCueSceneId(e.target.value)}
                className="h-7 flex-1 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-2 text-xs text-[#ededed]"
              >
                {show.scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            {cueMode === 'fx' ? (
              <FxLayersEditor
                layers={fxLayers}
                groups={show.groups}
                patch={show.patch}
                measuredBpm={timelineTap.bpm}
                onChange={setFxLayers}
              />
            ) : cueMode === 'chase' ? (
              <select
                value={cueChaseId || show.chases[0]?.id || ''}
                onChange={(e) => setCueChaseId(e.target.value)}
                className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-2 text-[#ededed]"
              >
                {show.chases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : null}

            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-[#85858b]">
                <span>延遲 ms</span>
                <NumericInput
                  value={cueDelayMs}
                  min={0}
                  step={100}
                  decimals={0}
                  className="w-16"
                  title="Cue 延遲觸發毫秒"
                  onCommit={setCueDelayMs}
                />
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={resetCueForm}
                  className="h-8 px-2.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.12)] text-[#a1a1a6] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="h-8 px-3 rounded bg-[#ededed] text-[#141415] font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={14} strokeWidth={1.5} />
                  {cueFormMode === 'edit' ? '儲存變更' : '加入 Cue'}
                </button>
              </div>
            </div>
          </form>
          )}
        </section>
      </div>

      {/* Audio Waveform Timeline + Persistent Audio Output Controls */}
      <section className="surface-card p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-[#ededed]">音訊波形與 Cue 對位軸</h2>
            <span className="font-mono-num text-xs text-[#85858b]">
              {formatTimeMs(engine.timelinePositionMs)} / {formatTimeMs(engine.timelineDurationMs)}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-[#a1a1a6]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#d9922e]" /> 時間軸
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-[#a1a1a6]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#38bdf8]" /> 目前 Cue
            </span>
            <span className="text-[11px] text-[#85858b] hidden sm:inline">
              空白鍵播放／← → 跳 5 秒／拖曳標籤移 Cue／Ctrl+滾輪縮放
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] p-0.5 gap-0.5 text-[11px]">
              {[1, 2, 4, 8].map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setWaveZoom(z)}
                  className={`h-7 px-2 rounded font-mono-num cursor-pointer ${
                    waveZoom === z
                      ? 'bg-[#232325] text-[#ededed] border border-[rgba(217,146,46,0.5)]'
                      : 'text-[#85858b] hover:text-[#ededed] border border-transparent'
                  }`}
                  title={`波形縮放 ${z}×`}
                >
                  {z}×
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-pressed={audio.audioOutputEnabled}
              onClick={audio.onToggleOutput}
              className={`h-8 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                audio.audioOutputEnabled
                  ? 'bg-[#232325] border-[rgba(237,237,237,0.14)] text-[#ededed]'
                  : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#85858b]'
              }`}
            >
              {audio.audioOutputEnabled ? (
                <>
                  <Volume2 size={14} strokeWidth={1.5} />
                  電腦音訊輸出：開
                </>
              ) : (
                <>
                  <VolumeX size={14} strokeWidth={1.5} />
                  電腦音訊輸出：靜音
                </>
              )}
            </button>

            <div className="inline-flex items-center gap-1">
              <select
                value={audio.selectedSinkId}
                onChange={(e) => audio.onSelectSink(e.target.value)}
                aria-label="音訊輸出介面"
                className="h-8 max-w-[200px] rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-xs text-[#ededed]"
              >
                {audio.audioDevices.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => audio.onRefreshDevices(true)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.1)] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                title="授權並重新偵測所有音訊輸出裝置（如 EVO4）"
              >
                <RefreshCw size={13} strokeWidth={1.5} />
              </button>
            </div>

            <button
              type="button"
              onClick={triggerPickAudio}
              className="h-8 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2d2d30] cursor-pointer"
            >
              <Music size={14} strokeWidth={1.5} />
              載入音檔
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) audio.onLoadAudioFile(file);
                e.target.value = '';
              }}
              className="hidden"
            />
          </div>
        </div>

        {audio.audioMissingPath ? (
          <div className="rounded-lg bg-[rgba(217,146,46,0.14)] border border-[rgba(217,146,46,0.45)] px-3 py-2 text-xs text-[#ededed] flex flex-wrap items-center justify-between gap-2">
            <span className="break-all">
              找不到原音檔路徑：<span className="font-mono-num text-[#a1a1a6]">{audio.audioMissingPath}</span>（已保留嵌入波形與 Cue）
            </span>
            <button
              type="button"
              onClick={triggerPickAudio}
              className="h-7 px-2.5 rounded bg-[#d9922e] text-[#141415] font-medium shrink-0 cursor-pointer"
            >
              重新連結音檔
            </button>
          </div>
        ) : null}

        {displayedAudioName ? (
          <div className="text-xs text-[#a1a1a6] flex flex-wrap items-center gap-2">
            <span>音檔：{displayedAudioName}</span>
            {audio.audioPath ? (
              <span className="font-mono-num text-[11px] text-[#85858b] truncate max-w-[420px]" title={audio.audioPath}>
                {audio.audioPath}
              </span>
            ) : null}
            {peaks.length > 0 ? (
              <span className="font-mono-num text-[11px] text-[#85858b]">
                （已嵌入 {peaks.length} 筆 RMS 波形點）
              </span>
            ) : null}
            {!audio.audioUrl && !audio.audioMissingPath && show.audioFileName ? (
              <span className="text-[11px] text-[#d9922e]">
                目前顯示已存波形，若要由電腦播放聲音請重新連結音檔。
              </span>
            ) : null}
          </div>
        ) : null}

        {audio.audioNotice ? <div className="text-xs text-[#a1a1a6]">{audio.audioNotice}</div> : null}

        <div className="w-full overflow-x-auto rounded-lg border border-[rgba(237,237,237,0.08)] bg-[#0f0f10]">
          <div
            ref={waveWrapRef}
            style={{ width: `${waveZoom * 100}%`, minWidth: '100%' }}
            className="relative h-[124px]"
          >
            <canvas
              ref={waveBaseCanvasRef}
              className="absolute inset-0 w-full h-full block pointer-events-none"
            />
            <canvas
              ref={waveOverlayCanvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              onWheel={handleCanvasWheel}
              className="absolute inset-0 w-full h-full block cursor-ew-resize touch-none"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
