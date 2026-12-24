import { useEffect, useRef, useState } from 'react';

interface NumericInputProps {
  value: number;
  onCommit: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  title?: string;
  ariaLabel?: string;
  className?: string;
  suffix?: string;
}

/**
 * Draft-buffered numeric input designed for lighting consoles:
 * - Allows natural highlight/clear/typing without server WebSocket updates overwriting keystrokes.
 * - Commits on blur or Enter (and swallows Enter so forms/cue triggers never fire accidentally).
 * - Supports mouse wheel fine adjustment (hold Shift for 5x step).
 */
export function NumericInput({
  value,
  onCommit,
  min,
  max,
  step = 1,
  decimals,
  title,
  ariaLabel,
  className = '',
  suffix,
}: NumericInputProps) {
  const autoDecimals = decimals ?? (step < 0.1 ? 2 : step < 1 ? 1 : 0);
  const formatVal = (n: number) => (Number.isFinite(n) ? n.toFixed(autoDecimals) : '0');

  const [draft, setDraft] = useState<string>(() => formatVal(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(formatVal(value));
    }
  }, [value, autoDecimals]);

  const clamp = (n: number) => {
    let out = n;
    if (min !== undefined) out = Math.max(min, out);
    if (max !== undefined) out = Math.min(max, out);
    return Number(out.toFixed(autoDecimals));
  };

  const commitText = (raw: string) => {
    const parsed = Number(raw.trim());
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      setDraft(formatVal(value));
      return;
    }
    const clamped = clamp(parsed);
    setDraft(formatVal(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLInputElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const mult = e.shiftKey ? 5 : 1;
    const delta = e.deltaY < 0 ? step * mult : -step * mult;
    const base = focusedRef.current && Number.isFinite(Number(draft)) ? Number(draft) : value;
    const next = clamp(base + delta);
    setDraft(formatVal(next));
    onCommit(next);
  };

  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        title={title ? `${title}（支援滾輪微調，Shift+滾輪 5×）` : '支援滾輪微調，Shift+滾輪 5×'}
        aria-label={ariaLabel}
        onFocus={(e) => {
          focusedRef.current = true;
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          focusedRef.current = false;
          commitText(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            commitText(draft);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setDraft(formatVal(value));
            e.currentTarget.blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            const mult = e.shiftKey ? 5 : 1;
            const delta = e.key === 'ArrowUp' ? step * mult : -step * mult;
            const base = Number.isFinite(Number(draft)) ? Number(draft) : value;
            const next = clamp(base + delta);
            setDraft(formatVal(next));
            onCommit(next);
          }
        }}
        onWheel={handleWheel}
        className="w-full h-7 rounded bg-[#232325] border border-[rgba(237,237,237,0.12)] px-1.5 text-xs font-mono-num text-[#ededed] focus:outline-none focus:border-[#d9922e]"
      />
      {suffix ? <span className="text-[11px] text-[#85858b] shrink-0">{suffix}</span> : null}
    </span>
  );
}
