import {
  Box,
  Clock3,
  Grid3x3,
  Radio,
  SlidersVertical,
  TableProperties,
  Power,
  Wifi,
} from 'lucide-react';
import { Fader } from './Fader';
import type { ConsoleSnapshot, DisplayUnit } from '../types';

export type DesktopTab = 'live' | 'timeline' | 'stage' | 'channels' | 'patch' | 'show';

interface TopBarProps {
  isRemote: boolean;
  wsConnected: boolean;
  snapshot: ConsoleSnapshot | null;
  activeTab: DesktopTab;
  onSelectTab: (tab: DesktopTab) => void;
  unit: DisplayUnit;
  onToggleUnit: () => void;
  onGrandMasterChange: (value: number) => void;
  onBlackoutToggle: () => void;
}

const DESKTOP_TABS: { id: DesktopTab; label: string; icon: typeof SlidersVertical }[] = [
  { id: 'live', label: '現場控制', icon: SlidersVertical },
  { id: 'timeline', label: '時間碼與 3D', icon: Clock3 },
  { id: 'stage', label: '3D 場景', icon: Box },
  { id: 'channels', label: '通道覆蓋', icon: Grid3x3 },
  { id: 'patch', label: '燈庫與 Patch', icon: TableProperties },
  { id: 'show', label: '場次與連線', icon: Radio },
];

export function TopBar({
  isRemote,
  wsConnected,
  snapshot,
  activeTab,
  onSelectTab,
  unit,
  onToggleUnit,
  onGrandMasterChange,
  onBlackoutToggle,
}: TopBarProps) {
  const blackout = snapshot?.engine.blackout ?? false;
  const grandMaster = snapshot?.engine.grandMaster ?? 255;
  const activeDevice = snapshot?.activeDevice;
  const status = snapshot?.deviceStatus;

  const isHardware = activeDevice?.kind === 'cyl-6602';
  const isError = !wsConnected || status?.state === 'error' || status?.state === 'disconnected';
  const statusColor = !wsConnected
    ? '#e5484d'
    : isError
      ? '#e5484d'
      : isHardware
        ? '#4cc38a'
        : '#a1a1a6';

  const statusLabel = !wsConnected
    ? '主控離線'
    : status?.state === 'error'
      ? '硬體錯誤'
      : isHardware
        ? 'CYL-6602'
        : '模擬輸出';

  return (
    <header className="sticky top-0 z-30 shrink-0 bg-[#0f0f10] border-b border-[rgba(237,237,237,0.08)]">
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2 min-h-[60px]">
        {/* Brand + honest output status */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect x="2" y="2" width="20" height="20" rx="5" fill="#232325" />
              <rect x="6" y="5" width="2" height="14" rx="1" fill="#52525b" />
              <rect x="11" y="5" width="2" height="14" rx="1" fill="#52525b" />
              <rect x="16" y="5" width="2" height="14" rx="1" fill="#52525b" />
              <rect x="5" y="9" width="4" height="2.5" rx="0.8" fill="#e8e6e0" />
              <rect x="10" y="6.5" width="4" height="2.5" rx="0.8" fill="#e8e6e0" />
              <rect x="15" y="13" width="4" height="2.5" rx="0.8" fill="#d9922e" />
            </svg>
            <span className="text-[15px] font-semibold text-[#ededed] tracking-tight whitespace-nowrap">
              DMX512-USB
            </span>
          </div>

          <div className="flex items-center gap-2 rounded-md bg-[#19191b] border border-[rgba(237,237,237,0.08)] px-2.5 py-1 text-xs shrink-0">
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: statusColor }}
            />
            <span className="text-[#ededed] whitespace-nowrap">{statusLabel}</span>
            <span className="font-mono-num text-[#85858b] whitespace-nowrap">
              {status ? `${status.measuredFps.toFixed(0)} fps` : '--'}
            </span>
          </div>

          {!isRemote && snapshot ? (
            <div className="hidden 2xl:flex items-center gap-1.5 text-xs text-[#85858b] shrink-0">
              <Wifi size={14} strokeWidth={1.5} />
              <span className="font-mono-num">平板 {snapshot.remoteClientCount}</span>
            </div>
          ) : null}
        </div>

        {/* Navigation tabs (desktop only) */}
        {!isRemote ? (
          <nav
            aria-label="主導覽"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-[#19191b] border border-[rgba(237,237,237,0.08)] p-1"
          >
            {DESKTOP_TABS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              const isDirty =
                (id === 'timeline' && snapshot?.engine.dirtyTimeline) ||
                (id === 'stage' && snapshot?.engine.dirtyStage) ||
                (id === 'patch' && snapshot?.engine.dirtyPatch) ||
                (id === 'show' &&
                  Boolean(
                    snapshot?.engine.dirtyPatch ||
                      snapshot?.engine.dirtyStage ||
                      snapshot?.engine.dirtyTimeline,
                  ));
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 h-8 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#232325] text-[#ededed] border border-[rgba(237,237,237,0.12)]'
                      : 'text-[#a1a1a6] hover:text-[#ededed] border border-transparent'
                  }`}
                >
                  <Icon size={15} strokeWidth={1.5} className="shrink-0" />
                  <span>{label}</span>
                  {isDirty ? (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[#d9922e] shrink-0"
                      title="有尚未儲存的變更"
                    />
                  ) : null}
                </button>
              );
            })}
          </nav>
        ) : null}

        {/* Always-visible controls: Unit switch, Grand Master, Blackout */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleUnit}
            className="h-9 min-w-[54px] px-2 rounded-lg bg-[#19191b] border border-[rgba(237,237,237,0.1)] text-xs font-mono-num text-[#a1a1a6] hover:text-[#ededed] hover:bg-[#232325] transition-colors cursor-pointer"
            title="切換數值顯示為 DMX（0–255）或百分比（0–100%）"
          >
            {unit === 'dmx' ? '0–255' : '0–100%'}
          </button>

          <div
            className={isRemote ? 'w-44' : 'w-48'}
            title="Grand Master 總亮度倍數（0 = 全暗，255 = 100% 原始亮度，僅縮放亮度軌）"
          >
            <Fader
              label="主控"
              value={grandMaster}
              unit={unit}
              orientation="horizontal"
              widthClass="w-24"
              fillColor={blackout ? '#52525b' : '#d9922e'}
              onChange={onGrandMasterChange}
              ariaLabel="Grand Master 總亮度倍數推桿"
            />
          </div>

          <button
            type="button"
            onClick={onBlackoutToggle}
            aria-pressed={blackout}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors cursor-pointer px-3.5 whitespace-nowrap ${
              isRemote ? 'h-12 min-w-[104px] text-sm' : 'h-10 min-w-[96px] text-[13px]'
            } ${
              blackout
                ? 'bg-[#e5484d] text-[#ededed] border border-[#f26b6f]'
                : 'bg-[#232325] text-[#ededed] border border-[rgba(229,72,77,0.5)] hover:bg-[rgba(229,72,77,0.18)]'
            }`}
          >
            <Power size={16} strokeWidth={1.5} />
            <span>{blackout ? '解除全黑' : '全黑'}</span>
          </button>
        </div>
      </div>

      {/* Honest disconnect warning bar */}
      {!wsConnected ? (
        <div className="bg-[rgba(229,72,77,0.16)] border-t border-[rgba(229,72,77,0.35)] px-4 py-1.5 text-xs text-[#ededed] flex items-center justify-between gap-2">
          <span>
            {isRemote
              ? '與主控電腦的連線已中斷，筆電端持續維持 DMX 輸出，正在自動重連。'
              : '與本機 DMX 引擎的 WebSocket 連線已中斷，正在嘗試重新連線。'}
          </span>
        </div>
      ) : null}

      {wsConnected && status?.state === 'error' ? (
        <div className="bg-[rgba(229,72,77,0.16)] border-t border-[rgba(229,72,77,0.35)] px-4 py-1.5 text-xs text-[#ededed]">
          硬體輸出異常：{status.lastError ?? '請檢查 USB 連線與 WinUSB 驅動。'}
        </div>
      ) : null}
    </header>
  );
}
