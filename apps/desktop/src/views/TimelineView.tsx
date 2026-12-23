import { useEffect, useRef, useState } from 'react';
import {
  Music,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
} from 'lucide-react';
import { Stage3DPreview } from '../components/Stage3DPreview';
import {
  formatTimeMs,
  type ConsoleSnapshot,
  type Cue,
  type EngineCommand,
  type TimecodeFps,
} from '../types';

interface TimelineViewProps {
  snapshot: ConsoleSnapshot;
  onCommand: (cmd: EngineCommand) => void;
}

const FPS_OPTIONS: { id: TimecodeFps; label: string }[] = [
  { id: 'fps24', label: '24 fps' },
  { id: 'fps25', label: '25 fps' },
  { id: 'fps2997Df', label: '29.97 df' },
  { id: 'fps30', label: '30 fps' },
];

export function TimelineView({ snapshot, onCommand }: TimelineViewProps) {
  const { engine } = snapshot;
  const { show } = engine;
  const audioRef = useRef<HTMLAudioElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);

  const [audioName, setAudioName] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  // Add Cue form
  const [cueName, setCueName] = useState('新 Cue');
  const [cueSceneId, setCueSceneId] = useState(show.scenes[0]?.id ?? '');
  const [cueTimeSec, setCueTimeSec] = useState(
    (engine.timelinePositionMs / 1000).toFixed(1),
  );
  const [cueFadeMs, setCueFadeMs] = useState(500);
  const [cueDelayMs, setCueDelayMs] = useState(0);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  // Keep loaded audio element synced with engine play/pause/stop.
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (engine.timelinePlaying) {
      if (Math.abs(el.currentTime * 1000 - engine.timelinePositionMs) > 350) {
        el.currentTime = engine.timelinePositionMs / 1000;
      }
      void el.play().catch(() => {
        // Ignore browser autoplay rejection when not user-initiated.
      });
    } else {
      el.pause();
      if (engine.timelinePositionMs === 0) {
        el.currentTime = 0;
      }
    }
  }, [engine.timelinePlaying, engine.timelinePositionMs, audioUrl]);

  // Draw waveform peaks + cue markers onto canvas.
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

    // Center baseline
    ctx.strokeStyle = 'rgba(237,237,237,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    // Waveform bars
    if (peaks.length > 0) {
      const barW = w / peaks.length;
      ctx.fillStyle = 'rgba(161,161,166,0.45)';
      for (let i = 0; i < peaks.length; i++) {
        const amp = Math.max(2, peaks[i] * (h * 0.82));
        ctx.fillRect(i * barW, (h - amp) / 2, Math.max(1, barW - 1), amp);
      }
    }

    // Cue markers
    const dur = Math.max(1, engine.timelineDurationMs);
    for (const cue of show.cues) {
      if (cue.timecodeMs === undefined) continue;
      const x = (cue.timecodeMs / dur) * w;
      const active = engine.activeCueId === cue.id;
      ctx.strokeStyle = active ? '#d9922e' : 'rgba(232,230,224,0.65)';
      ctx.lineWidth = active ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();

      ctx.fillStyle = active ? '#d9922e' : '#e8e6e0';
      ctx.font = '11px Consolas, monospace';
      ctx.fillText(String(cue.number), Math.min(w - 22, x + 3), 13);
    }

    // Playhead
    const px = (engine.timelinePositionMs / dur) * w;
    ctx.strokeStyle = '#d9922e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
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
    const sceneId = cueSceneId || show.scenes[0]?.id;
    if (!sceneId) return;
    const nextNum = show.cues.length + 1;
    const cue: Cue = {
      id: `cue-${Date.now()}`,
      number: nextNum,
      name: cueName.trim() || `Cue ${nextNum}`,
      sceneId,
      timecodeMs: Math.max(0, Math.round(Number(cueTimeSec) * 1000)),
      fadeMs: Math.max(0, Number(cueFadeMs)),
      delayMs: Math.max(0, Number(cueDelayMs)),
    };
    onCommand({ type: 'upsertCue', cue });
    setCueName(`新 Cue ${nextNum + 1}`);
  };

  return (
    <div className="flex flex-col gap-4 p-4 max-w-[1600px] mx-auto w-full">
      {/* Transport & Timecode Bar — GO is the sole tungsten-amber primary button */}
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
            停止
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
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

          <span className="text-xs text-[#85858b]">
            來源：{engine.timeSource === 'audio' ? '音檔同步' : '內部時鐘'}
          </span>
        </div>
      </section>

      {/* Main Split: 3D Stage Preview + Cue List */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(380px,1fr)] gap-4">
        <Stage3DPreview
          patch={show.patch}
          library={show.fixtureLibrary}
          channels={engine.outputChannels}
          heightClass="h-[380px]"
        />

        <section className="surface-card p-4 flex flex-col gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#ededed]">Cue 燈表</h2>
            <span className="font-mono-num text-xs text-[#85858b]">
              {show.cues.length} 個 Cue
            </span>
          </div>

          <div className="overflow-y-auto max-h-[260px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[rgba(237,237,237,0.08)] text-[#85858b]">
                  <th className="py-1.5 pr-2 font-medium">#</th>
                  <th className="py-1.5 pr-2 font-medium">時間</th>
                  <th className="py-1.5 pr-2 font-medium">名稱</th>
                  <th className="py-1.5 pr-2 font-medium">Fade</th>
                  <th className="py-1.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {show.cues.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#85858b]">
                      目前無 Cue。請先建立場景或切換回社團預設場次。
                    </td>
                  </tr>
                ) : (
                  show.cues.map((cue) => {
                    const active = engine.activeCueId === cue.id;
                    return (
                      <tr
                        key={cue.id}
                        className={`border-b border-[rgba(237,237,237,0.06)] ${
                          active ? 'bg-[rgba(217,146,46,0.14)]' : 'hover:bg-[#1e1e20]'
                        }`}
                      >
                        <td className="py-2 pr-2 font-mono-num text-[#ededed]">{cue.number}</td>
                        <td className="py-2 pr-2 font-mono-num text-[#a1a1a6]">
                          {cue.timecodeMs !== undefined ? formatTimeMs(cue.timecodeMs) : '--'}
                        </td>
                        <td className="py-2 pr-2 text-[#ededed]">{cue.name}</td>
                        <td className="py-2 pr-2 font-mono-num text-[#85858b]">
                          {cue.fadeMs} ms
                        </td>
                        <td className="py-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onCommand({ type: 'jumpCue', cue_id: cue.id })}
                            className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-[#ededed] hover:bg-[#2f2f32] mr-1 cursor-pointer"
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
            className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_72px_72px_auto] gap-2 items-end border-t border-[rgba(237,237,237,0.08)] pt-3"
          >
            <label className="flex flex-col gap-1 text-[11px] text-[#a1a1a6]">
              <span>名稱</span>
              <input
                value={cueName}
                onChange={(e) => setCueName(e.target.value)}
                className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-2 text-xs text-[#ededed]"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[#a1a1a6]">
              <span>場景</span>
              <select
                value={cueSceneId || show.scenes[0]?.id || ''}
                onChange={(e) => setCueSceneId(e.target.value)}
                disabled={show.scenes.length === 0}
                className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 text-xs text-[#ededed]"
              >
                {show.scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[#a1a1a6]">
              <span>秒數</span>
              <input
                type="number"
                step="0.1"
                min={0}
                value={cueTimeSec}
                onChange={(e) => setCueTimeSec(e.target.value)}
                className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 text-xs font-mono-num text-[#ededed]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[#a1a1a6]">
              <span>Fade ms</span>
              <input
                type="number"
                step={100}
                min={0}
                value={cueFadeMs}
                onChange={(e) => setCueFadeMs(Number(e.target.value))}
                className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 text-xs font-mono-num text-[#ededed]"
              />
            </label>
            <button
              type="submit"
              disabled={show.scenes.length === 0}
              className="h-8 px-3 rounded bg-[#ededed] text-[#141415] text-xs font-medium inline-flex items-center justify-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <Plus size={14} strokeWidth={1.5} />
              新增
            </button>
          </form>
        </section>
      </div>

      {/* Audio Waveform Timeline */}
      <section className="surface-card p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[#ededed]">音訊波形與 Cue 對位軸</h2>
            <span className="font-mono-num text-xs text-[#85858b]">
              {formatTimeMs(engine.timelinePositionMs)} / {formatTimeMs(engine.timelineDurationMs)}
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

        {audioNotice ? (
          <div className="text-xs text-[#a1a1a6]">{audioNotice}</div>
        ) : null}

        <canvas
          ref={waveCanvasRef}
          width={1200}
          height={96}
          onClick={handleCanvasScrub}
          className="w-full h-24 rounded-lg border border-[rgba(237,237,237,0.08)] cursor-pointer"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#85858b]">
          <span>點擊波形任一位置即可跳轉時間軸並即時預覽該段燈光；Delay ms 預設 0，外部 LTC/MTC 來源介面已在核心預留。</span>
          <label className="inline-flex items-center gap-1.5">
            <span>新 Cue Delay ms</span>
            <input
              type="number"
              min={0}
              step={100}
              value={cueDelayMs}
              onChange={(e) => setCueDelayMs(Number(e.target.value))}
              className="w-16 h-7 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
            />
          </label>
        </div>

        {audioUrl ? <audio ref={audioRef} src={audioUrl} className="hidden" /> : null}
      </section>
    </div>
  );
}
