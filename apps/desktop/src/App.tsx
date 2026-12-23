import { useEffect, useRef, useState } from 'react';
import { createConsoleConnection, type ConsoleConnection } from './client';
import { TopBar, type DesktopTab } from './components/TopBar';
import type { ConsoleSnapshot, DisplayUnit, EngineCommand, ProjectFileEntry } from './types';
import { ChannelsView } from './views/ChannelsView';
import { FixturesPatchView } from './views/FixturesPatchView';
import { LiveView } from './views/LiveView';
import { RemoteView } from './views/RemoteView';
import { ShowRemoteView } from './views/ShowRemoteView';
import { StageEditorView } from './views/StageEditorView';
import { TimelineView } from './views/TimelineView';

const FOLDER_STORAGE_KEY = 'dmx512usb-project-folder';

function detectInitialRemoteMode(): boolean {
  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  return path.startsWith('/remote') || params.get('view') === 'remote';
}

export default function App() {
  const [isRemoteRoute] = useState(detectInitialRemoteMode);
  const [previewRemote, setPreviewRemote] = useState(false);
  const [activeTab, setActiveTab] = useState<DesktopTab>('live');
  const [unit, setUnit] = useState<DisplayUnit>('dmx');
  const [wsConnected, setWsConnected] = useState(false);
  const [snapshot, setSnapshot] = useState<ConsoleSnapshot | null>(null);
  const [folderPath, setFolderPath] = useState<string | null>(() => {
    try {
      return localStorage.getItem(FOLDER_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [folderFiles, setFolderFiles] = useState<ProjectFileEntry[]>([]);
  const connRef = useRef<ConsoleConnection | null>(null);

  const isRemote = isRemoteRoute || previewRemote;

  useEffect(() => {
    const conn = createConsoleConnection(isRemoteRoute ? 'remote' : 'desktop', {
      onSnapshot: setSnapshot,
      onConnectionChange: setWsConnected,
    });
    connRef.current = conn;

    // Auto-load remembered project folder listing once on desktop launch.
    if (!isRemoteRoute) {
      try {
        const savedDir = localStorage.getItem(FOLDER_STORAGE_KEY);
        if (savedDir) {
          void conn.listFolder(savedDir).then((res) => {
            if (res.ok && res.files) setFolderFiles(res.files);
          });
        }
      } catch {
        // Ignore storage restriction.
      }
    }

    return () => {
      conn.close();
      connRef.current = null;
    };
  }, [isRemoteRoute]);

  const sendCommand = (cmd: EngineCommand) => {
    connRef.current?.sendCommand(cmd);
  };

  const sendChecked = async (cmd: EngineCommand) => {
    if (!connRef.current) return { ok: false, error: '尚未連線到引擎' };
    return connRef.current.sendCommandChecked(cmd);
  };

  const handlePickFolder = async () => {
    if (!connRef.current) return;
    const res = await connRef.current.pickAndListFolder();
    if (res.ok && res.dirPath) {
      setFolderPath(res.dirPath);
      setFolderFiles(res.files ?? []);
      try {
        localStorage.setItem(FOLDER_STORAGE_KEY, res.dirPath);
      } catch {
        // Ignore storage errors.
      }
    }
  };

  const handleRefreshFolder = async () => {
    if (!connRef.current || !folderPath) return;
    const res = await connRef.current.listFolder(folderPath);
    if (res.ok && res.files) setFolderFiles(res.files);
  };

  const handleOpenFolderFile = async (entry: ProjectFileEntry) => {
    if (!connRef.current) return;
    await connRef.current.loadProjectFileByPath(entry.path);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#141415] text-[#ededed]">
      <TopBar
        isRemote={isRemote}
        wsConnected={wsConnected}
        snapshot={snapshot}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        unit={unit}
        onToggleUnit={() => setUnit((u) => (u === 'dmx' ? 'percent' : 'dmx'))}
        onGrandMasterChange={(value) => sendCommand({ type: 'setGrandMaster', value })}
        onBlackoutToggle={() =>
          sendCommand({
            type: 'setBlackout',
            enabled: !(snapshot?.engine.blackout ?? false),
          })
        }
      />

      <main className="flex-1 overflow-y-auto">
        {!snapshot ? (
          <div className="flex items-center justify-center h-[60vh] text-sm text-[#85858b]">
            正在連線至 DMX512-USB 引擎……
          </div>
        ) : isRemote ? (
          <RemoteView
            snapshot={snapshot}
            unit={unit}
            onCommand={sendCommand}
            onExitPreview={previewRemote ? () => setPreviewRemote(false) : undefined}
          />
        ) : activeTab === 'live' ? (
          <LiveView snapshot={snapshot} unit={unit} onCommand={sendCommand} />
        ) : activeTab === 'timeline' && connRef.current ? (
          <TimelineView
            snapshot={snapshot}
            connection={connRef.current}
            onCommand={sendCommand}
            folderPath={folderPath}
            folderFiles={folderFiles}
            onPickFolder={() => void handlePickFolder()}
            onRefreshFolder={() => void handleRefreshFolder()}
            onOpenFolderFile={(entry) => void handleOpenFolderFile(entry)}
          />
        ) : activeTab === 'stage' && connRef.current ? (
          <StageEditorView
            snapshot={snapshot}
            connection={connRef.current}
            onCommand={sendCommand}
          />
        ) : activeTab === 'channels' ? (
          <ChannelsView snapshot={snapshot} unit={unit} onCommand={sendCommand} />
        ) : activeTab === 'patch' ? (
          <FixturesPatchView snapshot={snapshot} sendChecked={sendChecked} />
        ) : connRef.current ? (
          <ShowRemoteView
            snapshot={snapshot}
            connection={connRef.current}
            onCommand={sendCommand}
            onOpenRemotePreview={() => setPreviewRemote(true)}
            folderPath={folderPath}
            folderFiles={folderFiles}
            onPickFolder={() => void handlePickFolder()}
            onRefreshFolder={() => void handleRefreshFolder()}
            onOpenFolderFile={(entry) => void handleOpenFolderFile(entry)}
          />
        ) : null}
      </main>
    </div>
  );
}
