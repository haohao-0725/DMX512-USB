import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  Maximize2,
  Minimize2,
  Pencil,
  Play,
  Plus,
  Square,
  Trash2,
  Zap,
} from 'lucide-react';
import { Fader } from '../components/Fader';
import { HoldButton } from '../components/HoldButton';
import { SceneSwatch } from '../components/SceneSwatch';
import {
  isFixtureInTimelineScope,
  summarizeTimelineScope,
  type ConsoleSnapshot,
  type DisplayUnit,
  type EngineCommand,
  type RemotePage,
} from '../types';

interface RemoteViewProps {
  snapshot: ConsoleSnapshot;
  unit: DisplayUnit;
  onCommand: (cmd: EngineCommand) => void;
  onExitPreview?: () => void;
}

const SCALE_OPTIONS = [0.9, 1, 1.15, 1.3] as const;
const FADE_PRESETS_MS = [500, 1000, 2000, 3000, 5000] as const;
const SCALE_STORAGE_KEY = 'dmx512usb-remote-scale';
const LEGACY_PAGES_STORAGE_KEY = 'dmx512usb-remote-pages';

function loadLegacyPages(): RemotePage[] {
  try {
    const raw = localStorage.getItem(LEGACY_PAGES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is RemotePage =>
        Boolean(p) &&
        typeof p.id === 'string' &&
        typeof p.name === 'string' &&
        Array.isArray(p.groupIds) &&
        Array.isArray(p.fixtureIds),
    );
  } catch {
    return [];
  }
}

function moveItem<T>(list: T[], index: number, delta: number): T[] {
  const nextIdx = index + delta;
  if (nextIdx < 0 || nextIdx >= list.length) return list;
  const copy = list.slice();
  const [item] = copy.splice(index, 1);
  copy.splice(nextIdx, 0, item);
  return copy;
}

/**
 * Touch-first LAN tablet remote view served at `/remote`.
 * Syncs timeline playback locks, applies auto-fade to scene transitions,
 * persists custom editable multi-page fader tabs on the host computer,
 * and scrolls horizontally when crowded.
 */
export function RemoteView({ snapshot, unit, onCommand, onExitPreview }: RemoteViewProps) {
  const customPages = snapshot.remotePages ?? [];
  const [activeTab, setActiveTab] = useState<string>('groups');
  const [showPageEditor, setShowPageEditor] = useState(false);
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [pageNameInput, setPageNameInput] = useState('我的分頁 1');
  const [pageGroupIds, setPageGroupIds] = useState<string[]>([]);
  const [pageFixtureIds, setPageFixtureIds] = useState<string[]>([]);
  const migratedRef = useRef(false);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fsSupported] = useState(
    () => typeof document !== 'undefined' && Boolean(document.documentElement.requestFullscreen),
  );
  const [fsHint, setFsHint] = useState<string | null>(null);
  const [uiScale, setUiScale] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(SCALE_STORAGE_KEY));
      return SCALE_OPTIONS.includes(saved as (typeof SCALE_OPTIONS)[number]) ? saved : 1;
    } catch {
      return 1;
    }
  });

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // One-time migration from legacy browser localStorage pages to host-persisted storage.
  useEffect(() => {
    if (migratedRef.current) return;
    migratedRef.current = true;
    const legacy = loadLegacyPages();
    if (legacy.length > 0 && customPages.length === 0) {
      for (const page of legacy) {
        onCommand({ type: 'upsertRemotePage', page });
      }
      try {
        localStorage.removeItem(LEGACY_PAGES_STORAGE_KEY);
      } catch {
        // Ignore storage errors.
      }
    }
  }, [customPages.length, onCommand]);

  // Fall back to default tab if the active custom page was deleted from another client.
  useEffect(() => {
    if (
      activeTab !== 'groups' &&
      activeTab !== 'rgbw' &&
      activeTab !== 'wash' &&
      !customPages.some((p) => p.id === activeTab)
    ) {
      setActiveTab('groups');
    }
  }, [activeTab, customPages]);

  const toggleFullscreen = async () => {
    setFsHint(null);
    if (!fsSupported) {
      setFsHint('此瀏覽器不支援網頁全螢幕，可使用「加入主畫面」全螢幕開啟。');
      return;
    }
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      setFsHint('瀏覽器拒絕進入全螢幕，請確認由觸控手勢直接點擊。');
    }
  };

  const applyScale = (next: number) => {
    setUiScale(next);
    try {
      localStorage.setItem(SCALE_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage restriction in private browsing.
    }
  };

  const {
    show,
    outputChannels,
    groupLevels,
    autoFadeEnabled,
    autoFadeMs,
    manualTargets,
    timelinePlaying,
    timelineScope,
    timecodeFormatted,
  } = snapshot.engine;

  const isFixtureLocked = (fixtureId: string) =>
    timelinePlaying && isFixtureInTimelineScope(timelineScope, fixtureId, show.groups);

  const firstPar = show.patch.find((p) => p.fixtureId === 'generic-par-rgbw-8ch');
  const washFixtures = show.patch.filter((p) => p.fixtureId === 'generic-wash-2ch');
  const parIds = show.patch
    .filter((p) => p.fixtureId === 'generic-par-rgbw-8ch')
    .map((p) => p.id);

  const parColors: { label: string; offset: number; color: string }[] = [
    { label: '彩燈亮', offset: 1, color: '#d9922e' },
    { label: '紅', offset: 2, color: '#e04848' },
    { label: '綠', offset: 3, color: '#38a860' },
    { label: '藍', offset: 4, color: '#3b7ddd' },
    { label: '白', offset: 5, color: '#e8e6e0' },
    { label: '閃爍', offset: 6, color: '#a1a1a6' },
  ];

  const openCreatePageEditor = () => {
    if (showPageEditor && !editingPageId) {
      setShowPageEditor(false);
      return;
    }
    setEditingPageId(null);
    setPageNameInput(`我的分頁 ${customPages.length + 1}`);
    setPageGroupIds([]);
    setPageFixtureIds([]);
    setShowPageEditor(true);
  };

  const openEditPageEditor = (page: RemotePage) => {
    setEditingPageId(page.id);
    setPageNameInput(page.name);
    setPageGroupIds(page.groupIds.slice());
    setPageFixtureIds(page.fixtureIds.slice());
    setShowPageEditor(true);
  };

  const closePageEditor = () => {
    setShowPageEditor(false);
    setEditingPageId(null);
  };

  const handleSaveCustomPage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pageNameInput.trim() || (pageGroupIds.length === 0 && pageFixtureIds.length === 0)) {
      return;
    }
    const page: RemotePage = {
      id: editingPageId ?? `pg-${Date.now()}`,
      name: pageNameInput.trim(),
      groupIds: pageGroupIds,
      fixtureIds: pageFixtureIds,
    };
    onCommand({ type: 'upsertRemotePage', page });
    setActiveTab(page.id);
    closePageEditor();
  };

  const deleteCustomPage = (pageId: string) => {
    onCommand({ type: 'deleteRemotePage', page_id: pageId });
    if (activeTab === pageId) setActiveTab('groups');
    closePageEditor();
  };

  const activeCustomPage = customPages.find((p) => p.id === activeTab);

  return (
    <div
      className="flex flex-col gap-4 p-4 max-w-[1280px] mx-auto w-full pb-10 origin-top"
      style={uiScale !== 1 ? { zoom: uiScale } : undefined}
    >
      {/* Synced Timeline Playback Lock Banner */}
      {timelinePlaying ? (
        <div className="rounded-xl bg-[rgba(217,146,46,0.16)] border border-[rgba(217,146,46,0.55)] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-sm text-[#ededed]">
            <span className="h-2.5 w-2.5 rounded-full bg-[#d9922e] shrink-0" />
            <span className="font-semibold">燈表播放中</span>
            <span className="font-mono-num text-xs text-[#a1a1a6]">{timecodeFormatted}</span>
            <span className="text-xs text-[#a1a1a6]">
              · 控管範圍：{summarizeTimelineScope(timelineScope, show.groups, show.patch)}（受控管推桿與場景暫時鎖定）
            </span>
          </div>
          <button
            type="button"
            onClick={() => onCommand({ type: 'timelineStop' })}
            className="min-h-[40px] px-3.5 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.16)] text-xs font-medium text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Square size={14} strokeWidth={1.5} />
            停止並釋放
          </button>
        </div>
      ) : null}

      {/* Top Remote Toolbar: Built-in + Custom Tabs, Scale, Fullscreen, Clear */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-1 rounded-lg overflow-x-auto max-w-full">
          {(
            [
              { id: 'groups', label: '群組推桿' },
              { id: 'rgbw', label: '全部彩燈 RGBW' },
              { id: 'wash', label: '面光個別' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[44px] px-3.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === item.id
                  ? 'bg-[#232325] text-[#ededed] border border-[rgba(237,237,237,0.14)]'
                  : 'text-[#a1a1a6] border border-transparent'
              }`}
            >
              {item.label}
            </button>
          ))}

          {customPages.map((pg) => (
            <button
              key={pg.id}
              type="button"
              onClick={() => setActiveTab(pg.id)}
              className={`min-h-[44px] px-3.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                activeTab === pg.id
                  ? 'bg-[#232325] text-[#ededed] border border-[#d9922e]'
                  : 'text-[#a1a1a6] border border-transparent'
              }`}
            >
              {pg.name}
            </button>
          ))}

          {activeCustomPage ? (
            <button
              type="button"
              onClick={() => openEditPageEditor(activeCustomPage)}
              className="min-h-[44px] px-3 rounded-md text-xs text-[#ededed] bg-[#232325] border border-[rgba(217,146,46,0.45)] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer shrink-0"
              title="編輯目前自訂分頁的名稱、軌道與順序"
            >
              <Pencil size={13} strokeWidth={1.5} />
              編輯分頁
            </button>
          ) : null}

          <button
            type="button"
            onClick={openCreatePageEditor}
            className="min-h-[44px] px-3 rounded-md text-xs text-[#ededed] bg-[#232325] border border-[rgba(237,237,237,0.12)] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer shrink-0"
          >
            <Plus size={14} strokeWidth={1.5} />
            自訂分頁
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-1 bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-1 rounded-lg"
            aria-label="版面縮放"
          >
            {SCALE_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => applyScale(opt)}
                className={`min-h-[36px] px-2 rounded text-xs font-mono-num cursor-pointer transition-colors ${
                  uiScale === opt
                    ? 'bg-[#232325] text-[#ededed] border border-[rgba(237,237,237,0.14)]'
                    : 'text-[#85858b] border border-transparent'
                }`}
              >
                {Math.round(opt * 100)}%
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="min-h-[44px] px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-sm text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isFullscreen ? (
              <>
                <Minimize2 size={16} strokeWidth={1.5} />
                退出全螢幕
              </>
            ) : (
              <>
                <Maximize2 size={16} strokeWidth={1.5} />
                全螢幕
              </>
            )}
          </button>

          <HoldButton
            label="清除手動"
            holdingLabel="按住清除"
            className="min-h-[44px]"
            icon={<Eraser size={16} strokeWidth={1.5} />}
            onConfirm={() => onCommand({ type: 'clearProgrammer' })}
          />

          {onExitPreview ? (
            <button
              type="button"
              onClick={onExitPreview}
              className="min-h-[44px] px-3.5 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-sm text-[#ededed] cursor-pointer"
            >
              返回桌面
            </button>
          ) : null}
        </div>
      </div>

      {/* Custom Tablet Page Builder / Editor (Persisted on Host) */}
      {showPageEditor ? (
        <form
          onSubmit={handleSaveCustomPage}
          className="surface-card p-4 flex flex-col gap-3 text-xs border border-[rgba(217,146,46,0.35)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[#ededed]">
              {editingPageId ? '編輯自訂分頁' : '新增自訂分頁'}
            </span>
            <span className="text-[11px] text-[#85858b]">
              設定會自動儲存於主控電腦（所有平板共用，重開軟體與切換 Wi-Fi 皆保留）
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              value={pageNameInput}
              onChange={(e) => setPageNameInput(e.target.value)}
              placeholder="分頁名稱（如：主唱區／彩燈）"
              className="h-10 flex-1 min-w-[200px] rounded bg-[#141415] border border-[rgba(237,237,237,0.12)] px-3 text-sm text-[#ededed]"
              required
            />
            <div className="flex flex-wrap items-center gap-2">
              {editingPageId ? (
                <HoldButton
                  label="刪除此分頁"
                  holdingLabel="按住刪除"
                  className="min-h-[40px]"
                  icon={<Trash2 size={14} strokeWidth={1.5} />}
                  onConfirm={() => deleteCustomPage(editingPageId)}
                />
              ) : null}
              <button
                type="button"
                onClick={closePageEditor}
                className="h-10 px-3 rounded bg-[#232325] border border-[rgba(237,237,237,0.12)] text-[#a1a1a6] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={pageGroupIds.length === 0 && pageFixtureIds.length === 0}
                className="h-10 px-4 rounded bg-[#ededed] text-[#141415] font-medium disabled:opacity-40 cursor-pointer"
              >
                {editingPageId
                  ? `儲存變更（${pageGroupIds.length + pageFixtureIds.length} 軌）`
                  : `建立分頁（${pageGroupIds.length + pageFixtureIds.length} 軌）`}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 items-center">
            <span className="text-[#85858b]">群組推桿：</span>
            {show.groups.map((g) => {
              const on = pageGroupIds.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() =>
                    setPageGroupIds((prev) =>
                      on ? prev.filter((id) => id !== g.id) : [...prev, g.id],
                    )
                  }
                  className={`min-h-[38px] px-2.5 rounded border inline-flex items-center gap-1.5 cursor-pointer ${
                    on
                      ? 'bg-[rgba(217,146,46,0.18)] border-[#d9922e] text-[#ededed]'
                      : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6]'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: g.colorHex ?? '#85858b' }}
                  />
                  <span>{g.name}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-1.5 items-center">
            <span className="text-[#85858b]">個別燈具亮度：</span>
            {show.patch.map((p) => {
              const on = pageFixtureIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    setPageFixtureIds((prev) =>
                      on ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                    )
                  }
                  className={`min-h-[38px] px-2.5 rounded border cursor-pointer ${
                    on
                      ? 'bg-[#232325] border-[#38bdf8] text-[#ededed]'
                      : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6]'
                  }`}
                >
                  {p.name}
                </button>
              );
            })}
          </div>

          {pageGroupIds.length > 0 || pageFixtureIds.length > 0 ? (
            <div className="flex flex-col gap-2 pt-2 border-t border-[rgba(237,237,237,0.08)]">
              <span className="text-[#85858b]">已選推桿顯示順序（點擊左右調整）：</span>
              <div className="flex flex-wrap gap-1.5">
                {pageGroupIds.map((gid, idx) => {
                  const g = show.groups.find((x) => x.id === gid);
                  if (!g) return null;
                  return (
                    <div
                      key={`ord-g-${gid}`}
                      className="inline-flex items-center gap-1 rounded bg-[#141415] border border-[rgba(217,146,46,0.45)] px-1.5 py-1"
                    >
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => setPageGroupIds((prev) => moveItem(prev, idx, -1))}
                        className="h-7 w-7 inline-flex items-center justify-center rounded text-[#a1a1a6] disabled:opacity-30 cursor-pointer"
                        aria-label={`將 ${g.name} 往左移`}
                      >
                        <ChevronLeft size={14} strokeWidth={1.5} />
                      </button>
                      <span className="text-[#ededed] px-0.5">{g.name}</span>
                      <button
                        type="button"
                        disabled={idx === pageGroupIds.length - 1}
                        onClick={() => setPageGroupIds((prev) => moveItem(prev, idx, 1))}
                        className="h-7 w-7 inline-flex items-center justify-center rounded text-[#a1a1a6] disabled:opacity-30 cursor-pointer"
                        aria-label={`將 ${g.name} 往右移`}
                      >
                        <ChevronRight size={14} strokeWidth={1.5} />
                      </button>
                    </div>
                  );
                })}
                {pageFixtureIds.map((fid, idx) => {
                  const p = show.patch.find((x) => x.id === fid);
                  if (!p) return null;
                  return (
                    <div
                      key={`ord-f-${fid}`}
                      className="inline-flex items-center gap-1 rounded bg-[#141415] border border-[rgba(56,189,248,0.45)] px-1.5 py-1"
                    >
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => setPageFixtureIds((prev) => moveItem(prev, idx, -1))}
                        className="h-7 w-7 inline-flex items-center justify-center rounded text-[#a1a1a6] disabled:opacity-30 cursor-pointer"
                        aria-label={`將 ${p.name} 往左移`}
                      >
                        <ChevronLeft size={14} strokeWidth={1.5} />
                      </button>
                      <span className="text-[#ededed] px-0.5">{p.name}</span>
                      <button
                        type="button"
                        disabled={idx === pageFixtureIds.length - 1}
                        onClick={() => setPageFixtureIds((prev) => moveItem(prev, idx, 1))}
                        className="h-7 w-7 inline-flex items-center justify-center rounded text-[#a1a1a6] disabled:opacity-30 cursor-pointer"
                        aria-label={`將 ${p.name} 往右移`}
                      >
                        <ChevronRight size={14} strokeWidth={1.5} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </form>
      ) : null}

      {fsHint ? (
        <div className="rounded-lg bg-[#19191b] border border-[rgba(237,237,237,0.12)] px-3 py-2 text-xs text-[#a1a1a6]">
          {fsHint}
        </div>
      ) : null}

      {/* Auto-Fade Slew Control (now applies to BOTH Faders AND Scene switches!) */}
      <section className="surface-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-pressed={autoFadeEnabled}
            onClick={() =>
              onCommand({
                type: 'setAutoFade',
                enabled: !autoFadeEnabled,
                full_travel_ms: autoFadeMs,
              })
            }
            className={`min-h-[44px] px-4 rounded-lg border text-sm font-medium transition-colors cursor-pointer ${
              autoFadeEnabled
                ? 'bg-[#d9922e] text-[#141415] border-[#d9922e]'
                : 'bg-[#232325] text-[#ededed] border-[rgba(237,237,237,0.12)]'
            }`}
          >
            {autoFadeEnabled ? '自動淡入淡出：開' : '自動淡入淡出：關'}
          </button>
          <span className="text-xs text-[#85858b] max-w-sm">
            開啟後，拉動滑桿與點擊切換「色彩場景」皆會以設定時間平滑過渡。
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-[#a1a1a6] mr-1">淡入時間</span>
          {FADE_PRESETS_MS.map((ms) => (
            <button
              key={ms}
              type="button"
              onClick={() =>
                onCommand({
                  type: 'setAutoFade',
                  enabled: autoFadeEnabled,
                  full_travel_ms: ms,
                })
              }
              className={`min-h-[38px] px-2.5 rounded-md font-mono-num text-xs border cursor-pointer transition-colors ${
                autoFadeMs === ms
                  ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
                  : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#85858b]'
              }`}
            >
              {(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1)}s
            </button>
          ))}
        </div>
      </section>

      {/* Large Multi-Touch Horizontal Scrollable Fader Bank */}
      <section className="surface-card p-4">
        <div className="flex flex-nowrap gap-4 overflow-x-auto pb-2 touch-pan-x">
          {activeTab === 'groups'
            ? show.groups.map((group) => {
                const firstPatch = show.patch.find((p) => group.fixtureIds.includes(p.id));
                const actualVal = firstPatch ? (outputChannels[firstPatch.address - 1] ?? 0) : 0;
                const locked =
                  timelinePlaying &&
                  group.fixtureIds.length > 0 &&
                  group.fixtureIds.every((id) => isFixtureLocked(id));
                return (
                  <div
                    key={group.id}
                    className={`shrink-0 ${locked ? 'opacity-50 pointer-events-none' : ''}`}
                  >
                    <Fader
                      label={group.name}
                      sublabel={locked ? '控管中' : `${group.fixtureIds.length}顆`}
                      value={groupLevels[group.id] ?? 0}
                      actualValue={autoFadeEnabled ? actualVal : undefined}
                      fillColor={group.colorHex ?? '#d9922e'}
                      unit={unit}
                      heightClass="h-60"
                      widthClass="w-24"
                      onChange={(value) =>
                        onCommand({ type: 'setGroupLevel', group_id: group.id, value })
                      }
                    />
                  </div>
                );
              })
            : null}

          {activeTab === 'rgbw' && firstPar
            ? parColors.map((ch) => {
                const addr = firstPar.address + ch.offset - 1;
                const actualVal = outputChannels[addr - 1] ?? 0;
                const targetVal = manualTargets[String(addr)] ?? actualVal;
                const locked = timelinePlaying && parIds.every((id) => isFixtureLocked(id));
                return (
                  <div
                    key={ch.offset}
                    className={`shrink-0 ${locked ? 'opacity-50 pointer-events-none' : ''}`}
                  >
                    <Fader
                      label={ch.label}
                      sublabel={locked ? '控管中' : `×${parIds.length}`}
                      value={autoFadeEnabled ? targetVal : actualVal}
                      actualValue={autoFadeEnabled ? actualVal : undefined}
                      unit={unit}
                      fillColor={ch.color}
                      heightClass="h-60"
                      widthClass="w-24"
                      onChange={(value) =>
                        onCommand({
                          type: 'setFixturesChannel',
                          fixture_ids: parIds,
                          channel_offset: ch.offset,
                          value,
                        })
                      }
                    />
                  </div>
                );
              })
            : null}

          {activeTab === 'wash'
            ? washFixtures.map((p) => {
                const actualVal = outputChannels[p.address - 1] ?? 0;
                const targetVal = manualTargets[String(p.address)] ?? actualVal;
                const locked = isFixtureLocked(p.id);
                return (
                  <div
                    key={p.id}
                    className={`shrink-0 ${locked ? 'opacity-50 pointer-events-none' : ''}`}
                  >
                    <Fader
                      label={p.name}
                      sublabel={locked ? '控管中' : `${p.address}`}
                      value={autoFadeEnabled ? targetVal : actualVal}
                      actualValue={autoFadeEnabled ? actualVal : undefined}
                      unit={unit}
                      heightClass="h-60"
                      widthClass="w-20"
                      onChange={(value) =>
                        onCommand({
                          type: 'setFixtureChannel',
                          fixture_id: p.id,
                          channel_offset: 1,
                          value,
                        })
                      }
                    />
                  </div>
                );
              })
            : null}

          {activeCustomPage ? (
            <>
              {activeCustomPage.groupIds.map((gid) => {
                const group = show.groups.find((g) => g.id === gid);
                if (!group) return null;
                const firstPatch = show.patch.find((p) => group.fixtureIds.includes(p.id));
                const actualVal = firstPatch ? (outputChannels[firstPatch.address - 1] ?? 0) : 0;
                const locked =
                  timelinePlaying &&
                  group.fixtureIds.length > 0 &&
                  group.fixtureIds.every((id) => isFixtureLocked(id));
                return (
                  <div
                    key={`g-${gid}`}
                    className={`shrink-0 ${locked ? 'opacity-50 pointer-events-none' : ''}`}
                  >
                    <Fader
                      label={group.name}
                      sublabel={locked ? '控管中' : `${group.fixtureIds.length}顆`}
                      value={groupLevels[group.id] ?? 0}
                      actualValue={autoFadeEnabled ? actualVal : undefined}
                      fillColor={group.colorHex ?? '#d9922e'}
                      unit={unit}
                      heightClass="h-60"
                      widthClass="w-24"
                      onChange={(value) =>
                        onCommand({ type: 'setGroupLevel', group_id: group.id, value })
                      }
                    />
                  </div>
                );
              })}
              {activeCustomPage.fixtureIds.map((fid) => {
                const p = show.patch.find((x) => x.id === fid);
                if (!p) return null;
                const def = show.fixtureLibrary.find((d) => d.id === p.fixtureId);
                const dimOffset = def?.category === 'moving-head' ? 6 : 1;
                const addr = p.address + dimOffset - 1;
                const actualVal = outputChannels[addr - 1] ?? 0;
                const targetVal = manualTargets[String(addr)] ?? actualVal;
                const locked = isFixtureLocked(p.id);
                return (
                  <div
                    key={`f-${fid}`}
                    className={`shrink-0 ${locked ? 'opacity-50 pointer-events-none' : ''}`}
                  >
                    <Fader
                      label={p.name}
                      sublabel={locked ? '控管中' : `${addr}`}
                      value={autoFadeEnabled ? targetVal : actualVal}
                      actualValue={autoFadeEnabled ? actualVal : undefined}
                      unit={unit}
                      heightClass="h-60"
                      widthClass="w-24"
                      onChange={(value) =>
                        onCommand({
                          type: 'setFixtureChannel',
                          fixture_id: p.id,
                          channel_offset: dimOffset,
                          value,
                        })
                      }
                    />
                  </div>
                );
              })}
            </>
          ) : null}
        </div>
      </section>

      {/* Large Touch Scene & Chase Pads */}
      <section
        className={`surface-card p-4 flex flex-col gap-3 ${
          timelinePlaying ? 'opacity-60 pointer-events-none' : ''
        }`}
      >
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-[#ededed]">色彩場景</h2>
          {timelinePlaying ? (
            <span className="text-[11px] rounded bg-[rgba(217,146,46,0.2)] text-[#d9922e] px-2 py-0.5">
              燈表播放控管中
            </span>
          ) : null}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {show.scenes
            .filter((s) => s.kind !== 'overlay')
            .map((scene) => {
              const active = snapshot.engine.activeSceneId === scene.id;
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() =>
                    onCommand({
                      type: 'recallScene',
                      scene_id: scene.id,
                      fade_ms: autoFadeEnabled ? autoFadeMs : scene.fadeMs,
                    })
                  }
                  className={`min-h-[52px] px-4 rounded-lg border flex items-center gap-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
                      : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#ededed]'
                  }`}
                >
                  <SceneSwatch color1={scene.colorHint} color2={scene.colorHint2} sizeClass="h-4 w-4" />
                  <span className="text-sm font-medium truncate">{scene.name}</span>
                </button>
              );
            })}
        </div>

        {show.scenes.some((s) => s.kind === 'overlay') ? (
          <div className="flex flex-col gap-2 pt-2 border-t border-[rgba(237,237,237,0.08)]">
            <span className="text-xs text-[#85858b]">
              局部覆蓋軌道（不影響目前顏色，可疊加／再點關閉）
            </span>
            <div className="flex flex-wrap gap-2.5">
              {show.scenes
                .filter((s) => s.kind === 'overlay')
                .map((scene) => {
                  const active = (snapshot.engine.activeOverlaySceneIds ?? []).includes(scene.id);
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        onCommand({ type: 'recallScene', scene_id: scene.id, fade_ms: 0 })
                      }
                      className={`min-h-[48px] px-4 rounded-full border border-dashed inline-flex items-center gap-2 text-sm font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[rgba(217,146,46,0.22)] border-solid border-[#d9922e] text-[#ededed]'
                          : 'bg-[#141415] border-[rgba(56,189,248,0.5)] text-[#ededed]'
                      }`}
                    >
                      <Zap
                        size={16}
                        strokeWidth={1.75}
                        className={active ? 'text-[#d9922e]' : 'text-[#38bdf8]'}
                      />
                      <span>{scene.name}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        ) : null}
      </section>

      <section
        className={`surface-card p-4 flex flex-col gap-3 ${
          timelinePlaying ? 'opacity-60 pointer-events-none' : ''
        }`}
      >
        <h2 className="text-sm font-semibold text-[#ededed]">場景輪替（Chase）</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {show.chases.map((chase) => {
            const running = snapshot.engine.activeChaseId === chase.id;
            return (
              <button
                key={chase.id}
                type="button"
                onClick={() =>
                  running
                    ? onCommand({ type: 'stopChase' })
                    : onCommand({ type: 'startChase', chase_id: chase.id })
                }
                className={`min-h-[52px] px-4 rounded-lg border flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  running
                    ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
                    : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6]'
                }`}
              >
                <span className="inline-flex items-center gap-2 text-sm font-medium">
                  {running ? (
                    <Square size={16} strokeWidth={1.5} className="text-[#d9922e]" />
                  ) : (
                    <Play size={16} strokeWidth={1.5} />
                  )}
                  {chase.name}
                </span>
                <span className="font-mono-num text-xs text-[#85858b]">
                  {running
                    ? `${snapshot.engine.chaseStepIndex + 1}/${chase.stepSceneIds.length}`
                    : chase.fadeMs > 0
                      ? `漸變 ${chase.fadeMs}ms`
                      : '硬切'}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
