use crate::state::{
    label_for_tool, AgentVisualState, ConversationOption, GeneratedFile, SessionContext,
};
use serde::Deserialize;
use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone)]
pub struct LocalTranscriptSnapshot {
    pub conversation_id: String,
    pub title: String,
    pub summary: String,
    pub status: AgentVisualState,
    pub activity_label: String,
    pub active_tool: Option<String>,
    pub generated_files: Vec<GeneratedFile>,
    pub modified_ms: u64,
}

#[derive(Debug, Clone)]
pub struct ConversationSnapshot {
    pub id: String,
    pub title: String,
    pub summary: String,
    pub run_state: String,
    pub project_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListConversationsResponse {
    conversations: Option<Vec<ApiConversation>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApiConversation {
    id: Option<String>,
    metadata: Option<ApiMetadata>,
    annotations: Option<ApiAnnotations>,
    state: Option<ApiState>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApiMetadata {
    project_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApiAnnotations {
    title: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApiState {
    summary: Option<String>,
    run_state: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateConversationResponse {
    conversation: Option<ApiConversation>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DaemonDiscoveryFile {
    #[allow(dead_code)]
    pid: Option<u32>,
    http_port: Option<u16>,
    #[allow(dead_code)]
    https_port: Option<u16>,
    #[serde(alias = "port")]
    port: Option<u16>,
    #[serde(alias = "ls_address")]
    ls_address: Option<String>,
    #[serde(alias = "address")]
    address: Option<String>,
    #[serde(alias = "csrf_token")]
    csrf_token: Option<String>,
    #[serde(alias = "project_id")]
    project_id: Option<String>,
}

fn clean_project_id(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("outside-of-project") {
        None
    } else {
        Some(trimmed.to_string())
    }
}

pub fn is_waiting_run_state(run_state: &str) -> bool {
    let upper = run_state.to_ascii_uppercase();
    upper.contains("WAITING")
        || upper.contains("APPROVAL")
        || upper.contains("NEEDS_INPUT")
        || upper.contains("AWAITING_USER")
        || upper.contains("PAUSED")
}

fn tool_may_require_approval(tool_name: &str) -> bool {
    let t = tool_name.to_ascii_lowercase();
    t.contains("run_command")
        || t.contains("terminal")
        || t.contains("shell")
        || t.contains("browser")
        || t.contains("write_file")
        || t.contains("edit_file")
        || t.contains("delete")
        || t.contains("mcp")
        || t.contains("invoke_subagent")
}

fn tool_call_requests_feedback(val: &serde_json::Value) -> bool {
    let Some(calls) = val.get("tool_calls").and_then(|v| v.as_array()) else {
        return false;
    };
    calls.iter().any(|tc| {
        let s = tc.to_string();
        s.contains("\"RequestFeedback\":true") || s.contains("\"requestFeedback\":true")
    })
}

fn non_empty_trimmed(opt: Option<&str>) -> Option<String> {
    opt.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
}

fn normalize_ls_address(raw: &str) -> Option<String> {
    let trimmed = raw
        .trim()
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .trim_end_matches('/');
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn parse_daemon_discovery_str(raw: &str) -> Option<SessionContext> {
    let parsed: DaemonDiscoveryFile = serde_json::from_str(raw).ok()?;
    let ls_address = parsed
        .ls_address
        .as_deref()
        .and_then(normalize_ls_address)
        .or_else(|| parsed.address.as_deref().and_then(normalize_ls_address))
        .or_else(|| {
            parsed
                .http_port
                .filter(|&p| p > 0)
                .map(|p| format!("127.0.0.1:{}", p))
        })
        .or_else(|| {
            parsed
                .port
                .filter(|&p| p > 0)
                .map(|p| format!("127.0.0.1:{}", p))
        })?;
    let csrf_token = non_empty_trimmed(parsed.csrf_token.as_deref())?;
    let project_id = non_empty_trimmed(parsed.project_id.as_deref())
        .or_else(|| std::env::var("ANTIGRAVITY_PROJECT_ID").ok().and_then(|v| non_empty_trimmed(Some(&v))));

    Some(SessionContext {
        ls_address: Some(ls_address),
        csrf_token: Some(csrf_token),
        project_id,
    })
}

fn discover_local_session_in_dir(daemon_dir: &Path) -> Option<SessionContext> {
    let entries = std::fs::read_dir(daemon_dir).ok()?;
    let mut candidates: Vec<(u64, bool, SessionContext)> = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_json = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("json"))
            .unwrap_or(false);
        if !is_json {
            continue;
        }
        let Ok(raw) = std::fs::read_to_string(&path) else {
            continue;
        };
        let Some(ctx) = parse_daemon_discovery_str(&raw) else {
            continue;
        };
        let modified_ms = std::fs::metadata(&path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let is_hub = path
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.starts_with("hub_"))
            .unwrap_or(false);
        candidates.push((modified_ms, is_hub, ctx));
    }

    candidates.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    candidates.into_iter().next().map(|(_, _, ctx)| ctx)
}

/// Descobre automaticamente a sessão ativa do servidor local do Antigravity
/// a partir dos arquivos em `~/.gemini/antigravity/daemon/*.json` (ex.: `hub_<port>.json`),
/// com fallback para variáveis de ambiente (`ANTIGRAVITY_LS_ADDRESS` / `ANTIGRAVITY_CSRF_TOKEN`).
pub fn discover_local_session() -> Option<SessionContext> {
    if let Some(home) = dirs::home_dir() {
        let daemon_dir = home.join(".gemini").join("antigravity").join("daemon");
        if let Some(ctx) = discover_local_session_in_dir(&daemon_dir) {
            return Some(ctx);
        }
    }

    let ls_address = std::env::var("ANTIGRAVITY_LS_ADDRESS")
        .ok()
        .and_then(|v| normalize_ls_address(&v))?;
    let csrf_token = std::env::var("ANTIGRAVITY_CSRF_TOKEN")
        .ok()
        .and_then(|v| non_empty_trimmed(Some(&v)))?;
    let project_id = std::env::var("ANTIGRAVITY_PROJECT_ID")
        .ok()
        .and_then(|v| non_empty_trimmed(Some(&v)));

    Some(SessionContext {
        ls_address: Some(ls_address),
        csrf_token: Some(csrf_token),
        project_id,
    })
}

fn resolve_session_with(
    session: &SessionContext,
    fallback: impl FnOnce() -> Option<SessionContext>,
) -> SessionContext {
    let addr = session.ls_address.as_deref().and_then(normalize_ls_address);
    let token = non_empty_trimmed(session.csrf_token.as_deref());
    let project_id = non_empty_trimmed(session.project_id.as_deref());

    if let (Some(addr), Some(token)) = (addr, token) {
        return SessionContext {
            ls_address: Some(addr),
            csrf_token: Some(token),
            project_id,
        };
    }

    if let Some(discovered) = fallback() {
        return SessionContext {
            ls_address: discovered.ls_address,
            csrf_token: discovered.csrf_token,
            project_id: project_id.or(discovered.project_id),
        };
    }

    SessionContext {
        ls_address: session.ls_address.as_deref().and_then(normalize_ls_address),
        csrf_token: non_empty_trimmed(session.csrf_token.as_deref()),
        project_id,
    }
}

fn resolve_session(session: &SessionContext) -> SessionContext {
    resolve_session_with(session, discover_local_session)
}

async fn send_list_conversations_request(
    client: &reqwest::Client,
    addr: &str,
    token: &str,
) -> Result<Vec<ConversationSnapshot>, bool> {
    let url = format!(
        "http://{}/product.v1.ConversationService/ListConversations",
        addr
    );

    let resp = match client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Connect-Protocol-Version", "1")
        .header("x-antigravity-csrf-token", token)
        .json(&serde_json::json!({
            "pageSize": 15,
            "includeArchived": false
        }))
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => return Err(true),
    };

    let status = resp.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(true);
    }
    if !status.is_success() {
        return Err(false);
    }

    let Ok(parsed) = resp.json::<ListConversationsResponse>().await else {
        return Ok(Vec::new());
    };
    let Some(list) = parsed.conversations else {
        return Ok(Vec::new());
    };

    Ok(list
        .into_iter()
        .filter_map(|c| {
            let id = c.id?;
            let summary = c
                .state
                .as_ref()
                .and_then(|s| s.summary.clone())
                .unwrap_or_default();
            let title = c
                .annotations
                .as_ref()
                .and_then(|a| a.title.clone())
                .filter(|t| !t.trim().is_empty())
                .unwrap_or_else(|| {
                    if summary.trim().is_empty() {
                        "Conversa do Antigravity".to_string()
                    } else {
                        truncate_clean(&summary, 48)
                    }
                });
            let run_state = c
                .state
                .as_ref()
                .and_then(|s| s.run_state.clone())
                .unwrap_or_else(|| "RUN_STATE_IDLE".to_string());
            let project_id = c
                .metadata
                .as_ref()
                .and_then(|m| clean_project_id(m.project_id.as_deref()));
            Some(ConversationSnapshot {
                id,
                title,
                summary,
                run_state,
                project_id,
            })
        })
        .collect())
}

pub async fn list_api_conversations(
    client: &reqwest::Client,
    session: &SessionContext,
) -> Vec<ConversationSnapshot> {
    let resolved = resolve_session(session);
    let Some(addr) = resolved.ls_address.as_deref() else {
        return Vec::new();
    };
    let Some(token) = resolved.csrf_token.as_deref() else {
        return Vec::new();
    };

    match send_list_conversations_request(client, addr, token).await {
        Ok(list) => list,
        Err(should_retry_discovery) => {
            if should_retry_discovery {
                if let Some(fresh) = discover_local_session() {
                    if let (Some(fresh_addr), Some(fresh_token)) =
                        (fresh.ls_address.as_deref(), fresh.csrf_token.as_deref())
                    {
                        if fresh_addr != addr || fresh_token != token {
                            if let Ok(list) =
                                send_list_conversations_request(client, fresh_addr, fresh_token)
                                    .await
                            {
                                return list;
                            }
                        }
                    }
                }
            }
            Vec::new()
        }
    }
}

pub async fn resolve_active_project_id(
    client: &reqwest::Client,
    session: &SessionContext,
    preferred_conversation_id: Option<&str>,
) -> Option<String> {
    if let Some(pid) = clean_project_id(session.project_id.as_deref()) {
        return Some(pid);
    }

    let list = list_api_conversations(client, session).await;
    if let Some(target_id) = preferred_conversation_id {
        if let Some(pid) = list
            .iter()
            .find(|c| c.id == target_id)
            .and_then(|c| clean_project_id(c.project_id.as_deref()))
        {
            return Some(pid);
        }
    }

    // Prioriza a conversa em execução com projectId válido, ou a conversa mais recente com projectId válido
    list.iter()
        .find(|c| c.run_state == "RUN_STATE_RUNNING" && clean_project_id(c.project_id.as_deref()).is_some())
        .and_then(|c| clean_project_id(c.project_id.as_deref()))
        .or_else(|| {
            list.iter()
                .find_map(|c| clean_project_id(c.project_id.as_deref()))
        })
}

pub async fn fetch_conversation(
    client: &reqwest::Client,
    session: &SessionContext,
    selected_id: Option<&str>,
) -> Option<ConversationSnapshot> {
    let list = list_api_conversations(client, session).await;
    if list.is_empty() {
        return None;
    }

    if let Some(target_id) = selected_id {
        if let Some(found) = list.iter().find(|c| c.id == target_id) {
            return Some(found.clone());
        }
    }

    list.iter()
        .find(|c| c.run_state == "RUN_STATE_RUNNING")
        .cloned()
        .or_else(|| list.into_iter().next())
}

pub async fn list_all_conversation_options(
    client: &reqwest::Client,
    session: &SessionContext,
) -> Vec<ConversationOption> {
    let api_list = list_api_conversations(client, session).await;
    let mut results: Vec<ConversationOption> = Vec::new();
    let mut seen = HashSet::new();

    for c in api_list {
        let snap = read_transcript_snapshot_by_id(&c.id);
        let running = c.run_state == "RUN_STATE_RUNNING"
            || snap
                .as_ref()
                .map(|s| s.status == AgentVisualState::Running)
                .unwrap_or(false);
        let updated_at = snap.as_ref().map(|s| s.modified_ms).unwrap_or(0);
        let resolved_title = read_annotation_title(&c.id).unwrap_or(c.title);
        seen.insert(c.id.clone());
        results.push(ConversationOption {
            id: c.id,
            title: resolved_title,
            is_running: running,
            updated_at,
        });
    }

    // Complementa com conversas locais em ~/.gemini/antigravity/brain/
    if let Some(home) = dirs::home_dir() {
        let brain_dir = home.join(".gemini").join("antigravity").join("brain");
        if let Ok(entries) = std::fs::read_dir(&brain_dir) {
            let mut local_items = Vec::new();
            for entry in entries.flatten() {
                let dir_path = entry.path();
                if !dir_path.is_dir() {
                    continue;
                }
                let Some(cid) = dir_path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if cid.len() < 8 || seen.contains(cid) {
                    continue;
                }
                if let Some(snap) = read_transcript_snapshot_by_id(cid) {
                    local_items.push(ConversationOption {
                        id: snap.conversation_id,
                        title: snap.title,
                        is_running: snap.status == AgentVisualState::Running,
                        updated_at: snap.modified_ms,
                    });
                }
            }
            local_items.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
            results.extend(local_items.into_iter().take(10));
        }
    }

    results.truncate(12);
    results
}

const MAX_INLINE_IMAGE_BYTES: u64 = 12 * 1024 * 1024;

struct InlineImagePart {
    path: String,
    mime_type: &'static str,
    base64_data: String,
}

fn image_mime_for_path(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn load_inline_images(attachments: &[String]) -> Vec<InlineImagePart> {
    let mut images = Vec::new();
    for raw_path in attachments {
        let path = Path::new(raw_path);
        let Some(mime_type) = image_mime_for_path(path) else {
            continue;
        };
        let Ok(meta) = std::fs::metadata(path) else {
            continue;
        };
        if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_INLINE_IMAGE_BYTES {
            continue;
        }
        if let Ok(bytes) = std::fs::read(path) {
            images.push(InlineImagePart {
                path: raw_path.clone(),
                mime_type,
                base64_data: encode_base64(&bytes),
            });
        }
    }
    images
}

fn build_fallback_prompt_text(text: &str, attachments: &[String]) -> String {
    let trimmed = text.trim();
    if attachments.is_empty() {
        return trimmed.to_string();
    }
    let refs = attachments
        .iter()
        .map(|p| format!("[Captura de tela anexada: {}]", p))
        .collect::<Vec<_>>()
        .join("\n");
    if trimmed.is_empty() {
        format!("Analise a captura de tela anexada:\n{}", refs)
    } else {
        format!("{}\n\n{}", trimmed, refs)
    }
}

fn build_create_conversation_body(
    prompt_text: &str,
    model: Option<&str>,
    project_id: Option<&str>,
    inline_images: &[InlineImagePart],
) -> serde_json::Value {
    let mut body = serde_json::json!({
        "model": model.unwrap_or("flash"),
        "tags": ["dynamic-island"],
        "prompt": [{ "text": prompt_text }]
    });

    if !inline_images.is_empty() {
        let media: Vec<serde_json::Value> = inline_images
            .iter()
            .map(|img| {
                serde_json::json!({
                    "mimeType": img.mime_type,
                    "inlineData": img.base64_data,
                    "uri": img.path
                })
            })
            .collect();
        body["media"] = serde_json::Value::Array(media);
    }

    if let Some(pid) = project_id.map(str::trim).filter(|s| !s.is_empty()) {
        body["projectId"] = serde_json::json!(pid);
    }

    body
}

enum CreateRequestOutcome {
    Created(String),
    RejectedMediaPayload(reqwest::StatusCode),
    SessionRetryableError(String),
    FatalError(String),
}

async fn post_create_conversation(
    client: &reqwest::Client,
    addr: &str,
    token: &str,
    body: &serde_json::Value,
    has_media: bool,
) -> CreateRequestOutcome {
    let url = format!(
        "http://{}/product.v1.ConversationService/CreateConversation",
        addr
    );

    let resp = match client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Connect-Protocol-Version", "1")
        .header("x-antigravity-csrf-token", token)
        .json(body)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            return CreateRequestOutcome::SessionRetryableError(format!(
                "Falha ao conectar ao Antigravity: {}",
                e
            ))
        }
    };

    let status = resp.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return CreateRequestOutcome::SessionRetryableError(format!(
            "Antigravity retornou HTTP {}",
            status
        ));
    }

    if has_media
        && (status == reqwest::StatusCode::BAD_REQUEST
            || status == reqwest::StatusCode::UNPROCESSABLE_ENTITY
            || status == reqwest::StatusCode::PAYLOAD_TOO_LARGE)
    {
        return CreateRequestOutcome::RejectedMediaPayload(status);
    }

    if !status.is_success() {
        return CreateRequestOutcome::FatalError(format!("Antigravity retornou HTTP {}", status));
    }

    match resp.json::<CreateConversationResponse>().await {
        Ok(parsed) => CreateRequestOutcome::Created(
            parsed
                .conversation
                .and_then(|c| c.id)
                .unwrap_or_else(|| "created".to_string()),
        ),
        Err(e) => CreateRequestOutcome::FatalError(format!("Resposta inválida: {}", e)),
    }
}

async fn send_create_with_media_fallback(
    client: &reqwest::Client,
    addr: &str,
    token: &str,
    project_id: Option<&str>,
    fallback_text: &str,
    inline_images: &[InlineImagePart],
    model: Option<&str>,
) -> CreateRequestOutcome {
    if !inline_images.is_empty() {
        let media_body =
            build_create_conversation_body(fallback_text, model, project_id, inline_images);
        match post_create_conversation(client, addr, token, &media_body, true).await {
            CreateRequestOutcome::RejectedMediaPayload(_) => {
                // Retry cleanly without inline media payload using structured text references.
            }
            other => return other,
        }
    }

    let text_body = build_create_conversation_body(fallback_text, model, project_id, &[]);
    post_create_conversation(client, addr, token, &text_body, false).await
}

pub async fn create_quick_conversation_with_attachments(
    client: &reqwest::Client,
    session: &SessionContext,
    text: &str,
    attachments: &[String],
    model: Option<&str>,
) -> Result<String, String> {
    let mut cleaned_attachments: Vec<String> = Vec::new();
    let mut seen_attachments: HashSet<String> = HashSet::new();
    for raw in attachments {
        let trimmed = raw.trim();
        if !trimmed.is_empty() && seen_attachments.insert(trimmed.to_string()) {
            cleaned_attachments.push(trimmed.to_string());
        }
    }

    let fallback_text = build_fallback_prompt_text(text, &cleaned_attachments);
    if fallback_text.is_empty() {
        return Err("Digite uma mensagem ou anexe uma captura antes de enviar.".to_string());
    }

    let resolved = resolve_session(session);
    let addr = resolved.ls_address.as_deref().ok_or_else(|| {
        "Sessão do Antigravity ainda não detectada. Abra o Antigravity ou inicie uma conversa primeiro.".to_string()
    })?;
    let token = resolved
        .csrf_token
        .as_deref()
        .ok_or_else(|| "Token de sessão indisponível em memória.".to_string())?;

    let inline_images = load_inline_images(&cleaned_attachments);

    match send_create_with_media_fallback(
        client,
        addr,
        token,
        resolved.project_id.as_deref(),
        &fallback_text,
        &inline_images,
        model,
    )
    .await
    {
        CreateRequestOutcome::Created(id) => Ok(id),
        CreateRequestOutcome::SessionRetryableError(first_err) => {
            if let Some(fresh) = discover_local_session() {
                if let (Some(fresh_addr), Some(fresh_token)) =
                    (fresh.ls_address.as_deref(), fresh.csrf_token.as_deref())
                {
                    if fresh_addr != addr || fresh_token != token {
                        let project_id = resolved
                            .project_id
                            .as_deref()
                            .or(fresh.project_id.as_deref());
                        return match send_create_with_media_fallback(
                            client,
                            fresh_addr,
                            fresh_token,
                            project_id,
                            &fallback_text,
                            &inline_images,
                            model,
                        )
                        .await
                        {
                            CreateRequestOutcome::Created(id) => Ok(id),
                            CreateRequestOutcome::SessionRetryableError(e)
                            | CreateRequestOutcome::FatalError(e) => Err(e),
                            CreateRequestOutcome::RejectedMediaPayload(status) => {
                                Err(format!("Antigravity retornou HTTP {}", status))
                            }
                        };
                    }
                }
            }
            Err(first_err)
        }
        CreateRequestOutcome::FatalError(err) => Err(err),
        CreateRequestOutcome::RejectedMediaPayload(status) => {
            Err(format!("Antigravity retornou HTTP {}", status))
        }
    }
}

pub async fn create_quick_conversation(
    client: &reqwest::Client,
    session: &SessionContext,
    text: &str,
    model: Option<&str>,
) -> Result<String, String> {
    create_quick_conversation_with_attachments(client, session, text, &[], model).await
}

pub fn read_transcript_preview(conversation_id: &str) -> Option<String> {
    if conversation_id.trim().is_empty() {
        return None;
    }
    let home: PathBuf = dirs::home_dir()?;
    let path = home
        .join(".gemini")
        .join("antigravity")
        .join("brain")
        .join(conversation_id)
        .join(".system_generated")
        .join("logs")
        .join("transcript.jsonl");

    let mut file = File::open(path).ok()?;
    let file_len = file.metadata().ok()?.len();
    let tail_size: u64 = 96 * 1024;
    if file_len > tail_size {
        let _ = file.seek(SeekFrom::End(-(tail_size as i64)));
    }

    let mut content = String::new();
    file.read_to_string(&mut content).ok()?;

    for line in content.lines().rev() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
            let entry_type = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
            let role = val
                .get("role")
                .or_else(|| val.get("author"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let is_assistant = entry_type == "PLANNER_RESPONSE"
                || role.eq_ignore_ascii_case("model")
                || role.eq_ignore_ascii_case("assistant");
            if is_assistant {
                if let Some(txt) = extract_text_from_json(&val) {
                    let cleaned = sanitize_markdown_message(&txt);
                    if !cleaned.is_empty() {
                        return Some(cleaned);
                    }
                }
            }
        }
    }

    None
}

pub fn scan_transcript(selected_id: Option<&str>) -> Option<LocalTranscriptSnapshot> {
    if let Some(cid) = selected_id.map(str::trim).filter(|s| !s.is_empty()) {
        // Quando uma conversa específica foi solicitada, nunca misturar com o transcript de outra conversa
        return read_transcript_snapshot_by_id(cid);
    }

    let home = dirs::home_dir()?;
    let brain_dir = home.join(".gemini").join("antigravity").join("brain");
    let entries = std::fs::read_dir(&brain_dir).ok()?;

    let mut latest: Option<(String, u64)> = None;
    for entry in entries.flatten() {
        let dir_path = entry.path();
        if !dir_path.is_dir() {
            continue;
        }
        let cid = match dir_path.file_name().and_then(|n| n.to_str()) {
            Some(s) if s.len() >= 8 => s.to_string(),
            _ => continue,
        };
        let transcript_path = dir_path
            .join(".system_generated")
            .join("logs")
            .join("transcript.jsonl");
        if let Ok(meta) = std::fs::metadata(&transcript_path) {
            if let Ok(modified) = meta.modified() {
                let mod_ms = modified
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);
                if latest.as_ref().map(|l| mod_ms > l.1).unwrap_or(true) {
                    latest = Some((cid, mod_ms));
                }
            }
        }
    }

    let (conversation_id, _) = latest?;
    read_transcript_snapshot_by_id(&conversation_id)
}

/// Lê o título oficial da conversa em ~/.gemini/antigravity/annotations/<conversation_id>.pbtxt
fn read_annotation_title(conversation_id: &str) -> Option<String> {
    let home = dirs::home_dir()?;
    let pbtxt_path = home
        .join(".gemini")
        .join("antigravity")
        .join("annotations")
        .join(format!("{}.pbtxt", conversation_id));
    let content = std::fs::read_to_string(pbtxt_path).ok()?;
    let marker = "title:\"";
    let start = content.find(marker)? + marker.len();
    let rest = &content[start..];

    let mut out = String::new();
    let mut chars = rest.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            if let Some(next) = chars.next() {
                match next {
                    '"' => out.push('"'),
                    '\\' => out.push('\\'),
                    'n' => out.push(' '),
                    't' => out.push(' '),
                    other => out.push(other),
                }
            }
        } else if c == '"' {
            break;
        } else {
            out.push(c);
        }
    }

    let cleaned = out.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.is_empty() {
        None
    } else {
        Some(truncate_clean(&cleaned, 52))
    }
}

pub fn read_transcript_snapshot_by_id(conversation_id: &str) -> Option<LocalTranscriptSnapshot> {
    let home = dirs::home_dir()?;
    let transcript_path = home
        .join(".gemini")
        .join("antigravity")
        .join("brain")
        .join(conversation_id)
        .join(".system_generated")
        .join("logs")
        .join("transcript.jsonl");

    let meta = std::fs::metadata(&transcript_path).ok()?;
    let modified_ms = meta
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let mut file = File::open(&transcript_path).ok()?;
    let file_len = meta.len();
    let tail_size: u64 = 96 * 1024;
    if file_len > tail_size {
        let _ = file.seek(SeekFrom::End(-(tail_size as i64)));
    }
    let mut content = String::new();
    file.read_to_string(&mut content).ok()?;

    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let age_ms = now_ms.saturating_sub(modified_ms);

    // Detecta background tasks ainda em execução (started sem finished)
    let mut started_tasks: HashSet<String> = HashSet::new();
    let mut finished_tasks: HashSet<String> = HashSet::new();
    for line in content.lines() {
        if let Some(pos) = line.find("with task id: ") {
            let rest = &line[pos + 14..];
            let tid: String = rest
                .chars()
                .take_while(|c| !c.is_whitespace() && *c != '"' && *c != '\\' && *c != '}')
                .collect();
            if !tid.is_empty() {
                started_tasks.insert(tid);
            }
        }
        if let Some(pos) = line.find("Task id \\\"") {
            let rest = &line[pos + 10..];
            let tid: String = rest
                .chars()
                .take_while(|c| *c != '\\' && *c != '"' && !c.is_whitespace())
                .collect();
            if !tid.is_empty() && line.contains("finished with result") {
                finished_tasks.insert(tid);
            }
        } else if let Some(pos) = line.find("Task id \"") {
            let rest = &line[pos + 9..];
            let tid: String = rest
                .chars()
                .take_while(|c| *c != '"' && !c.is_whitespace())
                .collect();
            if !tid.is_empty() && line.contains("finished with result") {
                finished_tasks.insert(tid);
            }
        }
    }
    // Só considera background task ativa se o transcript tiver sido atualizado recentemente (< 60s),
    // evitando falso positivo prolongado com servidores daemon (ex.: npm run dev)
    let has_running_bg_task =
        age_ms < 60_000 && started_tasks.iter().any(|t| !finished_tasks.contains(t));

    let mut last_user_text: Option<String> = None;
    let mut last_assistant_text: Option<String> = None;
    let mut status = AgentVisualState::Idle;
    let mut activity_label = "Pronto".to_string();
    let mut active_tool: Option<String> = None;
    let mut decided_state = false;
    let mut saw_tool_result_after_planner = false;

    let mut seen_files = HashSet::new();
    let mut generated_files = Vec::new();

    for line in content.lines().rev() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let val = match serde_json::from_str::<serde_json::Value>(trimmed) {
            Ok(v) => v,
            Err(_) => continue,
        };

        if generated_files.len() < 3 {
            collect_paths_from_json(&val, &mut seen_files, &mut generated_files);
        }

        let entry_type = val.get("type").and_then(|v| v.as_str()).unwrap_or("");

        if entry_type == "TOOL_RESULT"
            || entry_type == "TOOL_RESPONSE"
            || entry_type == "FUNCTION_RESPONSE"
        {
            if !decided_state {
                saw_tool_result_after_planner = true;
            }
            continue;
        }

        if entry_type == "PLANNER_RESPONSE" {
            let has_text = extract_text_from_json(&val)
                .map(|t| sanitize_markdown_message(&t))
                .filter(|t| !t.is_empty());
            let tool_name = val
                .get("tool_calls")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.last())
                .and_then(|tc| tc.get("name"))
                .and_then(|n| n.as_str())
                .map(|s| s.to_string());

            if last_assistant_text.is_none() {
                if let Some(ref txt) = has_text {
                    last_assistant_text = Some(txt.clone());
                }
            }

            if !decided_state {
                if let Some(ref tool) = tool_name {
                    let pending_call = !saw_tool_result_after_planner;
                    if pending_call
                        && (tool == "ask_question" || tool_call_requests_feedback(&val))
                    {
                        status = AgentVisualState::WaitingUser;
                        activity_label = "Aguardando você".to_string();
                        active_tool = Some(tool.clone());
                    } else if pending_call
                        && tool_may_require_approval(tool)
                        && age_ms >= 4_000
                        && age_ms < 600_000
                    {
                        // Ferramenta pendente sem retorno há >= 4s: provável pedido de permissão/aprovação do usuário
                        status = AgentVisualState::WaitingUser;
                        activity_label = "Aguardando você".to_string();
                        active_tool = Some(tool.clone());
                    } else if age_ms < 60_000 {
                        status = AgentVisualState::Running;
                        activity_label = label_for_tool(tool);
                        active_tool = Some(tool.clone());
                    } else {
                        status = AgentVisualState::Idle;
                        activity_label = "Pronto".to_string();
                    }
                    decided_state = true;
                } else if has_text.is_some() {
                    status = AgentVisualState::Idle;
                    activity_label = "Pronto".to_string();
                    decided_state = true;
                }
            }
        } else if entry_type == "USER_INPUT" {
            if let Some(txt) = extract_text_from_json(&val) {
                let cleaned = sanitize_preview(&txt);
                if !cleaned.is_empty() {
                    // Como o loop percorre de trás para frente, sobrescrever preserva o tópico inicial da conversa como fallback
                    last_user_text = Some(truncate_clean(&cleaned, 46));
                }
            }
            if !decided_state {
                if age_ms < 60_000 {
                    status = AgentVisualState::Running;
                    activity_label = "Pensando".to_string();
                } else {
                    status = AgentVisualState::Idle;
                    activity_label = "Pronto".to_string();
                }
                decided_state = true;
            }
        }
    }

    // Se houver background task rodando sem ter terminado, nunca mostrar "Pronto"
    if has_running_bg_task && status == AgentVisualState::Idle {
        status = AgentVisualState::Running;
        activity_label = "Executando".to_string();
    }

    // Prioriza sempre o título oficial da conversa salvo nas annotations do Antigravity
    let title = read_annotation_title(conversation_id)
        .or(last_user_text)
        .unwrap_or_else(|| "Conversa ativa".to_string());
    let summary = last_assistant_text.unwrap_or_else(|| match status {
        AgentVisualState::Running => format!("{} na conversa atual...", activity_label),
        AgentVisualState::WaitingUser => "O Antigravity aguarda sua resposta.".to_string(),
        _ => "Pronto para a próxima instrução.".to_string(),
    });

    Some(LocalTranscriptSnapshot {
        conversation_id: conversation_id.to_string(),
        title,
        summary,
        status,
        activity_label,
        active_tool,
        generated_files,
        modified_ms,
    })
}

fn extract_text_from_json(val: &serde_json::Value) -> Option<String> {
    if let Some(s) = val.get("text").and_then(|v| v.as_str()) {
        return Some(s.to_string());
    }
    if let Some(s) = val.get("content").and_then(|v| v.as_str()) {
        return Some(s.to_string());
    }
    if let Some(parts) = val.get("parts").and_then(|v| v.as_array()) {
        let mut combined = String::new();
        for p in parts {
            if let Some(t) = p.get("text").and_then(|v| v.as_str()) {
                if !combined.is_empty() {
                    combined.push(' ');
                }
                combined.push_str(t);
            }
        }
        if !combined.is_empty() {
            return Some(combined);
        }
    }
    None
}

fn sanitize_markdown_message(raw: &str) -> String {
    let cleaned = raw
        .replace("\r\n", "\n")
        .replace("<USER_REQUEST>", "")
        .replace("</USER_REQUEST>", "");

    let mut lines: Vec<&str> = Vec::new();
    let mut consecutive_empty = 0usize;
    for line in cleaned.lines() {
        let trimmed_end = line.trim_end();
        if trimmed_end.trim().is_empty() {
            consecutive_empty += 1;
            if consecutive_empty <= 1 && !lines.is_empty() {
                lines.push("");
            }
        } else {
            consecutive_empty = 0;
            lines.push(trimmed_end);
        }
    }

    while lines.last().map(|l| l.is_empty()).unwrap_or(false) {
        lines.pop();
    }

    let joined = lines.join("\n");
    truncate_clean(joined.trim(), 16_000)
}

fn sanitize_preview(raw: &str) -> String {
    let mut out = String::new();
    let mut in_code_block = false;
    for line in raw.lines() {
        let l = line
            .trim()
            .replace("<USER_REQUEST>", "")
            .replace("</USER_REQUEST>", "");
        let l = l.trim();
        if l.starts_with("```") {
            in_code_block = !in_code_block;
            continue;
        }
        if in_code_block || l.is_empty() {
            continue;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(l.trim_start_matches('#').trim());
        if out.len() > 260 {
            break;
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn truncate_clean(s: &str, max_chars: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= max_chars {
        s.to_string()
    } else {
        let slice: String = chars[..max_chars.saturating_sub(1)].iter().collect();
        format!("{}…", slice.trim_end())
    }
}

pub fn extract_generated_files(conversation_id: &str) -> Vec<GeneratedFile> {
    if conversation_id.trim().is_empty() {
        return Vec::new();
    }
    let home = match dirs::home_dir() {
        Some(h) => h,
        None => return Vec::new(),
    };
    let path = home
        .join(".gemini")
        .join("antigravity")
        .join("brain")
        .join(conversation_id)
        .join(".system_generated")
        .join("logs")
        .join("transcript.jsonl");

    let mut file = match File::open(path) {
        Ok(f) => f,
        Err(_) => return Vec::new(),
    };

    let file_len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let tail_size: u64 = 48 * 1024;
    if file_len > tail_size {
        let _ = file.seek(SeekFrom::End(-(tail_size as i64)));
    }

    let mut content = String::new();
    if file.read_to_string(&mut content).is_err() {
        return Vec::new();
    }

    let mut seen = HashSet::new();
    let mut found = Vec::new();

    for line in content.lines().rev() {
        if found.len() >= 3 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
            collect_paths_from_json(&val, &mut seen, &mut found);
        }
    }

    found
}

fn collect_paths_from_json(
    val: &serde_json::Value,
    seen: &mut HashSet<String>,
    found: &mut Vec<GeneratedFile>,
) {
    if found.len() >= 3 {
        return;
    }
    match val {
        serde_json::Value::Object(map) => {
            if let Some(p) = map
                .get("Path")
                .or_else(|| map.get("path"))
                .or_else(|| map.get("TargetFile"))
                .and_then(|v| v.as_str())
            {
                try_push_file(p, seen, found);
            }
            for (_, v) in map {
                collect_paths_from_json(v, seen, found);
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr.iter().rev() {
                collect_paths_from_json(item, seen, found);
            }
        }
        serde_json::Value::String(s) => {
            for token in s.split(|c: char| c.is_whitespace() || c == ')' || c == ']' || c == '"' || c == '\'') {
                if let Some(raw) = token.strip_prefix("file:///") {
                    let clean = raw.split('#').next().unwrap_or(raw).replace("%20", " ");
                    try_push_file(&clean, seen, found);
                }
            }
        }
        _ => {}
    }
}

fn try_push_file(raw_path: &str, seen: &mut HashSet<String>, found: &mut Vec<GeneratedFile>) {
    if found.len() >= 3 {
        return;
    }
    let normalized = if cfg!(windows) {
        raw_path.trim().replace('/', "\\")
    } else {
        raw_path.trim().to_string()
    };
    if normalized.len() < 4 || normalized.contains(".system_generated") {
        return;
    }
    let key = normalized.to_lowercase();
    if seen.contains(&key) {
        return;
    }
    let p = Path::new(&normalized);
    if !p.is_file() {
        return;
    }
    let name = match p.file_name().and_then(|n| n.to_str()) {
        Some(n) if !n.is_empty() => n.to_string(),
        _ => return,
    };
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    seen.insert(key);
    found.push(GeneratedFile {
        name,
        path: normalized,
        extension: ext,
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::StatusCode, routing::post, Json, Router};
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    };

    #[test]
    fn parses_hub_daemon_discovery_json() {
        let raw = r#"{
            "pid": 31765,
            "httpsPort": 53874,
            "httpPort": 53875,
            "lsVersion": "2.40.0",
            "csrfToken": "2c3f8489-71b0-4635-a95a-ee033a981a42"
        }"#;
        let ctx = parse_daemon_discovery_str(raw).expect("should parse hub json");
        assert_eq!(ctx.ls_address.as_deref(), Some("127.0.0.1:53875"));
        assert_eq!(
            ctx.csrf_token.as_deref(),
            Some("2c3f8489-71b0-4635-a95a-ee033a981a42")
        );
    }

    #[test]
    fn normalizes_ls_address_schemes_and_slashes() {
        assert_eq!(
            normalize_ls_address("http://127.0.0.1:53875/").as_deref(),
            Some("127.0.0.1:53875")
        );
        assert_eq!(
            normalize_ls_address("  127.0.0.1:9000 ").as_deref(),
            Some("127.0.0.1:9000")
        );
        assert_eq!(normalize_ls_address("   "), None);
    }

    #[test]
    fn discovers_newest_valid_file_in_daemon_dir() {
        let temp_dir = std::env::temp_dir().join(format!(
            "antigravity_daemon_test_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&temp_dir).unwrap();

        std::fs::write(
            temp_dir.join("hub_10001.json"),
            r#"{"httpPort": 10001, "csrfToken": "old-token"}"#,
        )
        .unwrap();
        std::fs::write(temp_dir.join("broken.json"), "{invalid").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(15));
        std::fs::write(
            temp_dir.join("hub_10002.json"),
            r#"{"httpPort": 10002, "csrfToken": "new-token"}"#,
        )
        .unwrap();

        let discovered = discover_local_session_in_dir(&temp_dir).expect("should find daemon");
        assert_eq!(discovered.ls_address.as_deref(), Some("127.0.0.1:10002"));
        assert_eq!(discovered.csrf_token.as_deref(), Some("new-token"));

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn resolve_session_falls_back_and_preserves_project_id() {
        let partial = SessionContext {
            ls_address: None,
            csrf_token: None,
            project_id: Some("proj-123".to_string()),
        };
        let resolved = resolve_session_with(&partial, || {
            Some(SessionContext {
                ls_address: Some("127.0.0.1:53875".to_string()),
                csrf_token: Some("tok-abc".to_string()),
                project_id: None,
            })
        });
        assert_eq!(resolved.ls_address.as_deref(), Some("127.0.0.1:53875"));
        assert_eq!(resolved.csrf_token.as_deref(), Some("tok-abc"));
        assert_eq!(resolved.project_id.as_deref(), Some("proj-123"));
    }

    #[test]
    fn encodes_base64_standard_vectors() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn builds_fallback_prompt_text_cleanly() {
        assert_eq!(build_fallback_prompt_text("oi", &[]), "oi");
        assert_eq!(
            build_fallback_prompt_text("", &["/tmp/a.png".to_string()]),
            "Analise a captura de tela anexada:\n[Captura de tela anexada: /tmp/a.png]"
        );
        assert_eq!(
            build_fallback_prompt_text("veja isso", &["/tmp/a.png".to_string()]),
            "veja isso\n\n[Captura de tela anexada: /tmp/a.png]"
        );
    }

    #[tokio::test]
    async fn retries_without_media_when_server_rejects_inline_image_with_400() {
        let attempts = Arc::new(AtomicUsize::new(0));
        let attempts_handler = attempts.clone();

        let app = Router::new().route(
            "/product.v1.ConversationService/CreateConversation",
            post(move |Json(body): Json<serde_json::Value>| {
                let counter = attempts_handler.clone();
                async move {
                    counter.fetch_add(1, Ordering::SeqCst);
                    if body.get("media").is_some() {
                        (
                            StatusCode::BAD_REQUEST,
                            Json(serde_json::json!({ "code": "invalid_argument" })),
                        )
                    } else {
                        (
                            StatusCode::OK,
                            Json(serde_json::json!({
                                "conversation": { "id": "conv-fallback-ok" }
                            })),
                        )
                    }
                }
            }),
        );

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let img_path = std::env::temp_dir().join(format!(
            "antigravity_test_img_{}.png",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::write(&img_path, b"\x89PNG\r\n\x1a\nfake").unwrap();

        let session = SessionContext {
            ls_address: Some(addr.to_string()),
            csrf_token: Some("test-csrf".to_string()),
            project_id: None,
        };
        let client = reqwest::Client::new();
        let cid = create_quick_conversation_with_attachments(
            &client,
            &session,
            "Analise o erro",
            &[img_path.to_string_lossy().to_string()],
            Some("flash"),
        )
        .await
        .expect("fallback retry should succeed");

        assert_eq!(cid, "conv-fallback-ok");
        assert_eq!(attempts.load(Ordering::SeqCst), 2);

        server.abort();
        let _ = std::fs::remove_file(&img_path);
    }

    #[test]
    fn clean_project_id_rejects_outside_of_project_and_blank() {
        assert_eq!(clean_project_id(None), None);
        assert_eq!(clean_project_id(Some("   ")), None);
        assert_eq!(clean_project_id(Some("outside-of-project")), None);
        assert_eq!(clean_project_id(Some("OUTSIDE-OF-PROJECT")), None);
        assert_eq!(
            clean_project_id(Some(" e9e8decf-cd8c-4585-ba3b-0b11a86ed824 ")),
            Some("e9e8decf-cd8c-4585-ba3b-0b11a86ed824".to_string())
        );
    }

    #[test]
    fn scan_transcript_never_mixes_another_conversation_when_id_is_specified() {
        let missing = scan_transcript(Some("non-existent-conversation-id-99999999"));
        assert!(missing.is_none());
    }

    #[test]
    fn waiting_user_helpers_detect_approval_and_feedback_states() {
        assert!(is_waiting_run_state("RUN_STATE_WAITING_FOR_USER"));
        assert!(is_waiting_run_state("RUN_STATE_PENDING_APPROVAL"));
        assert!(!is_waiting_run_state("RUN_STATE_RUNNING"));
        assert!(!is_waiting_run_state("RUN_STATE_IDLE"));

        assert!(tool_may_require_approval("run_command"));
        assert!(tool_may_require_approval("write_file"));
        assert!(!tool_may_require_approval("read_file"));

        let feedback_call = serde_json::json!({
            "type": "PLANNER_RESPONSE",
            "tool_calls": [{
                "name": "write_file",
                "args": { "ArtifactMetadata": { "RequestFeedback": true } }
            }]
        });
        assert!(tool_call_requests_feedback(&feedback_call));
    }
}
