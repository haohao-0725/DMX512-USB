import { useEffect, useRef, useState } from 'react';
import { createConsoleConnection, type ConsoleConnection } from './client';
import { FloatingPlaybackBar } from './components/FloatingPlaybackBar';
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

export interface AudioOutputSink {
  deviceId: string;
  label: string;
}

export interface SharedAudioState {
  audioName: string | null;
  audioPath: string | null;
  audioUrl: string | null;
  audioMissingPath: string | null;
  audioOutputEnabled: boolean;
  audioDevices: AudioOutputSink[];
  selectedSinkId: string;
  audioNotice: string | null;
  onToggleOutput: () => void;
  onSelectSink: (sinkId: string) => void;
  onRefreshDevices: (requestPermission: boolean) => void;
  onLoadAudioFile: (file: File) => void;
  onPickAudioNative: () => void;
  onClearAudio: () => void;
  onSeekAudio: (positionMs: number, commitAudio?: boolean) => void;
}

function audioMimeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4')) return 'audio/mp4';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.aac')) return 'audio/aac';
  return 'audio/mpeg';
}

function basenameFromPath(fullPath: string): string {
  const parts = fullPath.split(/[\\/]/);
  return parts[parts.length - 1] || fullPath;
}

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
  const snapshotRef = useRef<ConsoleSnapshot | null>(null);
  snapshotRef.current = snapshot;
  const lastSeekRef = useRef<{ ms: number; at: number } | null>(null);

  // Persistent audio player state lifted to App so switching tabs NEVER kills or loses loaded music.
  const audioRef = useRef<HTMLAudioElement>(null);
  const [audioName, setAudioName] = useState<string | null>(null);
  const [audioPath, setAudioPath] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioMissingPath, setAudioMissingPath] = useState<string | null>(null);
  const lastAutoLoadedPathRef = useRef<string | null>(null);
  const [audioOutputEnabled, setAudioOutputEnabled] = useState(true);
  const [audioDevices, setAudioDevices] = useState<AudioOutputSink[]>([
    { deviceId: 'default', label: '系統預設輸出裝置' },
  ]);
  const [selectedSinkId, setSelectedSinkId] = useState('default');
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  const isRemote = isRemoteRoute || previewRemote;

  useEffect(() => {
    const conn = createConsoleConnection(isRemoteRoute ? 'remote' : 'desktop', {
      onSnapshot: setSnapshot,
      onConnectionChange: setWsConnected,
    });
    connRef.current = conn;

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

  // Global keyboard shortcuts (desktop only):
  // Space = play/pause (even after clicking a button!), ArrowLeft / ArrowRight = seek -5s / +5s.
  useEffect(() => {
    if (isRemote) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTextField =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);
      if (isTextField) {
        return;
      }
      const snap = snapshotRef.current;
      if (!snap) return;
      if (e.code === 'Space') {
        // Prevent Space from re-activating the previously clicked button.
        e.preventDefault();
        e.stopPropagation();
        if (tag === 'BUTTON') {
          target?.blur();
        }
        sendCommand({ type: snap.engine.timelinePlaying ? 'timelinePause' : 'timelinePlay' });
      } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        if (tag === 'BUTTON') return;
        e.preventDefault();
        const deltaMs = e.code === 'ArrowRight' ? 5000 : -5000;
        const now = performance.now();
        const baseMs =
          lastSeekRef.current && now - lastSeekRef.current.at < 400
            ? lastSeekRef.current.ms
            : snap.engine.timelinePositionMs;
        const nextMs = Math.max(0, Math.min(snap.engine.timelineDurationMs, baseMs + deltaMs));
        lastSeekRef.current = { ms: nextMs, at: now };
        sendCommand({ type: 'timelineSeek', position_ms: nextMs });
        if (audioRef.current && audioRef.current.src) {
          audioRef.current.currentTime = nextMs / 1000;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isRemote]);

  // Warn before closing the desktop window if Patch, Stage, or Timeline has unsaved edits.
  useEffect(() => {
    if (isRemote) return;
    const getDirtyLabels = () => {
      const eng = snapshotRef.current?.engine;
      if (!eng) return [];
      const items: string[] = [];
      if (eng.dirtyPatch) items.push('Patch / 群組 / 場景 / 輪替');
      if (eng.dirtyStage) items.push('3D 舞台場景');
      if (eng.dirtyTimeline) items.push('燈表 / Cue / 時間碼');
      return items;
    };

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (getDirtyLabels().length > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    let unlisten: (() => void) | undefined;
    let allowClose = false;
    void (async () => {
      if (typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__)) {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const { confirm } = await import('@tauri-apps/plugin-dialog');
        const win = getCurrentWindow();
        unlisten = await win.onCloseRequested(async (event) => {
          if (allowClose) return;
          const dirty = getDirtyLabels();
          if (dirty.length === 0) return;
          event.preventDefault();
          const ok = await confirm(
            `以下項目尚有未儲存的變更：\n• ${dirty.join('\n• ')}\n\n確定要不儲存直接關閉嗎？`,
            { title: '未儲存變更提醒', kind: 'warning', okLabel: '不儲存關閉', cancelLabel: '返回存檔' },
          );
          if (ok) {
            allowClose = true;
            await win.close();
          }
        });
      }
    })();

    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      unlisten?.();
    };
  }, [isRemote]);

  // Revoke object URL only when replaced or entire App unmounts.
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const refreshAudioOutputs = async (requestPermission = false) => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) {
        setAudioDevices([{ deviceId: 'default', label: '系統預設輸出裝置' }]);
        return;
      }
      if (requestPermission && navigator.mediaDevices.getUserMedia) {
        try {
          const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          for (const track of tempStream.getTracks()) track.stop();
          setAudioNotice(null);
        } catch {
          setAudioNotice(
            '未授權讀取音訊裝置名稱，WebView2 僅列出系統預設輸出；也可直接於 Windows 聲音設定選擇 EVO4 等預設裝置。',
          );
        }
      }
      const list = await navigator.mediaDevices.enumerateDevices();
      const rawOutputs = list.filter((d) => d.kind === 'audiooutput');
      const hasLabels = rawOutputs.some((d) => Boolean(d.label));
      const outputs = rawOutputs.map((d, idx) => ({
        deviceId: d.deviceId,
        label:
          d.label ||
          (d.deviceId === 'default' ? '系統預設輸出裝置' : `音訊輸出介面 ${idx + 1}`),
      }));
      setAudioDevices(
        outputs.length > 0 ? outputs : [{ deviceId: 'default', label: '系統預設輸出裝置' }],
      );
      if (!hasLabels && !requestPermission) {
        setAudioNotice(
          '瀏覽器預設隱藏音訊介面名稱（如 EVO4）；請點右側重新整理圖示並允許權限，即可列出所有輸出介面。',
        );
      }
    } catch {
      setAudioDevices([{ deviceId: 'default', label: '系統預設輸出裝置' }]);
    }
  };

  useEffect(() => {
    if (!isRemoteRoute) {
      void refreshAudioOutputs(false);
    }
  }, [isRemoteRoute]);

  // Apply mute state & selected output sink (`setSinkId`) persistently.
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = !audioOutputEnabled;
    if (selectedSinkId && typeof el.setSinkId === 'function') {
      void el.setSinkId(selectedSinkId).catch(() => {
        setAudioNotice('此音訊輸出介面暫時無法切換，將改用系統預設輸出。');
      });
    }
  }, [audioOutputEnabled, selectedSinkId, audioUrl]);

  // Keep `<audio>` synced with engine play/pause/stop/position while ignoring stale in-flight snapshots after a manual seek.
  const timelinePlaying = snapshot?.engine.timelinePlaying ?? false;
  const timelinePosMs = snapshot?.engine.timelinePositionMs ?? 0;

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    const recentManualSeek =
      lastSeekRef.current && performance.now() - lastSeekRef.current.at < 400;
    if (timelinePlaying) {
      if (!recentManualSeek && Math.abs(el.currentTime * 1000 - timelinePosMs) > 450) {
        el.currentTime = timelinePosMs / 1000;
      }
      if (el.paused) {
        void el.play().catch(() => {});
      }
    } else {
      if (!el.paused) el.pause();
      if (!recentManualSeek && timelinePosMs === 0 && el.currentTime > 0.05) {
        el.currentTime = 0;
      }
    }
  }, [timelinePlaying, timelinePosMs, audioUrl]);

  const decodeAndStoreAudio = async (
    arrayBuf: ArrayBuffer,
    fileName: string,
    filePath: string | null,
    blobMime: string,
  ) => {
    setAudioNotice(null);
    setAudioMissingPath(null);
    const blob = new Blob([arrayBuf], { type: blobMime });
    const nextUrl = URL.createObjectURL(blob);
    setAudioUrl(nextUrl);
    setAudioName(fileName);
    setAudioPath(filePath);
    if (filePath) lastAutoLoadedPathRef.current = filePath;
    sendCommand({ type: 'setTimeSource', source: 'audio' });

    try {
      const ctx = new AudioContext();
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      const raw = decoded.getChannelData(0);
      const buckets = 1200;
      const step = Math.max(1, Math.floor(raw.length / buckets));
      const energyBuckets: number[] = [];
      let maxEnergy = 0.0001;
      for (let i = 0; i < buckets; i++) {
        let sumSq = 0;
        let peak = 0;
        const start = i * step;
        const end = Math.min(raw.length, start + step);
        const count = Math.max(1, end - start);
        for (let j = start; j < end; j++) {
          const sample = raw[j];
          sumSq += sample * sample;
          const abs = Math.abs(sample);
          if (abs > peak) peak = abs;
        }
        const rms = Math.sqrt(sumSq / count);
        // Blend RMS with peak transient so drum hits remain clearly visible even at 1x zoom.
        const val = 0.72 * rms + 0.28 * peak;
        if (val > maxEnergy) maxEnergy = val;
        energyBuckets.push(val);
      }
      // Gentle gamma shaping keeps dynamic contrast legible even on loudness-war rock mixes.
      const normalized = energyBuckets.map((v) => Number(Math.pow(v / maxEnergy, 1.35).toFixed(3)));
      sendCommand({
        type: 'setTimelineAudio',
        audio_file_name: fileName,
        audio_file_path: filePath,
        waveform_peaks: normalized,
      });
      sendCommand({
        type: 'setTimelineDuration',
        duration_ms: Math.round(decoded.duration * 1000),
      });
      await ctx.close();
      setAudioNotice(
        filePath
          ? '已連結音檔路徑並嵌入 1200 筆高解析 RMS 波形，另存燈表後下次開啟會自動載入。'
          : '已嵌入 1200 筆高解析 RMS 波形，另存燈表時會一併寫入 .dmxtimeline.json。',
      );
    } catch {
      sendCommand({
        type: 'setTimelineAudio',
        audio_file_name: fileName,
        audio_file_path: filePath,
        waveform_peaks: [],
      });
      setAudioNotice('此音檔格式無法解碼波形，仍可使用時間軸與音檔播放對位。');
    }
  };

  const handleLoadAudioFile = async (file: File) => {
    const arrayBuf = await file.arrayBuffer();
    await decodeAndStoreAudio(
      arrayBuf,
      file.name,
      null,
      file.type || audioMimeFromName(file.name),
    );
  };

  const handlePickAudioNative = async () => {
    const conn = connRef.current;
    if (!conn) return;
    const picked = await conn.pickAudioFilePath();
    if (!picked) return;
    try {
      const bytes = await conn.readAudioFileBytes(picked);
      const name = basenameFromPath(picked);
      await decodeAndStoreAudio(bytes, name, picked, audioMimeFromName(name));
    } catch (err) {
      setAudioNotice(`讀取音檔失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Auto-load saved `audioFilePath` when opening a timeline on desktop, or show relink prompt if missing.
  const showAudioPath = snapshot?.engine.show.audioFilePath ?? null;
  useEffect(() => {
    if (isRemote || !showAudioPath || !connRef.current) return;
    if (lastAutoLoadedPathRef.current === showAudioPath) return;
    lastAutoLoadedPathRef.current = showAudioPath;
    const conn = connRef.current;
    void (async () => {
      const exists = await conn.checkAudioFileExists(showAudioPath);
      if (!exists) {
        setAudioMissingPath(showAudioPath);
        setAudioPath(showAudioPath);
        setAudioUrl(null);
        return;
      }
      try {
        const bytes = await conn.readAudioFileBytes(showAudioPath);
        const name = snapshotRef.current?.engine.show.audioFileName ?? basenameFromPath(showAudioPath);
        await decodeAndStoreAudio(bytes, name, showAudioPath, audioMimeFromName(name));
      } catch {
        setAudioMissingPath(showAudioPath);
      }
    })();
  }, [isRemote, showAudioPath]);

  const handleSeekAudio = (posMs: number, commitAudio = true) => {
    lastSeekRef.current = { ms: posMs, at: performance.now() };
    sendCommand({ type: 'timelineSeek', position_ms: posMs });
    if (commitAudio && audioRef.current && audioUrl) {
      audioRef.current.currentTime = posMs / 1000;
    }
  };

  const sharedAudio: SharedAudioState = {
    audioName,
    audioPath,
    audioUrl,
    audioMissingPath,
    audioOutputEnabled,
    audioDevices,
    selectedSinkId,
    audioNotice,
    onToggleOutput: () => setAudioOutputEnabled((v) => !v),
    onSelectSink: setSelectedSinkId,
    onRefreshDevices: (req) => void refreshAudioOutputs(req),
    onLoadAudioFile: (file) => void handleLoadAudioFile(file),
    onPickAudioNative: () => void handlePickAudioNative(),
    onClearAudio: () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setAudioUrl(null);
      setAudioName(null);
      setAudioPath(null);
      setAudioMissingPath(null);
      setAudioNotice(null);
      lastAutoLoadedPathRef.current = null;
    },
    onSeekAudio: handleSeekAudio,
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
    <div className="h-dvh overflow-hidden flex flex-col bg-[#141415] text-[#ededed]">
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

      <main className="flex-1 min-h-0 overflow-y-auto pb-24">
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
            audio={sharedAudio}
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
        ) : activeTab === 'patch' && connRef.current ? (
          <FixturesPatchView
            snapshot={snapshot}
            connection={connRef.current}
            sendChecked={sendChecked}
          />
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

      {/* Persistent floating playback bar shown whenever timeline is active */}
      {!isRemote && snapshot ? (
        <FloatingPlaybackBar
          snapshot={snapshot}
          onCommand={sendCommand}
          onScrub={handleSeekAudio}
        />
      ) : null}

      {/* Persistent hidden audio element so switching tabs never interrupts sound */}
      {audioUrl ? <audio ref={audioRef} src={audioUrl} className="hidden" /> : null}
    </div>
  );
}
