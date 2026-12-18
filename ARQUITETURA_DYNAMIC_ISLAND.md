# Arquitetura Técnica: Antigravity Dynamic Island para Windows

> **Objetivo:** Especificação técnica completa para o desenvolvimento de uma **Dynamic Island** (pílula flutuante minimalista no topo da tela) para **Windows 10/11**, integrada ao **Antigravity**, permitindo acompanhar tarefas do agente em segundo plano, visualizar resumos rápidos e disparar comandos sem alternar de janela.

---

## 1. Visão Geral e Premissa Arquitetural

Plugins nativos do Antigravity (compostos por `skills`, `rules`, `hooks`, `agents` e servidores `MCP` / `MCP Apps`) operam **dentro do ciclo de vida ou da janela do próprio Antigravity** — eles não possuem API para criar janelas flutuantes (*always-on-top*) sobre outros aplicativos do Windows.

Por isso, o sistema adota uma **Arquitetura Híbrida em 2 Partes** comunicando-se exclusivamente via `localhost` (`127.0.0.1`):

1. **Desktop Overlay App (Windows):** Aplicação desktop leve responsável pela pílula flutuante no topo da tela, animações fluidas, gerenciamento de foco/click-through via Win32, atalhos globais e servidor local (*Bridge*).
2. **Antigravity Bridge Plugin:** Plugin instalado no Antigravity contendo `plugin.json` e `hooks.json`, responsável por emitir eventos do ciclo de vida do agente em tempo real para o Overlay App e compartilhar os parâmetros de conexão da sessão local em memória.

```mermaid
flowchart LR
    subgraph Antigravity["Antigravity (Local)"]
        AG["Agente / Sessão"]
        HK["Plugin: hooks.json\n(SessionStart, PreInvocation,\nPreToolUse, PostToolUse, Stop)"]
        CS["ConversationService\n(HTTP+JSON Local)"]
        TR["transcript.jsonl\n(Log local da conversa)"]
    end

    subgraph DesktopApp["Antigravity Dynamic Island (Windows App)"]
        BR["Local Bridge Server\n(127.0.0.1:17432 HTTP/WS)"]
        AGG["State Aggregator\n(Máquina de Estados)"]
        UI["Overlay UI (React + Motion)\nPílula / Card Expandido"]
        WIN["Camada Win32\n(Topmost, Click-Through,\nWS_EX_TOOLWINDOW, Focus)"]
    end

    AG --> HK
    HK -- "HTTP POST /events\n(timeout 2s, fail-open)" --> BR
    BR --> AGG
    AGG -- "Polling leve\n(List/GetConversation)" --> CS
    AGG -- "Leitura das últimas linhas\n(preview 2-3 linhas)" --> TR
    AGG -- "WebSocket / IPC" --> UI
    UI -- "Novo Prompt\n(CreateConversation)" --> CS
    UI -- "Abrir Antigravity" --> WIN
```

---

## 2. Stack Tecnológica Recomendada

Como a Dynamic Island ficará aberta o dia inteiro em segundo plano, **baixo consumo de memória RAM** e **controle fino de flags Win32** são prioridades.

| Critério | **Tauri v2 (Recomendado)** | Electron (Alternativa Rápida) |
| :--- | :--- | :--- |
| **Backend / OS** | Rust + WebView2 (nativo do Windows 10/11) | Node.js + Chromium embutido |
| **Frontend** | React + TypeScript + Tailwind CSS + Framer Motion | React + TypeScript + Tailwind CSS + Framer Motion |
| **Consumo de RAM** | ~20–40 MB | ~130–200 MB |
| **Tamanho do instalador** | ~5–10 MB | ~80–120 MB |
| **Acesso Win32** | Direto via crate `windows` (`HWND`, `WS_EX_TOOLWINDOW`, `SetForegroundWindow`) | Indireto (add-on nativo C++/Rust ou PowerShell/FFI) |
| **Velocidade de prototipação** | Média | Alta (100% TypeScript) |

> **Decisão recomendada:** **Tauri v2 + React + TypeScript + Tailwind CSS + Framer Motion**.  
> Caso o desenvolvedor não queira escrever Rust inicialmente, **Electron + TypeScript** é uma alternativa totalmente viável, mantendo exatamente o mesmo frontend e a mesma arquitetura de Bridge.

---

## 3. Integração Realista com o Antigravity

Para garantir que a especificação seja 100% implementável sem depender de APIs inexistentes, a integração combina **três mecanismos complementares**:

### 3.1. Push em Tempo Real via Plugin (`hooks.json`)
Um plugin instalado em `%USERPROFILE%\.gemini\config\plugins\antigravity-island-bridge\` declara hooks nos eventos oficiais do ciclo de vida do agente:

- `SessionStart`: registra início de uma sessão.
- `PreInvocation`: marca transição imediata para 🔵 **Rodando** e inicia o cronômetro.
- `PreToolUse`: informa qual ferramenta está rodando (útil para detectar possível espera de aprovação).
- `PostToolUse`: confirma conclusão da ferramenta e limpa alertas de espera.
- `Stop`: marca conclusão do turno (🟢 **Pronto / Concluído**).

**Regra crítica de resiliência:** O script do hook deve ter `timeout` curto (2 segundos) e **sempre encerrar com código `0`**, mesmo que o app da Dynamic Island esteja fechado. Assim, a Ilha nunca atrasa ou trava o Antigravity.

### 3.2. Polling Leve na API Local (`ConversationService`)
O language server local do Antigravity expõe a `ConversationService` via Connect HTTP+JSON (`http://$ANTIGRAVITY_LS_ADDRESS/product.v1.ConversationService/<Method>`), autenticada com o header `x-antigravity-csrf-token`.

- **Métodos utilizados:**
  - `ListConversations`: descobre conversas recentes, ordenadas por última atualização.
  - `GetConversation`: retorna `annotations.title`, `state.summary`, `state.updateTime` e `state.runState` (`RUN_STATE_RUNNING`, `RUN_STATE_IDLE`, `RUN_STATE_CANCELLING`).
  - `CreateConversation`: permite disparar uma **nova tarefa/conversa** diretamente do campo rápido da Ilha enviando `prompt: [{"text": "..."}]`.
- **Frequência adaptativa de polling:**
  - Quando há tarefa rodando: a cada **2 segundos**.
  - Em repouso (`IDLE`): a cada **8–10 segundos**.
- **Descoberta de credenciais de sessão (sem salvar em disco):**  
  Quando um hook é executado pelo Antigravity, o processo filho recebe automaticamente as variáveis de ambiente `ANTIGRAVITY_LS_ADDRESS`, `ANTIGRAVITY_CSRF_TOKEN` e `ANTIGRAVITY_CONVERSATION_ID`. O hook repassa esses valores em memória para o Bridge Server (`127.0.0.1`), que os mantém **apenas em RAM** durante a sessão.

### 3.3. Leitura do Resumo Curto (`transcript.jsonl`)
Como a `ConversationService` não fornece streaming de tokens nem o texto integral da última mensagem, a Ilha obtém o preview de 2–3 linhas lendo de forma eficiente (tail das últimas linhas) o arquivo local da conversa ativa:

`%USERPROFILE%\.gemini\antigravity\brain\<conversation-id>\.system_generated\logs\transcript.jsonl`

- **Fallback:** Se o `transcript.jsonl` não estiver disponível ou ainda não tiver resposta textual, exibe `state.summary` retornado pela `ConversationService`.

### 3.4. Limitação Conhecida e Estratégia para o Campo Rápido
A API pública documentada da `ConversationService` suporta **criar novas conversas com prompt inicial** (`CreateConversation`), mas **não documenta um endpoint para enviar uma nova mensagem em uma conversa já em andamento**.

**Solução de UX transparente:**
- O campo rápido da Ilha envia o texto como uma **nova tarefa rápida** (`CreateConversation`), vinculada ao projeto ativo quando conhecido.
- Quando a Ilha estiver no estado 🟡 **Aguardando você** (ex.: aprovação de comando ou pergunta no meio de uma conversa existente), o card exibe um botão primário **"Responder no Antigravity"** que traz a janela principal do Antigravity imediatamente para o primeiro plano.

---

## 4. Máquina de Estados e Heurística de Status

### 4.1. Estados do Agente

| Estado Visual | Condição de Entrada | Comportamento na Pílula |
| :--- | :--- | :--- |
| 🟢 **Pronto / Concluído** | `runState === "RUN_STATE_IDLE"` ou evento `Stop` recebido sem pendência de ação do usuário. | Ponto verde estático + texto `"Pronto"` ou título curto da última tarefa. Após 15s de inatividade, pode reduzir opacidade levemente para ficar ainda mais discreta. |
| 🔵 **Rodando... (`12s`)** | `runState === "RUN_STATE_RUNNING"` ou evento `PreInvocation` recebido. | Indicador azul pulsante (ou micro-spinner suave) + contador `MM:SS` ou `Xs` atualizado a cada 1s. |
| 🟡 **Aguardando você** | Detectado por heurística (detalhada abaixo). | Ponto âmbar/amarelo com pulso suave + borda levemente destacada + texto `"Aguardando você"`. |
| ⚫ **Desconectado** *(fallback)* | Antigravity fechado ou Bridge sem sessão ativa. | Pílula minimalista opaca com `"Antigravity offline"` (ou oculta automaticamente se configurado). |

### 4.2. Heurística para Detectar 🟡 "Aguardando você"
Como nem toda pausa explícita gera um enum dedicado no `runState`, combinamos 3 sinais:

1. **Pergunta estruturada:** Evento `PreToolUse` com `toolName === "ask_question"`.
2. **Aprovação pendente de ferramenta:** Evento `PreToolUse` disparado para uma ferramenta sensível (ex.: `run_command`) sem o respectivo `PostToolUse` após um limiar configurável (ex.: **4 segundos**), enquanto `runState` ainda não finalizou.
3. **Plano / feedback aguardando confirmação:** Última entrada do `transcript.jsonl` contendo pedido de feedback (`RequestFeedback: true`) ou término de turno em espera de decisão.

---

## 5. Especificação de UI/UX e Micro-interações

### 5.1. Geometria e Posicionamento
- **Monitor:** Sempre no **monitor principal** (`display 0` / `MONITOR_DEFAULTTOPRIMARY`), centralizada horizontalmente (`x = (workAreaWidth - windowWidth) / 2`), com margem superior de **`10px`**.
- **Modo Recolhido (Pill):**
  - Largura dinâmica: `180px` a `260px` (conforme estado e contador).
  - Altura fixa: `36px`.
  - `border-radius: 9999px`.
- **Modo Expandido (Card):**
  - Largura: `420px`.
  - Altura adaptativa: `200px` a `250px`.
  - `border-radius: 24px`.

### 5.2. Acabamento Visual
- **Tema escuro fosco / Glassmorphism sutil:**
  - Fundo: `rgba(18, 18, 22, 0.88)` com `backdrop-filter: blur(18px) saturate(140%)`.
  - Borda: `1px solid rgba(255, 255, 255, 0.10)` (no estado 🟡: `rgba(245, 158, 11, 0.45)`).
  - Sombra: `0 12px 32px rgba(0, 0, 0, 0.45)`.
- **Tipografia:** `Segoe UI Variable` / `Inter` (nativa/limpa no Windows 11), `tabular-nums` no contador (`12s`) para evitar trepidação horizontal dos dígitos.

### 5.3. Fluxo de Interações e Animações
- **Curva de animação (Framer Motion):** `type: "spring", stiffness: 420, damping: 32, mass: 0.8` (sensação orgânica inspirada na Dynamic Island, sem bounce exagerado).
- **Ativação do Modo Expandido:**
  - **Hover:** Após permanecer `180ms` sobre a pílula (debounce evita abrir sem querer quando o usuário sobe o mouse para trocar de aba no navegador).
  - **Clique:** Expande imediatamente e foca o campo de texto.
  - **Atalho global (`Ctrl + Shift + Space`):** Alterna entre recolhido e expandido; ao expandir pelo atalho, já traz foco para o `<input>` para digitação imediata.
- **Conteúdo do Card Expandido:**
  1. **Cabeçalho:** Badge de status (🟢 / 🔵 / 🟡) + título da tarefa (truncado em 1 linha) + botão discreto **"Abrir Antigravity ↗"**.
  2. **Resumo:** Última resposta ou ação atual limitada a **3 linhas** (`-webkit-line-clamp: 3`).
  3. **Rodapé (Input rápido):** Campo de texto de 1 linha (`placeholder: "Enviar nova tarefa para o Antigravity..."`) + botão enviar (`Enter`).
- **Recolhimento automático:**
  - Pressionar `Esc`.
  - Clicar fora do card (`window blur`).
  - Se expandido apenas por hover (sem foco no input), recolhe `300ms` após o cursor sair da área do card.

---

## 6. Engenharia de Janela no Windows 10/11 (Requisitos Críticos)

Esta é a camada mais sensível para que o app pareça nativo e não atrapalhe o usuário.

### 6.1. Janela Invisível na Barra de Tarefas e no `Alt + Tab`
- Configurar `decorations: false`, `transparent: true`, `alwaysOnTop: true`, `skipTaskbar: true`.
- Aplicar via Win32 (`SetWindowLongPtrW` em `GWL_EXSTYLE`):
  - **Adicionar** `WS_EX_TOOLWINDOW` (remove definitivamente do `Alt + Tab`).
  - **Remover** `WS_EX_APPWINDOW`.

### 6.2. Click-Through nas Áreas Transparentes
Para animar suavemente entre `220×36` e `420×250` sem piscar a tela, a janela nativa do Windows deve ter um **canvas fixo** do tamanho máximo do card expandido + margem de sombra (ex.: `460×300`), permanecendo transparente fora da pílula.

**Como evitar que a área transparente bloqueie cliques em outros apps:**
- **No modo recolhido:**
  - A janela fica em modo *click-through* (`WS_EX_TRANSPARENT` no Win32 ou `setIgnoreMouseEvents(true, { forward: true })` no Electron).
  - Um pequeno loop/hook de posição do cursor (ou evento `mousemove` encaminhado) verifica se o ponteiro entrou no retângulo real da pílula (`pillRect`).
  - Quando o cursor **entra** em `pillRect`: desativa `WS_EX_TRANSPARENT` para aceitar hover/clique.
  - Quando o cursor **sai** de `pillRect` (e o card está recolhido): reativa `WS_EX_TRANSPARENT` imediatamente.
- **No modo expandido:**
  - Click-through fica desligado dentro de `cardRect` e ativo fora dele (ou a janela recolhe automaticamente ao clicar fora).

### 6.3. Não Roubar Foco Involuntariamente
- No estado recolhido ou ao receber atualizações de status (ex.: mudar de 🔵 para 🟢), a janela **nunca pode roubar o foco** do editor, navegador ou jogo onde o usuário está.
- Usar `WS_EX_NOACTIVATE` enquanto recolhida; só remover/ativar foco quando o usuário clicar explicitamente na pílula ou pressionar `Ctrl + Shift + Space`.

### 6.4. Trazer o Antigravity para o Primeiro Plano ("Abrir Antigravity")
Na camada Win32:
1. Usar `EnumWindows` para localizar a janela principal visível cujo processo/título corresponda ao Antigravity.
2. Se estiver minimizada (`IsIconic`), chamar `ShowWindow(hwnd, SW_RESTORE)`.
3. Chamar `SetForegroundWindow(hwnd)` (usando `AttachThreadInput` se necessário para contornar a restrição de foco do Windows).

### 6.5. DPI Scaling e Mudança de Resolução
- Calcular o centro superior usando as coordenadas físicas/lógicas do monitor primário multiplicadas/divididas pelo `scaleFactor` atual (100%, 125%, 150%, 175%).
- Escutar eventos de mudança de display (`WM_DISPLAYCHANGE` / `WM_DPICHANGED`) para recentralizar a pílula automaticamente ao conectar/desconectar monitores.

---

## 7. Contratos de Dados (Interfaces)

### 7.1. Evento enviado pelo Hook (`POST http://127.0.0.1:17432/events`)
```ts
export interface HookEventPayload {
  event: "SessionStart" | "PreInvocation" | "PreToolUse" | "PostToolUse" | "PostInvocation" | "Stop";
  timestamp: string; // ISO-8601
  conversationId?: string;
  toolName?: string;
  // Dados de sessão efêmeros mantidos apenas em RAM no Bridge:
  sessionContext?: {
    lsAddress?: string;
    csrfToken?: string;
    projectId?: string;
  };
}
```

### 7.2. Estado Unificado enviado para a UI (IPC / WebSocket)
```ts
export type AgentVisualState = "idle" | "running" | "waiting_user" | "offline";

export interface IslandState {
  status: AgentVisualState;
  conversationId: string | null;
  title: string;
  summary: string;       // Máx. ~240 caracteres para 2-3 linhas
  startedAt: number | null; // Epoch ms para calcular contador (ex.: 12s)
  activeTool?: string;   // Ex.: "run_command"
  updatedAt: number;
}
```

### 7.3. Envio de Prompt Rápido (`POST http://127.0.0.1:17432/prompt`)
```ts
export interface QuickPromptRequest {
  text: string;
  model?: "flash" | "pro"; // Padrão: "flash"
}

export interface QuickPromptResponse {
  ok: boolean;
  conversationId?: string;
  error?: string;
}
```

---

## 8. Estrutura de Diretórios Sugerida

```text
antigravity-dynamic-island/
├── ARQUITETURA_DYNAMIC_ISLAND.md
├── README.md
├── apps/
│   └── island-desktop/                 # App Tauri v2 (ou Electron)
│       ├── src/                        # Frontend React + TypeScript
│       │   ├── components/
│       │   │   ├── DynamicIsland.tsx   # Container principal com Framer Motion
│       │   │   ├── CollapsedPill.tsx   # Modo pílula (status + timer)
│       │   │   ├── ExpandedCard.tsx    # Título, resumo, input rápido, botão abrir
│       │   │   └── StatusIndicator.tsx # Badges 🟢 / 🔵 / 🟡
│       │   ├── hooks/
│       │   │   ├── useIslandState.ts   # Assinatura de estado via IPC/WS
│       │   │   └── useElapsedTimer.ts  # Contador tabular-nums
│       │   └── styles/
│       │       └── island.css          # Glassmorphism e tokens visuais
│       └── src-tauri/                  # Backend Rust (Tauri v2)
│           └── src/
│               ├── main.rs
│               ├── win32.rs            # WS_EX_TOOLWINDOW, click-through, foco Antigravity
│               ├── bridge_server.rs    # HTTP local (127.0.0.1:17432)
│               ├── antigravity_api.rs  # Cliente ConversationService + leitor transcript.jsonl
│               └── state.rs            # State Aggregator e heurística "waiting_user"
└── packages/
    └── antigravity-plugin/             # Plugin instalável no Antigravity
        ├── plugin.json
        ├── hooks.json                  # Registra eventos do ciclo de vida
        └── scripts/
            └── notify-island.ps1       # Script leve (timeout 2s, fail-open)
```

---

## 9. Segurança e Boas Práticas

1. **Bind estrito em loopback:** O Bridge Server deve escutar exclusivamente em `127.0.0.1` (nunca `0.0.0.0`).
2. **Zero segredos persistidos:** `ANTIGRAVITY_CSRF_TOKEN` e `ANTIGRAVITY_LS_ADDRESS` nunca são gravados em disco, logs ou arquivos versionados — residem apenas em memória RAM enquanto o processo do Overlay estiver rodando.
3. **Falha silenciosa nos hooks:** O script `notify-island.ps1` usa timeout de no máximo `2s` e ignora erros de conexão (`try { ... } catch {} ; exit 0`) para jamais impactar o Antigravity quando a Ilha não estiver aberta.
4. **Sanitização de preview:** O texto extraído do `transcript.jsonl` é limpo de blocos de código longos e tags internas antes de ser exibido no resumo de 3 linhas.

---

## 10. Roadmap de Implementação (Passo a Passo)

### Fase 1 — Janela Nativa no Windows (Fundação)
- Criar o projeto base Tauri v2 + React + Tailwind + Framer Motion.
- Configurar janela transparente, sem bordas, centralizada no topo do monitor principal, `alwaysOnTop`, `skipTaskbar` e `WS_EX_TOOLWINDOW`.
- Implementar **click-through** nas áreas transparentes ao redor da pílula.
- **Critério de aceite:** A pílula aparece no topo, não aparece no `Alt + Tab` nem na barra de tarefas, e cliques ao redor dela passam normalmente para o navegador/editor atrás.

### Fase 2 — UI, Micro-interações e Atalho Global
- Construir `CollapsedPill` (🟢, 🔵 com contador, 🟡) e `ExpandedCard` (título, resumo 3 linhas, input rápido, botão "Abrir Antigravity").
- Adicionar transições *spring* suaves, debounce de hover (`180ms`), fechamento por `Esc`/blur e atalho global `Ctrl + Shift + Space`.
- Criar um painel/atalho de debug interno (apenas em dev) para simular os 3 estados.
- **Critério de aceite:** Transições fluidas em 60fps sem roubar foco ao atualizar estado.

### Fase 3 — Plugin Antigravity + Bridge Local
- Criar `packages/antigravity-plugin/` com `plugin.json`, `hooks.json` e `scripts/notify-island.ps1`.
- Implementar o `bridge_server` (`127.0.0.1:17432`) e o `State Aggregator` com polling na `ConversationService` (`ListConversations` / `GetConversation`) + leitura de preview do `transcript.jsonl`.
- **Critério de aceite:** Ao enviar uma tarefa no Antigravity, a pílula muda automaticamente para 🔵 com contador e volta para 🟢 com o resumo ao finalizar.

### Fase 4 — Ações Reais, Foco de Janela e Polimento
- Conectar o campo de texto rápido ao `ConversationService/CreateConversation`.
- Implementar o botão **"Abrir Antigravity"** usando Win32 (`EnumWindows` + `ShowWindow` + `SetForegroundWindow`).
- Adicionar ícone na bandeja do sistema (*System Tray*) com opções: *Pausar/Ocultar*, *Iniciar com o Windows* e *Sair*.
- **Critério de aceite:** Fluxo ponta a ponta funcionando sem alternar manualmente de janela; build instalável pronto e `README.md` com GIF de demonstração para portfólio.
