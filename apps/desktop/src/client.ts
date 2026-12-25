import type { ConsoleSnapshot, ConsoleTick, EngineCommand, ProjectFileEntry } from './types';

interface ServerInfo {
  port: number;
  apiBase: string;
  wsUrl: string;
  lanUrls: string[];
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

export type SplitFileKind = 'patch' | 'stage' | 'timeline' | 'fixture' | 'show';

const SPLIT_EXT_MAP: Record<SplitFileKind, { ext: string; filterLabel: string }> = {
  patch: { ext: '.dmxpatch.json', filterLabel: 'DMX Patch 檔 (*.dmxpatch.json)' },
  stage: { ext: '.dmxstage.json', filterLabel: 'DMX 3D 舞台檔 (*.dmxstage.json)' },
  timeline: { ext: '.dmxtimeline.json', filterLabel: 'DMX 燈表檔 (*.dmxtimeline.json)' },
  fixture: { ext: '.dmxfixture.json', filterLabel: 'DMX 燈庫檔 (*.dmxfixture.json)' },
  show: { ext: '.json', filterLabel: 'DMX 完整場次 (*.json)' },
};

function stripSplitExtensions(name: string): string {
  return name
    .replace(/\.(dmxpatch|dmxstage|dmxtimeline|dmxfixture)\.json$/i, '')
    .replace(/\.json$/i, '');
}

function ensureSplitExtension(rawPath: string, ext: string): string {
  const lower = rawPath.toLowerCase();
  if (lower.endsWith(ext.toLowerCase())) return rawPath;
  const cleaned = stripSplitExtensions(rawPath);
  return `${cleaned}${ext}`;
}

export interface ConsoleConnection {
  sendCommand: (cmd: EngineCommand) => void;
  sendCommandChecked: (cmd: EngineCommand) => Promise<{ ok: boolean; error?: string }>;
  saveSplitWithDialog: (
    kind: SplitFileKind,
    defaultName: string,
    opts?: { name?: string; audioFileName?: string },
  ) => Promise<{ ok: boolean; path?: string; error?: string }>;
  saveFixtureWithDialog: (
    fixtureId: string,
    defaultStem?: string,
  ) => Promise<{ ok: boolean; path?: string; error?: string }>;
  loadProjectFileWithDialog: () => Promise<{ ok: boolean; error?: string; snapshot?: ConsoleSnapshot }>;
  loadProjectFileByPath: (
    path: string,
  ) => Promise<{ ok: boolean; error?: string; snapshot?: ConsoleSnapshot }>;
  pickAndListFolder: () => Promise<{
    ok: boolean;
    dirPath?: string;
    files?: ProjectFileEntry[];
    error?: string;
  }>;
  listFolder: (
    dirPath: string,
  ) => Promise<{ ok: boolean; files?: ProjectFileEntry[]; error?: string }>;
  importAnyText: (
    json: string,
  ) => Promise<{ ok: boolean; error?: string; snapshot?: ConsoleSnapshot }>;
  pickAudioFilePath: () => Promise<string | null>;
  checkAudioFileExists: (path: string) => Promise<boolean>;
  readAudioFileBytes: (path: string) => Promise<ArrayBuffer>;
  close: () => void;
}

export async function resolveEndpoints(clientRole: 'desktop' | 'remote'): Promise<{
  apiBase: string;
  wsUrl: string;
}> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const info = await invoke<ServerInfo>('get_server_info');
    return {
      apiBase: info.apiBase,
      wsUrl: info.wsUrl.replace(/client=\w+/, `client=${clientRole}`),
    };
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return {
    apiBase: '',
    wsUrl: `${proto}//${window.location.host}/ws?client=${clientRole}`,
  };
}

export function createConsoleConnection(
  clientRole: 'desktop' | 'remote',
  callbacks: {
    onSnapshot: (snap: ConsoleSnapshot) => void;
    onConnectionChange: (connected: boolean) => void;
  },
): ConsoleConnection {
  let disposed = false;
  let ws: WebSocket | null = null;
  let retryTimer: number | undefined;
  let apiBase = '';
  let wsUrl = '';
  let retryDelayMs = 400;
  let latestSnapshot: ConsoleSnapshot | null = null;

  const emitSnapshot = (snap: ConsoleSnapshot) => {
    latestSnapshot = snap;
    callbacks.onSnapshot(snap);
  };

  const connect = async () => {
    if (disposed) return;
    if (!wsUrl) {
      try {
        const ep = await resolveEndpoints(clientRole);
        apiBase = ep.apiBase;
        wsUrl = ep.wsUrl;
      } catch {
        scheduleReconnect();
        return;
      }
    }

    try {
      const socket = new WebSocket(wsUrl);
      ws = socket;

      socket.onopen = () => {
        if (disposed) {
          socket.close();
          return;
        }
        retryDelayMs = 400;
        callbacks.onConnectionChange(true);
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.type === 'state' && msg.snapshot) {
            emitSnapshot(msg.snapshot as ConsoleSnapshot);
          } else if (msg.type === 'tick' && msg.tick && latestSnapshot) {
            // Preserve exact object references for `show`, `stage`, `availableDevices`, `lanUrls`, and `remotePages`.
            const t = msg.tick as ConsoleTick;
            emitSnapshot({
              ...latestSnapshot,
              activeDevice: t.activeDevice,
              deviceStatus: t.deviceStatus,
              remoteClientCount: t.remoteClientCount,
              lastCommandError: t.lastCommandError,
              engine: {
                ...latestSnapshot.engine,
                ...t.engine,
              },
            });
          }
        } catch {
          // Ignore malformed transient frames.
        }
      };

      socket.onclose = () => {
        ws = null;
        callbacks.onConnectionChange(false);
        scheduleReconnect();
      };

      socket.onerror = () => {
        socket.close();
      };
    } catch {
      callbacks.onConnectionChange(false);
      scheduleReconnect();
    }
  };

  const scheduleReconnect = () => {
    if (disposed) return;
    window.clearTimeout(retryTimer);
    retryTimer = window.setTimeout(() => {
      retryDelayMs = Math.min(3000, Math.round(retryDelayMs * 1.4));
      void connect();
    }, retryDelayMs);
  };

  void connect();

  const sendCommand = (cmd: EngineCommand) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(cmd));
      return;
    }
    void fetch(`${apiBase}/api/command`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
    }).catch(() => {});
  };

  const sendCommandChecked = async (
    cmd: EngineCommand,
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        const snap = await invoke<ConsoleSnapshot>('execute_command', { cmd });
        emitSnapshot(snap);
        return { ok: true };
      }
      const res = await fetch(`${apiBase}/api/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cmd),
      });
      const body = await res.json();
      if (!res.ok) {
        return { ok: false, error: body.error ?? '指令失敗' };
      }
      emitSnapshot(body as ConsoleSnapshot);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const saveSplitWithDialog = async (
    kind: SplitFileKind,
    defaultName: string,
    opts?: { name?: string; audioFileName?: string },
  ): Promise<{ ok: boolean; path?: string; error?: string }> => {
    try {
      const meta = SPLIT_EXT_MAP[kind];
      const stemOnly = stripSplitExtensions(defaultName);
      let json: string;
      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        json = await invoke<string>('export_split_json', {
          kind,
          name: opts?.name ?? null,
          audioFileName: opts?.audioFileName ?? null,
        });
        const { confirm, save } = await import('@tauri-apps/plugin-dialog');
        // Present bare filename stem so users can rename cleanly without deleting compound extensions.
        const picked = await save({
          defaultPath: stemOnly,
          filters: [{ name: meta.filterLabel, extensions: ['json'] }],
        });
        if (!picked) return { ok: false };
        const finalPath = ensureSplitExtension(picked, meta.ext);
        if (finalPath !== picked) {
          const exists = await invoke<boolean>('check_audio_file_exists', { path: finalPath });
          if (exists) {
            const overwrite = await confirm(`檔案「${finalPath}」已存在，確定要覆蓋嗎？`, {
              title: '覆蓋檔案確認',
              kind: 'warning',
              okLabel: '覆蓋',
              cancelLabel: '取消',
            });
            if (!overwrite) return { ok: false };
          }
        }
        await invoke('save_show_file', { path: finalPath, json });
        sendCommand({ type: 'clearDirty', kind });
        return { ok: true, path: finalPath };
      }
      const res = await fetch(`${apiBase}/api/export/${kind}`);
      if (!res.ok) throw new Error('匯出檔案失敗');
      json = await res.text();
      const downloadName = `${stemOnly}${meta.ext}`;
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName;
      a.click();
      URL.revokeObjectURL(url);
      sendCommand({ type: 'clearDirty', kind });
      return { ok: true, path: downloadName };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const saveFixtureWithDialog = async (
    fixtureId: string,
    defaultStem?: string,
  ): Promise<{ ok: boolean; path?: string; error?: string }> => {
    try {
      const meta = SPLIT_EXT_MAP.fixture;
      const stemOnly = stripSplitExtensions(defaultStem || fixtureId);
      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        const json = await invoke<string>('export_fixture_json', { fixtureId });
        const { confirm, save } = await import('@tauri-apps/plugin-dialog');
        const picked = await save({
          defaultPath: stemOnly,
          filters: [{ name: meta.filterLabel, extensions: ['json'] }],
        });
        if (!picked) return { ok: false };
        const finalPath = ensureSplitExtension(picked, meta.ext);
        if (finalPath !== picked) {
          const exists = await invoke<boolean>('check_audio_file_exists', { path: finalPath });
          if (exists) {
            const overwrite = await confirm(`檔案「${finalPath}」已存在，確定要覆蓋嗎？`, {
              title: '覆蓋檔案確認',
              kind: 'warning',
              okLabel: '覆蓋',
              cancelLabel: '取消',
            });
            if (!overwrite) return { ok: false };
          }
        }
        await invoke('save_show_file', { path: finalPath, json });
        return { ok: true, path: finalPath };
      }
      const res = await fetch(`${apiBase}/api/export/fixture/${encodeURIComponent(fixtureId)}`);
      if (!res.ok) throw new Error('匯出燈庫檔案失敗');
      const json = await res.text();
      const downloadName = `${stemOnly}${meta.ext}`;
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName;
      a.click();
      URL.revokeObjectURL(url);
      return { ok: true, path: downloadName };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const importAnyText = async (
    json: string,
  ): Promise<{ ok: boolean; error?: string; snapshot?: ConsoleSnapshot }> => {
    try {
      if (isTauriRuntime()) {
        const { invoke } = await import('@tauri-apps/api/core');
        const snap = await invoke<ConsoleSnapshot>('import_any_json', { json });
        emitSnapshot(snap);
        return { ok: true, snapshot: snap };
      }
      const res = await fetch(`${apiBase}/api/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: json,
      });
      const body = await res.json();
      if (!res.ok) {
        return { ok: false, error: body.error ?? '檔案格式驗證失敗' };
      }
      const snap = body as ConsoleSnapshot;
      emitSnapshot(snap);
      return { ok: true, snapshot: snap };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const loadProjectFileByPath = async (
    path: string,
  ): Promise<{ ok: boolean; error?: string; snapshot?: ConsoleSnapshot }> => {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const snap = await invoke<ConsoleSnapshot>('load_project_file', { path });
      emitSnapshot(snap);
      return { ok: true, snapshot: snap };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const loadProjectFileWithDialog = async (): Promise<{
    ok: boolean;
    error?: string;
    snapshot?: ConsoleSnapshot;
  }> => {
    try {
      if (isTauriRuntime()) {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const path = await open({
          multiple: false,
          filters: [{ name: 'DMX JSON Files', extensions: ['json'] }],
        });
        if (!path || Array.isArray(path)) return { ok: false };
        return loadProjectFileByPath(path);
      }
      return { ok: false, error: '請使用瀏覽器檔案選擇器' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const listFolder = async (
    dirPath: string,
  ): Promise<{ ok: boolean; files?: ProjectFileEntry[]; error?: string }> => {
    try {
      if (!isTauriRuntime()) {
        return { ok: false, error: '資料夾掃描清單僅限桌面版使用' };
      }
      const { invoke } = await import('@tauri-apps/api/core');
      const files = await invoke<ProjectFileEntry[]>('list_project_files', { dirPath });
      return { ok: true, files };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const pickAndListFolder = async (): Promise<{
    ok: boolean;
    dirPath?: string;
    files?: ProjectFileEntry[];
    error?: string;
  }> => {
    try {
      if (!isTauriRuntime()) {
        return { ok: false, error: '資料夾選擇僅限桌面版使用' };
      }
      const { open } = await import('@tauri-apps/plugin-dialog');
      const dirPath = await open({ directory: true, multiple: false });
      if (!dirPath || Array.isArray(dirPath)) return { ok: false };
      const res = await listFolder(dirPath);
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, dirPath, files: res.files };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const pickAudioFilePath = async (): Promise<string | null> => {
    if (!isTauriRuntime()) return null;
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      multiple: false,
      filters: [
        { name: 'Audio Files', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'] },
      ],
    });
    if (!selected || Array.isArray(selected)) return null;
    return selected;
  };

  const checkAudioFileExists = async (path: string): Promise<boolean> => {
    if (!isTauriRuntime()) return false;
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<boolean>('check_audio_file_exists', { path });
  };

  const readAudioFileBytes = async (path: string): Promise<ArrayBuffer> => {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<ArrayBuffer>('read_audio_file_bytes', { path });
  };

  return {
    sendCommand,
    sendCommandChecked,
    saveSplitWithDialog,
    saveFixtureWithDialog,
    loadProjectFileWithDialog,
    loadProjectFileByPath,
    pickAndListFolder,
    listFolder,
    importAnyText,
    pickAudioFilePath,
    checkAudioFileExists,
    readAudioFileBytes,
    close: () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      if (ws) ws.close();
    },
  };
}
