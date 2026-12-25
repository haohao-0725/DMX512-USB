import { useEffect, useState } from 'react';
import { FixtureIcon } from './FixtureIcon';
import type { FixtureDefinition, PatchedFixture } from '../types';

interface FixturePreviewStripProps {
  patch: PatchedFixture[];
  library: FixtureDefinition[];
  channels: number[];
  selectedFixtureIds: string[];
  multiSelectMode: boolean;
  onToggleMultiMode: () => void;
  onSelectFixture: (id: string, mode: 'single' | 'toggle' | 'range', orderedIds: string[]) => void;
  onSetSelection: (ids: string[]) => void;
}

const COLOR_WHEEL_HEX: { max: number; hex: string }[] = [
  { max: 9, hex: '#f5f5f0' },
  { max: 19, hex: '#e04848' },
  { max: 29, hex: '#3b7ddd' },
  { max: 39, hex: '#38a860' },
  { max: 49, hex: '#e6c645' },
  { max: 59, hex: '#e08030' },
];

function slotAt(channels: number[], address: number, offset: number): number {
  const index = address - 1 + (offset - 1);
  return channels[index] ?? 0;
}

/** Computes a crisp visual strobe gate (0 or 1) synced with wall time. */
function strobeGate(nowMs: number, strobeRaw: number, isBeam: boolean): number {
  if (isBeam) {
    if (strobeRaw < 4) return 0; // shutter closed
    const isStrobe = (strobeRaw >= 4 && strobeRaw <= 103) || (strobeRaw >= 108 && strobeRaw <= 250);
    if (!isStrobe) return 1; // open steady
    const hz = strobeRaw <= 103 ? 1 + ((strobeRaw - 4) / 99) * 14 : 6 + ((strobeRaw - 108) / 142) * 10;
    const periodMs = 1000 / hz;
    return nowMs % periodMs < periodMs * 0.45 ? 1 : 0.04;
  }
  if (strobeRaw < 8) return 1;
  const hz = 1 + ((strobeRaw - 8) / 247) * 15;
  const periodMs = 1000 / hz;
  return nowMs % periodMs < periodMs * 0.45 ? 1 : 0.04;
}

/**
 * Main visual moment of the console: live fixture output strip with multi-select support.
 */
export function FixturePreviewStrip({
  patch,
  library,
  channels,
  selectedFixtureIds,
  multiSelectMode,
  onToggleMultiMode,
  onSelectFixture,
  onSetSelection,
}: FixturePreviewStripProps) {
  const defMap = new Map(library.map((d) => [d.id, d]));
  const selectedSet = new Set(selectedFixtureIds);

  const washes = patch.filter((p) => defMap.get(p.fixtureId)?.category === 'wash');
  const pars = patch.filter((p) => defMap.get(p.fixtureId)?.category === 'par');
  const movingHeads = patch.filter((p) => defMap.get(p.fixtureId)?.category === 'moving-head');
  const extras = patch.filter((p) => {
    const cat = defMap.get(p.fixtureId)?.category;
    return cat !== 'wash' && cat !== 'par' && cat !== 'moving-head';
  });

  const orderedIds = [...washes, ...pars, ...movingHeads, ...extras].map((p) => p.id);

  // Only tick a visual strobe animation frame when at least one fixture actively strobes.
  const anyStrobing = patch.some((p) => {
    const cat = defMap.get(p.fixtureId)?.category;
    if (cat === 'wash') return slotAt(channels, p.address, 2) >= 8;
    if (cat === 'par') return slotAt(channels, p.address, 6) >= 8;
    if (cat === 'moving-head') {
      const s = slotAt(channels, p.address, 7);
      return (s >= 4 && s <= 103) || (s >= 108 && s <= 250);
    }
    return false;
  });

  const [strobeNow, setStrobeNow] = useState(0);
  useEffect(() => {
    if (!anyStrobing) return;
    let raf = 0;
    const step = (ts: number) => {
      setStrobeNow(ts);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [anyStrobing]);

  const handleClick = (id: string, e: React.MouseEvent) => {
    if (e.shiftKey) {
      onSelectFixture(id, 'range', orderedIds);
    } else if (multiSelectMode || e.ctrlKey || e.metaKey) {
      onSelectFixture(id, 'toggle', orderedIds);
    } else {
      onSelectFixture(id, 'single', orderedIds);
    }
  };

  const renderWash = (p: PatchedFixture) => {
    const dim = slotAt(channels, p.address, 1);
    const strobe = slotAt(channels, p.address, 2);
    const gate = strobe >= 8 ? strobeGate(strobeNow, strobe, false) : 1;
    const alpha = (dim / 255) * gate;
    const selected = selectedSet.has(p.id);
    return (
      <button
        key={p.id}
        type="button"
        onClick={(e) => handleClick(p.id, e)}
        className={`flex flex-col items-center gap-1.5 rounded-lg p-2 border cursor-pointer min-w-[68px] ${
          selected
            ? 'bg-[#232325] border-[#d9922e]'
            : 'bg-[#141415] border-[rgba(237,237,237,0.08)] hover:border-[rgba(237,237,237,0.18)]'
        }`}
      >
        <div
          className="h-7 w-full rounded border border-[rgba(237,237,237,0.1)] flex items-center justify-center"
          style={{
            backgroundColor: `rgba(238, 210, 152, ${Math.max(0.05, alpha)})`,
          }}
        >
          {strobe >= 8 ? (
            <span className="font-mono-num text-[11px] text-[#141415] bg-[rgba(232,230,224,0.85)] px-1 rounded">
              S
            </span>
          ) : null}
        </div>
        <div className="scribble-strip w-full px-1 py-0.5 text-[11px] flex items-center justify-center gap-1 min-w-0">
          <FixtureIcon
            icon={p.icon}
            defIcon={defMap.get(p.fixtureId)?.icon}
            category={defMap.get(p.fixtureId)?.category}
            size={12}
            className="shrink-0 opacity-75"
          />
          <span className="truncate">{p.name}</span>
        </div>
        <span className="font-mono-num text-[11px] text-[#85858b]">{p.address}</span>
      </button>
    );
  };

  const renderPar = (p: PatchedFixture) => {
    const baseDim = slotAt(channels, p.address, 1) / 255;
    const strobe = slotAt(channels, p.address, 6);
    const gate = strobe >= 8 ? strobeGate(strobeNow, strobe, false) : 1;
    const dim = baseDim * gate;
    const r = slotAt(channels, p.address, 2);
    const g = slotAt(channels, p.address, 3);
    const b = slotAt(channels, p.address, 4);
    const w = slotAt(channels, p.address, 5);
    const selected = selectedSet.has(p.id);
    const discrete = defMap.get(p.fixtureId)?.emitterType === 'discrete-rgbw';

    return (
      <button
        key={p.id}
        type="button"
        onClick={(e) => handleClick(p.id, e)}
        className={`flex flex-col items-center gap-1.5 rounded-lg p-2 border cursor-pointer min-w-[78px] ${
          selected
            ? 'bg-[#232325] border-[#d9922e]'
            : 'bg-[#141415] border-[rgba(237,237,237,0.08)] hover:border-[rgba(237,237,237,0.18)]'
        }`}
      >
        {discrete ? (
          <div className="h-7 w-full rounded bg-[#0f0f10] border border-[rgba(237,237,237,0.08)] flex items-center justify-around px-1">
            <span
              className="h-3 w-3 rounded-full border border-[rgba(255,255,255,0.12)]"
              style={{ backgroundColor: `rgba(224, 72, 72, ${Math.max(0.08, (r / 255) * dim)})` }}
            />
            <span
              className="h-3 w-3 rounded-full border border-[rgba(255,255,255,0.12)]"
              style={{ backgroundColor: `rgba(56, 168, 96, ${Math.max(0.08, (g / 255) * dim)})` }}
            />
            <span
              className="h-3 w-3 rounded-full border border-[rgba(255,255,255,0.12)]"
              style={{ backgroundColor: `rgba(59, 125, 221, ${Math.max(0.08, (b / 255) * dim)})` }}
            />
            <span
              className="h-3 w-3 rounded-full border border-[rgba(255,255,255,0.12)]"
              style={{
                backgroundColor: `rgba(245, 245, 238, ${Math.max(0.08, (w / 255) * dim)})`,
              }}
            />
          </div>
        ) : (
          <div
            className="h-7 w-full rounded border border-[rgba(237,237,237,0.1)]"
            style={{
              backgroundColor: `rgba(${Math.min(255, r + w)}, ${Math.min(255, g + w)}, ${Math.min(255, b + w)}, ${Math.max(0.05, dim)})`,
            }}
          />
        )}
        <div className="scribble-strip w-full px-1 py-0.5 text-[11px] flex items-center justify-center gap-1 min-w-0">
          <FixtureIcon
            icon={p.icon}
            defIcon={defMap.get(p.fixtureId)?.icon}
            category={defMap.get(p.fixtureId)?.category}
            size={12}
            className="shrink-0 opacity-75"
          />
          <span className="truncate">{p.name}</span>
        </div>
        <span className="font-mono-num text-[11px] text-[#85858b]">{p.address}</span>
      </button>
    );
  };

  const renderBeamOrOther = (p: PatchedFixture) => {
    const def = defMap.get(p.fixtureId);
    const isMoving = def?.category === 'moving-head';
    const pan = isMoving ? slotAt(channels, p.address, 1) / 255 : 0.5;
    const tilt = isMoving ? slotAt(channels, p.address, 3) / 255 : 0.5;
    const baseDim = isMoving
      ? slotAt(channels, p.address, 6) / 255
      : slotAt(channels, p.address, 1) / 255;
    const strobe = isMoving ? slotAt(channels, p.address, 7) : 0;
    const gate = isMoving ? strobeGate(strobeNow, strobe, true) : 1;
    const dim = baseDim * gate;
    const colorRaw = isMoving ? slotAt(channels, p.address, 8) : 0;
    const wheel = COLOR_WHEEL_HEX.find((c) => colorRaw <= c.max)?.hex ?? '#e8e6e0';
    const selected = selectedSet.has(p.id);

    return (
      <button
        key={p.id}
        type="button"
        onClick={(e) => handleClick(p.id, e)}
        className={`flex flex-col items-center gap-1.5 rounded-lg p-2 border cursor-pointer min-w-[92px] ${
          selected
            ? 'bg-[#232325] border-[#d9922e]'
            : 'bg-[#141415] border-[rgba(237,237,237,0.08)] hover:border-[rgba(237,237,237,0.18)]'
        }`}
      >
        <div className="relative h-7 w-full rounded bg-[#0f0f10] border border-[rgba(237,237,237,0.08)] overflow-hidden">
          <div className="absolute inset-x-0 top-1/2 h-px bg-[rgba(237,237,237,0.08)]" />
          <div className="absolute inset-y-0 left-1/2 w-px bg-[rgba(237,237,237,0.08)]" />
          <span
            className="absolute h-3 w-3 -ml-1.5 -mt-1.5 rounded-full border border-[#141415]"
            style={{
              left: `${12 + pan * 76}%`,
              top: `${20 + tilt * 60}%`,
              backgroundColor: dim > 0.02 ? wheel : '#3f3f46',
              opacity: Math.max(0.35, dim),
            }}
          />
        </div>
        <div className="scribble-strip w-full px-1 py-0.5 text-[11px] flex items-center justify-center gap-1 min-w-0">
          <FixtureIcon
            icon={p.icon}
            defIcon={defMap.get(p.fixtureId)?.icon}
            category={defMap.get(p.fixtureId)?.category}
            size={12}
            className="shrink-0 opacity-75"
          />
          <span className="truncate">{p.name}</span>
        </div>
        <span className="font-mono-num text-[11px] text-[#85858b]">{p.address}</span>
      </button>
    );
  };

  return (
    <section className="surface-card p-4" aria-label="燈具即時輸出預覽">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-[#ededed]">燈具即時輸出</h2>
          <span className="font-mono-num text-xs text-[#85858b]">
            已選 {selectedFixtureIds.length} / {patch.length} 顆
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={multiSelectMode}
            onClick={onToggleMultiMode}
            className={`h-7 px-2.5 rounded-md border text-xs cursor-pointer ${
              multiSelectMode
                ? 'bg-[rgba(217,146,46,0.18)] border-[#d9922e] text-[#ededed]'
                : 'bg-[#232325] border-[rgba(237,237,237,0.08)] text-[#a1a1a6]'
            }`}
          >
            {multiSelectMode ? '複選模式：開' : '複選模式'}
          </button>
          {pars.length > 0 ? (
            <>
              <button
                type="button"
                onClick={() => onSetSelection(pars.map((p) => p.id))}
                className="h-7 px-2 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.08)] text-xs text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
              >
                全選彩燈
              </button>
              <button
                type="button"
                onClick={() => onSetSelection(pars.filter((_, i) => i % 2 === 0).map((p) => p.id))}
                className="h-7 px-2 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.08)] text-xs text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
              >
                彩燈單數
              </button>
              <button
                type="button"
                onClick={() => onSetSelection(pars.filter((_, i) => i % 2 === 1).map((p) => p.id))}
                className="h-7 px-2 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.08)] text-xs text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
              >
                彩燈雙數
              </button>
            </>
          ) : null}
          {washes.length > 0 ? (
            <button
              type="button"
              onClick={() => onSetSelection(washes.map((p) => p.id))}
              className="h-7 px-2 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.08)] text-xs text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
            >
              全選面光
            </button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-4">
        {washes.length > 0 ? (
          <div className="flex flex-col gap-2">
            <span className="text-xs text-[#a1a1a6]">面光燈</span>
            <div className="flex flex-wrap gap-2">{washes.map(renderWash)}</div>
          </div>
        ) : null}

        {pars.length > 0 ? (
          <div className="flex flex-col gap-2">
            <span className="text-xs text-[#a1a1a6]">RGBW 彩燈（分區固定色燈珠）</span>
            <div className="flex flex-wrap gap-2">{pars.map(renderPar)}</div>
          </div>
        ) : null}

        {movingHeads.length > 0 ? (
          <div className="flex flex-col gap-2">
            <span className="text-xs text-[#a1a1a6]">搖頭燈 / Beam</span>
            <div className="flex flex-wrap gap-2">{movingHeads.map(renderBeamOrOther)}</div>
          </div>
        ) : null}

        {extras.length > 0 ? (
          <div className="flex flex-col gap-2">
            <span className="text-xs text-[#a1a1a6]">頻閃 / 調光 / 其他</span>
            <div className="flex flex-wrap gap-2">{extras.map(renderBeamOrOther)}</div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
