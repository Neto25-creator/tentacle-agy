use std::fs;
use std::path::{Path, PathBuf};

const PLUGIN_DIR_NAME: &str = "antigravity-island-bridge";

const PLUGIN_JSON: &str = r#"{
  "name": "antigravity-island-bridge",
  "displayName": "Tentacle Dynamic Island Bridge",
  "description": "Envia eventos do ciclo de vida do agente para o Tentacle via localhost.",
  "version": "0.1.0",
  "suggestedPrompts": [
    "Verificar se a ponte do Tentacle está ativa",
    "Resumir a última tarefa executada"
  ]
}
"#;

const NOTIFY_SCRIPT_PS1: &str = r#"param(
  [Parameter(Mandatory = $true)]
  [string]$EventName,
  [string]$ToolName = ""
)

$ErrorActionPreference = "SilentlyContinue"

try {
  $cid = $env:ANTIGRAVITY_CONVERSATION_ID
  $tool = if ($ToolName) { $ToolName } else { $env:ANTIGRAVITY_TOOL_NAME }

  if ([Console]::IsInputRedirected) {
    $rawStdin = [Console]::In.ReadToEnd()
    if ($rawStdin) {
      $stdinObj = $rawStdin | ConvertFrom-Json
      if (-not $cid -and $stdinObj.conversationId) { $cid = $stdinObj.conversationId }
      if (-not $tool -and $stdinObj.toolName) { $tool = $stdinObj.toolName }
    }
  }

  $payload = @{
    event          = $EventName
    timestamp      = (Get-Date).ToUniversalTime().ToString("o")
    conversationId = $cid
    toolName       = $tool
    sessionContext = @{
      lsAddress = $env:ANTIGRAVITY_LS_ADDRESS
      csrfToken = $env:ANTIGRAVITY_CSRF_TOKEN
      projectId = $env:ANTIGRAVITY_PROJECT_ID
    }
  } | ConvertTo-Json -Depth 4 -Compress

  Invoke-RestMethod `
    -Method Post `
    -Uri "http://127.0.0.1:17432/events" `
    -ContentType "application/json" `
    -Body $payload `
    -TimeoutSec 2 | Out-Null
} catch {
  # Fail-open: nunca travar o Antigravity se o Tentacle estiver fechado.
}

Write-Output "{}"
exit 0
"#;

const NOTIFY_SCRIPT_SH: &str = r#"#!/bin/sh
EVENT_NAME="${1:-SessionStart}"
TOOL_NAME="${2:-$ANTIGRAVITY_TOOL_NAME}"
CID="${ANTIGRAVITY_CONVERSATION_ID:-}"
LS_ADDR="${ANTIGRAVITY_LS_ADDRESS:-}"
CSRF="${ANTIGRAVITY_CSRF_TOKEN:-}"
PROJECT_ID="${ANTIGRAVITY_PROJECT_ID:-}"
TS="$(date -u +"%Y-%m-%dT%H:%M:%SZ" 2>/dev/null || echo "")"

# Lê conversationId do JSON recebido via stdin quando disponível (contrato de hooks do Antigravity)
if [ -z "$CID" ] && [ ! -t 0 ]; then
  STDIN_RAW="$(cat 2>/dev/null || true)"
  if [ -n "$STDIN_RAW" ]; then
    PARSED_CID="$(printf '%s' "$STDIN_RAW" | sed -n 's/.*"conversationId"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
    if [ -n "$PARSED_CID" ]; then
      CID="$PARSED_CID"
    fi
  fi
fi

PAYLOAD=$(printf '{"event":"%s","timestamp":"%s","conversationId":"%s","toolName":"%s","sessionContext":{"lsAddress":"%s","csrfToken":"%s","projectId":"%s"}}' \
  "$EVENT_NAME" "$TS" "$CID" "$TOOL_NAME" "$LS_ADDR" "$CSRF" "$PROJECT_ID")

curl -sS --max-time 2 -X POST "http://127.0.0.1:17432/events" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD" >/dev/null 2>&1 || true

printf '{}\n'
exit 0
"#;

/// Verifica se o Antigravity está instalado no computador do usuário (macOS, Windows ou Linux).
pub fn is_antigravity_installed() -> bool {
    let home = dirs::home_dir();

    if let Some(ref h) = home {
        if h.join(".gemini").join("antigravity").is_dir() {
            return true;
        }
    }

    #[cfg(target_os = "macos")]
    {
        if Path::new("/Applications/Antigravity.app").exists() {
            return true;
        }
        if let Some(ref h) = home {
            if h.join("Applications").join("Antigravity.app").exists()
                || h.join("Library")
                    .join("Application Support")
                    .join("Antigravity")
                    .exists()
            {
                return true;
            }
        }
    }

    #[cfg(windows)]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let base = PathBuf::from(&local_app_data);
            if base.join("Programs").join("Antigravity").exists()
                || base.join("Antigravity").exists()
            {
                return true;
            }
        }
        if let Ok(program_files) = std::env::var("ProgramFiles") {
            if PathBuf::from(&program_files).join("Antigravity").exists() {
                return true;
            }
        }
    }

    false
}

fn plugin_root() -> Option<PathBuf> {
    let home = dirs::home_dir()?;
    Some(
        home.join(".gemini")
            .join("config")
            .join("plugins")
            .join(PLUGIN_DIR_NAME),
    )
}

pub fn is_plugin_installed() -> bool {
    let Some(root) = plugin_root() else {
        return false;
    };
    let script_exists = if cfg!(windows) {
        root.join("scripts").join("notify-island.ps1").is_file()
    } else {
        root.join("scripts").join("notify-island.sh").is_file()
    };
    root.join("plugin.json").is_file() && root.join("hooks.json").is_file() && script_exists
}

pub fn install_plugin() -> Result<String, String> {
    if !is_antigravity_installed() {
        return Err(
            "Antigravity não encontrado neste computador. Instale o Antigravity primeiro."
                .to_string(),
        );
    }

    let root = plugin_root()
        .ok_or_else(|| "Não foi possível localizar a pasta do usuário.".to_string())?;
    let scripts_dir = root.join("scripts");
    fs::create_dir_all(&scripts_dir)
        .map_err(|e| format!("Falha ao criar pasta do plugin: {}", e))?;

    let ps1_path = scripts_dir.join("notify-island.ps1");
    fs::write(root.join("plugin.json"), PLUGIN_JSON)
        .map_err(|e| format!("Falha ao gravar plugin.json: {}", e))?;
    fs::write(&ps1_path, NOTIFY_SCRIPT_PS1)
        .map_err(|e| format!("Falha ao gravar notify-island.ps1: {}", e))?;

    let sh_path = scripts_dir.join("notify-island.sh");
    fs::write(&sh_path, NOTIFY_SCRIPT_SH)
        .map_err(|e| format!("Falha ao gravar notify-island.sh: {}", e))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&sh_path, fs::Permissions::from_mode(0o755));
    }

    let ps1_abs = ps1_path.to_string_lossy().to_string();
    let sh_abs = sh_path.to_string_lossy().to_string();

    let build_cmd = |event: &str| {
        if cfg!(windows) {
            format!(
                "powershell -NoProfile -ExecutionPolicy Bypass -File \"{}\" -EventName {}",
                ps1_abs, event
            )
        } else {
            format!("/bin/sh \"{}\" {}", sh_abs, event)
        }
    };

    // Usa apenas hooks leves de ciclo de vida (SessionStart / Stop) para nunca interferir em PreToolUse.
    // Todo o status de ferramentas e tarefas já é sincronizado nativamente via daemon hub_*.json + transcript.jsonl.
    let hooks_json = serde_json::json!({
        "dynamic-island-bridge": {
            "SessionStart": [
                { "type": "command", "command": build_cmd("SessionStart"), "timeout": 3 }
            ],
            "Stop": [
                { "type": "command", "command": build_cmd("Stop"), "timeout": 3 }
            ]
        }
    });

    let formatted = serde_json::to_string_pretty(&hooks_json)
        .map_err(|e| format!("Falha ao gerar hooks.json: {}", e))?;
    fs::write(root.join("hooks.json"), formatted)
        .map_err(|e| format!("Falha ao gravar hooks.json: {}", e))?;

    Ok(root.to_string_lossy().to_string())
}
