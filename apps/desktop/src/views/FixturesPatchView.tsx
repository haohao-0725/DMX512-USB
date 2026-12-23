import { useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import type {
  ChannelDef,
  ChannelRole,
  ConsoleSnapshot,
  EmitterType,
  FixtureCategory,
  FixtureDefinition,
} from '../types';

interface FixturesPatchViewProps {
  snapshot: ConsoleSnapshot;
  sendChecked: (cmd: Parameters<import('../client').ConsoleConnection['sendCommandChecked']>[0]) => Promise<{
    ok: boolean;
    error?: string;
  }>;
}

const ROLES: ChannelRole[] = [
  'dimmer',
  'strobe',
  'red',
  'green',
  'blue',
  'white',
  'amber',
  'uv',
  'pan',
  'pan_fine',
  'tilt',
  'tilt_fine',
  'pt_speed',
  'color_wheel',
  'color_macro',
  'gobo',
  'prism',
  'prism_rot',
  'frost',
  'focus',
  'zoom',
  'speed',
  'macro',
  'control',
  'generic',
];

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function FixturesPatchView({ snapshot, sendChecked }: FixturesPatchViewProps) {
  const { show } = snapshot.engine;
  const totalChannels = show.patch.reduce((acc, p) => acc + p.channelCount, 0);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Add patch form
  const [patchId, setPatchId] = useState('custom-1');
  const [patchName, setPatchName] = useState('新燈具 1');
  const [patchFixtureId, setPatchFixtureId] = useState(
    show.fixtureLibrary[0]?.id ?? 'generic-wash-2ch',
  );
  const [patchAddress, setPatchAddress] = useState(totalChannels + 1);
  const [editingAddress, setEditingAddress] = useState<Record<string, string>>({});

  // Custom fixture editor
  const [defId, setDefId] = useState('custom-par-6ch');
  const [defManufacturer, setDefManufacturer] = useState('Custom');
  const [defModel, setDefModel] = useState('自訂燈具 6ch');
  const [defCategory, setDefCategory] = useState<FixtureCategory>('par');
  const [defEmitter, setDefEmitter] = useState<EmitterType>('discrete-rgbw');
  const [defChannels, setDefChannels] = useState<ChannelDef[]>([
    { index: 1, name: '亮度', role: 'dimmer', default: 0, htp: true },
    { index: 2, name: '紅', role: 'red', default: 0, htp: true },
  ]);

  const clearNotices = () => {
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handleAddPatch = async (e: React.FormEvent) => {
    e.preventDefault();
    clearNotices();
    const def = show.fixtureLibrary.find((f) => f.id === patchFixtureId);
    const mode = def?.modes[0];
    if (!def || !mode) {
      setErrorMsg('找不到所選燈具定義。');
      return;
    }
    const res = await sendChecked({
      type: 'addPatch',
      item: {
        id: slugify(patchId) || `fixture-${Date.now()}`,
        name: patchName.trim() || patchId,
        fixtureId: def.id,
        modeName: mode.name,
        universe: 1,
        address: Number(patchAddress),
        channelCount: mode.channels.length,
      },
    });
    if (!res.ok) {
      setErrorMsg(res.error ?? '新增 Patch 失敗。');
    } else {
      setStatusMsg(`已新增「${patchName}」於位址 ${patchAddress}。`);
      setPatchAddress(Math.min(512, Number(patchAddress) + mode.channels.length));
      setPatchId(`custom-${show.patch.length + 2}`);
      setPatchName(`新燈具 ${show.patch.length + 2}`);
    }
  };

  const handleSaveFixture = async (e: React.FormEvent) => {
    e.preventDefault();
    clearNotices();
    const cleanId = slugify(defId);
    if (!cleanId) {
      setErrorMsg('燈庫 ID 僅允許小寫英數與連字號。');
      return;
    }
    const fixture: FixtureDefinition = {
      schemaVersion: 1,
      id: cleanId,
      manufacturer: defManufacturer.trim(),
      model: defModel.trim(),
      category: defCategory,
      emitterType: defEmitter,
      modes: [
        {
          name: `${defChannels.length}CH`,
          channels: defChannels.map((ch, idx) => ({
            ...ch,
            index: idx + 1,
          })),
        },
      ],
    };
    const res = await sendChecked({ type: 'upsertFixtureDef', fixture });
    if (!res.ok) {
      setErrorMsg(res.error ?? '儲存燈庫失敗。');
    } else {
      setStatusMsg(`已儲存燈庫「${fixture.model}」（${fixture.id}）。`);
      setPatchFixtureId(fixture.id);
    }
  };

  const handleExportFixture = (def: FixtureDefinition) => {
    const blob = new Blob([JSON.stringify(def, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${def.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const loadDefIntoEditor = (def: FixtureDefinition) => {
    setDefId(def.id);
    setDefManufacturer(def.manufacturer);
    setDefModel(def.model);
    setDefCategory(def.category);
    setDefEmitter(def.emitterType);
    setDefChannels(def.modes[0]?.channels.map((c) => ({ ...c })) ?? []);
  };

  return (
    <div className="flex flex-col gap-4 p-4 max-w-[1600px] mx-auto w-full">
      {errorMsg ? (
        <div className="rounded-lg bg-[rgba(229,72,77,0.16)] border border-[rgba(229,72,77,0.45)] px-4 py-2.5 text-sm text-[#ededed]">
          {errorMsg}
        </div>
      ) : null}
      {statusMsg ? (
        <div className="rounded-lg bg-[rgba(76,195,138,0.14)] border border-[rgba(76,195,138,0.4)] px-4 py-2.5 text-sm text-[#ededed]">
          {statusMsg}
        </div>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.25fr)_minmax(380px,1fr)] gap-4">
        {/* Patch Table */}
        <section className="surface-card p-4 flex flex-col gap-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#ededed]">Patch 位址配置</h2>
              <p className="font-mono-num text-xs text-[#85858b] mt-0.5">
                {show.patch.length} 顆燈具 · 總佔用 {totalChannels} / 512 ch
              </p>
            </div>
            <div className="w-40 h-2 rounded bg-[#0f0f10] border border-[rgba(237,237,237,0.08)] overflow-hidden">
              <div
                className="h-full bg-[#d9922e]"
                style={{ width: `${Math.min(100, (totalChannels / 512) * 100)}%` }}
              />
            </div>
          </div>

          <form
            onSubmit={handleAddPatch}
            className="grid grid-cols-1 sm:grid-cols-[1fr_1.1fr_1.2fr_90px_auto] gap-2 items-end bg-[#141415] border border-[rgba(237,237,237,0.08)] rounded-lg p-3"
          >
            <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
              <span>燈具名稱</span>
              <input
                value={patchName}
                onChange={(e) => setPatchName(e.target.value)}
                className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2.5 text-sm text-[#ededed]"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
              <span>ID</span>
              <input
                value={patchId}
                onChange={(e) => setPatchId(e.target.value)}
                className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2.5 text-sm font-mono-num text-[#ededed]"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
              <span>燈庫</span>
              <select
                value={patchFixtureId}
                onChange={(e) => setPatchFixtureId(e.target.value)}
                className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-sm text-[#ededed]"
              >
                {show.fixtureLibrary.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.model}（{f.modes[0]?.channels.length ?? 0}ch）
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
              <span>起始位址</span>
              <input
                type="number"
                min={1}
                max={512}
                value={patchAddress}
                onChange={(e) => setPatchAddress(Number(e.target.value))}
                className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2.5 text-sm font-mono-num text-[#ededed]"
                required
              />
            </label>
            <button
              type="submit"
              className="h-9 px-3 rounded-md bg-[#ededed] text-[#141415] text-sm font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#d6d6d8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus size={16} strokeWidth={1.5} />
              加入
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[rgba(237,237,237,0.08)] text-xs text-[#85858b]">
                  <th className="py-2 pr-3 font-medium">燈具</th>
                  <th className="py-2 pr-3 font-medium">燈庫</th>
                  <th className="py-2 pr-3 font-medium">位址範圍</th>
                  <th className="py-2 pr-3 font-medium">變更起始位址</th>
                  <th className="py-2 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {show.patch.map((p) => {
                  const def = show.fixtureLibrary.find((f) => f.id === p.fixtureId);
                  const draftVal = editingAddress[p.id] ?? String(p.address);
                  return (
                    <tr
                      key={p.id}
                      className="border-b border-[rgba(237,237,237,0.06)] hover:bg-[#1e1e20]"
                    >
                      <td className="py-2 pr-3">
                        <span className="scribble-strip px-1.5 py-0.5 text-xs">{p.name}</span>
                      </td>
                      <td className="py-2 pr-3 text-[#a1a1a6] text-xs">{def?.model ?? p.fixtureId}</td>
                      <td className="py-2 pr-3 font-mono-num text-xs text-[#ededed]">
                        U{p.universe} · {p.address}–{p.address + p.channelCount - 1}（{p.channelCount}ch）
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={512}
                            value={draftVal}
                            onChange={(e) =>
                              setEditingAddress((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            className="w-16 h-7 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-xs font-mono-num text-[#ededed]"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              clearNotices();
                              const res = await sendChecked({
                                type: 'updatePatchAddress',
                                id: p.id,
                                universe: p.universe,
                                address: Number(draftVal),
                              });
                              if (!res.ok) setErrorMsg(res.error ?? '更新位址失敗。');
                              else setStatusMsg(`已將「${p.name}」移至位址 ${draftVal}。`);
                            }}
                            className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-xs text-[#ededed] hover:bg-[#2f2f32] transition-colors cursor-pointer"
                          >
                            套用
                          </button>
                        </div>
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            clearNotices();
                            const res = await sendChecked({ type: 'removePatch', id: p.id });
                            if (!res.ok) setErrorMsg(res.error ?? '刪除失敗。');
                          }}
                          className="h-7 w-7 inline-flex items-center justify-center rounded text-[#a1a1a6] hover:text-[#e5484d] hover:bg-[rgba(229,72,77,0.14)] transition-colors cursor-pointer"
                          title="移除此 Patch 燈具"
                        >
                          <Trash2 size={15} strokeWidth={1.5} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Fixture Library + Custom Editor */}
        <div className="flex flex-col gap-4 min-w-0">
          <section className="surface-card p-4 flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-[#ededed]">燈庫清單</h2>
            <div className="flex flex-col gap-2">
              {show.fixtureLibrary.map((def) => (
                <div
                  key={def.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#ededed] truncate">{def.model}</div>
                    <div className="font-mono-num text-xs text-[#85858b] truncate">
                      {def.id} · {def.modes[0]?.channels.length ?? 0}ch · {def.emitterType}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => loadDefIntoEditor(def)}
                      className="h-8 px-2.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-xs text-[#ededed] hover:bg-[#2f2f32] cursor-pointer"
                    >
                      載入編輯
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportFixture(def)}
                      className="h-8 w-8 inline-flex items-center justify-center rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                      title="匯出 JSON"
                    >
                      <Download size={15} strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        clearNotices();
                        const res = await sendChecked({
                          type: 'deleteFixtureDef',
                          fixture_id: def.id,
                        });
                        if (!res.ok) setErrorMsg(res.error ?? '無法刪除燈庫。');
                      }}
                      className="h-8 w-8 inline-flex items-center justify-center rounded text-[#a1a1a6] hover:text-[#e5484d] hover:bg-[rgba(229,72,77,0.14)] cursor-pointer"
                      title="刪除燈庫"
                    >
                      <Trash2 size={15} strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <form onSubmit={handleSaveFixture} className="surface-card p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#ededed]">新增 / 編輯燈庫</h2>
              <button
                type="button"
                onClick={() =>
                  setDefChannels((prev) => [
                    ...prev,
                    {
                      index: prev.length + 1,
                      name: `軌道 ${prev.length + 1}`,
                      role: 'generic',
                      default: 0,
                    },
                  ])
                }
                className="h-8 px-2.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-xs text-[#ededed] inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus size={14} strokeWidth={1.5} />
                新增軌道
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
                <span>燈庫 ID（小寫英數 -）</span>
                <input
                  value={defId}
                  onChange={(e) => setDefId(e.target.value)}
                  className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2.5 text-sm font-mono-num text-[#ededed]"
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
                <span>型號名稱</span>
                <input
                  value={defModel}
                  onChange={(e) => setDefModel(e.target.value)}
                  className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2.5 text-sm text-[#ededed]"
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
                <span>類別</span>
                <select
                  value={defCategory}
                  onChange={(e) => setDefCategory(e.target.value as FixtureCategory)}
                  className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-sm text-[#ededed]"
                >
                  <option value="wash">wash</option>
                  <option value="par">par</option>
                  <option value="moving-head">moving-head</option>
                  <option value="strobe">strobe</option>
                  <option value="dimmer">dimmer</option>
                  <option value="other">other</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
                <span>光源型態</span>
                <select
                  value={defEmitter}
                  onChange={(e) => setDefEmitter(e.target.value as EmitterType)}
                  className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-sm text-[#ededed]"
                >
                  <option value="single-color">single-color</option>
                  <option value="discrete-rgbw">discrete-rgbw</option>
                  <option value="mixed-rgb">mixed-rgb</option>
                  <option value="discharge-beam">discharge-beam</option>
                </select>
              </label>
            </div>

            <div className="flex flex-col gap-1.5 max-h-60 overflow-y-auto pr-1">
              {defChannels.map((ch, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-[28px_1fr_118px_64px_32px] gap-1.5 items-center"
                >
                  <span className="font-mono-num text-xs text-[#85858b] text-right">
                    {idx + 1}
                  </span>
                  <input
                    value={ch.name}
                    onChange={(e) =>
                      setDefChannels((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                      )
                    }
                    className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-2 text-xs text-[#ededed]"
                    required
                  />
                  <select
                    value={ch.role}
                    onChange={(e) =>
                      setDefChannels((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, role: e.target.value as ChannelRole } : item,
                        ),
                      )
                    }
                    className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1 text-xs text-[#ededed]"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    max={255}
                    value={ch.default}
                    onChange={(e) =>
                      setDefChannels((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, default: Number(e.target.value) } : item,
                        ),
                      )
                    }
                    className="h-8 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1.5 text-xs font-mono-num text-[#ededed]"
                  />
                  <button
                    type="button"
                    disabled={defChannels.length <= 1}
                    onClick={() =>
                      setDefChannels((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="h-8 w-8 inline-flex items-center justify-center rounded text-[#85858b] hover:text-[#e5484d] disabled:opacity-30 cursor-pointer"
                  >
                    <Trash2 size={14} strokeWidth={1.5} />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="submit"
              className="h-10 rounded-lg bg-[#ededed] text-[#141415] text-sm font-medium hover:bg-[#d6d6d8] transition-colors cursor-pointer"
            >
              儲存燈庫定義
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
