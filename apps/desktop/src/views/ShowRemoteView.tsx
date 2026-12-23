import { useRef, useState } from 'react';
import {
  Check,
  Copy,
  FilePlus2,
  FolderOpen,
  FolderSearch,
  RefreshCw,
  RotateCcw,
  Save,
  Smartphone,
  Usb,
} from 'lucide-react';
import type { ConsoleConnection, SplitFileKind } from '../client';
import { isTauriRuntime } from '../client';
import { HoldButton } from '../components/HoldButton';
import type { ConsoleSnapshot, EngineCommand, ProjectFileEntry } from '../types';

interface ShowRemoteViewProps {
  snapshot: ConsoleSnapshot;
  connection: ConsoleConnection;
  onCommand: (cmd: EngineCommand) => void;
  onOpenRemotePreview: () => void;
}

const FILE_KIND_LABELS: Record<ProjectFileEntry['kind'], string> = {
  patch: 'Patch',
  stage: '3D 舞台',
  timeline: '燈表歌曲',
  show: '完整場次',
};

export function ShowRemoteView({
  snapshot,
  connection,
  onCommand,
  onOpenRemotePreview,
}: ShowRemoteViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [folderPath, setFolderPath] = useState<string | null>(null);
  const [folderFiles, setFolderFiles] = useState<ProjectFileEntry[]>([]);

  const handleSave = async (kind: SplitFileKind, defaultName: string) => {
    setNotice(null);
    const res = await connection.saveSplitWithDialog(kind, defaultName);
    if (res.ok) {
      setNotice({ kind: 'ok', text: `已儲存：${res.path ?? defaultName}` });
      if (folderPath) {
        const refreshed = await connection.listFolder(folderPath);
        if (refreshed.ok && refreshed.files) setFolderFiles(refreshed.files);
      }
    } else if (res.error) {
      setNotice({ kind: 'err', text: res.error });
    }
  };

  const handleLoadAny = async () => {
    setNotice(null);
    if (isTauriRuntime()) {
      const res = await connection.loadProjectFileWithDialog();
      if (res.ok) setNotice({ kind: 'ok', text: '已依檔案類型載入對應設定。' });
      else if (res.error) setNotice({ kind: 'err', text: res.error });
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = await connection.importAnyText(text);
    if (res.ok) setNotice({ kind: 'ok', text: `已載入：${file.name}` });
    else setNotice({ kind: 'err', text: res.error ?? '載入失敗。' });
    e.target.value = '';
  };

  const handlePickFolder = async () => {
    setNotice(null);
    const res = await connection.pickAndListFolder();
    if (res.ok && res.dirPath) {
      setFolderPath(res.dirPath);
      setFolderFiles(res.files ?? []);
    } else if (res.error) {
      setNotice({ kind: 'err', text: res.error });
    }
  };

  const handleRefreshFolder = async () => {
    if (!folderPath) return;
    const res = await connection.listFolder(folderPath);
    if (res.ok) setFolderFiles(res.files ?? []);
    else if (res.error) setNotice({ kind: 'err', text: res.error });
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
    <div className="flex flex-col gap-4 p-4 max-w-[1320px] mx-auto w-full">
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
        {/* Split File Persistence (ADR-0005) */}
        <section className="surface-card p-5 flex flex-col gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#ededed]">拆分存檔管理（Patch / 3D 舞台 / 燈表）</h2>
            <p className="text-xs text-[#85858b] mt-1">
              三種檔案各自獨立、帶 schemaVersion 1；讀取時會自動辨識類型，只替換對應區塊。
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleSave('patch', 'rig.dmxpatch.json')}
              className="h-10 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center justify-center gap-1.5 hover:bg-[#2c2c2f] cursor-pointer"
            >
              <Save size={14} strokeWidth={1.5} />
              另存 Patch 檔
            </button>
            <button
              type="button"
              onClick={() => handleSave('stage', 'stage.dmxstage.json')}
              className="h-10 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center justify-center gap-1.5 hover:bg-[#2c2c2f] cursor-pointer"
            >
              <Save size={14} strokeWidth={1.5} />
              另存 3D 舞台檔
            </button>
            <button
              type="button"
              onClick={() => handleSave('timeline', 'song-01.dmxtimeline.json')}
              className="h-10 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center justify-center gap-1.5 hover:bg-[#2c2c2f] cursor-pointer"
            >
              <Save size={14} strokeWidth={1.5} />
              另存燈表（歌曲）
            </button>
            <button
              type="button"
              onClick={() => handleSave('show', 'club-show.json')}
              className="h-10 px-3 rounded-lg bg-[#ededed] text-[#141415] text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#d6d6d8] cursor-pointer"
            >
              <Save size={14} strokeWidth={1.5} />
              另存完整備份
            </button>
          </div>

          <div className="rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] p-3 flex flex-col gap-1 text-xs">
            <div className="flex justify-between">
              <span className="text-[#85858b]">目前場次 / 燈具</span>
              <span className="font-mono-num text-[#ededed]">
                {snapshot.engine.show.name} · {snapshot.engine.show.patch.length} 顆（{totalChannels} / 512 ch）
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#85858b]">群組 / 場景 / Cue</span>
              <span className="font-mono-num text-[#ededed]">
                {snapshot.engine.show.groups.length} / {snapshot.engine.show.scenes.length} /{' '}
                {snapshot.engine.show.cues.length}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleLoadAny}
              className="h-10 px-4 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 hover:bg-[#2c2c2f] cursor-pointer"
            >
              <FolderOpen size={15} strokeWidth={1.5} />
              讀取單一檔案（自動辨識）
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
              icon={<RotateCcw size={14} strokeWidth={1.5} />}
              onConfirm={() => {
                onCommand({ type: 'resetDefaultShow' });
                setNotice({ kind: 'ok', text: '已還原社團預設場次（含動態 FX 範例燈表）。' });
              }}
            />
            <HoldButton
              label="空白場次"
              holdingLabel="按住清空"
              icon={<FilePlus2 size={14} strokeWidth={1.5} />}
              onConfirm={() => {
                onCommand({ type: 'resetBlankShow' });
                setNotice({ kind: 'ok', text: '已建立空白場次（保留 3 款預設燈庫與三腳架舞台範本）。' });
              }}
            />
          </div>
        </section>

        {/* Performance Folder Quick-Switch List (10+ songs) */}
        <section className="surface-card p-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#ededed]">演出資料夾清單（快速切換多首歌）</h2>
              <p className="text-xs text-[#85858b] mt-0.5">
                選擇存放 Patch、3D 舞台與多首燈表檔案的資料夾，點選即可直接切換。
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handlePickFolder}
                className="h-9 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FolderSearch size={14} strokeWidth={1.5} />
                選擇資料夾
              </button>
              {folderPath ? (
                <button
                  type="button"
                  onClick={handleRefreshFolder}
                  className="h-9 w-9 inline-flex items-center justify-center rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
                  title="重新整理清單"
                >
                  <RefreshCw size={14} strokeWidth={1.5} />
                </button>
              ) : null}
            </div>
          </div>

          {folderPath ? (
            <div className="font-mono-num text-[11px] text-[#85858b] truncate bg-[#141415] border border-[rgba(237,237,237,0.06)] rounded px-2.5 py-1.5">
              {folderPath}
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5 max-h-[240px] overflow-y-auto pr-1">
            {folderFiles.length === 0 ? (
              <div className="rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.06)] p-6 text-center text-xs text-[#85858b]">
                {folderPath
                  ? '此資料夾目前沒有 .dmxpatch.json / .dmxstage.json / .dmxtimeline.json / .json 檔案。'
                  : '尚未選擇演出資料夾。'}
              </div>
            ) : (
              folderFiles.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  onClick={async () => {
                    const res = await connection.loadProjectFileByPath(entry.path);
                    if (res.ok) setNotice({ kind: 'ok', text: `已載入 ${entry.name}` });
                    else setNotice({ kind: 'err', text: res.error ?? '載入失敗。' });
                  }}
                  className="flex items-center justify-between gap-2 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] hover:border-[rgba(217,146,46,0.5)] px-3 py-2 text-left cursor-pointer transition-colors"
                >
                  <span className="text-xs text-[#ededed] truncate">{entry.name}</span>
                  <span className="font-mono-num text-[11px] text-[#a1a1a6] bg-[#232325] px-2 py-0.5 rounded shrink-0">
                    {FILE_KIND_LABELS[entry.kind]}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>
      </div>

      {/* LAN Remote + Output Device */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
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

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[#85858b]">Wi-Fi 斷線時筆電端持續維持 DMX 輸出。</span>
            <button
              type="button"
              onClick={onOpenRemotePreview}
              className="h-9 px-3 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] hover:bg-[#2c2c2f] cursor-pointer"
            >
              在本機預覽平板介面
            </button>
          </div>
        </section>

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

          <div className="flex flex-col gap-2">
            {snapshot.availableDevices.map((dev) => {
              const active = snapshot.activeDevice?.id === dev.id;
              return (
                <div
                  key={dev.id}
                  className={`rounded-lg p-3 border flex items-center justify-between gap-3 ${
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
        </section>
      </div>
    </div>
  );
}
