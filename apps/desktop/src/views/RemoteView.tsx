import { useEffect, useState } from 'react';
import { Eraser, Maximize2, Minimize2, Play, Plus, Square, Trash2 } from 'lucide-react';
import { Fader } from '../components/Fader';
import { HoldButton } from '../components/HoldButton';
import { SceneSwatch } from '../components/SceneSwatch';
import {
  isFixtureInTimelineScope,
  summarizeTimelineScope,
  type ConsoleSnapshot,
  type DisplayUnit,
  type EngineCommand,
} from '../types';

interface RemoteViewProps {
  snapshot: ConsoleSnapshot;
  unit: DisplayUnit;
  onCommand: (cmd: EngineCommand) => void;
  onExitPreview?: () => void;
}

interface CustomRemotePage {
  id: string;
  name: string;
  groupIds: string[];
  fixtureIds: string[];
}

const SCALE_OPTIONS = [0.9, 1, 1.15, 1.3] as const;
const FADE_PRESETS_MS = [500, 1000, 2000, 3000, 5000] as const;
const SCALE_STORAGE_KEY = 'dmx512usb-remote-scale';
const PAGES_STORAGE_KEY = 'dmx512usb-remote-pages';

function loadSavedPages(): CustomRemotePage[] {
  try {
    const raw = localStorage.getItem(PAGES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Touch-first LAN tablet remote view served at `/remote`.
 * Syncs timeline playback locks, applies auto-fade to scene transitions,
 * supports custom multi-page fader tabs, and scrolls horizontally when crowded.
 */
export function RemoteView({ snapshot, unit, onCommand, onExitPreview }: RemoteViewProps) {
  const [activeTab, setActiveTab] = useState<string>('groups');
  const [customPages, setCustomPages] = useState<CustomRemotePage[]>(loadSavedPages);
  const [showPageEditor, setShowPageEditor] = useState(false);
  const [newPageName, setNewPageName] = useState('我的分頁 1');
  const [newPageGroupIds, setNewPageGroupIds] = useState<string[]>([]);
  const [newPageFixtureIds, setNewPageFixtureIds] = useState<string[]>([]);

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

  const persistPages = (next: CustomRemotePage[]) => {
    setCustomPages(next);
    try {
      localStorage.setItem(PAGES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore private browsing storage restrictions.
    }
  };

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

  const handleSaveCustomPage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPageName.trim() || (newPageGroupIds.length === 0 && newPageFixtureIds.length === 0)) {
      return;
    }
    const page: CustomRemotePage = {
      id: `pg-${Date.now()}`,
      name: newPageName.trim(),
      groupIds: newPageGroupIds,
      fixtureIds: newPageFixtureIds,
    };
    const next = [...customPages, page];
    persistPages(next);
    setActiveTab(page.id);
    setNewPageName(`我的分頁 ${next.length + 1}`);
    setNewPageGroupIds([]);
    setNewPageFixtureIds([]);
    setShowPageEditor(false);
  };

  const deleteCustomPage = (pageId: string) => {
    const next = customPages.filter((p) => p.id !== pageId);
    persistPages(next);
    if (activeTab === pageId) setActiveTab('groups');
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
            <div key={pg.id} className="inline-flex items-center shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab(pg.id)}
                className={`min-h-[44px] px-3 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  activeTab === pg.id
                    ? 'bg-[#232325] text-[#ededed] border border-[#d9922e]'
                    : 'text-[#a1a1a6] border border-transparent'
                }`}
              >
                <span>{pg.name}</span>
                {activeTab === pg.id ? (
                  <Trash2
                    size={13}
                    strokeWidth={1.5}
                    className="text-[#85858b] hover:text-[#e5484d]"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteCustomPage(pg.id);
                    }}
                  />
                ) : null}
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={() => setShowPageEditor((v) => !v)}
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

      {/* Custom Tablet Page Builder */}
      {showPageEditor ? (
        <form
          onSubmit={handleSaveCustomPage}
          className="surface-card p-4 flex flex-col gap-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              value={newPageName}
              onChange={(e) => setNewPageName(e.target.value)}
              placeholder="分頁名稱（如：主唱區／彩燈）"
              className="h-9 flex-1 min-w-[200px] rounded bg-[#141415] border border-[rgba(237,237,237,0.12)] px-3 text-sm text-[#ededed]"
              required
            />
            <button
              type="submit"
              disabled={newPageGroupIds.length === 0 && newPageFixtureIds.length === 0}
              className="h-9 px-4 rounded bg-[#ededed] text-[#141415] font-medium disabled:opacity-40 cursor-pointer"
            >
              建立分頁（{newPageGroupIds.length + newPageFixtureIds.length} 軌）
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 items-center">
            <span className="text-[#85858b]">群組推桿：</span>
            {show.groups.map((g) => {
              const on = newPageGroupIds.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() =>
                    setNewPageGroupIds((prev) =>
                      on ? prev.filter((id) => id !== g.id) : [...prev, g.id],
                    )
                  }
                  className={`h-8 px-2.5 rounded border cursor-pointer ${
                    on
                      ? 'bg-[rgba(217,146,46,0.18)] border-[#d9922e] text-[#ededed]'
                      : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6]'
                  }`}
                >
                  {g.name}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-1.5 items-center">
            <span className="text-[#85858b]">個別燈具亮度：</span>
            {show.patch.map((p) => {
              const on = newPageFixtureIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    setNewPageFixtureIds((prev) =>
                      on ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                    )
                  }
                  className={`h-8 px-2 rounded border cursor-pointer ${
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
          {show.scenes.map((scene) => {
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
