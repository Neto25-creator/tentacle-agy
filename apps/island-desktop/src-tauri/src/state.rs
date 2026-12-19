use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AgentVisualState {
    Idle,
    Running,
    WaitingUser,
    Offline,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedFile {
    pub name: String,
    pub path: String,
    pub extension: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationOption {
    pub id: String,
    pub title: String,
    pub is_running: bool,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IslandState {
    pub status: AgentVisualState,
    pub activity_label: String,
    pub conversation_id: Option<String>,
    pub title: String,
    pub summary: String,
    pub generated_files: Vec<GeneratedFile>,
    pub started_at: Option<u64>,
    pub active_tool: Option<String>,
    pub updated_at: u64,
    pub connected: bool,
}

impl Default for IslandState {
    fn default() -> Self {
        Self {
            status: AgentVisualState::Idle,
            activity_label: "Pronto".to_string(),
            conversation_id: None,
            title: "Antigravity".to_string(),
            summary: "Aguardando atividade do Antigravity. Envie uma tarefa ou use os botões de teste.".to_string(),
            generated_files: Vec::new(),
            started_at: None,
            active_tool: None,
            updated_at: now_ms(),
            connected: false,
        }
    }
}

pub fn label_for_tool(tool_name: &str) -> String {
    let t = tool_name.to_lowercase();
    if t.contains("ask_question") {
        "Aguardando você".to_string()
    } else if t.contains("run_command") || t.contains("terminal") || t.contains("shell") {
        "Executando".to_string()
    } else if t.contains("edit") || t.contains("write") || t.contains("replace") {
        "Editando".to_string()
    } else if t.contains("read") || t.contains("view") {
        "Lendo".to_string()
    } else if t.contains("search") || t.contains("grep") || t.contains("find") || t.contains("list") {
        "Pesquisando".to_string()
    } else if t.contains("browser") || t.contains("web") {
        "Navegando".to_string()
    } else if t.contains("subagent") || t.contains("workflow") {
        "Delegando".to_string()
    } else if t.contains("debug") {
        "Debugando".to_string()
    } else {
        "Processando".to_string()
    }
}

pub fn infer_activity_from_text(text: &str) -> String {
    let l = text.to_lowercase();
    if l.contains("build") || l.contains("compil") || l.contains("cargo") || l.contains("vite") {
        "Buildando".to_string()
    } else if l.contains("debug") || l.contains("erro") || l.contains("bug") || l.contains("fix") {
        "Debugando".to_string()
    } else if l.contains("test") || l.contains("jest") || l.contains("vitest") || l.contains("pytest") {
        "Testando".to_string()
    } else if l.contains("refator") || l.contains("edit") || l.contains("criando") {
        "Editando".to_string()
    } else if l.contains("pesquis") || l.contains("busc") || l.contains("analis") {
        "Analisando".to_string()
    } else if l.contains("execut") || l.contains("rodando") || l.contains("instal") {
        "Executando".to_string()
    } else {
        "Pensando".to_string()
    }
}

#[derive(Debug, Clone, Default)]
pub struct SessionContext {
    pub ls_address: Option<String>,
    pub csrf_token: Option<String>,
    pub project_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionContextPayload {
    pub ls_address: Option<String>,
    pub csrf_token: Option<String>,
    pub project_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HookEventPayload {
    pub event: String,
    #[allow(dead_code)]
    pub timestamp: Option<String>,
    pub conversation_id: Option<String>,
    pub tool_name: Option<String>,
    pub session_context: Option<SessionContextPayload>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HitboxConfig {
    pub expanded: bool,
    pub width: f64,
    pub height: f64,
}

impl Default for HitboxConfig {
    fn default() -> Self {
        Self {
            expanded: false,
            width: 220.0,
            height: 38.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueuedAttachment {
    pub id: Option<String>,
    pub path: String,
    pub name: String,
    pub data_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueuedPrompt {
    pub id: String,
    pub text: String,
    pub attachments: Vec<QueuedAttachment>,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct QueueSnapshot {
    pub items: Vec<QueuedPrompt>,
    pub paused: bool,
    pub last_error: Option<String>,
}

pub struct SharedInner {
    pub island: IslandState,
    pub session: SessionContext,
    pub last_pre_tool: Option<(String, u64)>,
    pub hitbox: HitboxConfig,
    pub is_dragging: bool,
    pub demo_until_ms: u64,
    pub selected_conversation_id: Option<String>,
    pub dispatched_conversation_id: Option<String>,
    pub prompt_queue: VecDeque<QueuedPrompt>,
    pub queue_paused: bool,
    pub queue_last_error: Option<String>,
    pub is_dispatching_prompt: bool,
}

impl SharedInner {
    pub fn queue_snapshot(&self) -> QueueSnapshot {
        QueueSnapshot {
            items: self.prompt_queue.iter().cloned().collect(),
            paused: self.queue_paused,
            last_error: self.queue_last_error.clone(),
        }
    }
}

pub type AppSharedState = Arc<RwLock<SharedInner>>;

pub fn new_shared_state() -> AppSharedState {
    Arc::new(RwLock::new(SharedInner {
        island: IslandState::default(),
        session: SessionContext::default(),
        last_pre_tool: None,
        hitbox: HitboxConfig::default(),
        is_dragging: false,
        demo_until_ms: 0,
        selected_conversation_id: None,
        dispatched_conversation_id: None,
        prompt_queue: VecDeque::new(),
        queue_paused: false,
        queue_last_error: None,
        is_dispatching_prompt: false,
    }))
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
