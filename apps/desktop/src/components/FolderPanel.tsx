import { FolderSearch, RefreshCw } from 'lucide-react';
import type { ProjectFileEntry } from '../types';

interface FolderPanelProps {
  title?: string;
  folderPath: string | null;
  files: ProjectFileEntry[];
  onPickFolder: () => void;
  onRefreshFolder: () => void;
  onOpenFile: (entry: ProjectFileEntry) => void;
  filterKind?: 'all' | 'timeline';
  maxHeightClass?: string;
}

const FILE_KIND_LABELS: Record<ProjectFileEntry['kind'], string> = {
  patch: 'Patch',
  stage: '3D 舞台',
  timeline: '燈表歌曲',
  fixture: '燈庫定義',
  show: '完整場次',
};

/**
 * Shared project-folder quick switcher shown in both Show/Remote and Timeline/3D views.
 */
export function FolderPanel({
  title = '演出資料夾清單',
  folderPath,
  files,
  onPickFolder,
  onRefreshFolder,
  onOpenFile,
  filterKind = 'all',
  maxHeightClass = 'max-h-[240px]',
}: FolderPanelProps) {
  const visibleFiles =
    filterKind === 'timeline'
      ? files.filter((f) => f.kind === 'timeline' || f.kind === 'show')
      : files;

  return (
    <section className="surface-card p-4 flex flex-col gap-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[#ededed]">{title}</h2>
          <p className="text-xs text-[#85858b] mt-0.5">
            {filterKind === 'timeline'
              ? '直接點選歌曲燈表即可切換，不需離開時間碼與 3D 頁面。'
              : '選擇存放 Patch、燈庫、3D 舞台與多首燈表檔案的資料夾。'}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onPickFolder}
            className="h-8 px-2.5 rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-xs text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#2c2c2f]"
          >
            <FolderSearch size={14} strokeWidth={1.5} />
            選擇資料夾
          </button>
          {folderPath ? (
            <button
              type="button"
              onClick={onRefreshFolder}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-[#232325] border border-[rgba(237,237,237,0.12)] text-[#a1a1a6] hover:text-[#ededed] cursor-pointer"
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

      <div className={`flex flex-col gap-1.5 ${maxHeightClass} overflow-y-auto pr-1`}>
        {visibleFiles.length === 0 ? (
          <div className="rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.06)] p-4 text-center text-xs text-[#85858b]">
            {folderPath
              ? '此資料夾目前沒有對應的燈表 / Patch / 舞台檔案。'
              : '尚未選擇演出資料夾。'}
          </div>
        ) : (
          visibleFiles.map((entry) => (
            <button
              key={entry.path}
              type="button"
              onClick={() => onOpenFile(entry)}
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
  );
}
