<div align="center">
  <img src="./octopus-agy-icon.png" alt="Tentacle App Icon" width="124" height="124" />
  <h1>Tentacle</h1>
  <p>
    <strong>Trabalhe com o Antigravity sem sair do foco da sua tela atual. Tentacle, uma ilha dinâmica para o AGY</strong>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Rust-Native%20Win32-DEA584?style=flat-square&logo=rust&logoColor=black" alt="Rust" />
    <img src="https://img.shields.io/badge/Framer%20Motion-60fps-0055FF?style=flat-square&logo=framer&logoColor=white" alt="Framer Motion" />
    <img src="https://img.shields.io/badge/macOS-Apple%20Silicon-000000?style=flat-square&logo=apple&logoColor=white" alt="macOS Apple Silicon" />
    <img src="https://img.shields.io/badge/Windows-10%20%2F%2011-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Windows 10/11" />
  </p>

  <p>
    <a href="https://github.com/Neto25-creator/tentacle-agy/releases/download/v0.1.1/Tentacle_0.1.1_aarch64.dmg">
      <img src="https://img.shields.io/badge/Download%20macOS%20(.dmg)-v0.1.1-111114?style=for-the-badge&logo=apple&logoColor=white" alt="Download macOS" />
    </a>
    &nbsp;
    <a href="https://github.com/Neto25-creator/tentacle-agy/releases/download/v0.1.1/Tentacle.exe">
      <img src="https://img.shields.io/badge/Download%20Windows%20(.exe)-v0.1.1-2F71E3?style=for-the-badge&logo=windows&logoColor=white" alt="Download Windows" />
    </a>
  </p>

  <br />
  <img src="./docs/gifs/startup-tentacle.gif" alt="Abertura do Tentacle trazendo a Dynamic Island" width="660" />
  <br />
  <sub><em>Sem sair da sua tela atual.</em></sub>
</div>

---

## Download (v0.1.1)

Baixe o executável pronto na [página de Releases](https://github.com/Neto25-creator/tentacle-agy/releases/tag/v0.1.1):

| Sistema | Download direto | Instalação rápida |
| :--- | :--- | :--- |
| **macOS** (Apple Silicon) | [Tentacle_0.1.1_aarch64.dmg](https://github.com/Neto25-creator/tentacle-agy/releases/download/v0.1.1/Tentacle_0.1.1_aarch64.dmg) | Arraste para **Aplicativos**. Se o macOS mostrar aviso de app não verificado, execute `xattr -cr /Applications/Tentacle.app` no Terminal. |
| **Windows** (`x86_64`) | [Tentacle.exe](https://github.com/Neto25-creator/tentacle-agy/releases/download/v0.1.1/Tentacle.exe) | Execute diretamente. Se o SmartScreen aparecer, clique em **Mais informações → Executar assim mesmo**. |

> **Requisito:** é necessário ter o **Antigravity** instalado no computador. No macOS, para a captura de tela registrar outras janelas, habilite **Tentacle** em *Ajustes do Sistema → Privacidade e Segurança → Gravação de Tela*.

---

## O que é o Tentacle?

O **Tentacle** é um aplicativo desktop leve que adiciona uma **Dynamic Island flutuante** no topo da tela integrada em tempo real ao **Antigravity**. Ele acompanha o que o seu agente está fazendo mesmo quando você está em outra janela, permite enviar novas tarefas rapidamente, capturar a tela sem a pílula aparecer na foto e ainda traz um **mascote polvo vetorial vivo em 60fps** ao lado da ilha.

---

## Animações em Ação

### Finalização de Tarefa e Resposta Completa em Tempo Real
Enquanto o Antigravity trabalha, a pílula fica discreta no modo **Pensando** com o cronômetro ao vivo. Assim que a tarefa termina e muda para **Pronto**, basta passar o mouse sobre a pílula (sem precisar clicar antes) para expandi-la e acompanhar a resposta completa formatada em **Markdown**.

<div align="center">
  <img src="./docs/gifs/task-completion-response.gif" alt="Finalização de tarefa do modo Pensando para Pronto com expansão no hover e resposta completa formatada ao vivo" width="460" />
</div>

### Modo Detetive com Lupa
Ao passar o mouse ou expandir a pílula, o mascote cresce, puxa uma lupa de trás do corpo, amplia o olho direito atrás da lente e acompanha em tempo real cada caractere que você digita no chat ou cada opção selecionada no menu.

<div align="center">
  <img src="./docs/gifs/detective-magnifier.gif" alt="Mascote em modo detetive com lupa acompanhando a digitação" width="540" />
</div>

### Esconde e Espia na Pílula
Ao clicar no mascote, uma das animações sorteadas faz ele correr para trás do canto direito da pílula, apoiar os dois tentáculos na borda superior como se estivesse segurando com as mãos e colocar a cara para espiar olhando para os lados antes de voltar saltitando.

<div align="center">
  <img src="./docs/gifs/hide-peek.gif" alt="Mascote se escondendo atrás da pílula e espiando entre os tentáculos" width="480" />
</div>

### Levitação Antigravity
Brincando com o nome **Antigravity**, o mascote para concentrado, ergue o tentáculo direito emitindo anéis de energia e coloca a pílula em **gravidade zero por 4 segundos** (com movimentos verticais, horizontais e rotacionais enquanto seus olhos e tentáculo acompanham). Ao abaixar o tentáculo, a pílula cai de volta sob gravidade real com um leve quique elástico.

<div align="center">
  <img src="./docs/gifs/antigravity-levitation.gif" alt="Mascote levitando a pílula em gravidade zero" width="520" />
</div>

### Câmera Fotográfica e Captura de Tela Inteligente
Ao passar o mouse sobre o ícone redondo de imagem à esquerda do input, o mascote guarda suavemente a lupa e segura uma **câmera fotográfica**. Ao clicar, ele aperta o obturador com **flash**, o sistema oculta a pílula para capturar a tela limpa, faz a piscada fotográfica e a foto voa direto para dentro do campo de mensagem como anexo.

<div align="center">
  <img src="./docs/gifs/camera-screenshot.gif" alt="Mascote com câmera fotográfica tirando print da tela e anexando no chat" width="540" />
</div>

---

## Funcionalidades

### Dynamic Island & Integração em Tempo Real
- **Pílula Minimalista Adaptativa:** acompanha automaticamente o tema do sistema (`#000000` no modo escuro, `#ffffff` no modo claro), discreta no topo da tela.
- **Auto-Hide Inteligente:** oculta-se automaticamente quando o Antigravity está em primeiro plano e reaparece sem roubar foco (`SW_SHOWNOACTIVATE`) ao alternar para outros apps.
- **Engenharia Nativa Win32:** `AlwaysOnTop`, invisível na barra de tarefas e no `Alt + Tab` (`WS_EX_TOOLWINDOW`), *click-through* preciso nas áreas transparentes e movimentação livre segurando o **botão direito do mouse**.
- **Status ao Vivo + Cronômetro:** mostra o estado atual do agente (`Pensando`, `Buildando`, `Executando`, `Debugando`, `Editando`, `Lendo`, `Pesquisando`, `Aguardando você`, `Pronto`) e o tempo decorrido.
- **Seletor de Conversas:** alterne facilmente qual chat do Antigravity acompanhar direto pela ilha.
- **Arquivos Gerados Clicáveis:** exibe chips dos arquivos produzidos pelo agente (PDF, imagens, planilhas, código, Markdown) com abertura imediata no aplicativo padrão.
- **Captura de Tela sem a Pílula:** botão redondo de imagem no chat que oculta a ilha, tira o print real da tela e anexa a captura automaticamente à mensagem.
- **Onboarding em 1 Clique:** o plugin local (`antigravity-island-bridge`) já vai embutido e se configura automaticamente com permissão do usuário.

### Mascote Polvo Vivo em 60fps
- **Animação de Abertura Exclusiva:** tentáculo único contínuo traz a pílula enrolada em espiral 3D, desenrola progressivamente e revela o avatar.
- **Olhar Vivo:** pupilas grandes acompanham o cursor em toda a tela, com piscadas aleatórias naturais e ondulação orgânica contínua dos tentáculos.
- **Animações Aleatórias ao Clicar** *(sem repetir consecutivamente)*:
  - Levitação Antigravity da pílula
  - Esconde e espia segurando a pílula
  - Camuflagem (copia a cor da pílula deixando só os olhos visíveis)
  - Soprando bolhas de sabão e acompanhando com o olhar
  - Susto fofo com jato de tinta
  - *Easter egg:* clicar 3+ vezes seguidas faz o mascote ficar com bochechas rosadas e espremida elástica
- **Animações Passivas Automáticas (a cada 10s parado):** alterna entre bocejo/espreguiçada, bolhas e camuflagem; após ~90s sem atividade entra em **cochilo com `z z Z`** (acordando ao aproximar o mouse); se o cursor ficar parado perto dele por ~2s, inclina-se curioso tentando cutucar o ponteiro.
- **Reações ao Trabalho do Antigravity:** bolinhas de pensamento ao pesquisar/pensar, tentáculos "digitando" ao editar/buildar, lupa automática ao debugar, toquinhos suaves na pílula quando aguarda você e comemoração com estrelinhas ao concluir tarefas.
- **Acessibilidade:** respeita integralmente `prefers-reduced-motion`.

---

## Atalhos e Controles

| Ação | Controle |
| :--- | :--- |
| Expandir / recolher a pílula | Passar o mouse sobre a pílula ou `Ctrl + Shift + Space` |
| Mover a ilha pela tela | Segurar o **botão direito do mouse** e arrastar |
| Animação aleatória do mascote | **Clique esquerdo** no mascote |
| *Easter egg* (envergonhado) | **3 cliques rápidos** no mascote |
| Capturar tela e anexar no chat | Clicar no **ícone redondo de imagem** à esquerda do input |
| Fechar modo expandido | `Esc` ou clicar fora |

---

## Arquitetura

```text
octopus-agy/
├── octopus-agy-icon.png                  # Ícone oficial do aplicativo Tentacle (PNG 1024x1024)
├── docs/
│   └── gifs/                             # GIFs reais das animações do aplicativo
├── ARQUITETURA_DYNAMIC_ISLAND.md         # Documentação arquitetural detalhada
├── PLANO_ANIMACOES_MASCOTE.md            # Mapeamento completo das animações do mascote
├── apps/
│   └── island-desktop/                   # App Desktop (Tauri v2 + Rust + React + TypeScript + Framer Motion)
│       ├── src/
│       │   └── components/
│       │       ├── DynamicIsland.tsx             # Pílula, composer, anexos e orquestração
│       │       ├── AntigravityMascot.tsx         # Mascote 60fps, lupa, câmera e máquina de estados
│       │       ├── StartupIntroOverlay.tsx       # Abertura com tentáculo contínuo enrolado na pílula
│       │       ├── ScreenshotCaptureOverlay.tsx  # Flash fotográfico e foto voando até o input
│       │       └── MascotParticles.tsx           # Partículas, auras e tentáculos segurando a pílula
│       └── src-tauri/                    # Camada Win32, captura de tela nativa, Bridge HTTP e Auto-Installer
└── packages/
    └── antigravity-plugin/               # Plugin de hooks do Antigravity (plugin.json, hooks.json, notify-island.ps1)
```

---

## Como Rodar Localmente

### Pré-requisitos (App Desktop Windows)
- **Node.js** 20+
- **Rust** (`rustup`)
- **Visual Studio C++ Build Tools** (*Desktop development with C++*)
- **WebView2 Runtime** (nativo no Windows 11)

### Desenvolvimento (App Desktop completo com Tauri)
```powershell
cd apps/island-desktop
npm install
npm run tauri dev
```

### Preview rápido da interface no navegador (macOS / Linux / Windows)
```bash
cd apps/island-desktop
npm install
npm run dev
```

### Build Instalável (`.exe`)
```powershell
cd apps/island-desktop
npm run tauri build
```

---

## Segurança e Privacidade
- O servidor Bridge local escuta estritamente em `127.0.0.1:17432`.
- Tokens de sessão do Antigravity são mantidos **apenas em memória RAM** e nunca são gravados em disco.
- Capturas de tela são salvas localmente em diretório temporário do sistema e enviadas apenas para a sua instância local do Antigravity.
- Os hooks executam em modo *fail-open* com timeout curto para nunca bloquear o Antigravity.
