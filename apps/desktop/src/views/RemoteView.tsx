import { useEffect, useState } from 'react';
import { Eraser, Maximize2, Minimize2, Play, Square } from 'lucide-react';
import { Fader } from '../components/Fader';
import { HoldButton } from '../components/HoldButton';
import type { ConsoleSnapshot, DisplayUnit, EngineCommand } from '../types';

interface RemoteViewProps {
  snapshot: ConsoleSnapshot;
  unit: DisplayUnit;
  onCommand: (cmd: EngineCommand) => void;
  onExitPreview?: () => void;
}

type Bank = 'groups' | 'rgbw' | 'wash';
const SCALE_OPTIONS = [0.9, 1, 1.15, 1.3] as const;
const FADE_PRESETS_MS = [500, 1000, 2000, 3000, 5000] as const;
const SCALE_STORAGE_KEY = 'dmx512usb-remote-scale';

/**
 * Touch-first LAN tablet remote view served at `/remote`.
 * Shares the exact same React components and WebSocket state stream as desktop.
 */
export function RemoteView({ snapshot, unit, onCommand, onExitPreview }: RemoteViewProps) {
  const [bank, setBank] = useState<Bank>('groups');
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

  const { show, outputChannels, groupLevels, autoFadeEnabled, autoFadeMs, manualTargets } =
    snapshot.engine;

  const firstPar = show.patch.find((p) => p.fixtureId === 'generic-par-rgbw-8ch');
  const washFixtures = show.patch.filter((p) => p.fixtureId === 'generic-wash-2ch');

  const parColors: { label: string; offset: number; color: string }[] = [
    { label: '彩燈亮', offset: 1, color: '#d9922e' },
    { label: '紅', offset: 2, color: '#e04848' },
    { label: '綠', offset: 3, color: '#38a860' },
    { label: '藍', offset: 4, color: '#3b7ddd' },
    { label: '白', offset: 5, color: '#e8e6e0' },
    { label: '閃爍', offset: 6, color: '#a1a1a6' },
  ];

  const parIds = show.patch
    .filter((p) => p.fixtureId === 'generic-par-rgbw-8ch')
    .map((p) => p.id);

  const setAllParsChannel = (offset: number, value: number) => {
    for (const fid of parIds) {
      onCommand({
        type: 'setFixtureChannel',
        fixture_id: fid,
        channel_offset: offset,
        value,
      });
    }
  };

  return (
    <div
      className="flex flex-col gap-4 p-4 max-w-[1280px] mx-auto w-full pb-10 origin-top"
      style={uiScale !== 1 ? { zoom: uiScale } : undefined}
    >
      {/* Top Remote Toolbar: Banks, Scale, Fullscreen, Clear */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-1 rounded-lg">
          {(
            [
              { id: 'groups', label: '群組推桿' },
              { id: 'rgbw', label: '全部彩燈 RGBW' },
              { id: 'wash', label: '面光個別' },
            ] as { id: Bank; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setBank(item.id)}
              className={`min-h-[44px] px-3.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                bank === item.id
                  ? 'bg-[#232325] text-[#ededed] border border-[rgba(237,237,237,0.14)]'
                  : 'text-[#a1a1a6] border border-transparent'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* In-app scale (avoids fighting browser pinch zoom vs fader touch-action: none) */}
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

      {fsHint ? (
        <div className="rounded-lg bg-[#19191b] border border-[rgba(237,237,237,0.12)] px-3 py-2 text-xs text-[#a1a1a6]">
          {fsHint}
        </div>
      ) : null}

      {/* Auto-Fade Slew Control */}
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
          <span className="text-xs text-[#85858b] max-w-xs">
            開啟後，拉動滑桿只設定目標位置，實際輸出會以固定速度平滑追上目標。
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-[#a1a1a6] mr-1">0→255 全程時間</span>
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

      {/* Large Multi-Touch Fader Bank */}
      <section className="surface-card p-4">
        <div className="flex gap-4 overflow-x-auto pb-2">
          {bank === 'groups'
            ? show.groups.map((group) => {
                const firstPatch = show.patch.find((p) => group.fixtureIds.includes(p.id));
                const actualVal = firstPatch ? (outputChannels[firstPatch.address - 1] ?? 0) : 0;
                return (
                  <Fader
                    key={group.id}
                    label={group.name}
                    sublabel={`${group.fixtureIds.length}顆 · ${group.targetRole}`}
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
                );
              })
            : null}

          {bank === 'rgbw' && firstPar
            ? parColors.map((ch) => {
                const addr = firstPar.address + ch.offset - 1;
                const actualVal = outputChannels[addr - 1] ?? 0;
                const targetVal = manualTargets[String(addr)] ?? actualVal;
                return (
                  <Fader
                    key={ch.offset}
                    label={ch.label}
                    sublabel={`×${parIds.length}`}
                    value={autoFadeEnabled ? targetVal : actualVal}
                    actualValue={autoFadeEnabled ? actualVal : undefined}
                    unit={unit}
                    fillColor={ch.color}
                    heightClass="h-60"
                    widthClass="w-24"
                    onChange={(value) => setAllParsChannel(ch.offset, value)}
                  />
                );
              })
            : null}

          {bank === 'wash'
            ? washFixtures.map((p) => {
                const actualVal = outputChannels[p.address - 1] ?? 0;
                const targetVal = manualTargets[String(p.address)] ?? actualVal;
                return (
                  <Fader
                    key={p.id}
                    label={p.name}
                    sublabel={`${p.address}`}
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
                );
              })
            : null}
        </div>
      </section>

      {/* Large Touch Scene & Chase Pads */}
      <section className="surface-card p-4 flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-[#ededed]">色彩場景</h2>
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
                    fade_ms: scene.fadeMs,
                  })
                }
                className={`min-h-[52px] px-4 rounded-lg border flex items-center gap-3 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
                    : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#ededed]'
                }`}
              >
                <span
                  className="h-4 w-4 rounded-sm border border-[rgba(255,255,255,0.2)] shrink-0"
                  style={{ backgroundColor: scene.colorHint ?? '#52525b' }}
                />
                <span className="text-sm font-medium truncate">{scene.name}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="surface-card p-4 flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-[#ededed]">換色輪替（Chase）</h2>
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
                    : `${chase.intervalMs} ms`}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
