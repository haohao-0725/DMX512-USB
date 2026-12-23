import { Pause, Play, Square } from 'lucide-react';
import { formatTimeMs, type ConsoleSnapshot, type EngineCommand, type TimelineScope } from '../types';

interface FloatingPlaybackBarProps {
  snapshot: ConsoleSnapshot;
  onCommand: (cmd: EngineCommand) => void;
  onScrub: (positionMs: number) => void;
}

function summarizeScope(scope: TimelineScope): string {
  const parts: string[] = [];
  if (scope.wash) parts.push('面光');
  if (scope.par) parts.push('彩燈');
  if (scope.movingHead) parts.push('Beam');
  if (scope.other) parts.push('其他');
  return parts.length === 0 ? '無控管軌道' : parts.join('＋');
}

/**
 * Sticky bottom-overlay bar shown while a timeline is playing or paused mid-song.
 * Keeps transport controls one tap away across every console tab.
 */
export function FloatingPlaybackBar({ snapshot, onCommand, onScrub }: FloatingPlaybackBarProps) {
  const { engine } = snapshot;
  const active = engine.timelinePlaying || engine.timelinePositionMs > 0;
  if (!active) return null;

  const activeCue = engine.show.cues.find((c) => c.id === engine.activeCueId);
  const ratio = Math.min(1, engine.timelinePositionMs / Math.max(1, engine.timelineDurationMs));

  return (
    <div
      role="region"
      aria-label="燈表播放浮動控制列"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[min(92vw,760px)] rounded-xl bg-[#19191b] border border-[rgba(217,146,46,0.5)] px-4 py-3 flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="h-2.5 w-2.5 rounded-full shrink-0"
            style={{ backgroundColor: engine.timelinePlaying ? '#d9922e' : '#38bdf8' }}
          />
          <span className="text-xs font-semibold text-[#ededed] whitespace-nowrap">
            {engine.timelinePlaying ? '燈表播放中' : '燈表已暫停'}
          </span>
          <span className="font-mono-num text-sm text-[#ededed]">
            {engine.timecodeFormatted}
          </span>
          <span className="font-mono-num text-xs text-[#85858b] hidden sm:inline">
            / {formatTimeMs(engine.timelineDurationMs)}
          </span>
          {activeCue ? (
            <span className="rounded px-2 py-0.5 text-[11px] bg-[rgba(56,189,248,0.18)] text-[#38bdf8] truncate max-w-[160px]">
              Cue {activeCue.number} · {activeCue.name}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] text-[#85858b] hidden md:inline mr-1">
            控管：{summarizeScope(engine.timelineScope)}
          </span>
          <button
            type="button"
            onClick={() =>
              onCommand({ type: engine.timelinePlaying ? 'timelinePause' : 'timelinePlay' })
            }
            className="h-8 px-3 rounded-lg bg-[#d9922e] text-[#141415] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#e3a040]"
          >
            {engine.timelinePlaying ? (
              <>
                <Pause size={14} strokeWidth={1.75} />
                暫停
              </>
            ) : (
              <>
                <Play size={14} strokeWidth={1.75} />
                繼續
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => onCommand({ type: 'timelineStop' })}
            className="h-8 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#2d2d30]"
          >
            <Square size={13} strokeWidth={1.5} />
            停止並釋放
          </button>
        </div>
      </div>

      {/* Interactive progress scrub bar */}
      <div
        role="slider"
        tabIndex={0}
        aria-label="燈表播放進度"
        aria-valuemin={0}
        aria-valuemax={engine.timelineDurationMs}
        aria-valuenow={engine.timelinePositionMs}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const r = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          onScrub(Math.round(r * engine.timelineDurationMs));
        }}
        className="h-2 w-full rounded bg-[#0f0f10] overflow-hidden cursor-pointer border border-[rgba(237,237,237,0.06)]"
      >
        <div
          className="h-full bg-[#d9922e]"
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
    </div>
  );
}
