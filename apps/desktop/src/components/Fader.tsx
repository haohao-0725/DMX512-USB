import { useCallback, useRef, useState } from 'react';
import { formatDmxValue, type DisplayUnit } from '../types';

interface FaderProps {
  label: string;
  sublabel?: string;
  /** Target value controlled by the fader knob (`0..=255`). */
  value: number;
  /** Optional actual output value chasing the target during auto-fade slew. */
  actualValue?: number;
  unit: DisplayUnit;
  orientation?: 'vertical' | 'horizontal';
  fillColor?: string;
  heightClass?: string;
  widthClass?: string;
  showTape?: boolean;
  onChange: (value: number) => void;
  ariaLabel?: string;
}

/**
 * Multi-touch fader using Pointer Events tracked per `pointerId`.
 * Allows simultaneous dragging of multiple faders on tablet touchscreens without cross-talk.
 */
export function Fader({
  label,
  sublabel,
  value,
  actualValue,
  unit,
  orientation = 'vertical',
  fillColor = '#d9922e',
  heightClass = 'h-48',
  widthClass = 'w-14',
  showTape = true,
  onChange,
  ariaLabel,
}: FaderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const activePointerId = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const lastEmitted = useRef<number>(-1);

  const clamped = Math.max(0, Math.min(255, Math.round(value)));
  const ratio = clamped / 255;
  const actualClamped =
    actualValue === undefined ? clamped : Math.max(0, Math.min(255, Math.round(actualValue)));
  const actualRatio = actualClamped / 255;
  const showLag = actualValue !== undefined && Math.abs(actualClamped - clamped) > 1;

  const updateFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      let nextRatio: number;
      if (orientation === 'vertical') {
        nextRatio = 1 - (clientY - rect.top) / rect.height;
      } else {
        nextRatio = (clientX - rect.left) / rect.width;
      }
      const nextVal = Math.max(0, Math.min(255, Math.round(nextRatio * 255)));
      if (nextVal !== lastEmitted.current) {
        lastEmitted.current = nextVal;
        onChange(nextVal);
      }
    },
    [onChange, orientation],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== null) return;
    activePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    lastEmitted.current = -1;
    updateFromClient(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    updateFromClient(e.clientX, e.clientY);
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    activePointerId.current = null;
    setDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 16 : 4;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(Math.min(255, clamped + step));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(Math.max(0, clamped - step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(255);
    }
  };

  if (orientation === 'horizontal') {
    return (
      <div className="flex items-center gap-2 select-none">
        {label ? (
          <span className="text-xs text-[#a1a1a6] whitespace-nowrap">{label}</span>
        ) : null}
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label={ariaLabel ?? label}
          aria-valuemin={0}
          aria-valuemax={255}
          aria-valuenow={clamped}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={handleKeyDown}
          style={{ touchAction: 'none' }}
          className={`relative h-9 ${widthClass} flex items-center cursor-ew-resize rounded-lg bg-[#0f0f10] border border-[rgba(237,237,237,0.1)] px-2`}
        >
          <div className="relative h-2 w-full rounded bg-[#232325] overflow-hidden">
            <div
              className="absolute inset-y-0 left-0"
              style={{ width: `${actualRatio * 100}%`, backgroundColor: fillColor }}
            />
          </div>
          <div
            className="pointer-events-none absolute top-1.5 bottom-1.5 w-3.5 -ml-[7px] rounded bg-[#e8e6e0] border border-[#141415]"
            style={{ left: `calc(8px + (100% - 16px) * ${ratio})` }}
          />
        </div>
        <span className="font-mono-num text-xs text-[#ededed] w-9 text-right">
          {formatDmxValue(clamped, unit)}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col items-center gap-2 select-none ${widthClass} shrink-0`}
      data-fader-label={label}
    >
      <div className="flex flex-col items-center h-8 justify-end leading-tight">
        <span className="font-mono-num text-xs text-[#ededed]">
          {formatDmxValue(actualClamped, unit)}
        </span>
        {showLag ? (
          <span className="font-mono-num text-[10px] text-[#d9922e]">
            目標 {formatDmxValue(clamped, unit)}
          </span>
        ) : (
          <span className="h-[13px]" aria-hidden="true" />
        )}
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel ?? label}
        aria-valuemin={0}
        aria-valuemax={255}
        aria-valuenow={clamped}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={handleKeyDown}
        style={{ touchAction: 'none' }}
        className={`relative ${heightClass} w-full min-w-[48px] rounded-lg bg-[#0f0f10] border cursor-ns-resize flex justify-center py-3 ${
          dragging
            ? 'border-[rgba(217,146,46,0.65)]'
            : 'border-[rgba(237,237,237,0.08)] hover:border-[rgba(237,237,237,0.18)]'
        }`}
      >
        <div className="relative h-full w-2.5 rounded bg-[#232325] overflow-hidden">
          {showLag ? (
            <div
              className="absolute inset-x-0 bottom-0 opacity-25"
              style={{ height: `${ratio * 100}%`, backgroundColor: fillColor }}
            />
          ) : null}
          <div
            className="absolute inset-x-0 bottom-0"
            style={{ height: `${actualRatio * 100}%`, backgroundColor: fillColor }}
          />
        </div>
        <div
          className="pointer-events-none absolute left-1.5 right-1.5 h-5 -mb-2.5 rounded bg-[#e8e6e0] border border-[#141415] flex items-center justify-center"
          style={{ bottom: `calc(12px + (100% - 24px) * ${ratio})` }}
        >
          <span className="h-[2px] w-4 rounded bg-[#171717]" />
        </div>
      </div>

      {showTape ? (
        <div className="scribble-strip w-full px-1 py-1 text-center text-[12px] truncate">
          <div>{label}</div>
          {sublabel ? (
            <div className="font-mono-num text-[11px] text-[#525252] leading-tight">
              {sublabel}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="text-center text-xs text-[#a1a1a6] truncate w-full">{label}</div>
      )}
    </div>
  );
}
