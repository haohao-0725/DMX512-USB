import { useEffect, useRef, useState } from 'react';

interface HoldButtonProps {
  label: string;
  holdingLabel?: string;
  holdMs?: number;
  size?: 'md' | 'sm' | 'xs';
  onConfirm: () => void;
  className?: string;
  icon?: React.ReactNode;
}

/**
 * Press-and-hold safety button to prevent accidental stage clears on live consoles.
 */
export function HoldButton({
  label,
  holdingLabel = '按住確認中',
  holdMs = 700,
  size = 'md',
  onConfirm,
  className = '',
  icon,
}: HoldButtonProps) {
  const [progress, setProgress] = useState(0);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number | null>(null);
  const firedRef = useRef(false);

  const stop = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    startRef.current = null;
    firedRef.current = false;
    setProgress(0);
  };

  useEffect(() => stop, []);

  const tick = (now: number) => {
    if (startRef.current === null) return;
    const ratio = Math.min(1, (now - startRef.current) / holdMs);
    setProgress(ratio);
    if (ratio >= 1 && !firedRef.current) {
      firedRef.current = true;
      onConfirm();
      stop();
      return;
    }
    rafRef.current = requestAnimationFrame(tick);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    firedRef.current = false;
    startRef.current = performance.now();
    rafRef.current = requestAnimationFrame(tick);
  };

  const sizeClass =
    size === 'xs'
      ? 'h-7 min-h-[28px] px-2.5 text-[11px] rounded-md'
      : size === 'sm'
        ? 'h-8 min-h-[32px] px-3 text-xs rounded-lg'
        : 'min-h-[40px] px-4 text-sm rounded-lg';

  return (
    <button
      type="button"
      onPointerDown={handlePointerDown}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      style={{ touchAction: 'none' }}
      className={`relative overflow-hidden select-none border border-[rgba(237,237,237,0.12)] bg-[#232325] text-[#ededed] hover:bg-[#2b2b2e] transition-colors font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${sizeClass} ${className}`}
    >
      <span
        className="pointer-events-none absolute inset-y-0 left-0 bg-[rgba(229,72,77,0.32)]"
        style={{ width: `${progress * 100}%` }}
      />
      <span className="relative inline-flex items-center gap-1.5 whitespace-nowrap">
        {icon}
        {progress > 0 ? holdingLabel : label}
      </span>
    </button>
  );
}
