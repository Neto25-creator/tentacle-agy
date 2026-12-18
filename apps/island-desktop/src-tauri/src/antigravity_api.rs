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
    annotations: Option<ApiAnnotations>,
    state: Option<ApiState>,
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

pub async fn list_api_conversations(
    client: &reqwest::Client,
    session: &SessionContext,
) -> Vec<ConversationSnapshot> {
    let Some(addr) = session.ls_address.as_deref() else {
        return Vec::new();
    };
    let Some(token) = session.csrf_token.as_deref() else {
        return Vec::new();
    };

    let url = format!(
        "http://{}/product.v1.ConversationService/ListConversations",
        addr
    );

    let Ok(resp) = client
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
    else {
        return Vec::new();
    };

    if !resp.status().is_success() {
        return Vec::new();
    }

    let Ok(parsed) = resp.json::<ListConversationsResponse>().await else {
        return Vec::new();
    };
    let Some(list) = parsed.conversations else {
        return Vec::new();
    };

    list.into_iter()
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
            Some(ConversationSnapshot {
                id,
                title,
                summary,
                run_state,
            })
        })
        .collect()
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

pub async fn create_quick_conversation(
    client: &reqwest::Client,
    session: &SessionContext,
    text: &str,
    model: Option<&str>,
) -> Result<String, String> {
    let addr = session
        .ls_address
        .as_deref()
        .ok_or_else(|| "Sessão do Antigravity ainda não detectada. Inicie ou interaja em uma conversa no Antigravity primeiro.".to_string())?;
    let token = session
        .csrf_token
        .as_deref()
        .ok_or_else(|| "Token de sessão indisponível em memória.".to_string())?;

    let url = format!(
        "http://{}/product.v1.ConversationService/CreateConversation",
        addr
    );

    let mut body = serde_json::json!({
        "model": model.unwrap_or("flash"),
        "tags": ["dynamic-island"],
        "prompt": [{ "text": text }]
    });

    if let Some(pid) = session.project_id.as_deref() {
        if !pid.trim().is_empty() {
            body["projectId"] = serde_json::json!(pid);
        }
    }

    let resp = client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Connect-Protocol-Version", "1")
        .header("x-antigravity-csrf-token", token)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Falha ao conectar ao Antigravity: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Antigravity retornou HTTP {}", resp.status()));
    }

    let parsed: CreateConversationResponse = resp
        .json()
        .await
        .map_err(|e| format!("Resposta inválida: {}", e))?;

    Ok(parsed
        .conversation
        .and_then(|c| c.id)
        .unwrap_or_else(|| "created".to_string()))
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
    let tail_size: u64 = 24 * 1024;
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
                    let cleaned = sanitize_preview(&txt);
                    if !cleaned.is_empty() {
                        return Some(truncate_clean(&cleaned, 220));
                    }
                }
            }
        }
    }

    None
}

pub fn scan_transcript(selected_id: Option<&str>) -> Option<LocalTranscriptSnapshot> {
    if let Some(cid) = selected_id {
        if let Some(snap) = read_transcript_snapshot_by_id(cid) {
            return Some(snap);
        }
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
    // Ignora daemons muito antigos (> 10 min sem update no transcript), mas detecta qualquer task recente aberta
    let has_running_bg_task =
        age_ms < 600_000 && started_tasks.iter().any(|t| !finished_tasks.contains(t));

    let mut last_user_text: Option<String> = None;
    let mut last_assistant_text: Option<String> = None;
    let mut status = AgentVisualState::Idle;
    let mut activity_label = "Pronto".to_string();
    let mut active_tool: Option<String> = None;
    let mut decided_state = false;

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

        if entry_type == "PLANNER_RESPONSE" {
            let has_text = extract_text_from_json(&val)
                .map(|t| sanitize_preview(&t))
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
                    last_assistant_text = Some(truncate_clean(txt, 220));
                }
            }

            if !decided_state {
                if let Some(ref tool) = tool_name {
                    if tool == "ask_question" {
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
