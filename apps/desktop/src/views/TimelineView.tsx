import { useEffect, useRef, useState } from 'react';
import {
  Music,
  Pause,
  Play,
  Plus,
  Save,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  Unlink,
} from 'lucide-react';
import type { ConsoleConnection } from '../client';
import { Stage3DPreview } from '../components/Stage3DPreview';
import {
  FX_KIND_LABELS,
  formatTimeMs,
  type ConsoleSnapshot,
  type Cue,
  type EngineCommand,
  type FxKind,
  type TimecodeFps,
} from '../types';

interface TimelineViewProps {
  snapshot: ConsoleSnapshot;
  connection: ConsoleConnection;
  onCommand: (cmd: EngineCommand) => void;
}

const FPS_OPTIONS: { id: TimecodeFps; label: string }[] = [
  { id: 'fps24', label: '24 fps' },
  { id: 'fps25', label: '25 fps' },
  { id: 'fps2997Df', label: '29.97 df' },
  { id: 'fps30', label: '30 fps' },
];

type CueMode = 'scene' | 'chase' | 'fx';

export function TimelineView({ snapshot, connection, onCommand }: TimelineViewProps) {
  const { engine } = snapshot;
  const { show, stage } = engine;
  const audioRef = useRef<HTMLAudioElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);

  const [audioName, setAudioName] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Add Cue form (static scene / chase loop / parametric dynamic FX)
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

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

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

  // Distinct colors on waveform:
  // - Playhead: Amber (#d9922e) with top triangle cap
  // - Active / Jumped Cue: Cyan-Blue (#38bdf8)
  // - Inactive Cues: Muted light grey
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = '#0f0f10';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(237,237,237,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    if (peaks.length > 0) {
      const barW = w / peaks.length;
      ctx.fillStyle = 'rgba(161,161,166,0.42)';
      for (let i = 0; i < peaks.length; i++) {
        const amp = Math.max(2, peaks[i] * (h * 0.72));
        ctx.fillRect(i * barW, (h - amp) / 2, Math.max(1, barW - 1), amp);
      }
    }

    const dur = Math.max(1, engine.timelineDurationMs);
    // Cue markers first (active cue highlighted in distinct cyan-blue #38bdf8)
    for (const cue of show.cues) {
      if (cue.timecodeMs === undefined) continue;
      const x = (cue.timecodeMs / dur) * w;
      const active = engine.activeCueId === cue.id;
      ctx.strokeStyle = active ? '#38bdf8' : 'rgba(232,230,224,0.45)';
      ctx.lineWidth = active ? 2.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 16);
      ctx.lineTo(x, h);
      ctx.stroke();

      const tag = String(cue.number);
      const tagW = Math.max(18, tag.length * 8 + 8);
      ctx.fillStyle = active ? '#38bdf8' : '#2c2c30';
      ctx.fillRect(Math.min(w - tagW, Math.max(0, x - tagW / 2)), 2, tagW, 14);
      ctx.fillStyle = active ? '#0f0f10' : '#d4d4d8';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(tag, Math.min(w - tagW / 2, Math.max(tagW / 2, x)), 12.5);
    }
    ctx.textAlign = 'left';

    // Playhead last in bright amber #d9922e with triangular cap
    const px = (engine.timelinePositionMs / dur) * w;
    ctx.strokeStyle = '#d9922e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
    ctx.fillStyle = '#d9922e';
    ctx.beginPath();
    ctx.moveTo(px - 6, 0);
    ctx.lineTo(px + 6, 0);
    ctx.lineTo(px, 9);
    ctx.closePath();
    ctx.fill();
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
      const buckets = 240;
      const step = Math.max(1, Math.floor(raw.length / buckets));
      const nextPeaks: number[] = [];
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
        nextPeaks.push(peak);
      }
      setPeaks(nextPeaks.map((p) => p / maxPeak));
      onCommand({
        type: 'setTimelineDuration',
        duration_ms: Math.round(decoded.duration * 1000),
      });
      await ctx.close();
    } catch {
      setPeaks([]);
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
      name: audioName ?? show.name,
      audioFileName: audioName ?? undefined,
    });
    if (res.ok) setSaveNotice(`已另存燈表：${res.path}`);
    else if (res.error) setSaveNotice(res.error);
  };

  return (
    <div className="flex flex-col gap-4 p-4 max-w-[1600px] mx-auto w-full">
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
            title="停止播放並釋放燈表與動態效果控制"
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
            另存燈表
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

      {/* Main Split: 3D Stage Preview + Dynamic Cue List */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.2fr)_minmax(420px,1fr)] gap-4">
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

      {/* Audio Waveform Timeline with distinct Playhead (amber) vs Active Cue (cyan) legend */}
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

          <div className="flex items-center gap-2">
            {audioName ? (
              <span className="text-xs text-[#a1a1a6] truncate max-w-[200px]">{audioName}</span>
            ) : null}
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

        {audioNotice ? <div className="text-xs text-[#a1a1a6]">{audioNotice}</div> : null}

        <canvas
          ref={waveCanvasRef}
          width={1200}
          height={104}
          onClick={handleCanvasScrub}
          className="w-full h-26 rounded-lg border border-[rgba(237,237,237,0.08)] cursor-pointer"
        />

        {audioUrl ? <audio ref={audioRef} src={audioUrl} className="hidden" /> : null}
      </section>
    </div>
  );
}
