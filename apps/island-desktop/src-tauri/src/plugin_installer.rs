use std::fs;
use std::path::PathBuf;

const PLUGIN_DIR_NAME: &str = "antigravity-island-bridge";

const PLUGIN_JSON: &str = r#"{
  "name": "antigravity-island-bridge",
  "displayName": "Dynamic Island Bridge",
  "description": "Envia eventos do ciclo de vida do agente para a Dynamic Island flutuante via localhost.",
  "version": "0.1.0",
  "suggestedPrompts": [
    "Verificar se a ponte da Dynamic Island está ativa",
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
  # Fail-open: nunca travar o Antigravity se a Dynamic Island estiver fechada.
}

Write-Output "{}"
exit 0
"#;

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
    root.join("plugin.json").is_file()
        && root.join("hooks.json").is_file()
        && root.join("scripts").join("notify-island.ps1").is_file()
}

pub fn install_plugin() -> Result<String, String> {
    let root = plugin_root().ok_or_else(|| "Não foi possível localizar a pasta do usuário.".to_string())?;
    let scripts_dir = root.join("scripts");
    fs::create_dir_all(&scripts_dir)
        .map_err(|e| format!("Falha ao criar pasta do plugin: {}", e))?;

    let script_path = scripts_dir.join("notify-island.ps1");
    fs::write(root.join("plugin.json"), PLUGIN_JSON)
        .map_err(|e| format!("Falha ao gravar plugin.json: {}", e))?;
    fs::write(&script_path, NOTIFY_SCRIPT_PS1)
        .map_err(|e| format!("Falha ao gravar notify-island.ps1: {}", e))?;

    let build_cmd = |event: &str| {
        format!(
            "powershell -NoProfile -ExecutionPolicy Bypass -File ./scripts/notify-island.ps1 -EventName {}",
            event
        )
    };

    let hooks_json = serde_json::json!({
        "dynamic-island-bridge": {
            "SessionStart": [
                { "type": "command", "command": build_cmd("SessionStart"), "timeout": 3 }
            ],
            "PreInvocation": [
                { "type": "command", "command": build_cmd("PreInvocation"), "timeout": 3 }
            ],
            "PreToolUse": [{
                "matcher": "*",
                "hooks": [{ "type": "command", "command": build_cmd("PreToolUse"), "timeout": 3 }]
            }],
            "PostToolUse": [{
                "matcher": "*",
                "hooks": [{ "type": "command", "command": build_cmd("PostToolUse"), "timeout": 3 }]
            }],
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
