import { useState } from 'react';
import { Box, Eraser, Play, Square } from 'lucide-react';
import { Fader } from '../components/Fader';
import { FixturePreviewStrip } from '../components/FixturePreviewStrip';
import { HoldButton } from '../components/HoldButton';
import { Stage3DPreview } from '../components/Stage3DPreview';
import type { ChannelRole, ConsoleSnapshot, DisplayUnit, EngineCommand } from '../types';

interface LiveViewProps {
  snapshot: ConsoleSnapshot;
  unit: DisplayUnit;
  onCommand: (cmd: EngineCommand) => void;
}

function roleColor(role: ChannelRole): string {
  switch (role) {
    case 'red':
      return '#e04848';
    case 'green':
      return '#38a860';
    case 'blue':
      return '#3b7ddd';
    case 'white':
      return '#e8e6e0';
    case 'dimmer':
      return '#d9922e';
    default:
      return '#a1a1a6';
  }
}

export function LiveView({ snapshot, unit, onCommand }: LiveViewProps) {
  const { engine } = snapshot;
  const { show, outputChannels } = engine;
  const [show3D, setShow3D] = useState(false);
  const [selectedFixtureId, setSelectedFixtureId] = useState<string | null>(
    show.patch[8]?.id ?? show.patch[0]?.id ?? null,
  );

  const selectedFixture =
    show.patch.find((p) => p.id === selectedFixtureId) ?? show.patch[0] ?? null;
  const selectedDef = selectedFixture
    ? show.fixtureLibrary.find((f) => f.id === selectedFixture.fixtureId)
    : undefined;
  const selectedMode = selectedDef?.modes.find((m) => m.name === selectedFixture?.modeName);

  const activeChase = engine.activeChaseId
    ? show.chases.find((c) => c.id === engine.activeChaseId)
    : undefined;
  const chaseInterval = engine.chaseIntervalMs ?? activeChase?.intervalMs ?? 800;

  if (show.patch.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 p-8 h-[60vh] text-center">
        <h2 className="text-base font-semibold text-[#ededed]">目前是空白場次</h2>
        <p className="text-sm text-[#85858b] max-w-md">
          請到上方「燈庫與 Patch」加入燈具與起始位址，或到「場次與連線」載入現有 Show JSON。
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4 max-w-[1600px] mx-auto w-full">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={() => setShow3D((v) => !v)}
          className={`h-8 px-3 rounded-lg border text-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            show3D
              ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
              : 'bg-[#19191b] border-[rgba(237,237,237,0.1)] text-[#a1a1a6] hover:text-[#ededed]'
          }`}
        >
          <Box size={14} strokeWidth={1.5} />
          {show3D ? '隱藏 3D 舞台' : '展開 3D 舞台預覽'}
        </button>
      </div>

      {show3D ? (
        <Stage3DPreview
          patch={show.patch}
          library={show.fixtureLibrary}
          channels={outputChannels}
          heightClass="h-[300px]"
        />
      ) : null}

      <FixturePreviewStrip
        patch={show.patch}
        library={show.fixtureLibrary}
        channels={outputChannels}
        selectedFixtureId={selectedFixture?.id ?? null}
        onSelectFixture={setSelectedFixtureId}
      />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,1fr)] gap-4">
        {/* Left: Multi-touch Group & Fixture faders */}
        <div className="flex flex-col gap-4 min-w-0">
          <section className="surface-card p-4">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-semibold text-[#ededed]">群組亮度推桿</h2>
              <span className="text-xs text-[#85858b]">支援多指同時拖曳</span>
            </div>
            <div className="flex flex-wrap gap-3 overflow-x-auto pb-1">
              {show.groups.map((group) => {
                const firstPatch = show.patch.find((p) => group.fixtureIds.includes(p.id));
                const actualVal = firstPatch ? (outputChannels[firstPatch.address - 1] ?? 0) : 0;
                return (
                  <Fader
                    key={group.id}
                    label={group.name}
                    sublabel={`${group.fixtureIds.length} 顆`}
                    value={engine.groupLevels[group.id] ?? 0}
                    actualValue={engine.autoFadeEnabled ? actualVal : undefined}
                    unit={unit}
                    heightClass="h-48"
                    widthClass="w-20"
                    onChange={(value) =>
                      onCommand({ type: 'setGroupLevel', group_id: group.id, value })
                    }
                  />
                );
              })}
            </div>
          </section>

          {selectedFixture && selectedMode ? (
            <section className="surface-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-sm font-semibold text-[#ededed] truncate">
                    {selectedFixture.name} 細部軌道
                  </h2>
                  <span className="font-mono-num text-xs text-[#85858b]">
                    U{selectedFixture.universe} · {selectedFixture.address}–
                    {selectedFixture.address + selectedFixture.channelCount - 1}
                  </span>
                </div>
                <span className="text-xs text-[#a1a1a6]">{selectedDef?.model}</span>
              </div>

              <div className="flex gap-3 overflow-x-auto pb-2">
                {selectedMode.channels.map((ch) => {
                  const address = selectedFixture.address + ch.index - 1;
                  const actualVal = outputChannels[address - 1] ?? 0;
                  const targetVal = engine.manualTargets[String(address)] ?? actualVal;
                  return (
                    <Fader
                      key={ch.index}
                      label={ch.name}
                      sublabel={`${address}`}
                      value={engine.autoFadeEnabled ? targetVal : actualVal}
                      actualValue={engine.autoFadeEnabled ? actualVal : undefined}
                      unit={unit}
                      fillColor={roleColor(ch.role)}
                      heightClass="h-44"
                      widthClass="w-16"
                      onChange={(value) =>
                        onCommand({
                          type: 'setFixtureChannel',
                          fixture_id: selectedFixture.id,
                          channel_offset: ch.index,
                          value,
                        })
                      }
                    />
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>

        {/* Right: Scenes, Chases, Safety Clear */}
        <div className="flex flex-col gap-4 min-w-0">
          <section className="surface-card p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-[#ededed]">場景預設</h2>
              <HoldButton
                label="清除手動"
                holdingLabel="按住清除"
                icon={<Eraser size={15} strokeWidth={1.5} />}
                onConfirm={() => onCommand({ type: 'clearProgrammer' })}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {show.scenes.map((scene) => {
                const active = engine.activeSceneId === scene.id;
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
                    className={`flex items-center gap-2.5 rounded-lg px-3 min-h-[44px] border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
                        : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6] hover:text-[#ededed] hover:bg-[#1e1e20]'
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-sm border border-[rgba(255,255,255,0.16)] shrink-0"
                      style={{ backgroundColor: scene.colorHint ?? '#52525b' }}
                    />
                    <span className="text-[13px] font-medium truncate">{scene.name}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="surface-card p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-[#ededed]">彩燈換色輪替</h2>
              {engine.activeChaseId ? (
                <button
                  type="button"
                  onClick={() => onCommand({ type: 'stopChase' })}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] px-3 h-9 text-xs text-[#ededed] hover:bg-[#2c2c2f] transition-colors cursor-pointer"
                >
                  <Square size={14} strokeWidth={1.5} />
                  <span>停止</span>
                </button>
              ) : null}
            </div>

            <div className="flex flex-col gap-2 mb-4">
              {show.chases.map((chase) => {
                const running = engine.activeChaseId === chase.id;
                return (
                  <button
                    key={chase.id}
                    type="button"
                    onClick={() =>
                      running
                        ? onCommand({ type: 'stopChase' })
                        : onCommand({ type: 'startChase', chase_id: chase.id })
                    }
                    className={`flex items-center justify-between gap-3 rounded-lg px-3 min-h-[44px] border transition-colors cursor-pointer ${
                      running
                        ? 'bg-[#232325] border-[#d9922e] text-[#ededed]'
                        : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6] hover:text-[#ededed] hover:bg-[#1e1e20]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      {running ? (
                        <Square size={14} strokeWidth={1.5} className="text-[#d9922e] shrink-0" />
                      ) : (
                        <Play size={14} strokeWidth={1.5} className="shrink-0" />
                      )}
                      <span className="text-[13px] font-medium truncate">{chase.name}</span>
                    </span>
                    <span className="font-mono-num text-xs text-[#85858b] shrink-0">
                      {running
                        ? `步驟 ${engine.chaseStepIndex + 1}/${chase.stepSceneIds.length}`
                        : `${chase.stepSceneIds.length} 步 · ${chase.intervalMs} ms`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-2 border-t border-[rgba(237,237,237,0.08)] pt-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#a1a1a6]">輪替間隔</span>
                <span className="font-mono-num text-[#ededed]">
                  {chaseInterval} ms（{Math.round(60000 / Math.max(80, chaseInterval))} BPM）
                </span>
              </div>
              <input
                type="range"
                min={120}
                max={2500}
                step={20}
                value={chaseInterval}
                onChange={(e) =>
                  onCommand({
                    type: 'setChaseInterval',
                    interval_ms: Number(e.target.value),
                  })
                }
                aria-label="輪替間隔毫秒"
                className="w-full accent-[#d9922e] cursor-pointer"
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
