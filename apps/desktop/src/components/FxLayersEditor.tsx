import { Plus, Trash2 } from 'lucide-react';
import {
  FX_KIND_LABELS,
  type FixtureGroup,
  type FxConfig,
  type FxKind,
  type PatchedFixture,
} from '../types';

interface FxLayersEditorProps {
  layers: FxConfig[];
  groups: FixtureGroup[];
  patch: PatchedFixture[];
  onChange: (next: FxConfig[]) => void;
}

function rgbwToHex([r, g, b]: [number, number, number, number]): string {
  const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function hexToRgbw(hex: string, alphaW: number): [number, number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b, alphaW];
}

export function makeDefaultFxLayer(): FxConfig {
  return {
    kind: 'color_alt',
    targetFixtureIds: [],
    speedMs: 1200,
    phaseSpread: 0.5,
    colorA: [255, 110, 0, 20],
    colorB: [0, 200, 255, 0],
    intensity: 255,
    strobeHz: 5,
  };
}

/**
 * Multi-layer FX stack editor allowing one Cue to drive independent lighting behaviors
 * simultaneously (e.g. odd pars pulsing amber, even pars cyan, washes breathing, beams sweeping).
 */
export function FxLayersEditor({ layers, groups, patch, onChange }: FxLayersEditorProps) {
  const updateLayer = (index: number, partial: Partial<FxConfig>) => {
    onChange(layers.map((item, i) => (i === index ? { ...item, ...partial } : item)));
  };

  const removeLayer = (index: number) => {
    onChange(layers.filter((_, i) => i !== index));
  };

  const applyGroupToLayer = (index: number, groupFixtureIds: string[]) => {
    const cur = layers[index].targetFixtureIds;
    const allIn = groupFixtureIds.every((id) => cur.includes(id));
    const next = allIn
      ? cur.filter((id) => !groupFixtureIds.includes(id))
      : Array.from(new Set([...cur, ...groupFixtureIds]));
    updateLayer(index, { targetFixtureIds: next });
  };

  const toggleFixture = (index: number, fixtureId: string) => {
    const cur = layers[index].targetFixtureIds;
    const next = cur.includes(fixtureId)
      ? cur.filter((id) => id !== fixtureId)
      : [...cur, fixtureId];
    updateLayer(index, { targetFixtureIds: next });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-[#85858b]">
          效果層（由上而下疊加，共 {layers.length} 層）
        </span>
        <button
          type="button"
          onClick={() => onChange([...layers, makeDefaultFxLayer()])}
          className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.12)] text-[11px] text-[#ededed] inline-flex items-center gap-1 cursor-pointer hover:bg-[#2d2d30]"
        >
          <Plus size={12} strokeWidth={1.5} />
          新增效果層
        </button>
      </div>

      {layers.length === 0 ? (
        <div className="rounded bg-[#141415] border border-[rgba(237,237,237,0.08)] px-2.5 py-2 text-[11px] text-[#85858b]">
          尚未加入 FX 層（此 Cue 將只切換靜態場景）。
        </div>
      ) : (
        <div className="flex flex-col gap-2 max-h-[240px] overflow-y-auto pr-0.5">
          {layers.map((layer, idx) => (
            <div
              key={idx}
              className="rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] p-2.5 flex flex-col gap-2"
            >
              <div className="flex items-center gap-1.5">
                <span className="font-mono-num text-[11px] text-[#85858b] shrink-0">
                  L{idx + 1}
                </span>
                <select
                  value={layer.kind}
                  onChange={(e) => updateLayer(idx, { kind: e.target.value as FxKind })}
                  className="h-7 flex-1 min-w-0 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-1.5 text-xs text-[#ededed]"
                >
                  {(Object.keys(FX_KIND_LABELS) as FxKind[]).map((k) => (
                    <option key={k} value={k}>
                      {FX_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
                <input
                  type="color"
                  value={rgbwToHex(layer.colorA)}
                  onChange={(e) => updateLayer(idx, { colorA: hexToRgbw(e.target.value, layer.colorA[3]) })}
                  title="顏色 A"
                  className="h-7 w-7 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] cursor-pointer shrink-0"
                />
                {layer.kind === 'color_alt' || layer.kind === 'strobe_burst' ? (
                  <input
                    type="color"
                    value={rgbwToHex(layer.colorB)}
                    onChange={(e) =>
                      updateLayer(idx, { colorB: hexToRgbw(e.target.value, layer.colorB[3]) })
                    }
                    title="顏色 B"
                    className="h-7 w-7 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] cursor-pointer shrink-0"
                  />
                ) : null}
                <button
                  type="button"
                  onClick={() => removeLayer(idx)}
                  className="h-7 w-7 inline-flex items-center justify-center rounded text-[#85858b] hover:text-[#e5484d] cursor-pointer shrink-0"
                  title="移除此層"
                >
                  <Trash2 size={13} strokeWidth={1.5} />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                <label className="flex flex-col gap-0.5 text-[#85858b]">
                  <span>速度 ms</span>
                  <input
                    type="number"
                    min={200}
                    step={100}
                    value={layer.speedMs}
                    onChange={(e) => updateLayer(idx, { speedMs: Number(e.target.value) })}
                    className="h-7 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[#85858b]">
                  <span>相位差</span>
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.1}
                    value={layer.phaseSpread}
                    onChange={(e) => updateLayer(idx, { phaseSpread: Number(e.target.value) })}
                    className="h-7 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[#85858b]">
                  <span>亮度</span>
                  <input
                    type="number"
                    min={0}
                    max={255}
                    value={layer.intensity}
                    onChange={(e) => updateLayer(idx, { intensity: Number(e.target.value) })}
                    className="h-7 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[#85858b]">
                  <span>爆閃 Hz</span>
                  <input
                    type="number"
                    min={0.5}
                    max={20}
                    step={0.5}
                    value={layer.strobeHz}
                    onChange={(e) => updateLayer(idx, { strobeHz: Number(e.target.value) })}
                    className="h-7 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-1.5 font-mono-num text-[#ededed]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[10px] text-[#85858b] mr-0.5">
                  目標{layer.targetFixtureIds.length === 0 ? '（全燈）' : `（${layer.targetFixtureIds.length} 顆）`}:
                </span>
                <button
                  type="button"
                  onClick={() => updateLayer(idx, { targetFixtureIds: [] })}
                  className={`h-6 px-1.5 rounded text-[10px] border cursor-pointer ${
                    layer.targetFixtureIds.length === 0
                      ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
                      : 'bg-[#19191b] border-[rgba(237,237,237,0.08)] text-[#85858b]'
                  }`}
                >
                  全部
                </button>
                {groups.map((g) => {
                  const allSelected =
                    g.fixtureIds.length > 0 &&
                    g.fixtureIds.every((id) => layer.targetFixtureIds.includes(id));
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => applyGroupToLayer(idx, g.fixtureIds)}
                      className={`h-6 px-1.5 rounded text-[10px] border inline-flex items-center gap-1 cursor-pointer ${
                        allSelected
                          ? 'bg-[rgba(217,146,46,0.16)] border-[#d9922e] text-[#ededed]'
                          : 'bg-[#19191b] border-[rgba(237,237,237,0.08)] text-[#a1a1a6]'
                      }`}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: g.colorHex ?? '#85858b' }}
                      />
                      {g.name}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-1">
                {patch.map((p) => {
                  const on = layer.targetFixtureIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleFixture(idx, p.id)}
                      className={`h-5 px-1.5 rounded text-[10px] border cursor-pointer ${
                        on
                          ? 'bg-[#232325] border-[#38bdf8] text-[#ededed]'
                          : 'bg-transparent border-[rgba(237,237,237,0.06)] text-[#85858b] hover:text-[#ededed]'
                      }`}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
