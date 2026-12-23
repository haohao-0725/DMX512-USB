import { useMemo, useState } from 'react';
import { Eraser } from 'lucide-react';
import { HoldButton } from '../components/HoldButton';
import { formatDmxValue, type ConsoleSnapshot, type DisplayUnit, type EngineCommand } from '../types';

interface ChannelsViewProps {
  snapshot: ConsoleSnapshot;
  unit: DisplayUnit;
  onCommand: (cmd: EngineCommand) => void;
}

const PAGE_SIZE = 64;

export function ChannelsView({ snapshot, unit, onCommand }: ChannelsViewProps) {
  const [page, setPage] = useState(0);
  const { show, outputChannels } = snapshot.engine;

  const ownerMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of show.patch) {
      if (p.universe !== 1) continue;
      for (let off = 0; off < p.channelCount; off++) {
        map.set(p.address + off, `${p.name} #${off + 1}`);
      }
    }
    return map;
  }, [show.patch]);

  const startAddress = page * PAGE_SIZE + 1;
  const addresses = Array.from({ length: PAGE_SIZE }, (_, i) => startAddress + i);

  return (
    <div className="flex flex-col gap-4 p-4 max-w-[1600px] mx-auto w-full">
      <div className="surface-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#ededed]">原始 512 通道檢視與覆蓋</h2>
          <p className="text-xs text-[#85858b] mt-0.5">
            數值即為正在送出的 DMX512 幀（address 1–512，對應內部 index 0–511）。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 bg-[#0f0f10] p-1 rounded-lg border border-[rgba(237,237,237,0.08)]">
            {Array.from({ length: 8 }, (_, idx) => {
              const s = idx * PAGE_SIZE + 1;
              const e = s + PAGE_SIZE - 1;
              const active = idx === page;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPage(idx)}
                  className={`font-mono-num text-xs px-2.5 h-8 rounded-md transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#232325] text-[#ededed] border border-[rgba(237,237,237,0.14)]'
                      : 'text-[#85858b] hover:text-[#ededed] border border-transparent'
                  }`}
                >
                  {s}–{e}
                </button>
              );
            })}
          </div>

          <HoldButton
            label="清除全部手動"
            holdingLabel="按住清除"
            icon={<Eraser size={15} strokeWidth={1.5} />}
            onConfirm={() => onCommand({ type: 'clearProgrammer' })}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2">
        {addresses.map((address) => {
          const val = outputChannels[address - 1] ?? 0;
          const owner = ownerMap.get(address);
          const pct = (val / 255) * 100;
          return (
            <div
              key={address}
              className="surface-card p-2.5 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono-num text-xs text-[#a1a1a6]">{address}</span>
                <span className="font-mono-num text-xs text-[#ededed]">
                  {formatDmxValue(val, unit)}
                </span>
              </div>

              <div className="h-2 w-full rounded bg-[#0f0f10] overflow-hidden border border-[rgba(237,237,237,0.06)]">
                <div
                  className="h-full"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: val > 0 ? '#d9922e' : 'transparent',
                  }}
                />
              </div>

              <input
                type="range"
                min={0}
                max={255}
                value={val}
                aria-label={`通道 ${address}`}
                onChange={(e) =>
                  onCommand({
                    type: 'setRawChannel',
                    address,
                    value: Number(e.target.value),
                  })
                }
                className="w-full accent-[#d9922e] cursor-pointer"
              />

              <div className="text-[11px] text-[#85858b] truncate h-4">
                {owner ?? '未指派'}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
