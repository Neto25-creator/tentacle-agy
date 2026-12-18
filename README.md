# Octopus AGY — Antigravity Dynamic Island

Uma **Dynamic Island flutuante para Windows 10/11** integrada em tempo real ao **Antigravity**, com mascote vetorial interativo em gravidade zero, animações fluidas em 60fps e auto-configuração em 1 clique.

---

## Principais Recursos

- **Dynamic Island Minimalista:** pílula discreta no topo da tela (`#000000` no modo escuro, `#ffffff` no modo claro — adaptação automática ao tema do Windows), sem bordas coloridas e sem sombra.
- **Auto-Hide Inteligente:** oculta-se automaticamente quando a janela do Antigravity está em primeiro plano e reaparece sem roubar foco (`SW_SHOWNOACTIVATE`) ao minimizar ou alternar para outro aplicativo.
- **Engenharia Nativa Win32:** `AlwaysOnTop`, oculta da barra de tarefas e do `Alt + Tab` (`WS_EX_TOOLWINDOW`), *click-through* preciso nas áreas transparentes e arrasto livre segurando o **botão direito do mouse**.
- **Mascote Animado do Antigravity:** SVG vetorial com gradiente original, ondulação orgânica dos tentáculos em gravidade zero, olhos que acompanham o cursor em toda a tela, piscadas naturais aleatórias, reação feliz no *hover*, pulinho elástico no clique e suporte a `prefers-reduced-motion`.
- **Sincronização em Tempo Real:**
  - Status curto da atividade atual (`Pensando`, `Buildando`, `Executando`, `Debugando`, `Editando`, `Lendo`, `Pesquisando`, `Aguardando você`, `Pronto`) + cronômetro.
  - Detecção de *background tasks* em execução.
  - **Seletor discreto de conversas** para escolher qual chat do Antigravity acompanhar.
  - **Chips clicáveis de arquivos gerados** (PDF, imagens, planilhas, código, Markdown, etc.) com abertura direta no app padrão do Windows.
  - **Envio rápido de tarefas** direto pela pílula (`Ctrl + Shift + Space`).
- **Onboarding em 1 Clique:** o plugin de integração (`antigravity-island-bridge`) já vai embutido no executável e pede permissão ao usuário na primeira abertura para se configurar automaticamente sem passos manuais.

---

## Arquitetura

O projeto utiliza uma arquitetura híbrida documentada em [ARQUITETURA_DYNAMIC_ISLAND.md](./ARQUITETURA_DYNAMIC_ISLAND.md):

```text
octopus-agy/
├── ARQUITETURA_DYNAMIC_ISLAND.md
├── apps/
│   └── island-desktop/           # App Desktop (Tauri v2 + Rust + React + TypeScript + Framer Motion)
│       ├── src/                  # UI da Dynamic Island e Mascote SVG
│       └── src-tauri/            # Camada Win32, Bridge HTTP (127.0.0.1:17432), API Client e Auto-Installer
└── packages/
    └── antigravity-plugin/       # Plugin de hooks do Antigravity (plugin.json, hooks.json, notify-island.ps1)
```

---

## Como Rodar Localmente (Windows)

### Pré-requisitos
- **Node.js** 20+
- **Rust** (`rustup`)
- **Visual Studio C++ Build Tools** (Desktop development with C++)
- **WebView2 Runtime** (nativo no Windows 11)

### Desenvolvimento
```powershell
cd apps/island-desktop
npm install
npm run tauri dev
```

### Build Instalável (`.exe`)
```powershell
cd apps/island-desktop
npm run tauri build
```

---

## Segurança e Privacidade
- O servidor Bridge local escuta estritamente em `127.0.0.1:17432`.
- Tokens de sessão do Antigravity são mantidos **apenas em memória RAM** durante a execução e nunca são gravados em disco ou versionados.
- Os hooks executam em modo *fail-open* com timeout curto para nunca bloquear o Antigravity.
