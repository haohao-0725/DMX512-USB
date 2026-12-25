use crate::commands::{EngineCommand, ServerMessage};
use crate::engine_host::EngineHost;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, Request, State};
use axum::http::{header, HeaderValue, Method, StatusCode, Uri};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Arc;
use tracing::{debug, info};

pub type AssetResolver =
    Arc<dyn Fn(&str) -> Option<(Vec<u8>, &'static str)> + Send + Sync + 'static>;

#[derive(Clone)]
pub struct ServerState {
    pub host: Arc<EngineHost>,
    pub assets: AssetResolver,
}

#[derive(Deserialize)]
struct WsQuery {
    client: Option<String>,
}

pub fn discover_lan_urls(port: u16) -> Vec<String> {
    let mut urls = Vec::new();
    if let Ok(interfaces) = local_ip_address::list_afinet_netifas() {
        for (_name, ip) in interfaces {
            if let std::net::IpAddr::V4(v4) = ip {
                if !v4.is_loopback() && !v4.is_link_local() {
                    let url = format!("http://{v4}:{port}/remote");
                    if !urls.contains(&url) {
                        urls.push(url);
                    }
                }
            }
        }
    }
    if urls.is_empty() {
        urls.push(format!("http://127.0.0.1:{port}/remote"));
    }
    urls
}

pub fn mime_from_path(path: &str) -> &'static str {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if lower.ends_with(".js") || lower.ends_with(".mjs") {
        "application/javascript; charset=utf-8"
    } else if lower.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".ico") {
        "image/x-icon"
    } else if lower.ends_with(".json") {
        "application/json; charset=utf-8"
    } else if lower.ends_with(".woff2") {
        "font/woff2"
    } else {
        "application/octet-stream"
    }
}

pub fn is_allowed_cors_origin(origin: &str) -> bool {
    if matches!(
        origin,
        "http://tauri.localhost" | "https://tauri.localhost" | "tauri://localhost"
    ) {
        return true;
    }
    if let Some(rest) = origin
        .strip_prefix("http://localhost:")
        .or_else(|| origin.strip_prefix("http://127.0.0.1:"))
    {
        return !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit());
    }
    matches!(origin, "http://localhost" | "http://127.0.0.1")
}

async fn api_cors_middleware(req: Request, next: Next) -> Response {
    let is_api = req.uri().path().starts_with("/api/");
    if !is_api {
        return next.run(req).await;
    }

    let allowed_origin = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .filter(|origin| is_allowed_cors_origin(origin))
        .and_then(|origin| HeaderValue::from_str(origin).ok());

    if req.method() == Method::OPTIONS {
        let mut res = StatusCode::NO_CONTENT.into_response();
        if let Some(origin) = allowed_origin {
            let headers = res.headers_mut();
            headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
            headers.insert(header::VARY, HeaderValue::from_static("Origin"));
            headers.insert(
                header::ACCESS_CONTROL_ALLOW_METHODS,
                HeaderValue::from_static("GET, POST, OPTIONS"),
            );
            headers.insert(
                header::ACCESS_CONTROL_ALLOW_HEADERS,
                HeaderValue::from_static("Content-Type"),
            );
        }
        return res;
    }

    let mut res = next.run(req).await;
    if let Some(origin) = allowed_origin {
        let headers = res.headers_mut();
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        headers.insert(header::VARY, HeaderValue::from_static("Origin"));
    }
    res
}

pub fn build_router(state: ServerState) -> Router {
    Router::new()
        .route("/api/state", get(get_state))
        .route("/api/command", post(post_command))
        .route("/api/show/export", get(export_show))
        .route("/api/show/import", post(import_show))
        .route("/api/export/fixture/{id}", get(export_fixture))
        .route("/api/export/{kind}", get(export_split))
        .route("/api/import", post(import_any))
        .route("/ws", get(ws_handler))
        .fallback(static_handler)
        .layer(middleware::from_fn(api_cors_middleware))
        .with_state(state)
}

async fn get_state(State(state): State<ServerState>) -> impl IntoResponse {
    Json(state.host.snapshot(None))
}

async fn post_command(
    State(state): State<ServerState>,
    Json(cmd): Json<EngineCommand>,
) -> Response {
    match state.host.execute(cmd) {
        Ok(snap) => (StatusCode::OK, Json(snap)).into_response(),
        Err(message) => {
            let body = HashMap::from([("error", message)]);
            (StatusCode::BAD_REQUEST, Json(body)).into_response()
        }
    }
}

async fn export_show(State(state): State<ServerState>) -> Response {
    match state.host.export_show_json() {
        Ok(json) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "application/json; charset=utf-8"),
                (
                    header::CONTENT_DISPOSITION,
                    "attachment; filename=\"dmx-show.json\"",
                ),
            ],
            json,
        )
            .into_response(),
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}

async fn import_show(State(state): State<ServerState>, body: String) -> Response {
    match state.host.import_show_json(&body) {
        Ok(snap) => (StatusCode::OK, Json(snap)).into_response(),
        Err(message) => {
            let err = HashMap::from([("error", message)]);
            (StatusCode::BAD_REQUEST, Json(err)).into_response()
        }
    }
}

async fn export_fixture(
    axum::extract::Path(id): axum::extract::Path<String>,
    State(state): State<ServerState>,
) -> Response {
    match state.host.export_fixture_json(&id) {
        Ok(json) => (
            StatusCode::OK,
            [
                (
                    header::CONTENT_TYPE,
                    "application/json; charset=utf-8".to_string(),
                ),
                (
                    header::CONTENT_DISPOSITION,
                    format!("attachment; filename=\"{id}.dmxfixture.json\""),
                ),
            ],
            json,
        )
            .into_response(),
        Err(err) => {
            let body = HashMap::from([("error", err)]);
            (StatusCode::NOT_FOUND, Json(body)).into_response()
        }
    }
}

async fn export_split(
    axum::extract::Path(kind): axum::extract::Path<String>,
    State(state): State<ServerState>,
) -> Response {
    let (res, filename) = match kind.as_str() {
        "patch" => (state.host.export_patch_json(), "rig.dmxpatch.json"),
        "stage" => (state.host.export_stage_json(), "stage.dmxstage.json"),
        "timeline" => (
            state.host.export_timeline_json(None, None),
            "song.dmxtimeline.json",
        ),
        _ => (state.host.export_show_json(), "dmx-show.json"),
    };
    match res {
        Ok(json) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "application/json; charset=utf-8".to_string()),
                (
                    header::CONTENT_DISPOSITION,
                    format!("attachment; filename=\"{filename}\""),
                ),
            ],
            json,
        )
            .into_response(),
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}

async fn import_any(State(state): State<ServerState>, body: String) -> Response {
    match state.host.import_any_json(&body) {
        Ok((_kind, snap)) => (StatusCode::OK, Json(snap)).into_response(),
        Err(message) => {
            let err = HashMap::from([("error", message)]);
            (StatusCode::BAD_REQUEST, Json(err)).into_response()
        }
    }
}

async fn ws_handler(
    ws: WebSocketUpgrade,
    Query(query): Query<WsQuery>,
    State(state): State<ServerState>,
) -> impl IntoResponse {
    let is_remote = query.client.as_deref() != Some("desktop");
    ws.on_upgrade(move |socket| handle_socket(socket, state, is_remote))
}

async fn handle_socket(socket: WebSocket, state: ServerState, is_remote: bool) {
    if is_remote {
        let count = state.host.increment_remote_clients();
        info!(remote_clients = count, "tablet remote connected");
    }

    let (mut sender, mut receiver) = socket.split();
    let mut rx = state.host.subscribe();

    // Immediately push full engine snapshot so reconnects resync atomically.
    let initial = ServerMessage::State {
        snapshot: Box::new(state.host.snapshot(None)),
    };
    if let Ok(json) = serde_json::to_string(&initial) {
        if sender.send(Message::Text(json.into())).await.is_err() {
            if is_remote {
                state.host.decrement_remote_clients();
            }
            return;
        }
    }

    let send_task = tokio::spawn(async move {
        while let Ok(msg) = rx.recv().await {
            if sender.send(Message::Text(msg.into())).await.is_err() {
                break;
            }
        }
    });

    while let Some(Ok(msg)) = receiver.next().await {
        if let Message::Text(text) = msg {
            match serde_json::from_str::<EngineCommand>(text.as_str()) {
                Ok(cmd) => {
                    if let Err(err) = state.host.execute_no_snapshot(cmd) {
                        debug!(error = %err, "command rejected");
                        let _ = state.host.snapshot(Some(err));
                    }
                }
                Err(err) => {
                    debug!(error = %err, "invalid WS command JSON");
                }
            }
        } else if matches!(msg, Message::Close(_)) {
            break;
        }
    }

    send_task.abort();
    if is_remote {
        let count = state.host.decrement_remote_clients();
        info!(remote_clients = count, "tablet remote disconnected; DMX output continues");
    }
}

async fn static_handler(State(state): State<ServerState>, uri: Uri) -> Response {
    let raw_path = uri.path().trim_start_matches('/');
    let target = if raw_path.is_empty() || raw_path == "remote" || !raw_path.contains('.') {
        "index.html"
    } else {
        raw_path
    };

    if let Some((bytes, mime)) = (state.assets)(target) {
        return (StatusCode::OK, [(header::CONTENT_TYPE, mime)], bytes).into_response();
    }

    (StatusCode::NOT_FOUND, "Not found").into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mime_detection_covers_spa_assets() {
        assert_eq!(mime_from_path("index.html"), "text/html; charset=utf-8");
        assert_eq!(
            mime_from_path("assets/index.js"),
            "application/javascript; charset=utf-8"
        );
        assert_eq!(mime_from_path("assets/app.css"), "text/css; charset=utf-8");
        assert_eq!(mime_from_path("favicon.ico"), "image/x-icon");
    }

    #[test]
    fn engine_host_executes_commands_and_preserves_state_across_snapshots() {
        let host =
            EngineHost::start_simulator_only(17412, vec!["http://127.0.0.1:17412/remote".to_string()]);
        host.execute(EngineCommand::RecallScene {
            scene_id: "par-red".to_string(),
            fade_ms: Some(0),
        })
        .unwrap();
        let snap1 = host.snapshot(None);
        assert_eq!(snap1.engine.output_channels[16], 255); // par-1 dimmer addr 17
        assert_eq!(snap1.engine.output_channels[17], 255); // par-1 red addr 18

        // Remote client disconnect does not alter engine output; next snapshot resyncs.
        host.increment_remote_clients();
        assert_eq!(host.snapshot(None).remote_client_count, 1);
        host.decrement_remote_clients();
        let snap2 = host.snapshot(None);
        assert_eq!(snap2.remote_client_count, 0);
        assert_eq!(snap2.engine.output_channels[17], 255);

        // Patch overlap rejection returns explicit error.
        let err = host
            .execute(EngineCommand::AddPatch {
                item: dmx_core::PatchedFixture {
                    id: "bad-overlap".to_string(),
                    name: "Overlap".to_string(),
                    fixture_id: "generic-wash-2ch".to_string(),
                    mode_name: "2CH".to_string(),
                    universe: dmx_core::UniverseId::FIRST,
                    address: dmx_core::DmxAddress::new(16).unwrap(),
                    channel_count: 2,
                    icon: None,
                },
            })
            .unwrap_err();
        assert!(err.contains("overlaps"));

        host.shutdown();
    }

    #[test]
    fn remote_pages_persist_to_disk_and_broadcast() {
        let tmp = std::env::temp_dir().join(format!(
            "dmx-remote-pages-test-{}.json",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&tmp);

        let host = EngineHost::start_simulator_only(17412, vec![]);
        host.attach_remote_pages_path(tmp.clone());
        let page = crate::commands::RemotePage {
            id: "pg-1".to_string(),
            name: "主唱區".to_string(),
            group_ids: vec!["all-wash".to_string()],
            fixture_ids: vec!["par-1".to_string()],
        };
        host.execute(EngineCommand::UpsertRemotePage { page: page.clone() })
            .unwrap();
        assert_eq!(host.snapshot(None).remote_pages, vec![page.clone()]);

        // Update existing page in place
        let updated = crate::commands::RemotePage {
            name: "主唱與彩燈".to_string(),
            ..page
        };
        host.execute(EngineCommand::UpsertRemotePage {
            page: updated.clone(),
        })
        .unwrap();
        host.shutdown();

        // Reload in a fresh host and confirm persistence
        let host2 = EngineHost::start_simulator_only(17412, vec![]);
        host2.attach_remote_pages_path(tmp.clone());
        assert_eq!(host2.snapshot(None).remote_pages, vec![updated]);
        host2.execute(EngineCommand::DeleteRemotePage {
            page_id: "pg-1".to_string(),
        })
        .unwrap();
        assert!(host2.snapshot(None).remote_pages.is_empty());
        host2.shutdown();
        let _ = std::fs::remove_file(&tmp);
    }

    #[test]
    fn cors_allowlist_accepts_tauri_and_loopback_only() {
        assert!(is_allowed_cors_origin("http://tauri.localhost"));
        assert!(is_allowed_cors_origin("https://tauri.localhost"));
        assert!(is_allowed_cors_origin("tauri://localhost"));
        assert!(is_allowed_cors_origin("http://localhost:5173"));
        assert!(is_allowed_cors_origin("http://127.0.0.1:17412"));
        assert!(!is_allowed_cors_origin("https://evil.example.com"));
        assert!(!is_allowed_cors_origin("http://127.0.0.1:notaport"));
    }

    #[test]
    fn import_any_and_user_fixtures_support_standalone_dmxfixture_files() {
        let tmp_dir = std::env::temp_dir().join(format!(
            "dmx-user-fixtures-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&tmp_dir);

        let host = EngineHost::start_simulator_only(17412, vec![]);
        host.attach_user_fixtures_dir(tmp_dir.clone());

        let mut custom = dmx_core::builtin_fixtures().into_iter().next().unwrap();
        custom.id = "club-fog-1ch".to_string();
        custom.model = "煙機 1ch".to_string();
        custom.category = dmx_core::FixtureCategory::Other;
        custom.icon = Some("wind".to_string());
        custom.modes = vec![dmx_core::FixtureMode {
            name: "1CH".to_string(),
            channels: vec![dmx_core::ChannelDef {
                index: 1,
                name: "出煙".to_string(),
                role: dmx_core::ChannelRole::Macro,
                default: 0,
                htp: Some(false),
                capabilities: Vec::new(),
            }],
        }];

        // Legacy raw JSON without `kind` imports cleanly.
        let legacy_json = custom.to_json_pretty().unwrap();
        let (kind1, snap1) = host.import_any_json(&legacy_json).unwrap();
        assert_eq!(kind1, "fixture");
        assert!(snap1.engine.show.fixture_library.iter().any(|f| f.id == "club-fog-1ch"));

        // Standalone envelope with `kind: "dmx-fixture"` exports and re-imports cleanly.
        let env_json = host.export_fixture_json("club-fog-1ch").unwrap();
        assert!(env_json.contains("\"kind\": \"dmx-fixture\""));
        let (kind2, _) = host.import_any_json(&env_json).unwrap();
        assert_eq!(kind2, "fixture");

        // Saving to personal library persists across restart and auto-loads into blank shows.
        host.execute(EngineCommand::SaveUserFixture {
            fixture: custom.clone(),
        })
        .unwrap();
        host.shutdown();

        let host2 = EngineHost::start_simulator_only(17412, vec![]);
        host2.attach_user_fixtures_dir(tmp_dir.clone());
        let snap2 = host2.snapshot(None);
        assert!(!snap2.engine.dirty_patch);
        assert!(snap2.user_fixtures.iter().any(|f| f.id == "club-fog-1ch"));
        assert!(snap2
            .engine
            .show
            .fixture_library
            .iter()
            .any(|f| f.id == "club-fog-1ch"));

        let snap_blank = host2.execute(EngineCommand::ResetBlankShow).unwrap();
        assert!(snap_blank
            .engine
            .show
            .fixture_library
            .iter()
            .any(|f| f.id == "club-fog-1ch"));

        host2
            .execute(EngineCommand::DeleteUserFixture {
                fixture_id: "club-fog-1ch".to_string(),
            })
            .unwrap();
        assert!(host2.snapshot(None).user_fixtures.is_empty());
        host2.shutdown();
        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn chase_steps_automatically_with_shared_monotonic_clock() {
        let host =
            EngineHost::start_simulator_only(17412, vec!["http://127.0.0.1:17412/remote".to_string()]);
        host.execute(EngineCommand::StartChase {
            chase_id: "chase-red-blue".to_string(),
        })
        .unwrap();
        assert_eq!(host.snapshot(None).engine.output_channels[17], 255); // Red
        host.execute(EngineCommand::SetChaseInterval { interval_ms: 120 })
            .unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(450);
        let mut saw_blue = false;
        while std::time::Instant::now() < deadline {
            let snap = host.snapshot(None);
            if snap.engine.active_scene_id.as_deref() == Some("par-blue")
                && snap.engine.output_channels[19] == 255
            {
                saw_blue = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
        assert!(saw_blue, "expected chase to advance from par-red to par-blue");
        host.shutdown();
    }
}
