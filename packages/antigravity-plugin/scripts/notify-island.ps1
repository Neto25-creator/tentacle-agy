param(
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
