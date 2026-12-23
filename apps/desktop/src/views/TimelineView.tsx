import { useEffect, useRef, useState } from 'react';
import {
  Music,
  Pause,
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
import type { ConsoleConnection } from '../client';
import { FolderPanel } from '../components/FolderPanel';
import { Stage3DPreview } from '../components/Stage3DPreview';
import {
  FX_KIND_LABELS,
  formatTimeMs,
  type ConsoleSnapshot,
  type Cue,
  type EngineCommand,
  type FxKind,
  type ProjectFileEntry,
  type TimecodeFps,
} from '../types';

interface TimelineViewProps {
  snapshot: ConsoleSnapshot;
  connection: ConsoleConnection;
  onCommand: (cmd: EngineCommand) => void;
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

interface AudioOutputSink {
  deviceId: string;
  label: string;
}

export function TimelineView({
  snapshot,
  connection,
  onCommand,
  folderPath,
  folderFiles,
  onPickFolder,
  onRefreshFolder,
  onOpenFolderFile,
}: TimelineViewProps) {
  const { engine } = snapshot;
  const { show, stage } = engine;
  const audioRef = useRef<HTMLAudioElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);

  const [audioName, setAudioName] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioOutputEnabled, setAudioOutputEnabled] = useState(true);
  const [audioDevices, setAudioDevices] = useState<AudioOutputSink[]>([]);
  const [selectedSinkId, setSelectedSinkId] = useState<string>('default');
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Embedded waveform peaks come directly from the timeline file (`show.waveformPeaks`).
  const peaks = show.waveformPeaks ?? [];
  const displayedAudioName = audioName ?? show.audioFileName ?? null;

  // Add Cue form
  const [cueName, setCueName] = useState('新 Cue');
  const [cueMode, setCueMode] = useState<CueMode>('fx');
  const [cueSceneId, setCueSceneId] = useState(show.scenes[0]?.id ?? '');
  const [cueChaseId, setCueChaseId] = useState(show.chases[0]?.id ?? '');
  const [fxKind, setFxKind] = useState<FxKind>('color_cycle');
  const [fxSpeedMs, setFxSpeedMs] = useState(2000);
  const [fxSpread, setFxSpread] = useState(0.7);
  const [fxStrobeHz, setFxStrobeHz] = useState(6);
  const [cueTimeSec, setCueTimeSec] = useState((engine.timelinePositionMs / 1000).toFixed(1));
  const [cueFadeMs, setCueFadeMs] = useState(400);
  const [cueDelayMs, setCueDelayMs] = useState(0);

  const refreshAudioOutputs = async (requestPermission = false) => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) {
        setAudioDevices([{ deviceId: 'default', label: '系統預設輸出' }]);
        return;
      }
      if (requestPermission && navigator.mediaDevices.getUserMedia) {
        // Chromium/WebView2 hides non-default output devices (e.g. EVO4) and strips labels
        // until media permission is granted once. Immediately stop the temporary track.
        try {
          const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          for (const track of tempStream.getTracks()) track.stop();
          setAudioNotice(null);
        } catch {
          setAudioNotice(
            '未授權讀取音訊裝置名稱，WebView2 僅會列出系統預設輸出。如需切換至 EVO4 等介面，也可先在 Windows 聲音設定將該介面設為預設輸出。',
          );
        }
      }
      const list = await navigator.mediaDevices.enumerateDevices();
      const rawOutputs = list.filter((d) => d.kind === 'audiooutput');
      const hasLabels = rawOutputs.some((d) => Boolean(d.label));
      const outputs = rawOutputs.map((d, idx) => ({
        deviceId: d.deviceId,
        label:
          d.label ||
          (d.deviceId === 'default' ? '系統預設輸出裝置' : `音訊輸出介面 ${idx + 1}`),
      }));
      setAudioDevices(
        outputs.length > 0 ? outputs : [{ deviceId: 'default', label: '系統預設輸出裝置' }],
      );
      if (!hasLabels && !requestPermission) {
        setAudioNotice(
          '瀏覽器預設隱藏音訊介面名稱（如 EVO4）；請點右側重新整理圖示並允許權限，即可列出所有輸出介面。',
        );
      }
    } catch {
      setAudioDevices([{ deviceId: 'default', label: '系統預設輸出裝置' }]);
    }
  };

  useEffect(() => {
    void refreshAudioOutputs(false);
  }, []);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  // Apply mute state & selected audio output interface (`setSinkId`) to the `<audio>` element.
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = !audioOutputEnabled;
    if (selectedSinkId && typeof el.setSinkId === 'function') {
      void el.setSinkId(selectedSinkId).catch(() => {
        setAudioNotice('此音訊輸出介面暫時無法切換，將改用系統預設輸出。');
      });
    }
  }, [audioOutputEnabled, selectedSinkId, audioUrl]);

  // Keep loaded audio synced with engine transport.
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (engine.timelinePlaying) {
      if (Math.abs(el.currentTime * 1000 - engine.timelinePositionMs) > 350) {
        el.currentTime = engine.timelinePositionMs / 1000;
      }
      void el.play().catch(() => {});
    } else {
      el.pause();
      if (engine.timelinePositionMs === 0) {
        el.currentTime = 0;
      }
    }
  }, [engine.timelinePlaying, engine.timelinePositionMs, audioUrl]);

  // HiDPI crisp waveform & cue markers (prevents stretching/blurriness on wide or Retina displays).
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(300, Math.round(rect.width || 1200));
      const cssH = Math.max(96, Math.round(rect.height || 104));
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      ctx.fillStyle = '#0f0f10';
      ctx.fillRect(0, 0, cssW, cssH);

      ctx.strokeStyle = 'rgba(237,237,237,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, cssH / 2 + 8);
      ctx.lineTo(cssW, cssH / 2 + 8);
      ctx.stroke();

      const waveTop = 26;
      const waveH = cssH - waveTop - 6;
      if (peaks.length > 0) {
        const barStep = cssW / peaks.length;
        const barW = Math.max(1.5, barStep - 1);
        ctx.fillStyle = 'rgba(161,161,166,0.45)';
        for (let i = 0; i < peaks.length; i++) {
          const amp = Math.max(2, peaks[i] * waveH);
          const x = Math.round(i * barStep);
          const y = waveTop + (waveH - amp) / 2;
          ctx.fillRect(x, y, barW, amp);
        }
      }

      // Cue markers with horizontal collision avoidance (2-row stagger for dense intros).
      const dur = Math.max(1, engine.timelineDurationMs);
      let lastXRow0 = -999;
      let lastXRow1 = -999;
      for (const cue of show.cues) {
        if (cue.timecodeMs === undefined) continue;
        const x = (cue.timecodeMs / dur) * cssW;
        const active = engine.activeCueId === cue.id;
        ctx.strokeStyle = active ? '#38bdf8' : 'rgba(232,230,224,0.42)';
        ctx.lineWidth = active ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, 18);
        ctx.lineTo(Math.round(x) + 0.5, cssH);
        ctx.stroke();

        const tag = String(cue.number);
        const tagW = Math.max(18, tag.length * 7 + 8);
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
        ctx.fillStyle = active ? '#38bdf8' : '#2c2c30';
        ctx.beginPath();
        ctx.roundRect(boxX, rowY, tagW, 14, 3);
        ctx.fill();
        ctx.fillStyle = active ? '#0f0f10' : '#ededed';
        ctx.font = '600 10px Consolas, ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, boxX + tagW / 2, rowY + 7.5);
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      // Playhead in bright amber (#d9922e)
      const px = Math.round((engine.timelinePositionMs / dur) * cssW) + 0.5;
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
      ctx.lineTo(px, 9);
      ctx.closePath();
      ctx.fill();
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [peaks, show.cues, engine.timelineDurationMs, engine.timelinePositionMs, engine.activeCueId]);

  const handleAudioSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAudioNotice(null);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    const nextUrl = URL.createObjectURL(file);
    setAudioUrl(nextUrl);
    setAudioName(file.name);
    onCommand({ type: 'setTimeSource', source: 'audio' });

    try {
      const arrayBuf = await file.arrayBuffer();
      const ctx = new AudioContext();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const raw = decoded.getChannelData(0);
      const buckets = 280;
      const step = Math.max(1, Math.floor(raw.length / buckets));
      const rawPeaks: number[] = [];
      let maxPeak = 0.001;
      for (let i = 0; i < buckets; i++) {
        let peak = 0;
        const start = i * step;
        const end = Math.min(raw.length, start + step);
        for (let j = start; j < end; j++) {
          const abs = Math.abs(raw[j]);
          if (abs > peak) peak = abs;
        }
        if (peak > maxPeak) maxPeak = peak;
        rawPeaks.push(peak);
      }
      const normalized = rawPeaks.map((p) => Number((p / maxPeak).toFixed(3)));
      onCommand({
        type: 'setTimelineAudio',
        audio_file_name: file.name,
        waveform_peaks: normalized,
      });
      onCommand({
        type: 'setTimelineDuration',
        duration_ms: Math.round(decoded.duration * 1000),
      });
      await ctx.close();
      setAudioNotice('已將音訊波形嵌入目前燈表，另存燈表時會一併寫入 .dmxtimeline.json。');
    } catch {
      onCommand({
        type: 'setTimelineAudio',
        audio_file_name: file.name,
        waveform_peaks: [],
      });
      setAudioNotice('此音檔格式無法解碼波形，仍可使用時間軸與音檔播放對位。');
    }
    e.target.value = '';
  };

  const handleCanvasScrub = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const posMs = Math.round(ratio * engine.timelineDurationMs);
    onCommand({ type: 'timelineSeek', position_ms: posMs });
    if (audioRef.current) {
      audioRef.current.currentTime = posMs / 1000;
    }
    setCueTimeSec((posMs / 1000).toFixed(1));
  };

  const handleAddCue = (e: React.FormEvent) => {
    e.preventDefault();
    const fallbackScene = show.scenes[0]?.id ?? '';
    const nextNum = show.cues.length + 1;
    const cue: Cue = {
      id: `cue-${Date.now()}`,
      number: nextNum,
      name: cueName.trim() || `Cue ${nextNum}`,
      sceneId: cueMode === 'scene' ? cueSceneId || fallbackScene : fallbackScene,
      timecodeMs: Math.max(0, Math.round(Number(cueTimeSec) * 1000)),
      fadeMs: Math.max(0, Number(cueFadeMs)),
      delayMs: Math.max(0, Number(cueDelayMs)),
      chaseId: cueMode === 'chase' ? cueChaseId || show.chases[0]?.id : undefined,
      fx:
        cueMode === 'fx'
          ? {
              kind: fxKind,
              targetFixtureIds: [],
              speedMs: Number(fxSpeedMs),
              phaseSpread: Number(fxSpread),
              colorA: [255, 110, 0, 20],
              colorB: [0, 200, 255, 0],
              intensity: 255,
              strobeHz: Number(fxStrobeHz),
            }
          : undefined,
    };
    onCommand({ type: 'upsertCue', cue });
    setCueName(`新 Cue ${nextNum + 1}`);
  };

  const handleSaveTimeline = async () => {
    setSaveNotice(null);
    const res = await connection.saveSplitWithDialog('timeline', 'song.dmxtimeline.json', {
      name: displayedAudioName ?? show.name,
      audioFileName: displayedAudioName ?? undefined,
    });
    if (res.ok) {
      setSaveNotice(`已另存燈表（含波形）：${res.path}`);
      if (folderPath) onRefreshFolder();
    } else if (res.error) {
      setSaveNotice(res.error);
    }
  };

  return (
    <div className="flex flex-col gap-4 p-4 max-w-[1640px] mx-auto w-full">
      {/* Transport & Timecode Bar — GO is the sole amber primary button */}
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
            onClick={handleSaveTimeline}
            className="h-9 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save size={14} strokeWidth={1.5} />
            另存燈表（含波形）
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
            <h2 className="text-sm font-semibold text-[#ededed]">動態 Cue 燈表</h2>
            <span className="font-mono-num text-xs text-[#85858b]">
              {engine.activeFx
                ? `FX 執行中：${FX_KIND_LABELS[engine.activeFx.kind]}`
                : `${show.cues.length} 個 Cue`}
            </span>
          </div>

          <div className="overflow-y-auto max-h-[250px]">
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
                    const badge = cue.fx
                      ? FX_KIND_LABELS[cue.fx.kind]
                      : cue.chaseId
                        ? 'Chase 輪替'
                        : '靜態場景';
                    return (
                      <tr
                        key={cue.id}
                        className={`border-b border-[rgba(237,237,237,0.06)] ${
                          active ? 'bg-[rgba(56,189,248,0.14)]' : 'hover:bg-[#1e1e20]'
                        }`}
                      >
                        <td className="py-2 pr-2 font-mono-num text-[#ededed]">{cue.number}</td>
                        <td className="py-2 pr-2 font-mono-num text-[#a1a1a6]">
                          {cue.timecodeMs !== undefined ? formatTimeMs(cue.timecodeMs) : '--'}
                        </td>
                        <td className="py-2 pr-2">
                          <div className="text-[#ededed]">{cue.name}</div>
                          <div className="text-[11px] text-[#85858b]">
                            {badge} · Fade {cue.fadeMs} ms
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

          <form
            onSubmit={handleAddCue}
            className="flex flex-col gap-2 border-t border-[rgba(237,237,237,0.08)] pt-3 text-xs"
          >
            <div className="grid grid-cols-[1fr_108px_68px_68px] gap-1.5">
              <input
                value={cueName}
                onChange={(e) => setCueName(e.target.value)}
                placeholder="Cue 名稱"
                className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-2 text-[#ededed]"
                required
              />
              <select
                value={cueMode}
                onChange={(e) => setCueMode(e.target.value as CueMode)}
                className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 text-[#ededed]"
              >
                <option value="fx">動態 FX</option>
                <option value="chase">Chase 輪替</option>
                <option value="scene">靜態場景</option>
              </select>
              <input
                type="number"
                step="0.1"
                min={0}
                value={cueTimeSec}
                onChange={(e) => setCueTimeSec(e.target.value)}
                title="觸發秒數"
                className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
              />
              <input
                type="number"
                step={100}
                min={0}
                value={cueFadeMs}
                onChange={(e) => setCueFadeMs(Number(e.target.value))}
                title="Fade ms"
                className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
              />
            </div>

            {cueMode === 'fx' ? (
              <div className="grid grid-cols-[1fr_72px_72px_68px] gap-1.5">
                <select
                  value={fxKind}
                  onChange={(e) => setFxKind(e.target.value as FxKind)}
                  className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 text-[#ededed]"
                >
                  {(Object.keys(FX_KIND_LABELS) as FxKind[]).map((k) => (
                    <option key={k} value={k}>
                      {FX_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step={100}
                  min={200}
                  value={fxSpeedMs}
                  onChange={(e) => setFxSpeedMs(Number(e.target.value))}
                  title="週期速度 ms"
                  className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
                />
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  max={1}
                  value={fxSpread}
                  onChange={(e) => setFxSpread(Number(e.target.value))}
                  title="波浪相位差 0~1"
                  className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
                />
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  max={20}
                  value={fxStrobeHz}
                  onChange={(e) => setFxStrobeHz(Number(e.target.value))}
                  title="爆閃 Hz"
                  className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
                />
              </div>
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
            ) : (
              <select
                value={cueSceneId || show.scenes[0]?.id || ''}
                onChange={(e) => setCueSceneId(e.target.value)}
                className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-2 text-[#ededed]"
              >
                {show.scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-[#85858b]">
                <span>Delay ms</span>
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={cueDelayMs}
                  onChange={(e) => setCueDelayMs(Number(e.target.value))}
                  className="w-16 h-7 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
                />
              </label>
              <button
                type="submit"
                className="h-8 px-3 rounded bg-[#ededed] text-[#141415] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={14} strokeWidth={1.5} />
                加入 Cue
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Audio Waveform Timeline + Computer Audio Output Routing */}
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
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Toggle computer audio playback on/off */}
            <button
              type="button"
              aria-pressed={audioOutputEnabled}
              onClick={() => setAudioOutputEnabled((v) => !v)}
              className={`h-8 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                audioOutputEnabled
                  ? 'bg-[#232325] border-[rgba(237,237,237,0.14)] text-[#ededed]'
                  : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#85858b]'
              }`}
            >
              {audioOutputEnabled ? (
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

            {/* Audio output interface selector (`setSinkId`) */}
            <div className="inline-flex items-center gap-1">
              <select
                value={selectedSinkId}
                onChange={(e) => setSelectedSinkId(e.target.value)}
                aria-label="音訊輸出介面"
                className="h-8 max-w-[200px] rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-xs text-[#ededed]"
              >
                {audioDevices.map((dev) => (
                  <option key={dev.deviceId} value={dev.deviceId}>
                    {dev.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void refreshAudioOutputs(true)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.1)] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                title="授權並重新偵測所有音訊輸出裝置（例如 EVO4）"
              >
                <RefreshCw size={13} strokeWidth={1.5} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-8 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2d2d30] cursor-pointer"
            >
              <Music size={14} strokeWidth={1.5} />
              載入音檔
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              onChange={handleAudioSelected}
              className="hidden"
            />
          </div>
        </div>

        {displayedAudioName ? (
          <div className="text-xs text-[#a1a1a6] flex flex-wrap items-center gap-2">
            <span>音檔：{displayedAudioName}</span>
            {peaks.length > 0 ? (
              <span className="font-mono-num text-[11px] text-[#85858b]">
                （已嵌入 {peaks.length} 筆波形點）
              </span>
            ) : null}
            {!audioUrl && show.audioFileName ? (
              <span className="text-[11px] text-[#d9922e]">
                目前顯示已存波形，若要由電腦播放聲音請重新載入對應音檔。
              </span>
            ) : null}
          </div>
        ) : null}

        {audioNotice ? <div className="text-xs text-[#a1a1a6]">{audioNotice}</div> : null}

        <canvas
          ref={waveCanvasRef}
          onClick={handleCanvasScrub}
          className="w-full h-[112px] block rounded-lg border border-[rgba(237,237,237,0.08)] cursor-pointer"
        />

        {audioUrl ? <audio ref={audioRef} src={audioUrl} className="hidden" /> : null}
      </section>
    </div>
  );
}
