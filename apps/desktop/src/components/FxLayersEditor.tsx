import { Plus, Trash2 } from 'lucide-react';
import {
  FX_KIND_LABELS,
  type FixtureGroup,
  type FxConfig,
  type FxKind,
  type PatchedFixture,
} from '../types';
import { NumericInput } from './NumericInput';

interface FxLayersEditorProps {
  layers: FxConfig[];
  groups: FixtureGroup[];
  patch: PatchedFixture[];
  measuredBpm?: number | null;
  onChange: (next: FxConfig[]) => void;
}

const FX_HELP_TEXT: Record<FxKind, string> = {
  static_color: '固定單色／定光：只調整亮度與顏色 A，不會隨時間變化。',
  color_cycle: '彩虹循環：依 BPM 速度繞行色相環；相位差 0 = 同步，1 = 流水波浪。',
  color_alt: '雙色交替：依 BPM 在顏色 A / B 間來回切換；相位差 0.5 = 奇偶錯開。',
  dimmer_pulse: '亮度呼吸：依 BPM 做柔和亮暗波浪；相位差 0 = 同步，0.5 = 交錯起伏。',
  strobe_burst: '頻閃爆閃：依爆閃頻率（Hz）在顏色 A / B 間快速閃爍，僅此效果會爆閃。',
  pan_tilt_sweep: '搖頭畫圓：依 BPM 讓 Beam 畫圓掃動；雙燈相位差 0.5 = 反向對稱。',
};

function msToBpm(ms: number): number {
  return Math.max(20, Math.min(400, Math.round(60000 / Math.max(150, ms))));
}

function bpmToMs(bpm: number): number {
  return Math.max(150, Math.min(10000, Math.round(60000 / Math.max(20, Math.min(400, bpm)))));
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
    speedMs: 500, // 120 BPM
    phaseSpread: 0.5,
    colorA: [255, 110, 0, 20],
    colorB: [0, 200, 255, 0],
    intensity: 255,
    strobeHz: 5,
  };
}

/**
 * Multi-layer FX stack editor showing ONLY controls relevant to each effect type,
 * using BPM for rhythmic speeds and plain descriptions for phase offset.
 */
export function FxLayersEditor({
  layers,
  groups,
  patch,
  measuredBpm,
  onChange,
}: FxLayersEditorProps) {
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
        <div className="flex flex-col gap-2 max-h-[270px] overflow-y-auto pr-0.5">
          {layers.map((layer, idx) => {
            const usesColorA = layer.kind !== 'pan_tilt_sweep';
            const usesColorB = layer.kind === 'color_alt' || layer.kind === 'strobe_burst';
            const usesBpm =
              layer.kind === 'color_cycle' ||
              layer.kind === 'color_alt' ||
              layer.kind === 'dimmer_pulse' ||
              layer.kind === 'pan_tilt_sweep';
            const usesPhase = layer.kind !== 'static_color';
            const usesStrobeHz = layer.kind === 'strobe_burst';
            const bpm = msToBpm(layer.speedMs);

            return (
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
                  {usesColorA ? (
                    <input
                      type="color"
                      value={rgbwToHex(layer.colorA)}
                      onChange={(e) =>
                        updateLayer(idx, { colorA: hexToRgbw(e.target.value, layer.colorA[3]) })
                      }
                      title="顏色 A"
                      className="h-7 w-7 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] cursor-pointer shrink-0"
                    />
                  ) : null}
                  {usesColorB ? (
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

                <p className="text-[11px] text-[#85858b] leading-snug">{FX_HELP_TEXT[layer.kind]}</p>

                <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                  {usesBpm ? (
                    <label className="flex flex-col gap-0.5 text-[#85858b]">
                      <span className="flex items-center justify-between gap-1">
                        <span>速度 BPM</span>
                        {measuredBpm ? (
                          <button
                            type="button"
                            onClick={() => updateLayer(idx, { speedMs: bpmToMs(measuredBpm) })}
                            className="text-[10px] text-[#d9922e] hover:underline cursor-pointer"
                            title={`套用測得的 ${measuredBpm} BPM`}
                          >
                            套用 {measuredBpm}
                          </button>
                        ) : null}
                      </span>
                      <NumericInput
                        value={bpm}
                        min={20}
                        max={400}
                        step={1}
                        decimals={0}
                        title={`速度 BPM（約 ${layer.speedMs} ms / 週期）`}
                        onCommit={(nextBpm) => updateLayer(idx, { speedMs: bpmToMs(nextBpm) })}
                      />
                    </label>
                  ) : null}

                  {usesStrobeHz ? (
                    <label className="flex flex-col gap-0.5 text-[#85858b]">
                      <span>爆閃頻率 Hz</span>
                      <NumericInput
                        value={layer.strobeHz}
                        min={0.5}
                        max={20}
                        step={0.5}
                        decimals={1}
                        title="每秒閃爍次數 (Hz)"
                        onCommit={(nextHz) => updateLayer(idx, { strobeHz: nextHz })}
                      />
                    </label>
                  ) : null}

                  {usesPhase ? (
                    <label className="flex flex-col gap-0.5 text-[#85858b]">
                      <span>燈間相位差</span>
                      <NumericInput
                        value={layer.phaseSpread}
                        min={0}
                        max={1}
                        step={0.1}
                        decimals={1}
                        title="0 = 全部同步，0.5 = 錯開半拍，1 = 均分整輪流水"
                        onCommit={(nextPhase) => updateLayer(idx, { phaseSpread: nextPhase })}
                      />
                    </label>
                  ) : null}

                  <label className="flex flex-col gap-0.5 text-[#85858b]">
                    <span>最大亮度</span>
                    <NumericInput
                      value={layer.intensity}
                      min={0}
                      max={255}
                      step={5}
                      decimals={0}
                      title="0–255 輸出亮度上限"
                      onCommit={(nextInt) => updateLayer(idx, { intensity: nextInt })}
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
            );
          })}
        </div>
      )}
    </div>
  );
}
