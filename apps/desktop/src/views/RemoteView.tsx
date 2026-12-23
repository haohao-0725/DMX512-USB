import { useState } from 'react';
import { Eraser, Play, Square } from 'lucide-react';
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

/**
 * Touch-first LAN tablet remote view served at `/remote`.
 * Shares the exact same React components and WebSocket state stream as desktop.
 */
export function RemoteView({ snapshot, unit, onCommand, onExitPreview }: RemoteViewProps) {
  const [bank, setBank] = useState<Bank>('groups');
  const { show, outputChannels, groupLevels } = snapshot.engine;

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
    <div className="flex flex-col gap-4 p-4 max-w-[1280px] mx-auto w-full pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-1 rounded-lg">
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
              className={`min-h-[44px] px-4 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                bank === item.id
                  ? 'bg-[#232325] text-[#ededed] border border-[rgba(237,237,237,0.14)]'
                  : 'text-[#a1a1a6] border border-transparent'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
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
              className="min-h-[44px] px-4 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-sm text-[#ededed] cursor-pointer"
            >
              返回桌面模式
            </button>
          ) : null}
        </div>
      </div>

      {/* Large Multi-Touch Fader Bank */}
      <section className="surface-card p-4">
        <div className="flex gap-4 overflow-x-auto pb-2">
          {bank === 'groups'
            ? show.groups.map((group) => (
                <Fader
                  key={group.id}
                  label={group.name}
                  sublabel={`${group.fixtureIds.length} 顆`}
                  value={groupLevels[group.id] ?? 0}
                  unit={unit}
                  heightClass="h-60"
                  widthClass="w-24"
                  onChange={(value) =>
                    onCommand({ type: 'setGroupLevel', group_id: group.id, value })
                  }
                />
              ))
            : null}

          {bank === 'rgbw' && firstPar
            ? parColors.map((ch) => (
                <Fader
                  key={ch.offset}
                  label={ch.label}
                  sublabel={`×${parIds.length}`}
                  value={outputChannels[firstPar.address - 1 + ch.offset - 1] ?? 0}
                  unit={unit}
                  fillColor={ch.color}
                  heightClass="h-60"
                  widthClass="w-24"
                  onChange={(value) => setAllParsChannel(ch.offset, value)}
                />
              ))
            : null}

          {bank === 'wash'
            ? washFixtures.map((p) => (
                <Fader
                  key={p.id}
                  label={p.name}
                  sublabel={`${p.address}`}
                  value={outputChannels[p.address - 1] ?? 0}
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
              ))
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
                <span className="font-mono-num text-xs text-[#85858b]">{chase.intervalMs} ms</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
