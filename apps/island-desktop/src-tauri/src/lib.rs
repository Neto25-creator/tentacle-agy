mod antigravity_api;
mod bridge_server;
mod plugin_installer;
mod state;
mod win32;

use state::{
    infer_activity_from_text, now_ms, AgentVisualState, AppSharedState, ConversationOption,
    HitboxConfig, IslandState, QueueSnapshot, QueuedAttachment, QueuedPrompt,
};
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager, State,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[tauri::command]
async fn get_island_state(shared: State<'_, AppSharedState>) -> Result<IslandState, String> {
    let guard = shared.read().await;
    Ok(guard.island.clone())
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CursorHoverPayload {
    over_pill: bool,
    over_mascot: bool,
    over_island: bool,
    x: f64,
    y: f64,
}

#[tauri::command]
async fn set_ui_hitbox(
    app: tauri::AppHandle,
    shared: State<'_, AppSharedState>,
    expanded: bool,
    width: f64,
    height: f64,
) -> Result<(), String> {
    {
        let mut guard = shared.write().await;
        guard.hitbox = HitboxConfig {
            expanded,
            width,
            height,
        };
    }

    if let Some(window) = app.get_webview_window("main") {
        // Mantém sem roubar foco ao expandir por hover; o foco real só ocorre quando o usuário clica no input (focus_island)
        if !expanded {
            win32::set_no_activate(&window, true);
        }
    }
    Ok(())
}

#[tauri::command]
async fn focus_island(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        win32::set_no_activate(&window, false);
        let _ = window.set_ignore_cursor_events(false);
        let _ = window.set_focus();
    }
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct CapturedScreenshot {
    path: String,
    name: String,
    data_url: String,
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

#[tauri::command]
async fn capture_screen(app: tauri::AppHandle) -> Result<CapturedScreenshot, String> {
    let window = app.get_webview_window("main");

    let dir = std::env::temp_dir().join("octopus-agy-screenshots");
    let _ = std::fs::create_dir_all(&dir);
    let ts = now_ms();
    let name = format!("screenshot-{}.png", ts);
    let out_path = dir.join(&name);
    let out_str = out_path.to_string_lossy().to_string();
    let thumb_path = dir.join(format!("thumb-{}.jpg", ts));
    let thumb_str = thumb_path.to_string_lossy().to_string();

    // 1. Oculta a janela brevemente (~80ms) para o compositor do SO remover a pílula da tela inteira
    if let Some(ref w) = window {
        win32::set_window_visible_no_focus(w, false);
    }
    tokio::time::sleep(Duration::from_millis(80)).await;

    let capture_res: Result<(), String> = {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let escaped = out_str.replace('\'', "''");
            let ps_script = format!(
                "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; \
                 $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; \
                 $bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height); \
                 $g = [System.Drawing.Graphics]::FromImage($bmp); \
                 $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); \
                 $bmp.Save('{}', [System.Drawing.Imaging.ImageFormat]::Png); \
                 $g.Dispose(); $bmp.Dispose();",
                escaped
            );
            std::process::Command::new("powershell")
                .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_script])
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map_err(|e| format!("Falha ao capturar tela: {}", e))
                .and_then(|s| {
                    if s.success() {
                        Ok(())
                    } else {
                        Err("Erro ao salvar captura de tela no Windows.".to_string())
                    }
                })
        }

        #[cfg(target_os = "macos")]
        {
            // Captura a tela principal inteira absoluta em PNG sem som (-x -m -t png)
            std::process::Command::new("screencapture")
                .args(["-x", "-m", "-t", "png", &out_str])
                .status()
                .map_err(|e| format!("Falha ao capturar tela: {}", e))
                .and_then(|s| {
                    if s.success() {
                        Ok(())
                    } else {
                        Err("Erro ao salvar captura de tela no macOS.".to_string())
                    }
                })
        }

        #[cfg(not(any(windows, target_os = "macos")))]
        {
            Err("Captura de tela nativa não suportada neste sistema operacional.".to_string())
        }
    };

    // 2. Restaura IMEDIATAMENTE a janela antes de gerar a miniatura leve (evita o app sumir durante o encoding)
    if let Some(ref w) = window {
        win32::set_window_visible_no_focus(w, true);
        let _ = w.set_focus();
    }

    capture_res?;

    // 3. Gera miniatura JPEG leve (~20 KB em vez de 15 MB) para animação instantânea no IPC, mantendo o PNG full-res em `path`
    let mut used_thumb = false;
    #[cfg(target_os = "macos")]
    {
        if let Ok(status) = std::process::Command::new("sips")
            .args([
                "-Z",
                "480",
                "-s",
                "format",
                "jpeg",
                "-s",
                "formatOptions",
                "75",
                &out_str,
                "--out",
                &thumb_str,
            ])
            .output()
        {
            if status.status.success() && thumb_path.is_file() {
                used_thumb = true;
            }
        }
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let esc_in = out_str.replace('\'', "''");
        let esc_out = thumb_str.replace('\'', "''");
        let ps_thumb = format!(
            "Add-Type -AssemblyName System.Drawing; \
             $src = [System.Drawing.Image]::FromFile('{}'); \
             $w = 480; $h = [int]($src.Height * ($w / $src.Width)); \
             $dst = New-Object System.Drawing.Bitmap($w, $h); \
             $g = [System.Drawing.Graphics]::FromImage($dst); \
             $g.DrawImage($src, 0, 0, $w, $h); \
             $dst.Save('{}', [System.Drawing.Imaging.ImageFormat]::Jpeg); \
             $g.Dispose(); $dst.Dispose(); $src.Dispose();",
            esc_in, esc_out
        );
        if let Ok(st) = std::process::Command::new("powershell")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_thumb])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
        {
            if st.success() && thumb_path.is_file() {
                used_thumb = true;
            }
        }
    }

    let (bytes, mime) = if used_thumb {
        let b = std::fs::read(&thumb_path)
            .map_err(|e| format!("Não foi possível ler a miniatura gerada: {}", e))?;
        let _ = std::fs::remove_file(&thumb_path);
        (b, "image/jpeg")
    } else {
        let b = std::fs::read(&out_path)
            .map_err(|e| format!("Não foi possível ler a captura gerada: {}", e))?;
        (b, "image/png")
    };

    let data_url = format!("data:{};base64,{}", mime, encode_base64(&bytes));

    Ok(CapturedScreenshot {
        path: out_str,
        name,
        data_url,
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct EnqueueOutcome {
    status: String,
    conversation_id: Option<String>,
    queue_length: usize,
}

async fn dispatch_prompt_internal(
    app: &tauri::AppHandle,
    shared: &AppSharedState,
    text: &str,
    attached_paths: &[String],
) -> Result<String, String> {
    let trimmed = text.trim();
    if trimmed.is_empty() && attached_paths.is_empty() {
        return Err("Digite uma mensagem ou anexe uma captura antes de enviar.".to_string());
    }

    let (mut session, preferred_cid) = {
        let guard = shared.read().await;
        (
            guard.session.clone(),
            guard
                .selected_conversation_id
                .clone()
                .or_else(|| guard.island.conversation_id.clone()),
        )
    };

    let client = reqwest::Client::new();

    // Herda automaticamente o projectId real da conversa ativa/selecionada para não cair em "outside-of-project"
    if let Some(resolved_pid) = antigravity_api::resolve_active_project_id(
        &client,
        &session,
        preferred_cid.as_deref(),
    )
    .await
    {
        session.project_id = Some(resolved_pid.clone());
        let mut guard = shared.write().await;
        guard.session.project_id = Some(resolved_pid);
    }

    let cid = antigravity_api::create_quick_conversation_with_attachments(
        &client,
        &session,
        trimmed,
        attached_paths,
        Some("flash"),
    )
    .await?;

    let display_title = if trimmed.is_empty() {
        "Captura de tela".to_string()
    } else if trimmed.chars().count() > 42 {
        format!("{}…", trimmed.chars().take(41).collect::<String>())
    } else {
        trimmed.to_string()
    };

    let activity_source = if trimmed.is_empty() {
        "Captura de tela"
    } else {
        trimmed
    };

    let snapshot = {
        let mut guard = shared.write().await;
        let now = now_ms();
        guard.island.status = AgentVisualState::Running;
        guard.island.activity_label = infer_activity_from_text(activity_source);
        guard.island.conversation_id = Some(cid.clone());
        guard.island.title = display_title;
        guard.island.summary = if attached_paths.is_empty() {
            "Nova tarefa enviada pelo Tentacle…".to_string()
        } else {
            "Nova tarefa com captura de tela enviada pelo Tentacle…".to_string()
        };
        guard.island.started_at = Some(now);
        guard.island.updated_at = now;
        guard.demo_until_ms = now + 4_500;
        if cid != "created" {
            guard.dispatched_conversation_id = Some(cid.clone());
            if guard.selected_conversation_id.is_some() {
                guard.selected_conversation_id = Some(cid.clone());
            }
        }
        guard.island.clone()
    };

    let _ = app.emit("island-state-changed", &snapshot);
    Ok(cid)
}

#[tauri::command]
async fn send_quick_prompt(
    app: tauri::AppHandle,
    shared: State<'_, AppSharedState>,
    text: String,
    attachments: Option<Vec<String>>,
) -> Result<String, String> {
    let attached_paths: Vec<String> = attachments
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    dispatch_prompt_internal(&app, shared.inner(), &text, &attached_paths).await
}

#[tauri::command]
async fn enqueue_or_send_prompt(
    app: tauri::AppHandle,
    shared: State<'_, AppSharedState>,
    text: String,
    attachments: Option<Vec<QueuedAttachment>>,
) -> Result<EnqueueOutcome, String> {
    let trimmed = text.trim().to_string();
    let cleaned_attachments: Vec<QueuedAttachment> = attachments
        .unwrap_or_default()
        .into_iter()
        .filter(|a| !a.path.trim().is_empty())
        .collect();

    if trimmed.is_empty() && cleaned_attachments.is_empty() {
        return Err("Digite uma mensagem ou anexe uma captura antes de enviar.".to_string());
    }

    let now = now_ms();
    let should_queue = {
        let mut guard = shared.write().await;
        let is_busy = guard.island.status == AgentVisualState::Running
            || guard.island.status == AgentVisualState::WaitingUser
            || guard.is_dispatching_prompt
            || !guard.prompt_queue.is_empty()
            || now < guard.demo_until_ms;

        if is_busy {
            let item = QueuedPrompt {
                id: format!("msg-{}-{}", now, guard.prompt_queue.len() + 1),
                text: trimmed.clone(),
                attachments: cleaned_attachments.clone(),
                created_at: now,
            };
            guard.prompt_queue.push_back(item);
            guard.queue_paused = false;
            guard.queue_last_error = None;
            let snap = guard.queue_snapshot();
            let len = snap.items.len();
            drop(guard);
            let _ = app.emit("prompt-queue-changed", &snap);
            return Ok(EnqueueOutcome {
                status: "queued".to_string(),
                conversation_id: None,
                queue_length: len,
            });
        } else {
            guard.is_dispatching_prompt = true;
            false
        }
    };

    let _ = should_queue;
    let paths: Vec<String> = cleaned_attachments
        .iter()
        .map(|a| a.path.trim().to_string())
        .collect();

    let res = dispatch_prompt_internal(&app, shared.inner(), &trimmed, &paths).await;
    {
        let mut guard = shared.write().await;
        guard.is_dispatching_prompt = false;
    }

    match res {
        Ok(cid) => Ok(EnqueueOutcome {
            status: "sent".to_string(),
            conversation_id: Some(cid),
            queue_length: 0,
        }),
        Err(err) => Err(err),
    }
}

#[tauri::command]
async fn get_prompt_queue(shared: State<'_, AppSharedState>) -> Result<QueueSnapshot, String> {
    let guard = shared.read().await;
    Ok(guard.queue_snapshot())
}

#[tauri::command]
async fn remove_queued_prompt(
    app: tauri::AppHandle,
    shared: State<'_, AppSharedState>,
    id: String,
) -> Result<QueueSnapshot, String> {
    let snap = {
        let mut guard = shared.write().await;
        guard.prompt_queue.retain(|item| item.id != id);
        if guard.prompt_queue.is_empty() {
            guard.queue_paused = false;
            guard.queue_last_error = None;
        }
        guard.queue_snapshot()
    };
    let _ = app.emit("prompt-queue-changed", &snap);
    Ok(snap)
}

#[tauri::command]
async fn clear_prompt_queue(
    app: tauri::AppHandle,
    shared: State<'_, AppSharedState>,
) -> Result<QueueSnapshot, String> {
    let snap = {
        let mut guard = shared.write().await;
        guard.prompt_queue.clear();
        guard.queue_paused = false;
        guard.queue_last_error = None;
        guard.queue_snapshot()
    };
    let _ = app.emit("prompt-queue-changed", &snap);
    Ok(snap)
}

#[tauri::command]
async fn resume_prompt_queue(
    app: tauri::AppHandle,
    shared: State<'_, AppSharedState>,
) -> Result<QueueSnapshot, String> {
    let snap = {
        let mut guard = shared.write().await;
        guard.queue_paused = false;
        guard.queue_last_error = None;
        guard.queue_snapshot()
    };
    let _ = app.emit("prompt-queue-changed", &snap);
    Ok(snap)
}

#[tauri::command]
async fn open_antigravity() -> Result<bool, String> {
    Ok(win32::focus_antigravity_window())
}

#[tauri::command]
async fn open_file(path: String) -> Result<bool, String> {
    let p = std::path::Path::new(&path);
    if !p.exists() {
        return Err("Arquivo não encontrado no disco.".to_string());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &path])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Não foi possível abrir o arquivo: {}", e))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Não foi possível abrir o arquivo: {}", e))?;
    }
    Ok(true)
}

#[tauri::command]
async fn start_window_drag(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        win32::start_native_drag(&window);
    }
    Ok(())
}

#[tauri::command]
async fn check_screen_recording_permission() -> Result<bool, String> {
    Ok(win32::check_screen_recording_permission())
}

#[tauri::command]
async fn request_screen_recording_permission() -> Result<bool, String> {
    Ok(win32::request_screen_recording_permission())
}

#[tauri::command]
async fn open_screen_recording_settings() -> Result<(), String> {
    win32::open_screen_recording_settings();
    Ok(())
}

#[tauri::command]
async fn start_right_drag(
    app: tauri::AppHandle,
    shared: State<'_, AppSharedState>,
) -> Result<(), String> {
    let window = match app.get_webview_window("main") {
        Some(w) => w,
        None => return Ok(()),
    };

    #[cfg(target_os = "macos")]
    {
        let _ = &shared;
        let _ = window.start_dragging();
        return Ok(());
    }

    #[cfg(not(target_os = "macos"))]
    {
        let (start_cx, start_cy) = match win32::get_cursor_pos() {
            Some(pos) => pos,
            None => return Ok(()),
        };
        let start_win = match window.outer_position() {
            Ok(pos) => pos,
            Err(_) => return Ok(()),
        };

        {
            let mut guard = shared.write().await;
            if guard.is_dragging {
                return Ok(());
            }
            guard.is_dragging = true;
        }

        let shared_clone = shared.inner().clone();
        tauri::async_runtime::spawn(async move {
            let _ = window.set_ignore_cursor_events(false);
            while win32::is_right_button_down() {
                if let Some((cx, cy)) = win32::get_cursor_pos() {
                    let new_x = start_win.x + (cx - start_cx);
                    let new_y = start_win.y + (cy - start_cy);
                    let _ = window.set_position(tauri::PhysicalPosition::new(new_x, new_y));
                }
                tokio::time::sleep(Duration::from_millis(8)).await;
            }
            let mut guard = shared_clone.write().await;
            guard.is_dragging = false;
        });

        Ok(())
    }
}

#[tauri::command]
async fn check_antigravity_installed() -> Result<bool, String> {
    Ok(plugin_installer::is_antigravity_installed())
}

#[tauri::command]
async fn check_plugin_installed() -> Result<bool, String> {
    Ok(plugin_installer::is_plugin_installed())
}

#[tauri::command]
async fn install_antigravity_plugin() -> Result<String, String> {
    plugin_installer::install_plugin()
}

#[tauri::command]
async fn list_conversations(
    shared: State<'_, AppSharedState>,
) -> Result<Vec<ConversationOption>, String> {
    let session = {
        let guard = shared.read().await;
        guard.session.clone()
    };
    let client = reqwest::Client::new();
    Ok(antigravity_api::list_all_conversation_options(&client, &session).await)
}

#[tauri::command]
async fn select_conversation(
    app: tauri::AppHandle,
    shared: State<'_, AppSharedState>,
    conversation_id: Option<String>,
) -> Result<IslandState, String> {
    let session = {
        let mut guard = shared.write().await;
        guard.selected_conversation_id = conversation_id.clone();
        guard.dispatched_conversation_id = None;
        guard.demo_until_ms = 0;
        guard.session.clone()
    };

    let client = reqwest::Client::new();
    let api_conv =
        antigravity_api::fetch_conversation(&client, &session, conversation_id.as_deref()).await;
    let target_cid = conversation_id
        .as_deref()
        .or_else(|| api_conv.as_ref().map(|c| c.id.as_str()));
    let snap = antigravity_api::scan_transcript(target_cid);

    let snapshot = {
        let mut guard = shared.write().await;
        let now = now_ms();
        if let Some(ref s) = snap {
            guard.island.connected = true;
            guard.island.conversation_id = Some(s.conversation_id.clone());
            guard.island.title = api_conv
                .as_ref()
                .map(|c| c.title.clone())
                .unwrap_or_else(|| s.title.clone());
            guard.island.summary = s.summary.clone();
            guard.island.generated_files = s.generated_files.clone();
            guard.island.active_tool = s.active_tool.clone();

            let api_running = api_conv
                .as_ref()
                .map(|c| c.run_state == "RUN_STATE_RUNNING")
                .unwrap_or(false);

            if s.status == AgentVisualState::WaitingUser {
                guard.island.status = AgentVisualState::WaitingUser;
                guard.island.activity_label = "Aguardando você".to_string();
            } else if api_running || s.status == AgentVisualState::Running {
                guard.island.status = AgentVisualState::Running;
                guard.island.activity_label = if s.status == AgentVisualState::Running {
                    s.activity_label.clone()
                } else {
                    infer_activity_from_text(&format!("{} {}", guard.island.title, guard.island.summary))
                };
                if guard.island.started_at.is_none() {
                    guard.island.started_at = Some(now);
                }
            } else {
                guard.island.status = AgentVisualState::Idle;
                guard.island.activity_label = "Pronto".to_string();
                guard.island.started_at = None;
            }
        } else if let Some(ref c) = api_conv {
            guard.island.connected = true;
            guard.island.conversation_id = Some(c.id.clone());
            guard.island.title = c.title.clone();
            guard.island.summary = c.summary.clone();
            if c.run_state == "RUN_STATE_RUNNING" {
                guard.island.status = AgentVisualState::Running;
                guard.island.activity_label = infer_activity_from_text(&c.title);
                if guard.island.started_at.is_none() {
                    guard.island.started_at = Some(now);
                }
            } else {
                guard.island.status = AgentVisualState::Idle;
                guard.island.activity_label = "Pronto".to_string();
                guard.island.started_at = None;
            }
        }
        guard.island.updated_at = now;
        guard.island.clone()
    };

    let _ = app.emit("island-state-changed", &snapshot);
    Ok(snapshot)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let shared = state::new_shared_state();

    tauri::Builder::default()
        .manage(shared.clone())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        if let Some(window) = app.get_webview_window("main") {
                            win32::set_no_activate(&window, false);
                            let _ = window.set_ignore_cursor_events(false);
                            let _ = window.set_focus();
                        }
                        let _ = app.emit("toggle-expand", ());
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let app_handle = app.handle().clone();

            // Registrar atalho global Ctrl + Shift + Space
            let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space);
            let _ = app.global_shortcut().register(shortcut);

            // Configurar bandeja do sistema (System Tray)
            let toggle_i = MenuItem::with_id(app, "toggle", "Expandir / Recolher", true, None::<&str>)?;
            let open_ag_i = MenuItem::with_id(app, "open_ag", "Abrir Antigravity", true, None::<&str>)?;
            let setup_i = MenuItem::with_id(
                app,
                "setup_plugin",
                "Configurar integração Antigravity",
                true,
                None::<&str>,
            )?;
            let quit_i = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&toggle_i, &open_ag_i, &setup_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Tentacle")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "toggle" => {
                        if let Some(window) = app.get_webview_window("main") {
                            win32::set_no_activate(&window, false);
                            let _ = window.set_ignore_cursor_events(false);
                            let _ = window.set_focus();
                        }
                        let _ = app.emit("toggle-expand", ());
                    }
                    "open_ag" => {
                        win32::focus_antigravity_window();
                    }
                    "setup_plugin" => {
                        let _ = plugin_installer::install_plugin();
                        let _ = app.emit("plugin-installed", true);
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app)?;

            // Configurar janela nativa no topo central com click-through preciso
            if let Some(window) = app.get_webview_window("main") {
                win32::position_top_center(&window);
                win32::apply_tool_window_style(&window);
                let supports_cursor = win32::get_cursor_pos_scaled(1.0).is_some();
                if supports_cursor {
                    let _ = window.set_ignore_cursor_events(true);
                }

                // Task 1: Rastreador global de cursor (25ms) para click-through preciso, hover sem foco e olhar do mascote
                let win_clone = window.clone();
                let app_cursor = app_handle.clone();
                let shared_cursor = shared.clone();
                tauri::async_runtime::spawn(async move {
                    let mut currently_ignoring = supports_cursor;
                    let mut last_sent_cursor: (i32, i32) = (0, 0);
                    let mut last_hover_state: (bool, bool, bool) = (false, false, false);
                    let mut last_hover_local: (f64, f64) = (-1000.0, -1000.0);
                    loop {
                        tokio::time::sleep(Duration::from_millis(25)).await;
                        let (hitbox, is_dragging) = {
                            let guard = shared_cursor.read().await;
                            (guard.hitbox.clone(), guard.is_dragging)
                        };

                        if is_dragging {
                            if currently_ignoring {
                                let _ = win_clone.set_ignore_cursor_events(false);
                                currently_ignoring = false;
                            }
                            continue;
                        }

                        if let (Ok(win_pos), Ok(win_size), Ok(scale)) = (
                            win_clone.outer_position(),
                            win_clone.outer_size(),
                            win_clone.scale_factor(),
                        ) {
                            let Some((cx, cy)) = win32::get_cursor_pos_scaled(scale) else {
                                continue;
                            };

                            // Geometria lógica exata do grupo centralizado: [Mascote 44px + gap 12px + Pílula 180/336px] em y=40px
                            let win_w_logical = win_size.width as f64 / scale;
                            let pill_w = if hitbox.expanded { 336.0 } else { 180.0 };
                            let pill_h = if hitbox.expanded {
                                hitbox.height.max(120.0)
                            } else {
                                36.0
                            };
                            let group_w = 44.0 + 12.0 + pill_w;
                            let group_left = (win_w_logical - group_w) / 2.0;

                            let local_x = (cx - win_pos.x) as f64 / scale;
                            let local_y = (cy - win_pos.y) as f64 / scale;

                            let mascot_left = group_left - 14.0;
                            let mascot_right = group_left + 52.0;
                            let mascot_top = 26.0;
                            let mascot_bottom = 104.0;
                            let over_mascot = local_x >= mascot_left
                                && local_x <= mascot_right
                                && local_y >= mascot_top
                                && local_y <= mascot_bottom;

                            let pill_left = group_left + 56.0;
                            let pill_right = pill_left + pill_w;
                            let pill_top = 40.0;
                            let pill_bottom = pill_top + pill_h;
                            let pill_pad = if hitbox.expanded { 8.0 } else { 6.0 };
                            let over_pill = local_x >= pill_left - pill_pad
                                && local_x <= pill_right + pill_pad
                                && local_y >= pill_top - pill_pad
                                && local_y <= pill_bottom + pill_pad;

                            // Ponte entre mascote e pílula para não perder hover ao mover o cursor entre eles
                            let over_bridge = local_x >= group_left + 42.0
                                && local_x <= pill_left + 4.0
                                && local_y >= 34.0
                                && local_y <= 94.0;

                            let over_island = over_pill || over_mascot || over_bridge;
                            let should_ignore = !over_island;

                            if should_ignore != currently_ignoring {
                                let _ = win_clone.set_ignore_cursor_events(should_ignore);
                                currently_ignoring = should_ignore;
                            }

                            // Emite hover global sempre que o estado mudar OU enquanto o mouse se move sobre a ilha
                            // (permite expandir/interagir sem clicar antes e sem roubar foco de outros apps!)
                            let next_hover_state = (over_pill, over_mascot, over_island);
                            let moved_inside = over_island
                                && ((local_x - last_hover_local.0).abs() >= 2.0
                                    || (local_y - last_hover_local.1).abs() >= 2.0);
                            if next_hover_state != last_hover_state || moved_inside {
                                last_hover_state = next_hover_state;
                                last_hover_local = (local_x, local_y);
                                let _ = app_cursor.emit(
                                    "island-cursor-hover",
                                    CursorHoverPayload {
                                        over_pill,
                                        over_mascot,
                                        over_island,
                                        x: local_x,
                                        y: local_y,
                                    },
                                );
                            }

                            // Envia posição relativa do cursor para os olhos do mascote (à esquerda da pílula) acompanharem o mouse
                            if (cx - last_sent_cursor.0).abs() >= 3
                                || (cy - last_sent_cursor.1).abs() >= 3
                            {
                                last_sent_cursor = (cx, cy);
                                let mascot_center_x =
                                    win_pos.x + ((group_left + 22.0) * scale) as i32;
                                let mascot_center_y = win_pos.y + (64.0 * scale) as i32;
                                let dx = ((cx - mascot_center_x) as f64 / (320.0 * scale))
                                    .clamp(-1.0, 1.0);
                                let dy = ((cy - mascot_center_y) as f64 / (260.0 * scale))
                                    .clamp(-1.0, 1.0);
                                let _ = app_cursor.emit("mascot-look", (dx, dy));
                            }
                        }
                    }
                });

                // Task 1B: Auto-hide quando o Antigravity estiver em primeiro plano (Windows e macOS)
                let win_vis = window.clone();
                let app_vis = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    // Breve pausa inicial para exibir a animação de abertura do tentáculo ao iniciar o app
                    tokio::time::sleep(Duration::from_millis(4400)).await;
                    let mut hidden_for_ag = false;
                    loop {
                        tokio::time::sleep(Duration::from_millis(180)).await;
                        let ag_active = win32::is_antigravity_foreground();
                        if ag_active && !hidden_for_ag {
                            win32::set_window_visible_no_focus(&win_vis, false);
                            let _ = app_vis.emit("force-collapse", ());
                            hidden_for_ag = true;
                        } else if !ag_active && hidden_for_ag {
                            win32::set_window_visible_no_focus(&win_vis, true);
                            hidden_for_ag = false;
                        }
                    }
                });
            }

            // Task 2: Bridge HTTP Server em 127.0.0.1:17432
            let shared_bridge = shared.clone();
            let app_bridge = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                bridge_server::start_bridge_server(shared_bridge, app_bridge).await;
            });

            // Task 3: Sync real em tempo real (descoberta automática de sessão + ConversationService + transcript.jsonl)
            let shared_poll = shared.clone();
            let app_poll = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                // Semeia sessão local automaticamente a partir de ~/.gemini/antigravity/daemon/hub_*.json
                if let Some(discovered) = antigravity_api::discover_local_session() {
                    let mut guard = shared_poll.write().await;
                    if guard.session.ls_address.is_none() {
                        guard.session.ls_address = discovered.ls_address;
                    }
                    if guard.session.csrf_token.is_none() {
                        guard.session.csrf_token = discovered.csrf_token;
                    }
                }

                let client = reqwest::Client::new();

                loop {
                    let now = now_ms();
                    let (is_running, session, pending_tool, selected_id, dispatched_id) = {
                        let guard = shared_poll.read().await;
                        (
                            guard.island.status == AgentVisualState::Running,
                            guard.session.clone(),
                            guard.last_pre_tool.clone(),
                            guard.selected_conversation_id.clone(),
                            guard.dispatched_conversation_id.clone(),
                        )
                    };

                    // 1. Heurística: se run_command ficar aberto > 4.5s sem PostToolUse, marcar "Aguardando você"
                    if let Some((tool_name, started)) = pending_tool {
                        let elapsed = now.saturating_sub(started);
                        if tool_name == "run_command" && elapsed >= 4500 && is_running {
                            let snapshot = {
                                let mut guard = shared_poll.write().await;
                                guard.island.status = AgentVisualState::WaitingUser;
                                guard.island.activity_label = "Aguardando você".to_string();
                                guard.island.summary =
                                    "Possível aprovação pendente no Antigravity (comando em espera).".to_string();
                                guard.island.updated_at = now;
                                guard.island.clone()
                            };
                            let _ = app_poll.emit("island-state-changed", &snapshot);
                        }
                    }

                    // 2. Consulta ConversationService (com descoberta automática local) + transcript.jsonl
                    let effective_selected_id = selected_id.as_deref().or(dispatched_id.as_deref());
                    let api_conv = antigravity_api::fetch_conversation(
                        &client,
                        &session,
                        effective_selected_id,
                    )
                    .await;

                    let target_cid = effective_selected_id
                        .or_else(|| api_conv.as_ref().map(|c| c.id.as_str()));
                    let snap = antigravity_api::scan_transcript(target_cid);

                    if snap.is_some() || api_conv.is_some() {
                        let maybe_emit = {
                            let mut guard = shared_poll.write().await;

                            // Guarda o projectId real descoberto na API para envios futuros caírem no projeto certo
                            if let Some(ref pid) = api_conv.as_ref().and_then(|c| c.project_id.clone()) {
                                guard.session.project_id = Some(pid.clone());
                            }

                            let has_api_state = api_conv.is_some();
                            let api_waiting = api_conv
                                .as_ref()
                                .map(|c| antigravity_api::is_waiting_run_state(&c.run_state))
                                .unwrap_or(false);
                            let api_running = api_conv
                                .as_ref()
                                .map(|c| c.run_state == "RUN_STATE_RUNNING")
                                .unwrap_or(false);

                            let snap_status = snap
                                .as_ref()
                                .map(|s| s.status.clone())
                                .unwrap_or(AgentVisualState::Idle);
                            let snap_waiting_explicit = snap
                                .as_ref()
                                .and_then(|s| s.active_tool.as_deref())
                                .map(|t| t == "ask_question")
                                .unwrap_or(false);

                            let new_title = api_conv
                                .as_ref()
                                .map(|c| c.title.clone())
                                .or_else(|| snap.as_ref().map(|s| s.title.clone()))
                                .unwrap_or_else(|| guard.island.title.clone());

                            let new_summary = snap
                                .as_ref()
                                .map(|s| s.summary.clone())
                                .filter(|s| !s.is_empty())
                                .or_else(|| {
                                    api_conv
                                        .as_ref()
                                        .map(|c| c.summary.clone())
                                        .filter(|s| !s.is_empty())
                                })
                                .unwrap_or_else(|| guard.island.summary.clone());

                            let new_files = snap
                                .as_ref()
                                .map(|s| s.generated_files.clone())
                                .unwrap_or_default();

                            // Quando a API oficial está acessível, seu runState é fonte de verdade (evita falso positivo
                            // de daemons em background travarem a fila de mensagens)
                            let effective_running = if has_api_state {
                                api_running
                            } else {
                                snap_status == AgentVisualState::Running
                            };

                            let in_dispatch_grace = now < guard.demo_until_ms
                                && guard.island.status == AgentVisualState::Running;
                            let (new_status, new_label) = if api_waiting {
                                (AgentVisualState::WaitingUser, "Aguardando você".to_string())
                            } else if snap_status == AgentVisualState::WaitingUser
                                && (effective_running || !has_api_state || snap_waiting_explicit)
                            {
                                (AgentVisualState::WaitingUser, "Aguardando você".to_string())
                            } else if guard.island.status == AgentVisualState::WaitingUser
                                && (effective_running || snap_status == AgentVisualState::WaitingUser)
                            {
                                (AgentVisualState::WaitingUser, "Aguardando você".to_string())
                            } else if effective_running {
                                    // O Antigravity já refletiu a execução real: encerra a janela de graça inicial
                                    guard.demo_until_ms = 0;
                                    let lbl = if snap_status == AgentVisualState::Running {
                                        snap.as_ref()
                                            .map(|s| s.activity_label.clone())
                                            .unwrap_or_else(|| "Executando".to_string())
                                    } else {
                                        infer_activity_from_text(&format!(
                                            "{} {}",
                                            new_title, new_summary
                                        ))
                                    };
                                    (AgentVisualState::Running, lbl)
                                } else if in_dispatch_grace {
                                    // Aguarda brevemente o daemon do Antigravity iniciar o prompt recém-enviado
                                    // sem disparar o próximo item da fila prematuramente
                                    (
                                        AgentVisualState::Running,
                                        guard.island.activity_label.clone(),
                                    )
                                } else {
                                    (AgentVisualState::Idle, "Pronto".to_string())
                                };

                            let new_cid = if in_dispatch_grace && !effective_running {
                                guard.island.conversation_id.clone()
                            } else {
                                api_conv
                                    .as_ref()
                                    .map(|c| c.id.clone())
                                    .or_else(|| snap.as_ref().map(|s| s.conversation_id.clone()))
                            };

                            let effective_title = if in_dispatch_grace && !effective_running {
                                guard.island.title.clone()
                            } else {
                                new_title
                            };
                            let effective_summary = if in_dispatch_grace && !effective_running {
                                guard.island.summary.clone()
                            } else {
                                new_summary
                            };

                            let changed = guard.island.status != new_status
                                || guard.island.activity_label != new_label
                                || guard.island.title != effective_title
                                || guard.island.summary != effective_summary
                                || guard.island.generated_files != new_files
                                || guard.island.conversation_id != new_cid
                                || !guard.island.connected;

                            guard.island.connected = true;
                            guard.island.conversation_id = new_cid;
                            guard.island.title = effective_title;
                            guard.island.summary = effective_summary;
                            guard.island.generated_files = new_files;
                            guard.island.active_tool =
                                snap.as_ref().and_then(|s| s.active_tool.clone());

                            if new_status == AgentVisualState::Running {
                                if guard.island.started_at.is_none() {
                                    guard.island.started_at = Some(now);
                                }
                            } else if new_status == AgentVisualState::Idle {
                                guard.island.started_at = None;
                                guard.last_pre_tool = None;
                                guard.dispatched_conversation_id = None;
                                guard.demo_until_ms = 0;
                            }
                            guard.island.status = new_status;
                            guard.island.activity_label = new_label;
                            guard.island.updated_at = now;

                            if changed {
                                Some(guard.island.clone())
                            } else {
                                None
                            }
                        };

                        if let Some(snapshot) = maybe_emit {
                            let _ = app_poll.emit("island-state-changed", &snapshot);
                        }
                    }

                    // 3. Motor nativo da fila FIFO em Rust: dispara o próximo item assim que ficar Idle,
                    // mesmo quando a janela do Tentacle estiver oculta (sem depender de timers do WebView/App Nap)
                    let next_queued: Option<(QueuedPrompt, QueueSnapshot)> = {
                        let mut guard = shared_poll.write().await;
                        let now_q = now_ms();
                        if guard.island.status == AgentVisualState::Idle
                            && !guard.is_dispatching_prompt
                            && !guard.queue_paused
                            && now_q >= guard.demo_until_ms
                        {
                            if let Some(item) = guard.prompt_queue.pop_front() {
                                guard.is_dispatching_prompt = true;
                                Some((item, guard.queue_snapshot()))
                            } else {
                                None
                            }
                        } else {
                            None
                        }
                    };

                    if let Some((item, after_pop_snap)) = next_queued {
                        let _ = app_poll.emit("prompt-queue-changed", &after_pop_snap);
                        let paths: Vec<String> = item
                            .attachments
                            .iter()
                            .map(|a| a.path.trim().to_string())
                            .collect();
                        let dispatch_res = dispatch_prompt_internal(
                            &app_poll,
                            &shared_poll,
                            &item.text,
                            &paths,
                        )
                        .await;

                        let maybe_err_snap = {
                            let mut guard = shared_poll.write().await;
                            guard.is_dispatching_prompt = false;
                            match dispatch_res {
                                Ok(_) => {
                                    guard.queue_last_error = None;
                                    None
                                }
                                Err(err) => {
                                    guard.prompt_queue.push_front(item);
                                    guard.queue_paused = true;
                                    guard.queue_last_error = Some(err);
                                    Some(guard.queue_snapshot())
                                }
                            }
                        };

                        if let Some(err_snap) = maybe_err_snap {
                            let _ = app_poll.emit("prompt-queue-changed", &err_snap);
                        }
                    }

                    tokio::time::sleep(Duration::from_millis(1500)).await;
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_island_state,
            set_ui_hitbox,
            focus_island,
            capture_screen,
            send_quick_prompt,
            enqueue_or_send_prompt,
            get_prompt_queue,
            remove_queued_prompt,
            clear_prompt_queue,
            resume_prompt_queue,
            open_antigravity,
            open_file,
            start_window_drag,
            start_right_drag,
            check_screen_recording_permission,
            request_screen_recording_permission,
            open_screen_recording_settings,
            check_antigravity_installed,
            check_plugin_installed,
            install_antigravity_plugin,
            list_conversations,
            select_conversation
        ])
        .run(tauri::generate_context!())
        .expect("erro ao executar Antigravity Dynamic Island");
}
