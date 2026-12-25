import { useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { isTauriRuntime, type ConsoleConnection } from '../client';
import { FixtureIcon, FixtureIconPicker } from '../components/FixtureIcon';
import { NumericInput } from '../components/NumericInput';
import {
  CHANNEL_ROLE_LABELS,
  EMITTER_TYPE_LABELS,
  FIXTURE_CATEGORY_LABELS,
  type ChannelDef,
  type ChannelRole,
  type ConsoleSnapshot,
  type EmitterType,
  type FixtureCategory,
  type FixtureDefinition,
  type FixtureMode,
  type PatchedFixture,
} from '../types';

interface FixturesPatchViewProps {
  snapshot: ConsoleSnapshot;
  connection: ConsoleConnection;
  sendChecked: (cmd: Parameters<ConsoleConnection['sendCommandChecked']>[0]) => Promise<{
    ok: boolean;
    error?: string;
  }>;
}

const ROLES = Object.keys(CHANNEL_ROLE_LABELS) as ChannelRole[];
const CATEGORIES = Object.keys(FIXTURE_CATEGORY_LABELS) as FixtureCategory[];
const EMITTERS = Object.keys(EMITTER_TYPE_LABELS) as EmitterType[];
const UNIVERSE_LEN = 512;

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function buildOccupied(patch: PatchedFixture[], universe: number): (PatchedFixture | null)[] {
  const slots: (PatchedFixture | null)[] = new Array(UNIVERSE_LEN).fill(null);
  for (const p of patch) {
    if (p.universe !== universe) continue;
    const start = Math.max(0, p.address - 1);
    const end = Math.min(UNIVERSE_LEN, start + p.channelCount);
    for (let i = start; i < end; i++) slots[i] = p;
  }
  return slots;
}

function findFirstFreeAddress(
  patch: PatchedFixture[],
  channelCount: number,
  universe: number,
): number | null {
  if (channelCount <= 0 || channelCount > UNIVERSE_LEN) return null;
  const occupied = buildOccupied(patch, universe);
  let run = 0;
  for (let i = 0; i < UNIVERSE_LEN; i++) {
    if (!occupied[i]) {
      run += 1;
      if (run === channelCount) return i + 1 - channelCount + 1;
    } else {
      run = 0;
    }
  }
  return null;
}

function findAfterLastAddress(
  patch: PatchedFixture[],
  channelCount: number,
  universe: number,
): number | null {
  let maxEnd = 0;
  for (const p of patch) {
    if (p.universe !== universe) continue;
    const end = p.address + p.channelCount - 1;
    if (end > maxEnd) maxEnd = end;
  }
  const candidate = maxEnd + 1;
  return candidate + channelCount - 1 <= UNIVERSE_LEN ? candidate : null;
}

function findFreeSpans(
  patch: PatchedFixture[],
  universe: number,
): { start: number; end: number }[] {
  const occupied = buildOccupied(patch, universe);
  const spans: { start: number; end: number }[] = [];
  let start: number | null = null;
  for (let i = 0; i < UNIVERSE_LEN; i++) {
    if (!occupied[i] && start === null) start = i + 1;
    else if (occupied[i] && start !== null) {
      spans.push({ start, end: i });
      start = null;
    }
  }
  if (start !== null) spans.push({ start, end: UNIVERSE_LEN });
  return spans;
}

function defaultNamePrefix(def?: FixtureDefinition): string {
  if (!def) return '燈具';
  if (def.category === 'wash') return '面光';
  if (def.category === 'par') return '彩燈';
  if (def.category === 'moving-head') return 'Beam';
  if (def.category === 'strobe') return '頻閃';
  if (def.category === 'dimmer') return '調光';
  return def.model.replace(/\s*\d+\s*ch$/i, '').trim() || '燈具';
}

function defaultIdPrefix(def?: FixtureDefinition): string {
  if (!def) return 'fixture';
  if (def.category === 'wash') return 'wash';
  if (def.category === 'par') return 'par';
  if (def.category === 'moving-head') return 'beam';
  if (def.category === 'strobe') return 'strobe';
  if (def.category === 'dimmer') return 'dimmer';
  return slugify(def.id) || 'fixture';
}

function pickUniqueId(usedIds: Set<string>, prefix: string): string {
  const base = slugify(prefix) || 'fixture';
  for (let n = 1; n < 10_000; n++) {
    const candidate = `${base}-${n}`;
    if (!usedIds.has(candidate)) return candidate;
  }
  return `${base}-${Date.now()}`;
}

function pickNextNumberForPrefix(existingNames: string[], prefix: string): number {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}\\s*(\\d+)$`);
  const used = new Set<number>();
  for (const name of existingNames) {
    const m = name.trim().match(re);
    if (m) used.add(Number(m[1]));
  }
  for (let n = 1; n < 10_000; n++) {
    if (!used.has(n)) return n;
  }
  return 1;
}

const EDITOR_TEMPLATES: {
  label: string;
  fixture: () => Omit<FixtureDefinition, 'schemaVersion' | 'kind'>;
}[] = [
  {
    label: '2ch 面光',
    fixture: () => ({
      id: 'custom-wash-2ch',
      manufacturer: 'Generic',
      model: '自訂面光燈 2ch',
      category: 'wash',
      emitterType: 'single-color',
      icon: 'wash',
      modes: [
        {
          name: '2CH',
          channels: [
            { index: 1, name: '亮度', role: 'dimmer', default: 0, htp: true },
            { index: 2, name: '閃爍', role: 'strobe', default: 0, htp: false },
          ],
        },
      ],
    }),
  },
  {
    label: '8ch RGBW',
    fixture: () => ({
      id: 'custom-par-8ch',
      manufacturer: 'Generic',
      model: '自訂彩燈 8ch',
      category: 'par',
      emitterType: 'discrete-rgbw',
      icon: 'par-rgbw',
      modes: [
        {
          name: '8CH',
          channels: [
            { index: 1, name: '亮度', role: 'dimmer', default: 0, htp: true },
            { index: 2, name: '紅', role: 'red', default: 0, htp: true },
            { index: 3, name: '綠', role: 'green', default: 0, htp: true },
            { index: 4, name: '藍', role: 'blue', default: 0, htp: true },
            { index: 5, name: '白', role: 'white', default: 0, htp: true },
            { index: 6, name: '閃爍', role: 'strobe', default: 0, htp: false },
            { index: 7, name: '自動變色速度', role: 'speed', default: 0, htp: false },
            { index: 8, name: '變色巨集', role: 'color_macro', default: 0, htp: false },
          ],
        },
      ],
    }),
  },
  {
    label: '16ch Beam',
    fixture: () => ({
      id: 'custom-beam-16ch',
      manufacturer: 'Generic',
      model: '自訂 Beam 16ch',
      category: 'moving-head',
      emitterType: 'discharge-beam',
      icon: 'moving-beam',
      modes: [
        {
          name: '16CH',
          channels: [
            { index: 1, name: 'Pan', role: 'pan', default: 127, htp: false },
            { index: 2, name: 'Pan Fine', role: 'pan_fine', default: 0, htp: false },
            { index: 3, name: 'Tilt', role: 'tilt', default: 127, htp: false },
            { index: 4, name: 'Tilt Fine', role: 'tilt_fine', default: 0, htp: false },
            { index: 5, name: 'P/T 速度', role: 'pt_speed', default: 0, htp: false },
            { index: 6, name: '亮度', role: 'dimmer', default: 0, htp: true },
            { index: 7, name: '頻閃 / 快門', role: 'strobe', default: 0, htp: false },
            { index: 8, name: '色盤', role: 'color_wheel', default: 0, htp: false },
            { index: 9, name: '圖案盤', role: 'gobo', default: 0, htp: false },
            { index: 10, name: '稜鏡', role: 'prism', default: 0, htp: false },
            { index: 11, name: '稜鏡旋轉', role: 'prism_rot', default: 0, htp: false },
            { index: 12, name: '霧化', role: 'frost', default: 0, htp: false },
            { index: 13, name: '對焦', role: 'focus', default: 127, htp: false },
            { index: 14, name: '巨集', role: 'macro', default: 0, htp: false },
            { index: 15, name: '控制', role: 'control', default: 0, htp: false },
            { index: 16, name: '備用', role: 'generic', default: 0, htp: false },
          ],
        },
      ],
    }),
  },
  {
    label: '空白 1ch',
    fixture: () => ({
      id: 'custom-generic-1ch',
      manufacturer: 'Custom',
      model: '自訂裝置 1ch',
      category: 'other',
      emitterType: 'single-color',
      icon: 'generic',
      modes: [
        {
          name: '1CH',
          channels: [{ index: 1, name: '輸出', role: 'dimmer', default: 0, htp: true }],
        },
      ],
    }),
  },
];

export function FixturesPatchView({
  snapshot,
  connection,
  sendChecked,
}: FixturesPatchViewProps) {
  const { show } = snapshot.engine;
  const userFixtures = snapshot.userFixtures ?? [];
  const userFixtureIds = useMemo(() => new Set(userFixtures.map((f) => f.id)), [userFixtures]);
  const missingUserFixtures = useMemo(
    () => userFixtures.filter((uf) => !show.fixtureLibrary.some((sf) => sf.id === uf.id)),
    [userFixtures, show.fixtureLibrary],
  );
  const defMap = useMemo(
    () => new Map(show.fixtureLibrary.map((d) => [d.id, d])),
    [show.fixtureLibrary],
  );

  const totalChannels = useMemo(
    () => show.patch.reduce((acc, p) => acc + p.channelCount, 0),
    [show.patch],
  );
  const fixtureFileInputRef = useRef<HTMLInputElement>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Add patch form state
  const [rawFixtureId, setRawFixtureId] = useState(
    show.fixtureLibrary[0]?.id ?? 'generic-wash-2ch',
  );
  const selectedDef = defMap.get(rawFixtureId) ?? show.fixtureLibrary[0];
  const [rawModeName, setRawModeName] = useState<string>('');
  const selectedMode =
    selectedDef?.modes.find((m) => m.name === rawModeName) ?? selectedDef?.modes[0];
  const selectedChannelCount = selectedMode?.channels.length ?? 1;

  const [universe, setUniverse] = useState(1);
  const [namePrefixOverride, setNamePrefixOverride] = useState<string | null>(null);
  const namePrefix = namePrefixOverride ?? defaultNamePrefix(selectedDef);
  const [batchCount, setBatchCount] = useState(1);
  const [autoStrategy, setAutoStrategy] = useState<'first-fit' | 'after-last'>('first-fit');
  const [manualAddress, setManualAddress] = useState<number | null>(null);
  const [showAdvancedAdd, setShowAdvancedAdd] = useState(false);
  const [customIdOverride, setCustomIdOverride] = useState('');

  const firstFitAddr = useMemo(
    () => findFirstFreeAddress(show.patch, selectedChannelCount, universe),
    [show.patch, selectedChannelCount, universe],
  );
  const afterLastAddr = useMemo(
    () => findAfterLastAddress(show.patch, selectedChannelCount, universe),
    [show.patch, selectedChannelCount, universe],
  );
  const autoAddr =
    autoStrategy === 'first-fit'
      ? (firstFitAddr ?? afterLastAddr)
      : (afterLastAddr ?? firstFitAddr);
  const effectiveStartAddress = manualAddress ?? autoAddr ?? 1;
  const hasGapOpportunity =
    firstFitAddr !== null && afterLastAddr !== null && firstFitAddr < afterLastAddr;

  // Occupancy bar state
  const freeSpans = useMemo(() => findFreeSpans(show.patch, universe), [show.patch, universe]);
  const [hoveredReadout, setHoveredReadout] = useState<string | null>(null);
  const [highlightedPatchId, setHighlightedPatchId] = useState<string | null>(null);

  // Batch preview computation (matches Rust core validation rules).
  const batchPreview = useMemo(() => {
    if (!selectedDef || !selectedMode) {
      return { items: [] as PatchedFixture[], error: '請先選擇燈庫定義' };
    }
    const count = Math.max(1, Math.min(64, Math.round(batchCount)));
    const usedIds = new Set(show.patch.map((p) => p.id));
    const existingNames = show.patch.map((p) => p.name);
    const occupied = buildOccupied(show.patch, universe);
    const items: PatchedFixture[] = [];
    let error: string | null = null;
    let nextNum = pickNextNumberForPrefix(existingNames, namePrefix.trim() || '燈具');
    const idPrefix = defaultIdPrefix(selectedDef);

    for (let i = 0; i < count; i++) {
      const start = effectiveStartAddress + i * selectedChannelCount;
      const end = start + selectedChannelCount - 1;
      if (start < 1 || end > UNIVERSE_LEN) {
        error = `第 ${i + 1} 顆起始位址 ${start}–${end} 超出 512 通道上限`;
      } else if (!error) {
        for (let slot = start - 1; slot < end; slot++) {
          const hit = occupied[slot];
          if (hit) {
            error = `位址 ${slot + 1} 與「${hit.name}」（${hit.address}–${hit.address + hit.channelCount - 1}）重疊`;
            break;
          }
        }
      }

      const id =
        count === 1 && customIdOverride.trim()
          ? slugify(customIdOverride) || pickUniqueId(usedIds, idPrefix)
          : pickUniqueId(usedIds, idPrefix);
      if (count === 1 && customIdOverride.trim() && usedIds.has(id)) {
        error = `ID「${id}」已被其他燈具使用`;
      }
      usedIds.add(id);

      const cleanPrefix = namePrefix.trim() || defaultNamePrefix(selectedDef);
      const itemName = `${cleanPrefix} ${nextNum}`;
      nextNum += 1;
      items.push({
        id,
        name: itemName,
        fixtureId: selectedDef.id,
        modeName: selectedMode.name,
        universe,
        address: start,
        channelCount: selectedChannelCount,
      });
    }
    return { items, error };
  }, [
    selectedDef,
    selectedMode,
    batchCount,
    show.patch,
    universe,
    effectiveStartAddress,
    selectedChannelCount,
    namePrefix,
    customIdOverride,
  ]);

  // Inline table editing state
  const [editingAddress, setEditingAddress] = useState<Record<string, number>>({});
  const [editingMetaId, setEditingMetaId] = useState<string | null>(null);
  const [metaNameDraft, setMetaNameDraft] = useState('');
  const [metaIconDraft, setMetaIconDraft] = useState<string | undefined>(undefined);

  // Fixture library editor state
  const [defId, setDefId] = useState('custom-par-8ch');
  const [defManufacturer, setDefManufacturer] = useState('Generic');
  const [defModel, setDefModel] = useState('自訂彩燈 8ch');
  const [defCategory, setDefCategory] = useState<FixtureCategory>('par');
  const [defEmitter, setDefEmitter] = useState<EmitterType>('discrete-rgbw');
  const [defIcon, setDefIcon] = useState<string | undefined>('par-rgbw');
  const [defNotes, setDefNotes] = useState('');
  const [defModes, setDefModes] = useState<FixtureMode[]>([
    {
      name: '8CH',
      channels: [
        { index: 1, name: '亮度', role: 'dimmer', default: 0, htp: true },
        { index: 2, name: '紅', role: 'red', default: 0, htp: true },
      ],
    },
  ]);
  const [activeModeIdx, setActiveModeIdx] = useState(0);
  const safeModeIdx = Math.min(activeModeIdx, Math.max(0, defModes.length - 1));
  const activeMode = defModes[safeModeIdx] ?? defModes[0];

  const clearNotices = () => {
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handleAddPatch = async (e: React.FormEvent) => {
    e.preventDefault();
    clearNotices();
    if (!selectedDef || !selectedMode) {
      setErrorMsg('找不到所選燈具定義。');
      return;
    }
    if (batchPreview.error) {
      setErrorMsg(batchPreview.error);
      return;
    }
    const items = batchPreview.items;
    const res =
      items.length === 1
        ? await sendChecked({ type: 'addPatch', item: items[0] })
        : await sendChecked({ type: 'addPatchBatch', items });

    if (!res.ok) {
      setErrorMsg(res.error ?? '新增 Patch 失敗。');
    } else {
      const first = items[0];
      const last = items[items.length - 1];
      setStatusMsg(
        items.length === 1
          ? `已新增「${first.name}」於位址 ${first.address}–${first.address + first.channelCount - 1}。`
          : `已批次新增 ${items.length} 顆「${namePrefix}」（位址 ${first.address}–${last.address + last.channelCount - 1}）。`,
      );
      setManualAddress(null);
      setCustomIdOverride('');
      setBatchCount(1);
    }
  };

  const buildEditorFixture = (): FixtureDefinition | null => {
    const cleanId = slugify(defId);
    if (!cleanId) {
      setErrorMsg('燈庫 ID 僅允許小寫英數與連字號。');
      return null;
    }
    if (!defManufacturer.trim() || !defModel.trim()) {
      setErrorMsg('廠牌與型號名稱不可空白。');
      return null;
    }
    const sanitizedModes: FixtureMode[] = defModes.map((m, mIdx) => ({
      name: m.name.trim() || `${m.channels.length}CH-${mIdx + 1}`,
      channels: m.channels.map((ch, idx) => ({
        ...ch,
        index: idx + 1,
        name: ch.name.trim() || `軌道 ${idx + 1}`,
      })),
    }));
    const seen = new Set<string>();
    for (const m of sanitizedModes) {
      if (seen.has(m.name)) {
        setErrorMsg(`模式名稱「${m.name}」重複，請調整後再儲存。`);
        return null;
      }
      seen.add(m.name);
    }
    return {
      schemaVersion: 1,
      id: cleanId,
      manufacturer: defManufacturer.trim(),
      model: defModel.trim(),
      category: defCategory,
      emitterType: defEmitter,
      icon: defIcon,
      notes: defNotes.trim() || undefined,
      modes: sanitizedModes,
    };
  };

  const handleSaveFixture = async (saveToPersonal: boolean) => {
    clearNotices();
    const fixture = buildEditorFixture();
    if (!fixture) return;
    const res = await sendChecked({ type: 'upsertFixtureDef', fixture });
    if (!res.ok) {
      setErrorMsg(res.error ?? '儲存燈庫失敗。');
      return;
    }
    if (saveToPersonal) {
      const pRes = await sendChecked({ type: 'saveUserFixture', fixture });
      if (!pRes.ok) {
        setErrorMsg(pRes.error ?? '已儲存至本場次，但寫入個人燈庫失敗。');
        return;
      }
      setStatusMsg(`已儲存燈庫「${fixture.model}」至目前場次與本機個人燈庫。`);
    } else {
      setStatusMsg(`已儲存燈庫「${fixture.model}」（${fixture.id}）。`);
    }
    setRawFixtureId(fixture.id);
    setRawModeName(fixture.modes[0]?.name ?? '');
  };

  const handleImportFixture = async () => {
    clearNotices();
    if (isTauriRuntime()) {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const { invoke } = await import('@tauri-apps/api/core');
      const picked = await open({
        multiple: false,
        filters: [{ name: 'DMX 燈庫檔 (*.dmxfixture.json / *.json)', extensions: ['json'] }],
      });
      if (!picked || Array.isArray(picked)) return;
      try {
        await invoke('load_project_file', { path: picked });
        setStatusMsg('已匯入燈庫檔案。');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
      return;
    }
    fixtureFileInputRef.current?.click();
  };

  const handleImportFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    clearNotices();
    const text = await file.text();
    const res = await connection.importAnyText(text);
    if (res.ok) setStatusMsg(`已匯入「${file.name}」。`);
    else setErrorMsg(res.error ?? '匯入燈庫失敗。');
    e.target.value = '';
  };

  const handleExportFixture = async (def: FixtureDefinition) => {
    clearNotices();
    const res = await connection.saveFixtureWithDialog(def.id, def.id);
    if (res.ok) {
      setStatusMsg(`已匯出燈庫：${res.path ?? `${def.id}.dmxfixture.json`}`);
    } else if (res.error) {
      setErrorMsg(res.error);
    }
  };

  const loadDefIntoEditor = (def: FixtureDefinition) => {
    setDefId(def.id);
    setDefManufacturer(def.manufacturer);
    setDefModel(def.model);
    setDefCategory(def.category);
    setDefEmitter(def.emitterType);
    setDefIcon(def.icon);
    setDefNotes(def.notes ?? '');
    setDefModes(
      def.modes.map((m) => ({
        name: m.name,
        channels: m.channels.map((c) => ({ ...c })),
      })),
    );
    setActiveModeIdx(0);
  };

  const applyTemplate = (tpl: (typeof EDITOR_TEMPLATES)[number]) => {
    const f = tpl.fixture();
    setDefId(f.id);
    setDefManufacturer(f.manufacturer);
    setDefModel(f.model);
    setDefCategory(f.category);
    setDefEmitter(f.emitterType);
    setDefIcon(f.icon);
    setDefNotes('');
    setDefModes(f.modes.map((m) => ({ name: m.name, channels: m.channels.map((c) => ({ ...c })) })));
    setActiveModeIdx(0);
  };

  const updateActiveMode = (updater: (mode: FixtureMode) => FixtureMode) => {
    setDefModes((prev) => prev.map((m, idx) => (idx === safeModeIdx ? updater(m) : m)));
  };

  const startMetaEdit = (p: PatchedFixture) => {
    setEditingMetaId(p.id);
    setMetaNameDraft(p.name);
    setMetaIconDraft(p.icon);
  };

  const commitMetaEdit = async (p: PatchedFixture) => {
    clearNotices();
    const res = await sendChecked({
      type: 'updatePatchMeta',
      id: p.id,
      name: metaNameDraft.trim() || p.name,
      icon: metaIconDraft ?? null,
    });
    if (!res.ok) {
      setErrorMsg(res.error ?? '更新燈具名稱或圖示失敗。');
    } else {
      setEditingMetaId(null);
      setStatusMsg(`已更新「${metaNameDraft.trim() || p.name}」。`);
    }
  };

  const previewSpan = useMemo(() => {
    if (batchPreview.items.length === 0) return null;
    const start = batchPreview.items[0].address;
    const last = batchPreview.items[batchPreview.items.length - 1];
    const rawEnd = last.address + last.channelCount - 1;
    return {
      start: Math.max(1, start),
      end: Math.min(UNIVERSE_LEN, rawEnd),
      invalid: Boolean(batchPreview.error),
    };
  }, [batchPreview]);

  return (
    <div className="flex flex-col gap-4 p-4 max-w-[1600px] mx-auto w-full">
      <input
        ref={fixtureFileInputRef}
        type="file"
        accept=".json"
        onChange={handleImportFileInput}
        className="hidden"
      />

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

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.3fr)_minmax(400px,1fr)] gap-4">
        {/* Patch Table + 512 Occupancy Strip */}
        <section className="surface-card p-4 flex flex-col gap-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#ededed]">Patch 位址配置</h2>
              <p className="font-mono-num text-xs text-[#85858b] mt-0.5">
                {show.patch.length} 顆燈具 · U{universe} 已佔用 {totalChannels} / 512 ch
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#85858b]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#3a3a3f] border border-[rgba(237,237,237,0.18)]" />
                已佔用
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-[rgba(56,189,248,0.28)] border border-[#38bdf8]" />
                待加入預覽
              </span>
            </div>
          </div>

          {/* Interactive 1–512 channel occupancy bar */}
          <div className="flex flex-col gap-1.5">
            <div
              className="relative h-8 w-full rounded-md bg-[#0f0f10] border border-[rgba(237,237,237,0.1)] overflow-hidden"
              onMouseLeave={() => {
                setHoveredReadout(null);
                setHighlightedPatchId(null);
              }}
            >
              {/* Free spans (clickable to jump start address) */}
              {freeSpans.map((span) => {
                const len = span.end - span.start + 1;
                return (
                  <button
                    key={`free-${span.start}`}
                    type="button"
                    aria-label={`空位 ${span.start} 到 ${span.end}`}
                    onClick={() => setManualAddress(span.start)}
                    onMouseEnter={() => {
                      setHighlightedPatchId(null);
                      setHoveredReadout(`空位 · ${span.start}–${span.end}（${len}ch 可用，點擊填入起始位址）`);
                    }}
                    style={{
                      left: `${((span.start - 1) / UNIVERSE_LEN) * 100}%`,
                      width: `${(len / UNIVERSE_LEN) * 100}%`,
                    }}
                    className="absolute inset-y-0 hover:bg-[rgba(237,237,237,0.06)] cursor-pointer transition-colors"
                  />
                );
              })}

              {/* Occupied fixture blocks */}
              {show.patch
                .filter((p) => p.universe === universe)
                .map((p) => {
                  const isHi = highlightedPatchId === p.id;
                  const end = p.address + p.channelCount - 1;
                  return (
                    <div
                      key={p.id}
                      onMouseEnter={() => {
                        setHighlightedPatchId(p.id);
                        setHoveredReadout(`${p.name} · U${p.universe} · ${p.address}–${end}（${p.channelCount}ch）`);
                      }}
                      style={{
                        left: `${((p.address - 1) / UNIVERSE_LEN) * 100}%`,
                        width: `${Math.max(0.35, (p.channelCount / UNIVERSE_LEN) * 100)}%`,
                      }}
                      className={`absolute inset-y-0.5 rounded-[2px] border transition-colors ${
                        isHi
                          ? 'bg-[rgba(217,146,46,0.45)] border-[#d9922e] z-10'
                          : 'bg-[#323236] border-[rgba(237,237,237,0.16)]'
                      }`}
                    />
                  );
                })}

              {/* Planned batch add preview overlay */}
              {previewSpan ? (
                <div
                  style={{
                    left: `${((previewSpan.start - 1) / UNIVERSE_LEN) * 100}%`,
                    width: `${Math.max(0.4, ((previewSpan.end - previewSpan.start + 1) / UNIVERSE_LEN) * 100)}%`,
                  }}
                  className={`absolute inset-y-0 pointer-events-none border-x border-y z-20 ${
                    previewSpan.invalid
                      ? 'bg-[rgba(229,72,77,0.3)] border-[#e5484d]'
                      : 'bg-[rgba(56,189,248,0.22)] border-[#38bdf8]'
                  }`}
                />
              ) : null}
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono-num text-[#85858b]">
              <span>1</span>
              <span className="truncate px-2 text-[#a1a1a6]">
                {hoveredReadout ?? '滑過區塊查看位址；點擊空位可直接帶入起始位址'}
              </span>
              <span>512</span>
            </div>
          </div>

          {/* Add Patch Form (auto-address, auto-ID, batch count) */}
          <form
            onSubmit={handleAddPatch}
            className="flex flex-col gap-2.5 bg-[#141415] border border-[rgba(237,237,237,0.08)] rounded-lg p-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-[1.2fr_0.9fr_0.7fr_64px_88px_auto] gap-2 items-end">
              <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
                <span>燈庫</span>
                <select
                  value={selectedDef?.id ?? ''}
                  onChange={(e) => {
                    const nextDef = defMap.get(e.target.value);
                    setRawFixtureId(e.target.value);
                    setRawModeName(nextDef?.modes[0]?.name ?? '');
                    setNamePrefixOverride(null);
                    setManualAddress(null);
                  }}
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
                <span>名稱前綴</span>
                <input
                  value={namePrefix}
                  onChange={(e) => setNamePrefixOverride(e.target.value)}
                  className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2.5 text-sm text-[#ededed]"
                  required
                />
              </label>

              <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
                <span>模式</span>
                {selectedDef && selectedDef.modes.length > 1 ? (
                  <select
                    value={selectedMode?.name ?? ''}
                    onChange={(e) => {
                      setRawModeName(e.target.value);
                      setManualAddress(null);
                    }}
                    className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-sm text-[#ededed]"
                  >
                    {selectedDef.modes.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name}（{m.channels.length}ch）
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="h-9 rounded-md bg-[#19191b] border border-[rgba(237,237,237,0.08)] px-2.5 flex items-center font-mono-num text-xs text-[#a1a1a6]">
                    {selectedMode?.name ?? '-'}（{selectedChannelCount}ch）
                  </div>
                )}
              </label>

              <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
                <span>數量</span>
                <NumericInput
                  value={batchCount}
                  min={1}
                  max={64}
                  step={1}
                  ariaLabel="新增數量"
                  onCommit={(n) => setBatchCount(Math.round(n))}
                  className="w-full [&_input]:h-9 [&_input]:text-sm"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
                <span>起始位址</span>
                <NumericInput
                  value={effectiveStartAddress}
                  min={1}
                  max={512}
                  step={1}
                  ariaLabel="起始位址"
                  onCommit={(n) => setManualAddress(Math.round(n))}
                  className="w-full [&_input]:h-9 [&_input]:text-sm"
                />
              </label>

              <button
                type="submit"
                disabled={Boolean(batchPreview.error)}
                className="h-9 px-3 rounded-md bg-[#ededed] text-[#141415] text-sm font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#d6d6d8] disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus size={16} strokeWidth={1.5} />
                加入{batchCount > 1 ? ` ${batchCount}` : ''}
              </button>
            </div>

            {/* Smart address hints & collapsible advanced ID */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-[#85858b]">
                {batchPreview.error ? (
                  <span className="text-[#e5484d]">{batchPreview.error}</span>
                ) : (
                  <span className="font-mono-num text-[#a1a1a6]">
                    {batchPreview.items.length === 1
                      ? `將加入：${batchPreview.items[0].name}（${batchPreview.items[0].address}–${batchPreview.items[0].address + selectedChannelCount - 1}）`
                      : `將加入：${batchPreview.items[0].name} ～ ${batchPreview.items[batchPreview.items.length - 1].name}（${batchPreview.items[0].address}–${batchPreview.items[batchPreview.items.length - 1].address + selectedChannelCount - 1}）`}
                  </span>
                )}

                {hasGapOpportunity ? (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAutoStrategy('first-fit');
                        setManualAddress(null);
                      }}
                      className={`h-6 px-2 rounded border font-mono-num cursor-pointer ${
                        manualAddress === null && autoStrategy === 'first-fit'
                          ? 'bg-[rgba(217,146,46,0.16)] border-[#d9922e] text-[#ededed]'
                          : 'bg-[#19191b] border-[rgba(237,237,237,0.1)] text-[#a1a1a6] hover:text-[#ededed]'
                      }`}
                    >
                      補空位 {firstFitAddr}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAutoStrategy('after-last');
                        setManualAddress(null);
                      }}
                      className={`h-6 px-2 rounded border font-mono-num cursor-pointer ${
                        manualAddress === null && autoStrategy === 'after-last'
                          ? 'bg-[rgba(217,146,46,0.16)] border-[#d9922e] text-[#ededed]'
                          : 'bg-[#19191b] border-[rgba(237,237,237,0.1)] text-[#a1a1a6] hover:text-[#ededed]'
                      }`}
                    >
                      接尾端 {afterLastAddr}
                    </button>
                  </div>
                ) : null}

                {manualAddress !== null ? (
                  <button
                    type="button"
                    onClick={() => setManualAddress(null)}
                    className="h-6 px-2 rounded bg-[#19191b] border border-[rgba(237,237,237,0.12)] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                  >
                    回復自動（{autoAddr ?? 1}）
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => setShowAdvancedAdd((v) => !v)}
                className="inline-flex items-center gap-1 text-[#85858b] hover:text-[#ededed] cursor-pointer"
              >
                {showAdvancedAdd ? <ChevronDown size={14} strokeWidth={1.5} /> : <ChevronRight size={14} strokeWidth={1.5} />}
                進階選項
              </button>
            </div>

            {showAdvancedAdd ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[rgba(237,237,237,0.06)]">
                <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
                  <span>自訂 ID（僅單顆有效，留白自動產生）</span>
                  <input
                    value={customIdOverride}
                    disabled={batchCount > 1}
                    placeholder={batchPreview.items[0]?.id ?? 'auto'}
                    onChange={(e) => setCustomIdOverride(e.target.value)}
                    className="h-8 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2.5 text-xs font-mono-num text-[#ededed] disabled:opacity-45"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
                  <span>Universe（目前硬體輸出為 U1）</span>
                  <NumericInput
                    value={universe}
                    min={1}
                    max={4}
                    step={1}
                    ariaLabel="Universe"
                    onCommit={(n) => {
                      setUniverse(Math.round(n));
                      setManualAddress(null);
                    }}
                    className="w-24 [&_input]:h-8"
                  />
                </label>
              </div>
            ) : null}
          </form>

          {/* Patch Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[rgba(237,237,237,0.08)] text-xs text-[#85858b]">
                  <th className="py-2 pr-3 font-medium">燈具</th>
                  <th className="py-2 pr-3 font-medium">燈庫</th>
                  <th className="py-2 pr-3 font-medium">位址範圍</th>
                  <th className="py-2 pr-3 font-medium">起始位址</th>
                  <th className="py-2 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {show.patch.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-[#85858b]">
                      尚未配置任何燈具，請使用上方表單新增。
                    </td>
                  </tr>
                ) : null}
                {show.patch.map((p) => {
                  const def = defMap.get(p.fixtureId);
                  const draftAddr = editingAddress[p.id] ?? p.address;
                  const isEditingMeta = editingMetaId === p.id;
                  const isHighlighted = highlightedPatchId === p.id;
                  return (
                    <tr
                      key={p.id}
                      onMouseEnter={() => {
                        setHighlightedPatchId(p.id);
                        setHoveredReadout(
                          `${p.name} · U${p.universe} · ${p.address}–${p.address + p.channelCount - 1}（${p.channelCount}ch）`,
                        );
                      }}
                      className={`border-b border-[rgba(237,237,237,0.06)] align-top ${
                        isHighlighted ? 'bg-[#1e1e20]' : 'hover:bg-[#1e1e20]'
                      }`}
                    >
                      <td className="py-2 pr-3">
                        {isEditingMeta ? (
                          <div className="flex flex-col gap-2 min-w-[200px]">
                            <div className="flex items-center gap-1.5">
                              <input
                                value={metaNameDraft}
                                onChange={(e) => setMetaNameDraft(e.target.value)}
                                className="h-7 flex-1 rounded bg-[#232325] border border-[#d9922e] px-2 text-xs text-[#ededed]"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => void commitMetaEdit(p)}
                                className="h-7 w-7 inline-flex items-center justify-center rounded bg-[#ededed] text-[#141415] cursor-pointer"
                                title="儲存名稱與圖示"
                              >
                                <Check size={14} strokeWidth={1.5} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingMetaId(null)}
                                className="h-7 w-7 inline-flex items-center justify-center rounded bg-[#232325] text-[#a1a1a6] cursor-pointer"
                                title="取消"
                              >
                                <X size={14} strokeWidth={1.5} />
                              </button>
                            </div>
                            <FixtureIconPicker
                              value={metaIconDraft}
                              fallbackCategory={def?.category}
                              allowInherit
                              compact
                              onChange={setMetaIconDraft}
                            />
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="h-8 w-8 rounded-md bg-[#141415] border border-[rgba(237,237,237,0.08)] inline-flex items-center justify-center text-[#ededed] shrink-0">
                              <FixtureIcon
                                icon={p.icon}
                                defIcon={def?.icon}
                                category={def?.category}
                                size={22}
                              />
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="scribble-strip px-1.5 py-0.5 text-xs">
                                  {p.name}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => startMetaEdit(p)}
                                  className="h-6 w-6 inline-flex items-center justify-center rounded text-[#85858b] hover:text-[#ededed] hover:bg-[#232325] cursor-pointer"
                                  title="修改名稱或圖示"
                                >
                                  <Pencil size={13} strokeWidth={1.5} />
                                </button>
                              </div>
                              <div className="font-mono-num text-[11px] text-[#85858b] mt-0.5">
                                {p.id}
                              </div>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-[#a1a1a6] text-xs">
                        <div>{def?.model ?? p.fixtureId}</div>
                        <div className="font-mono-num text-[11px] text-[#85858b]">
                          {p.modeName}
                        </div>
                      </td>
                      <td className="py-2 pr-3 font-mono-num text-xs text-[#ededed] whitespace-nowrap">
                        U{p.universe} · {p.address}–{p.address + p.channelCount - 1}（{p.channelCount}ch）
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-1.5">
                          <NumericInput
                            value={draftAddr}
                            min={1}
                            max={512}
                            step={1}
                            ariaLabel={`${p.name} 起始位址`}
                            onCommit={(next) =>
                              setEditingAddress((prev) => ({ ...prev, [p.id]: Math.round(next) }))
                            }
                            className="w-16"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              clearNotices();
                              const targetAddr = editingAddress[p.id] ?? p.address;
                              const res = await sendChecked({
                                type: 'updatePatchAddress',
                                id: p.id,
                                universe: p.universe,
                                address: targetAddr,
                              });
                              if (!res.ok) {
                                setErrorMsg(res.error ?? '更新位址失敗。');
                              } else {
                                setStatusMsg(`已將「${p.name}」移至位址 ${targetAddr}。`);
                                setManualAddress(null);
                                setEditingAddress((prev) => {
                                  const next = { ...prev };
                                  delete next[p.id];
                                  return next;
                                });
                              }
                            }}
                            className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-xs text-[#ededed] hover:bg-[#2f2f32] transition-colors cursor-pointer whitespace-nowrap"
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
                            if (!res.ok) {
                              setErrorMsg(res.error ?? '刪除失敗。');
                            } else {
                              setManualAddress(null);
                              setStatusMsg(`已移除「${p.name}」，起始位址已自動重算。`);
                            }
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#ededed]">燈庫清單</h2>
                <p className="text-xs text-[#85858b] mt-0.5">
                  支援獨立匯入／匯出 `.dmxfixture.json` 與保存至本機個人燈庫。
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleImportFixture()}
                className="h-8 px-2.5 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2f2f32] cursor-pointer"
              >
                <Upload size={14} strokeWidth={1.5} />
                匯入燈庫
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {show.fixtureLibrary.map((def) => {
                const isPersonal = userFixtureIds.has(def.id);
                const modeSummary = def.modes
                  .map((m) => `${m.name} (${m.channels.length}ch)`)
                  .join(' / ');
                return (
                  <div
                    key={def.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-9 w-9 rounded-md bg-[#19191b] border border-[rgba(237,237,237,0.08)] inline-flex items-center justify-center text-[#ededed] shrink-0">
                        <FixtureIcon defIcon={def.icon} category={def.category} size={24} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-medium text-[#ededed] truncate">
                            {def.model}
                          </span>
                          {isPersonal ? (
                            <span className="text-[11px] text-[#a1a1a6] bg-[#232325] border border-[rgba(237,237,237,0.08)] px-1.5 rounded shrink-0">
                              個人
                            </span>
                          ) : null}
                        </div>
                        <div className="font-mono-num text-[11px] text-[#85858b] truncate">
                          {def.manufacturer} · {FIXTURE_CATEGORY_LABELS[def.category]} · {modeSummary}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          clearNotices();
                          if (isPersonal) {
                            const res = await sendChecked({
                              type: 'deleteUserFixture',
                              fixture_id: def.id,
                            });
                            if (!res.ok) setErrorMsg(res.error ?? '移除個人燈庫失敗。');
                            else setStatusMsg(`已從本機個人燈庫移除「${def.model}」。`);
                          } else {
                            const res = await sendChecked({
                              type: 'saveUserFixture',
                              fixture: def,
                            });
                            if (!res.ok) setErrorMsg(res.error ?? '儲存個人燈庫失敗。');
                            else setStatusMsg(`已將「${def.model}」存至本機個人燈庫。`);
                          }
                        }}
                        className={`h-8 w-8 inline-flex items-center justify-center rounded border cursor-pointer ${
                          isPersonal
                            ? 'bg-[rgba(217,146,46,0.16)] border-[#d9922e] text-[#ededed]'
                            : 'bg-[#232325] border-[rgba(237,237,237,0.1)] text-[#a1a1a6] hover:text-[#ededed]'
                        }`}
                        title={isPersonal ? '已存入個人燈庫（點擊移除）' : '存至本機個人燈庫（跨場次共用）'}
                      >
                        {isPersonal ? (
                          <BookmarkCheck size={15} strokeWidth={1.5} />
                        ) : (
                          <Bookmark size={15} strokeWidth={1.5} />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => loadDefIntoEditor(def)}
                        className="h-8 px-2.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-xs text-[#ededed] hover:bg-[#2f2f32] cursor-pointer"
                      >
                        編輯
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportFixture(def)}
                        className="h-8 w-8 inline-flex items-center justify-center rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                        title="匯出獨立 .dmxfixture.json"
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
                        title="從目前場次刪除燈庫"
                      >
                        <Trash2 size={15} strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {missingUserFixtures.length > 0 ? (
              <div className="pt-2 border-t border-[rgba(237,237,237,0.06)] flex flex-col gap-1.5">
                <span className="text-xs text-[#85858b]">未加入本場的個人燈庫</span>
                {missingUserFixtures.map((uf) => (
                  <div
                    key={uf.id}
                    className="flex items-center justify-between gap-2 rounded-md bg-[#141415] border border-[rgba(237,237,237,0.06)] px-2.5 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FixtureIcon defIcon={uf.icon} category={uf.category} size={18} className="text-[#a1a1a6]" />
                      <span className="text-xs text-[#ededed] truncate">{uf.model}</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        clearNotices();
                        const res = await sendChecked({ type: 'upsertFixtureDef', fixture: uf });
                        if (!res.ok) setErrorMsg(res.error ?? '加入本場失敗。');
                      }}
                      className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-xs text-[#ededed] cursor-pointer"
                    >
                      加入本場
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          {/* Fixture Definition Editor */}
          <div className="surface-card p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#ededed]">新增 / 編輯燈庫</h2>
              <div className="flex flex-wrap items-center gap-1">
                {EDITOR_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="h-7 px-2 rounded bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[11px] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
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
                <span>廠牌</span>
                <input
                  value={defManufacturer}
                  onChange={(e) => setDefManufacturer(e.target.value)}
                  className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2.5 text-sm text-[#ededed]"
                  required
                />
              </label>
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
                <span>類別</span>
                <select
                  value={defCategory}
                  onChange={(e) => setDefCategory(e.target.value as FixtureCategory)}
                  className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-sm text-[#ededed]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {FIXTURE_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#a1a1a6] col-span-2">
                <span>光源型態</span>
                <select
                  value={defEmitter}
                  onChange={(e) => setDefEmitter(e.target.value as EmitterType)}
                  className="h-9 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-sm text-[#ededed]"
                >
                  {EMITTERS.map((em) => (
                    <option key={em} value={em}>
                      {EMITTER_TYPE_LABELS[em]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-[#a1a1a6]">預設圖示</span>
              <FixtureIconPicker
                value={defIcon}
                fallbackCategory={defCategory}
                onChange={setDefIcon}
              />
            </div>

            <label className="flex flex-col gap-1 text-xs text-[#a1a1a6]">
              <span>備註（選填）</span>
              <input
                value={defNotes}
                onChange={(e) => setDefNotes(e.target.value)}
                placeholder="例如：實燈確認通道順序"
                className="h-8 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2.5 text-xs text-[#ededed]"
              />
            </label>

            {/* Multi-mode tabs */}
            <div className="flex flex-col gap-2 pt-1 border-t border-[rgba(237,237,237,0.06)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {defModes.map((m, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActiveModeIdx(idx)}
                      className={`h-7 px-2.5 rounded-md border text-xs font-mono-num cursor-pointer ${
                        idx === safeModeIdx
                          ? 'bg-[rgba(217,146,46,0.16)] border-[#d9922e] text-[#ededed]'
                          : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6]'
                      }`}
                    >
                      {m.name || `模式 ${idx + 1}`}（{m.channels.length}ch）
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const nextIdx = defModes.length;
                      setDefModes((prev) => [
                        ...prev,
                        {
                          name: `Mode ${nextIdx + 1}`,
                          channels: [
                            { index: 1, name: '亮度', role: 'dimmer', default: 0, htp: true },
                          ],
                        },
                      ]);
                      setActiveModeIdx(nextIdx);
                    }}
                    className="h-7 px-2 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.1)] text-xs text-[#a1a1a6] hover:text-[#ededed] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={13} strokeWidth={1.5} />
                    模式
                  </button>
                </div>

                {defModes.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDefModes((prev) => prev.filter((_, i) => i !== safeModeIdx));
                      setActiveModeIdx(Math.max(0, safeModeIdx - 1));
                    }}
                    className="text-xs text-[#85858b] hover:text-[#e5484d] cursor-pointer"
                  >
                    刪除此模式
                  </button>
                ) : null}
              </div>

              {activeMode ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs text-[#a1a1a6]">
                      <span>模式名稱</span>
                      <input
                        value={activeMode.name}
                        onChange={(e) =>
                          updateActiveMode((m) => ({ ...m, name: e.target.value }))
                        }
                        className="h-7 w-28 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] px-2 text-xs font-mono-num text-[#ededed]"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveMode((m) => ({
                          ...m,
                          channels: [
                            ...m.channels,
                            {
                              index: m.channels.length + 1,
                              name: `軌道 ${m.channels.length + 1}`,
                              role: 'generic',
                              default: 0,
                              htp: false,
                            } satisfies ChannelDef,
                          ],
                        }))
                      }
                      className="h-7 px-2.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-xs text-[#ededed] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={13} strokeWidth={1.5} />
                      新增軌道
                    </button>
                  </div>

                  <div className="flex flex-col gap-1.5 max-h-60 overflow-y-auto pr-1">
                    {activeMode.channels.map((ch, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-[24px_1fr_118px_56px_42px_28px] gap-1.5 items-center"
                      >
                        <span className="font-mono-num text-xs text-[#85858b] text-right">
                          {idx + 1}
                        </span>
                        <input
                          value={ch.name}
                          onChange={(e) =>
                            updateActiveMode((m) => ({
                              ...m,
                              channels: m.channels.map((item, i) =>
                                i === idx ? { ...item, name: e.target.value } : item,
                              ),
                            }))
                          }
                          className="h-7 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-2 text-xs text-[#ededed]"
                        />
                        <select
                          value={ch.role}
                          onChange={(e) =>
                            updateActiveMode((m) => ({
                              ...m,
                              channels: m.channels.map((item, i) =>
                                i === idx
                                  ? { ...item, role: e.target.value as ChannelRole }
                                  : item,
                              ),
                            }))
                          }
                          className="h-7 rounded bg-[#141415] border border-[rgba(237,237,237,0.1)] px-1 text-xs text-[#ededed]"
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {CHANNEL_ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                        <NumericInput
                          value={ch.default}
                          min={0}
                          max={255}
                          step={1}
                          ariaLabel={`軌道 ${idx + 1} 預設值`}
                          onCommit={(val) =>
                            updateActiveMode((m) => ({
                              ...m,
                              channels: m.channels.map((item, i) =>
                                i === idx ? { ...item, default: Math.round(val) } : item,
                              ),
                            }))
                          }
                        />
                        <label
                          className="inline-flex items-center justify-center gap-0.5 text-[11px] text-[#85858b] cursor-pointer"
                          title="HTP 取最大值合併（亮度類建議勾選）"
                        >
                          <input
                            type="checkbox"
                            checked={ch.htp ?? ['dimmer', 'red', 'green', 'blue', 'white', 'amber', 'uv'].includes(ch.role)}
                            onChange={(e) =>
                              updateActiveMode((m) => ({
                                ...m,
                                channels: m.channels.map((item, i) =>
                                  i === idx ? { ...item, htp: e.target.checked } : item,
                                ),
                              }))
                            }
                            className="accent-[#d9922e]"
                          />
                          HTP
                        </label>
                        <button
                          type="button"
                          disabled={activeMode.channels.length <= 1}
                          onClick={() =>
                            updateActiveMode((m) => ({
                              ...m,
                              channels: m.channels.filter((_, i) => i !== idx),
                            }))
                          }
                          className="h-7 w-7 inline-flex items-center justify-center rounded text-[#85858b] hover:text-[#e5484d] disabled:opacity-30 cursor-pointer"
                        >
                          <Trash2 size={14} strokeWidth={1.5} />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleSaveFixture(false)}
                className="h-9 rounded-lg bg-[#ededed] text-[#141415] text-xs font-medium hover:bg-[#d6d6d8] transition-colors cursor-pointer"
              >
                儲存至目前場次
              </button>
              <button
                type="button"
                onClick={() => void handleSaveFixture(true)}
                className="h-9 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.14)] text-[#ededed] text-xs font-medium hover:bg-[#2f2f32] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Bookmark size={14} strokeWidth={1.5} />
                儲存並加入個人燈庫
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
