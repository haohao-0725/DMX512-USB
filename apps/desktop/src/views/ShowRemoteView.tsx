import { useRef, useState } from 'react';
import {
  Check,
  Copy,
  FilePlus2,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  Save,
  Smartphone,
  Usb,
} from 'lucide-react';
import type { ConsoleConnection } from '../client';
import { isTauriRuntime } from '../client';
import { HoldButton } from '../components/HoldButton';
import type { ConsoleSnapshot, EngineCommand } from '../types';

interface ShowRemoteViewProps {
  snapshot: ConsoleSnapshot;
  connection: ConsoleConnection;
  onCommand: (cmd: EngineCommand) => void;
  onOpenRemotePreview: () => void;
}

export function ShowRemoteView({
  snapshot,
  connection,
  onCommand,
  onOpenRemotePreview,
}: ShowRemoteViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const handleSaveShow = async () => {
    setNotice(null);
    const res = await connection.saveShowWithDialog('club-show.json');
    if (res.ok) {
      setNotice({ kind: 'ok', text: `已儲存場次：${res.path ?? 'club-show.json'}` });
    } else if (res.error) {
      setNotice({ kind: 'err', text: res.error });
    }
  };

  const handleLoadShow = async () => {
    setNotice(null);
    if (isTauriRuntime()) {
      const res = await connection.loadShowWithDialog();
      if (res.ok) {
        setNotice({ kind: 'ok', text: '已載入場次檔案。' });
      } else if (res.error) {
        setNotice({ kind: 'err', text: res.error });
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = await connection.importShowText(text);
    if (res.ok) {
      setNotice({ kind: 'ok', text: `已載入場次：${file.name}` });
    } else {
      setNotice({ kind: 'err', text: res.error ?? '載入失敗。' });
    }
    e.target.value = '';
  };

  const handleCopy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      window.setTimeout(() => setCopiedUrl(null), 1500);
    } catch {
      setNotice({ kind: 'err', text: '無法存取剪貼簿，請手動複製網址。' });
    }
  };

  const totalChannels = snapshot.engine.show.patch.reduce((acc, p) => acc + p.channelCount, 0);

  return (
    <div className="flex flex-col gap-4 p-4 max-w-[1200px] mx-auto w-full">
      {notice ? (
        <div
          className={`rounded-lg px-4 py-2.5 text-sm border text-[#ededed] ${
            notice.kind === 'ok'
              ? 'bg-[rgba(76,195,138,0.14)] border-[rgba(76,195,138,0.4)]'
              : 'bg-[rgba(229,72,77,0.16)] border-[rgba(229,72,77,0.45)]'
          }`}
        >
          {notice.text}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Show file persistence */}
        <section className="surface-card p-5 flex flex-col gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#ededed]">場次檔案（Show JSON）</h2>
            <p className="text-xs text-[#85858b] mt-1">
              包含燈庫定義、Patch 位址、群組、場景與輪替設定（schemaVersion 1）。
            </p>
          </div>

          <div className="rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] p-3 flex flex-col gap-1 text-xs">
            <div className="flex justify-between">
              <span className="text-[#85858b]">目前場次</span>
              <span className="text-[#ededed]">{snapshot.engine.show.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#85858b]">燈具 / 通道</span>
              <span className="font-mono-num text-[#ededed]">
                {snapshot.engine.show.patch.length} 顆 · {totalChannels} / 512 ch
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#85858b]">群組 / 場景 / 輪替</span>
              <span className="font-mono-num text-[#ededed]">
                {snapshot.engine.show.groups.length} / {snapshot.engine.show.scenes.length} /{' '}
                {snapshot.engine.show.chases.length}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleSaveShow}
              className="h-10 px-4 rounded-lg bg-[#ededed] text-[#141415] text-sm font-medium inline-flex items-center gap-2 hover:bg-[#d6d6d8] transition-colors cursor-pointer"
            >
              <Save size={16} strokeWidth={1.5} />
              另存新檔
            </button>
            <button
              type="button"
              onClick={handleLoadShow}
              className="h-10 px-4 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-[#ededed] text-sm font-medium inline-flex items-center gap-2 hover:bg-[#2c2c2f] transition-colors cursor-pointer"
            >
              <FolderOpen size={16} strokeWidth={1.5} />
              讀取場次
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleFileChange}
              className="hidden"
            />
            <HoldButton
              label="還原社團預設"
              holdingLabel="按住還原"
              icon={<RotateCcw size={15} strokeWidth={1.5} />}
              onConfirm={() => {
                onCommand({ type: 'resetDefaultShow' });
                setNotice({ kind: 'ok', text: '已還原為社團預設場次（112 ch）。' });
              }}
            />
            <HoldButton
              label="空白場次（空白 Patch）"
              holdingLabel="按住清空"
              icon={<FilePlus2 size={15} strokeWidth={1.5} />}
              onConfirm={() => {
                onCommand({ type: 'resetBlankShow' });
                setNotice({
                  kind: 'ok',
                  text: '已建立空白場次（保留 3 款預設燈庫，Patch 為空）。',
                });
              }}
            />
          </div>
        </section>

        {/* LAN Web Remote */}
        <section className="surface-card p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#ededed]">平板 LAN 多點觸控遙控</h2>
              <p className="text-xs text-[#85858b] mt-1">
                平板連到同一個 Wi-Fi 或筆電熱點後，以瀏覽器開啟下列網址即可即時控制。
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onCommand({ type: 'refreshLanUrls' });
                  setNotice({ kind: 'ok', text: '已重新偵測區網 IP 位址。' });
                }}
                className="h-8 px-2.5 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1 hover:bg-[#2c2c2f] cursor-pointer"
                title="先開軟體後才連上 Wi-Fi 時可點此更新 IP"
              >
                <RefreshCw size={13} strokeWidth={1.5} />
                重新偵測 IP
              </button>
              <div className="flex items-center gap-1.5 rounded-md bg-[#141415] border border-[rgba(237,237,237,0.08)] px-2.5 py-1 text-xs">
                <Smartphone size={14} strokeWidth={1.5} className="text-[#a1a1a6]" />
                <span className="font-mono-num text-[#ededed]">{snapshot.remoteClientCount}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {snapshot.lanUrls.map((url) => (
              <div
                key={url}
                className="flex items-center justify-between gap-2 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] px-3 py-2"
              >
                <span className="font-mono-num text-xs text-[#ededed] truncate">{url}</span>
                <button
                  type="button"
                  onClick={() => handleCopy(url)}
                  className="h-8 px-2.5 rounded bg-[#232325] border border-[rgba(237,237,237,0.1)] text-xs text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2c2c2f] shrink-0 cursor-pointer"
                >
                  {copiedUrl === url ? (
                    <>
                      <Check size={14} strokeWidth={1.5} className="text-[#4cc38a]" />
                      已複製
                    </>
                  ) : (
                    <>
                      <Copy size={14} strokeWidth={1.5} />
                      複製
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-[#85858b]">
              Wi-Fi 斷線時筆電端持續維持 DMX 輸出，平板重連自動同步。
            </span>
            <button
              type="button"
              onClick={onOpenRemotePreview}
              className="h-9 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] hover:bg-[#2c2c2f] transition-colors cursor-pointer"
            >
              在本機預覽平板介面
            </button>
          </div>
        </section>
      </div>

      {/* Output Device Selection */}
      <section className="surface-card p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#ededed]">DMX 輸出裝置</h2>
            <p className="text-xs text-[#85858b] mt-0.5">
              偵測到 CYL-6602 時優先使用實機輸出，未插線時自動切換至模擬模式。
            </p>
          </div>
          <button
            type="button"
            onClick={() => onCommand({ type: 'rescanDevices' })}
            className="h-9 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2c2c2f] cursor-pointer"
          >
            <RefreshCw size={14} strokeWidth={1.5} />
            重新掃描
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {snapshot.availableDevices.map((dev) => {
            const active = snapshot.activeDevice?.id === dev.id;
            return (
              <div
                key={dev.id}
                className={`rounded-lg p-3.5 border flex items-center justify-between gap-3 ${
                  active
                    ? 'bg-[#232325] border-[#d9922e]'
                    : 'bg-[#141415] border-[rgba(237,237,237,0.08)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Usb size={15} strokeWidth={1.5} className="text-[#a1a1a6] shrink-0" />
                    <span className="text-sm font-medium text-[#ededed] truncate">{dev.name}</span>
                  </div>
                  <div className="font-mono-num text-xs text-[#85858b] mt-1 truncate">
                    {dev.manufacturer ?? '-'} · {dev.serial ?? dev.id}
                    {dev.vid && dev.pid
                      ? ` · ${dev.vid.toString(16).padStart(4, '0')}:${dev.pid.toString(16).padStart(4, '0')}`
                      : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={active}
                  onClick={() => onCommand({ type: 'switchDevice', device_id: dev.id })}
                  className={`h-9 px-3 rounded-md text-xs font-medium shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[rgba(217,146,46,0.18)] text-[#d9922e] border border-[rgba(217,146,46,0.4)] cursor-default'
                      : 'bg-[#232325] border border-[rgba(237,237,237,0.12)] text-[#ededed] hover:bg-[#2c2c2f]'
                  }`}
                >
                  {active ? '使用中' : '切換輸出'}
                </button>
              </div>
            );
          })}
        </div>

        <p className="text-xs text-[#85858b] border-t border-[rgba(237,237,237,0.08)] pt-3">
          安全提醒：CYL-6602 本體無實際電氣隔離，正式演出建議於輸出端串接光耦 DMX 分路器。
        </p>
      </section>
    </div>
  );
}
