use crate::antigravity_api::{
    create_quick_conversation, extract_generated_files, read_transcript_preview,
};
use crate::state::{
    label_for_tool, now_ms, AgentVisualState, AppSharedState, HookEventPayload, IslandState,
};
use axum::{
    extract::State,
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use tauri::{AppHandle, Emitter};

#[derive(Clone)]
struct BridgeContext {
    shared: AppSharedState,
    app: AppHandle,
    http_client: reqwest::Client,
}

#[derive(Deserialize)]
struct PromptBody {
    text: String,
    model: Option<String>,
}

#[derive(Serialize)]
struct PromptReply {
    ok: bool,
    conversation_id: Option<String>,
    error: Option<String>,
}

pub async fn start_bridge_server(shared: AppSharedState, app: AppHandle) {
    let ctx = BridgeContext {
        shared,
        app,
        http_client: reqwest::Client::new(),
    };

    let router = Router::new()
        .route("/health", get(health))
        .route("/state", get(get_state))
        .route("/events", post(handle_hook_event))
        .route("/prompt", post(handle_prompt))
        .with_state(ctx);

    let addr = SocketAddr::from(([127, 0, 0, 1], 17432));
    if let Ok(listener) = tokio::net::TcpListener::bind(addr).await {
        let _ = axum::serve(listener, router).await;
    }
}

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "ok": true }))
}

async fn get_state(State(ctx): State<BridgeContext>) -> Json<IslandState> {
    let guard = ctx.shared.read().await;
    Json(guard.island.clone())
}

async fn handle_hook_event(
    State(ctx): State<BridgeContext>,
    Json(payload): Json<HookEventPayload>,
) -> Json<serde_json::Value> {
    let snapshot = {
        let mut guard = ctx.shared.write().await;
        let now = now_ms();

        if let Some(sc) = payload.session_context {
            if let Some(addr) = sc.ls_address.filter(|v| !v.trim().is_empty()) {
                guard.session.ls_address = Some(addr);
            }
            if let Some(tok) = sc.csrf_token.filter(|v| !v.trim().is_empty()) {
                guard.session.csrf_token = Some(tok);
            }
            if let Some(pid) = sc.project_id.filter(|v| !v.trim().is_empty()) {
                guard.session.project_id = Some(pid);
            }
        }

        if let Some(cid) = payload.conversation_id.filter(|v| !v.trim().is_empty()) {
            guard.island.conversation_id = Some(cid);
        }

        guard.island.connected = true;
        guard.island.updated_at = now;

        match payload.event.as_str() {
            "SessionStart" => {
                if guard.island.status == AgentVisualState::Offline {
                    guard.island.status = AgentVisualState::Idle;
                    guard.island.activity_label = "Pronto".to_string();
                }
            }
            "PreInvocation" => {
                if guard.island.status != AgentVisualState::Running {
                    guard.island.started_at = Some(now);
                }
                guard.island.status = AgentVisualState::Running;
                guard.island.activity_label = "Pensando".to_string();
                guard.island.active_tool = None;
                guard.last_pre_tool = None;
            }
            "PreToolUse" => {
                let tool = payload.tool_name.unwrap_or_else(|| "tool".to_string());
                if guard.island.started_at.is_none() {
                    guard.island.started_at = Some(now);
                }
                guard.island.activity_label = label_for_tool(&tool);
                if tool == "ask_question" {
                    guard.island.status = AgentVisualState::WaitingUser;
                    guard.island.summary =
                        "O Antigravity fez uma pergunta e está aguardando sua resposta.".to_string();
                } else {
                    guard.island.status = AgentVisualState::Running;
                    guard.last_pre_tool = Some((tool.clone(), now));
                }
                guard.island.active_tool = Some(tool);
            }
            "PostToolUse" | "PostInvocation" => {
                guard.last_pre_tool = None;
                guard.island.active_tool = None;
                guard.island.activity_label = "Analisando".to_string();
                if guard.island.status == AgentVisualState::WaitingUser {
                    guard.island.status = AgentVisualState::Running;
                }
            }
            "Stop" => {
                guard.last_pre_tool = None;
                guard.island.active_tool = None;
                guard.island.started_at = None;
                guard.island.status = AgentVisualState::Idle;
                guard.island.activity_label = "Pronto".to_string();
                if let Some(cid) = guard.island.conversation_id.clone() {
                    if let Some(preview) = read_transcript_preview(&cid) {
                        guard.island.summary = preview;
                    }
                    let files = extract_generated_files(&cid);
                    if !files.is_empty() {
                        guard.island.generated_files = files;
                    }
                }
            }
            _ => {}
        }

        guard.island.clone()
    };

    let _ = ctx.app.emit("island-state-changed", &snapshot);
    Json(serde_json::json!({ "ok": true }))
}

async fn handle_prompt(
    State(ctx): State<BridgeContext>,
    Json(body): Json<PromptBody>,
) -> Json<PromptReply> {
    let session = {
        let guard = ctx.shared.read().await;
        guard.session.clone()
    };

    match create_quick_conversation(&ctx.http_client, &session, &body.text, body.model.as_deref())
        .await
    {
        Ok(cid) => Json(PromptReply {
            ok: true,
            conversation_id: Some(cid),
            error: None,
        }),
        Err(err) => Json(PromptReply {
            ok: false,
            conversation_id: None,
            error: Some(err),
        }),
    }
}
