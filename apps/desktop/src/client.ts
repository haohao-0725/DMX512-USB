import type { ConsoleSnapshot, EngineCommand } from './types';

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

export interface ConsoleConnection {
  sendCommand: (cmd: EngineCommand) => void;
  sendCommandChecked: (cmd: EngineCommand) => Promise<{ ok: boolean; error?: string }>;
  exportShowJson: () => Promise<string>;
  saveShowWithDialog: (defaultName: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
  loadShowWithDialog: () => Promise<{ ok: boolean; error?: string; snapshot?: ConsoleSnapshot }>;
  importShowText: (json: string) => Promise<{ ok: boolean; error?: string; snapshot?: ConsoleSnapshot }>;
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
            callbacks.onSnapshot(msg.snapshot as ConsoleSnapshot);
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
    }).catch(() => {
      // Connection banner handles offline notification.
    });
  };

  const sendCommandChecked = async (
    cmd: EngineCommand,
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch(`${apiBase}/api/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cmd),
      });
      const body = await res.json();
      if (!res.ok) {
        return { ok: false, error: body.error ?? '指令失敗' };
      }
      callbacks.onSnapshot(body as ConsoleSnapshot);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '網路連線失敗' };
    }
  };

  const exportShowJson = async (): Promise<string> => {
    if (isTauriRuntime()) {
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<string>('export_show_json');
    }
    const res = await fetch(`${apiBase}/api/show/export`);
    if (!res.ok) throw new Error('匯出場次失敗');
    return res.text();
  };

  const saveShowWithDialog = async (
    defaultName: string,
  ): Promise<{ ok: boolean; path?: string; error?: string }> => {
    try {
      const json = await exportShowJson();
      if (isTauriRuntime()) {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const { invoke } = await import('@tauri-apps/api/core');
        const path = await save({
          defaultPath: defaultName,
          filters: [{ name: 'DMX Show JSON', extensions: ['json'] }],
        });
        if (!path) return { ok: false };
        await invoke('save_show_file', { path, json });
        return { ok: true, path };
      }
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = defaultName;
      a.click();
      URL.revokeObjectURL(url);
      return { ok: true, path: defaultName };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const importShowText = async (
    json: string,
  ): Promise<{ ok: boolean; error?: string; snapshot?: ConsoleSnapshot }> => {
    try {
      const res = await fetch(`${apiBase}/api/show/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: json,
      });
      const body = await res.json();
      if (!res.ok) {
        return { ok: false, error: body.error ?? '場次檔案驗證失敗' };
      }
      const snap = body as ConsoleSnapshot;
      callbacks.onSnapshot(snap);
      return { ok: true, snapshot: snap };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const loadShowWithDialog = async (): Promise<{
    ok: boolean;
    error?: string;
    snapshot?: ConsoleSnapshot;
  }> => {
    try {
      if (isTauriRuntime()) {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const { invoke } = await import('@tauri-apps/api/core');
        const path = await open({
          multiple: false,
          filters: [{ name: 'DMX Show JSON', extensions: ['json'] }],
        });
        if (!path || Array.isArray(path)) return { ok: false };
        const snap = await invoke<ConsoleSnapshot>('load_show_file', { path });
        callbacks.onSnapshot(snap);
        return { ok: true, snapshot: snap };
      }
      return { ok: false, error: '請使用瀏覽器檔案選擇器' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  return {
    sendCommand,
    sendCommandChecked,
    exportShowJson,
    saveShowWithDialog,
    loadShowWithDialog,
    importShowText,
    close: () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      if (ws) ws.close();
    },
  };
}
