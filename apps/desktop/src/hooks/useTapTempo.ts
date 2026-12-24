import { useRef, useState } from 'react';

/**
 * Reusable TAP BPM detector (averages the last 6 tap intervals, resets after 2.5 s idle).
 */
export function useTapTempo(onMeasured?: (bpm: number) => void) {
  const tapsRef = useRef<number[]>([]);
  const [bpm, setBpm] = useState<number | null>(null);

  const tap = () => {
    const now = performance.now();
    const prev = tapsRef.current;
    if (prev.length > 0 && now - prev[prev.length - 1] > 2500) {
      tapsRef.current = [now];
      setBpm(null);
      return;
    }
    const next = [...prev, now].slice(-7);
    tapsRef.current = next;
    if (next.length >= 2) {
      let total = 0;
      for (let i = 1; i < next.length; i++) {
        total += next[i] - next[i - 1];
      }
      const avgMs = total / (next.length - 1);
      const measured = Math.max(24, Math.min(300, Math.round(60000 / Math.max(150, avgMs))));
      setBpm(measured);
      onMeasured?.(measured);
    }
  };

  const reset = () => {
    tapsRef.current = [];
    setBpm(null);
  };

  return { bpm, tap, reset };
}
