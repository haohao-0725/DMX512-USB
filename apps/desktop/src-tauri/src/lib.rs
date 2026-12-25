mod commands;
mod engine_host;
mod server;

use engine_host::EngineHost;
use serde::Serialize;
use server::{build_router, discover_lan_urls, mime_from_path, AssetResolver, ServerState};
use std::fs;
use std::sync::{Arc, Mutex};
use tauri::{Manager, RunEvent};
use tokio::net::TcpListener;
use tracing::{info, warn};

const DEFAULT_PORT: u16 = 17412;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerInfo {
    port: u16,
    api_base: String,
    ws_url: String,
    lan_urls: Vec<String>,
}

struct AppState {
    host: Arc<EngineHost>,
    server_info: ServerInfo,
}

#[tauri::command]
fn get_server_info(state: tauri::State<'_, Mutex<AppState>>) -> ServerInfo {
    state
        .lock()
        .expect("app state lock poisoned")
        .server_info
        .clone()
}

#[tauri::command]
fn save_show_file(path: String, json: String) -> Result<(), String> {
    fs::write(&path, json).map_err(|e| format!("無法寫入檔案 {path}：{e}"))
}

#[tauri::command]
fn load_show_file(
    path: String,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<commands::ConsoleSnapshot, String> {
    let raw = fs::read_to_string(&path).map_err(|e| format!("無法讀取檔案 {path}：{e}"))?;
    let host = Arc::clone(&state.lock().expect("app state lock poisoned").host);
    host.import_show_json(&raw)
}

#[tauri::command]
fn export_show_json(state: tauri::State<'_, Mutex<AppState>>) -> Result<String, String> {
    let host = Arc::clone(&state.lock().expect("app state lock poisoned").host);
    host.export_show_json()
}

#[tauri::command]
fn export_split_json(
    kind: String,
    name: Option<String>,
    audio_file_name: Option<String>,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<String, String> {
    let host = Arc::clone(&state.lock().expect("app state lock poisoned").host);
    match kind.as_str() {
        "patch" => host.export_patch_json(),
        "stage" => host.export_stage_json(),
        "timeline" => host.export_timeline_json(name, audio_file_name),
        "show" => host.export_show_json(),
        other => Err(format!("未知存檔類型：{other}")),
    }
}

#[tauri::command]
fn export_fixture_json(
    fixture_id: String,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<String, String> {
    let host = Arc::clone(&state.lock().expect("app state lock poisoned").host);
    host.export_fixture_json(&fixture_id)
}

#[tauri::command]
fn execute_command(
    cmd: commands::EngineCommand,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<commands::ConsoleSnapshot, String> {
    let host = Arc::clone(&state.lock().expect("app state lock poisoned").host);
    host.execute(cmd)
}

#[tauri::command]
fn import_any_json(
    json: String,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<commands::ConsoleSnapshot, String> {
    let host = Arc::clone(&state.lock().expect("app state lock poisoned").host);
    host.import_any_json(&json).map(|(_, snap)| snap)
}

#[tauri::command]
fn load_project_file(
    path: String,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<commands::ConsoleSnapshot, String> {
    let raw = fs::read_to_string(&path).map_err(|e| format!("無法讀取檔案 {path}：{e}"))?;
    let host = Arc::clone(&state.lock().expect("app state lock poisoned").host);
    host.import_any_json(&raw).map(|(_, snap)| snap)
}

#[tauri::command]
fn check_audio_file_exists(path: String) -> bool {
    std::path::Path::new(&path).is_file()
}

#[tauri::command]
fn read_audio_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let meta = fs::metadata(&path).map_err(|e| format!("找不到音檔 {path}：{e}"))?;
    if meta.len() > 100 * 1024 * 1024 {
        return Err("音檔超過 100 MiB 上限，無法自動載入。".to_string());
    }
    let bytes = fs::read(&path).map_err(|e| format!("無法讀取音檔 {path}：{e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn list_project_files(dir_path: String) -> Result<Vec<commands::ProjectFileEntry>, String> {
    let entries = fs::read_dir(&dir_path).map_err(|e| format!("無法讀取資料夾 {dir_path}：{e}"))?;
    let mut results = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let lower = name.to_ascii_lowercase();
        let kind = if lower.ends_with(".dmxpatch.json") {
            "patch"
        } else if lower.ends_with(".dmxstage.json") {
            "stage"
        } else if lower.ends_with(".dmxtimeline.json") {
            "timeline"
        } else if lower.ends_with(".dmxfixture.json") {
            "fixture"
        } else if lower.ends_with(".json") {
            "show"
        } else {
            continue;
        };
        results.push(commands::ProjectFileEntry {
            name,
            path: path.to_string_lossy().into_owned(),
            kind: kind.to_string(),
        });
    }
    results.sort_by(|a, b| a.kind.cmp(&b.kind).then_with(|| a.name.cmp(&b.name)));
    Ok(results)
}

pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .try_init();

    let (listener, port) = {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_io()
            .build()
            .expect("failed to init temp tokio runtime");
        let bound = rt.block_on(async {
            match TcpListener::bind(("0.0.0.0", DEFAULT_PORT)).await {
                Ok(l) => l,
                Err(_) => TcpListener::bind(("0.0.0.0", 0))
                    .await
                    .expect("failed to bind LAN HTTP server"),
            }
        });
        let p = bound.local_addr().expect("local addr").port();
        (bound.into_std().expect("std listener"), p)
    };
    let _ = listener.set_nonblocking(true);

    let lan_urls = discover_lan_urls(port);
    info!(port, urls = ?lan_urls, "embedded LAN remote server starting");

    let host = Arc::new(EngineHost::start(port, lan_urls.clone()));
    let server_info = ServerInfo {
        port,
        api_base: format!("http://127.0.0.1:{port}"),
        ws_url: format!("ws://127.0.0.1:{port}/ws?client=desktop"),
        lan_urls,
    };

    let host_for_setup = Arc::clone(&host);
    let host_for_exit = Arc::clone(&host);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Mutex::new(AppState {
            host: Arc::clone(&host),
            server_info,
        }))
        .invoke_handler(tauri::generate_handler![
            get_server_info,
            execute_command,
            import_any_json,
            save_show_file,
            load_show_file,
            export_show_json,
            export_split_json,
            export_fixture_json,
            load_project_file,
            list_project_files,
            check_audio_file_exists,
            read_audio_file_bytes
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            if let Ok(cfg_dir) = handle.path().app_config_dir() {
                host_for_setup.attach_remote_pages_path(cfg_dir.join("remote-pages.json"));
                host_for_setup.attach_user_fixtures_dir(cfg_dir.join("fixtures"));
            }
            let resolver: AssetResolver = Arc::new(move |path: &str| {
                let asset = handle.asset_resolver().get(path.to_string())?;
                Some((asset.bytes, mime_from_path(path)))
            });
            let router = build_router(ServerState {
                host: Arc::clone(&host_for_setup),
                assets: resolver,
            });
            tauri::async_runtime::spawn(async move {
                let tokio_listener = TcpListener::from_std(listener)
                    .expect("failed to convert std listener to tokio");
                if let Err(err) = axum::serve(tokio_listener, router).await {
                    warn!(error = %err, "LAN HTTP server stopped with error");
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building DMX512-USB desktop app");

    app.run(move |_handle, event| {
        if let RunEvent::ExitRequested { .. } | RunEvent::Exit = event {
            host_for_exit.shutdown();
        }
    });
}
