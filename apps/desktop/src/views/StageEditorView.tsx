import { useRef, useState } from 'react';
import { FolderOpen, Plus, Save, Trash2 } from 'lucide-react';
import { isTauriRuntime, type ConsoleConnection } from '../client';
import { NumericInput } from '../components/NumericInput';
import { Stage3DPreview } from '../components/Stage3DPreview';
import type {
  ConsoleSnapshot,
  EngineCommand,
  FixturePlacement,
  StageSupport,
  SupportKind,
} from '../types';

interface StageEditorViewProps {
  snapshot: ConsoleSnapshot;
  connection: ConsoleConnection;
  onCommand: (cmd: EngineCommand) => void;
}

const SUPPORT_LABELS: Record<SupportKind, string> = {
  tripod: '三腳架橫桿',
  truss: '桁架 (Truss)',
  floor: '地面底座',
};

export function StageEditorView({ snapshot, connection, onCommand }: StageEditorViewProps) {
  const { stage, show, outputChannels } = snapshot.engine;
  const [selectedFixtureId, setSelectedFixtureId] = useState<string>(show.patch[0]?.id ?? '');
  const [notice, setNotice] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const selectedFixture =
    show.patch.find((p) => p.id === selectedFixtureId) ?? show.patch[0] ?? null;

  const placement: FixturePlacement | null = selectedFixture
    ? (stage.placements.find((pl) => pl.fixtureId === selectedFixture.id) ?? {
        fixtureId: selectedFixture.id,
        x: 0,
        y: 2.8,
        z: 0,
        yawDeg: 0,
        pitchDeg: 0,
        visible: true,
      })
    : null;

  const updatePlacement = (patchFields: Partial<FixturePlacement>) => {
    if (!placement) return;
    onCommand({
      type: 'upsertFixturePlacement',
      placement: { ...placement, ...patchFields },
    });
  };

  const batchSetVisibility = (predicate: (idx: number) => boolean) => {
    show.patch.forEach((p, idx) => {
      const current = stage.placements.find((pl) => pl.fixtureId === p.id) ?? {
        fixtureId: p.id,
        x: ((idx % 4) - 1.5) * 1.4,
        y: 2.8,
        z: 0,
        yawDeg: 0,
        pitchDeg: 0,
        visible: true,
      };
      onCommand({
        type: 'upsertFixturePlacement',
        placement: { ...current, visible: predicate(idx) },
      });
    });
  };

  const addSupport = (kind: SupportKind) => {
    const idx = stage.supports.length + 1;
    const support: StageSupport =
      kind === 'tripod'
        ? {
            id: `tripod-${Date.now()}`,
            name: `三腳架 ${idx}`,
            kind: 'tripod',
            x: 0,
            y: 0,
            z: 0.5,
            rotationYDeg: 0,
            width: 1.5,
            height: 2.9,
          }
        : kind === 'truss'
          ? {
              id: `truss-${Date.now()}`,
              name: `Truss ${idx}`,
              kind: 'truss',
              x: 0,
              y: 4.5,
              z: -2,
              rotationYDeg: 0,
              width: 8,
              height: 4.5,
            }
          : {
              id: `floor-${Date.now()}`,
              name: `地燈座 ${idx}`,
              kind: 'floor',
              x: 0,
              y: 0,
              z: -2,
              rotationYDeg: 0,
              width: 0.8,
              height: 0.1,
            };
    onCommand({ type: 'upsertStageSupport', support });
  };

  const handleSaveStage = async () => {
    setNotice(null);
    const res = await connection.saveSplitWithDialog('stage', 'club-stage.dmxstage.json');
    if (res.ok) setNotice(`已另存 3D 舞台檔：${res.path}`);
    else if (res.error) setNotice(res.error);
  };

  const handleImportStage = async () => {
    setNotice(null);
    if (isTauriRuntime()) {
      const res = await connection.loadProjectFileWithDialog();
      if (res.ok) setNotice('已匯入 3D 舞台場景檔。');
      else if (res.error) setNotice(res.error);
      return;
    }
    importInputRef.current?.click();
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = await connection.importAnyText(text);
    if (res.ok) setNotice(`已匯入：${file.name}`);
    else setNotice(res.error ?? '匯入 3D 場景失敗。');
    e.target.value = '';
  };

  return (
    <div className="flex flex-col gap-4 p-4 max-w-[1600px] mx-auto w-full">
      <div className="surface-card p-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-[#ededed]">3D 舞台場景編輯器</h2>
          <button
            type="button"
            onClick={() => onCommand({ type: 'applyStagePreset', preset: 'tripod-4' })}
            className="h-8 px-3 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] hover:bg-[#2d2d30] cursor-pointer"
          >
            套用：社團三腳架 4 燈
          </button>
          <button
            type="button"
            onClick={() => onCommand({ type: 'applyStagePreset', preset: 'dual-truss' })}
            className="h-8 px-3 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] hover:bg-[#2d2d30] cursor-pointer"
          >
            套用：雙層 Truss
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleImportStage()}
            className="h-8 px-3 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.12)] text-[#ededed] text-xs inline-flex items-center gap-1.5 hover:bg-[#2d2d30] cursor-pointer"
          >
            <FolderOpen size={14} strokeWidth={1.5} />
            匯入 3D 場景
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handleImportFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={handleSaveStage}
            className="h-8 px-3 rounded-md bg-[#ededed] text-[#141415] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save size={14} strokeWidth={1.5} />
            另存 3D 場景（.dmxstage.json）
          </button>
        </div>
      </div>

      {notice ? (
        <div className="rounded-lg bg-[rgba(76,195,138,0.14)] border border-[rgba(76,195,138,0.4)] px-4 py-2 text-xs text-[#ededed]">
          {notice}
        </div>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.3fr)_minmax(380px,1fr)] gap-4">
        <Stage3DPreview
          stage={stage}
          patch={show.patch}
          library={show.fixtureLibrary}
          channels={outputChannels}
          heightClass="h-[460px]"
        />

        <div className="flex flex-col gap-4 min-w-0">
          {/* Fixture Placement Controls */}
          <section className="surface-card p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#ededed]">燈具自由擺放與顯示</h3>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => batchSetVisibility((idx) => idx < 4)}
                  className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[11px] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                >
                  僅前 4 燈
                </button>
                <button
                  type="button"
                  onClick={() => batchSetVisibility(() => true)}
                  className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[11px] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                >
                  全顯示
                </button>
                <button
                  type="button"
                  onClick={() => batchSetVisibility(() => false)}
                  className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[11px] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                >
                  全隱藏
                </button>
              </div>
            </div>
            {show.patch.length === 0 ? (
              <p className="text-xs text-[#85858b]">尚未 Patch 任何燈具，請先到「燈庫與 Patch」新增。</p>
            ) : (
              <>
                <select
                  value={selectedFixture?.id ?? ''}
                  onChange={(e) => setSelectedFixtureId(e.target.value)}
                  className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2.5 text-sm text-[#ededed]"
                >
                  {show.patch.map((p) => {
                    const pl = stage.placements.find((x) => x.fixtureId === p.id);
                    const hidden = pl?.visible === false;
                    return (
                      <option key={p.id} value={p.id}>
                        {p.name}（位址 {p.address}）{hidden ? ' — 隱藏' : ''}
                      </option>
                    );
                  })}
                </select>

                {placement ? (
                  <div className="grid grid-cols-1 gap-2.5 text-xs">
                    <label className="inline-flex items-center gap-2 text-[#ededed] cursor-pointer select-none py-0.5">
                      <input
                        type="checkbox"
                        checked={placement.visible !== false}
                        onChange={(e) => updatePlacement({ visible: e.target.checked })}
                        className="accent-[#d9922e] h-4 w-4 cursor-pointer"
                      />
                      <span>在 3D 舞台場景中顯示這顆燈具</span>
                    </label>
                    {(
                      [
                        { key: 'x', label: '左右位置 X (m)', min: -7, max: 7, step: 0.1 },
                        { key: 'y', label: '高度 Y (m)', min: 0.1, max: 6.5, step: 0.1 },
                        { key: 'z', label: '前後位置 Z (m)', min: -5, max: 5, step: 0.1 },
                        { key: 'yawDeg', label: '水平轉角 Yaw (°)', min: -180, max: 180, step: 2 },
                        { key: 'pitchDeg', label: '俯仰角 Pitch (°)', min: -180, max: 180, step: 2 },
                      ] as const
                    ).map((field) => (
                      <div key={field.key} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#a1a1a6]">{field.label}</span>
                          <NumericInput
                            value={placement[field.key]}
                            min={field.min}
                            max={field.max}
                            step={field.step}
                            decimals={field.step < 1 ? 1 : 0}
                            ariaLabel={field.label}
                            title={field.label}
                            className="w-20"
                            onCommit={(next) => updatePlacement({ [field.key]: next })}
                          />
                        </div>
                        <input
                          type="range"
                          min={field.min}
                          max={field.max}
                          step={field.step}
                          value={placement[field.key]}
                          onChange={(e) => updatePlacement({ [field.key]: Number(e.target.value) })}
                          onWheel={(e) => {
                            e.preventDefault();
                            const mult = e.shiftKey ? 5 : 1;
                            const delta = e.deltaY < 0 ? field.step * mult : -field.step * mult;
                            const next = Math.max(
                              field.min,
                              Math.min(field.max, Number((placement[field.key] + delta).toFixed(field.step < 1 ? 1 : 0))),
                            );
                            updatePlacement({ [field.key]: next });
                          }}
                          className="w-full accent-[#d9922e] cursor-pointer"
                        />
                      </div>
                    ))}
                    <p className="text-[11px] text-[#85858b]">
                      提示：高度設為 0.1–0.3 m 並將 Pitch 設為 ±180°，即可模擬地板往上打的光束；滑桿與數值框皆支援滾輪微調（按住 Shift 為 5×）。
                    </p>
                  </div>
                ) : null}
              </>
            )}
          </section>

          {/* Supports Editor (Tripods with T-bars, Trusses, Floor Stands) */}
          <section className="surface-card p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#ededed]">支架與橫桿</h3>
              <div className="flex flex-wrap gap-1">
                {(['tripod', 'truss', 'floor'] as SupportKind[]).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => addSupport(kind)}
                    className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-xs text-[#ededed] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={12} strokeWidth={1.5} />
                    {SUPPORT_LABELS[kind]}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2 max-h-[240px] overflow-y-auto pr-1">
              {stage.supports.map((sup) => (
                <div
                  key={sup.id}
                  className="rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] p-2.5 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#ededed]">
                      {sup.name}（{SUPPORT_LABELS[sup.kind]}）
                    </span>
                    <button
                      type="button"
                      onClick={() => onCommand({ type: 'deleteStageSupport', support_id: sup.id })}
                      className="h-6 w-6 inline-flex items-center justify-center rounded text-[#85858b] hover:text-[#e5484d] cursor-pointer"
                      title="移除支架"
                    >
                      <Trash2 size={13} strokeWidth={1.5} />
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                    {(
                      [
                        { key: 'x', label: 'X', step: 0.1 },
                        { key: 'z', label: 'Z', step: 0.1 },
                        { key: 'height', label: '高', step: 0.1 },
                        { key: 'width', label: '桿寬', step: 0.1 },
                      ] as const
                    ).map((f) => (
                      <label key={f.key} className="flex flex-col gap-0.5 text-[#85858b]">
                        <span>{f.label}</span>
                        <NumericInput
                          value={sup[f.key]}
                          min={f.key === 'height' || f.key === 'width' ? 0.1 : -12}
                          max={12}
                          step={f.step}
                          decimals={1}
                          ariaLabel={`${sup.name} ${f.label}`}
                          title={`${sup.name} ${f.label}`}
                          onCommit={(next) =>
                            onCommand({
                              type: 'upsertStageSupport',
                              support: { ...sup, [f.key]: next },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
