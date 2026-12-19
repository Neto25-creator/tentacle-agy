# Plano de Animações — Mascote Octopus AGY

Este documento planeja a arquitetura e a coreografia detalhada das próximas animações do mascote vetorial em `apps/island-desktop/src/components/AntigravityMascot.tsx` e sua integração com `DynamicIsland.tsx`.

---

## 1. Estado Atual (Já Implementado)

Antes de adicionar novos comportamentos, o mascote já conta com:

- **Repouso (Idle):** flutuação vertical em gravidade zero, ondulação orgânica contínua dos dois tentáculos em 60fps (`requestAnimationFrame`), pupilas grandes acompanhando o cursor e piscadas aleatórias (simples e duplas).
- **Hover:** leve inclinação, aumento sutil de escala e olhos felizes (`^ ^`).
- **Cliques aleatórios (sem repetição consecutiva):**
  1. `swim`: nado fluido em trajetória paramétrica 60fps com 4 braçadas de propulsão a jato, inclinação acompanhando o vetor de velocidade, bolhas e olhar voltado para a direção do movimento.
  2. `hide_peek`: desliza para o canto direito atrás da pílula (`z-0`), apoia os dois tentáculos sobre a borda superior (`z-20`), sobe a cara para espiar entre os tentáculos olhando para os lados, se esconde, solta e volta saltitando.
  3. `ink_puff`: tremida rápida com nuvens de tinta escura se dissipando.
- **Modo Detetive (pílula expandida):** o mascote cresce (`1.44x`), puxa uma lupa de trás do corpo até o olho direito, amplia o olho atrás da lente e acompanha em tempo real a digitação no input e a navegação no menu.

---

## 2. Arquitetura de Prioridades e Camadas

Para que dezenas de animações coexistam sem conflitos visuais ou saltos bruscos, o mascote deve seguir uma **hierarquia clara de prioridades**:

1. **Prioridade 1 — Interação direta (Clique):** interrompe estados ociosos e reações passivas; ignora novos cliques enquanto uma animação ativa está rodando (exceto detecção de múltiplos cliques rápidos para o *easter egg* de tontura/vergonha).
2. **Prioridade 2 — Modo Detetive (`isPillExpanded`):** assume o controle quando a pílula está expandida e nenhuma animação de clique está ativa.
3. **Prioridade 3 — Reações ao status do Antigravity (`island.status` e `island.activityLabel`):** adapta postura, expressão e micro-acessórios enquanto o agente trabalha, conclui ou aguarda o usuário.
4. **Prioridade 4 — Animações Ociosas (Idle Timer):** dispara após períodos sem movimento do mouse nem atividade do agente; cancela suavemente ao primeiro movimento próximo ou mudança de status.
5. **Prioridade 5 — Repouso padrão.**

### Diretrizes Técnicas Comuns
- **60fps sem re-renders:** deformações contínuas de tentáculos (`d` do `<clipPath>`) e rastreamento ocular continuam manipulados diretamente via `ref` dentro do loop `requestAnimationFrame`.
- **Camadas (`z-index`):**
  - `z-0`: corpo do mascote quando está atrás da pílula.
  - `z-10`: superfície da Dynamic Island.
  - `z-20`: mascote livre na frente da pílula e overlays que sobrepõem a pílula (tentáculos segurando, perninhas penduradas, toquinhos laterais).
- **Acessibilidade:** todas as novas animações respeitam `prefers-reduced-motion`, fazendo fallback para micro-expressões sutis nos olhos sem deslocamentos amplos.

---

## 3. Animações ao Clicar (Aleatórias e Interativas)

### 3.1. Camuflagem de Polvo (`camouflage`)
- **Conceito:** inspirado na camuflagem real dos polvos, o mascote "copia" a cor da pílula e quase desaparece no fundo.
- **Duração:** ~2,4s.
- **Coreografia:**
  1. **(0,0s – 0,35s):** o mascote dá uma leve encolhida (`scale: 0.94`) e um tremor suave enquanto a opacidade dos gradientes coloridos (azul/verde/coral) cai para `0`, revelando um preenchimento sólido igual à variável `--island-bg` (preto no modo escuro, branco no modo claro) com borda quase imperceptível.
  2. **(0,35s – 1,55s):** fica imóvel e "camuflado" — apenas os dois olhos grandes continuam bem visíveis, piscando duas vezes e olhando discretamente para os lados (como se conferisse se alguém o viu).
  3. **(1,55s – 2,05s):** uma onda de cor percorre o corpo de cima para baixo restaurando o gradiente original com um leve pulinho satisfeito (`scale: [0.94, 1.08, 1]`).
- **Implementação técnica:**
  - Adicionar um `<rect>` com `fill="var(--island-bg)"` dentro do `<g clipPath="url(#agy-mascot-clip)">` controlado por opacidade animada (`motion.rect`) acima dos gradientes originais.
  - Reduzir amplitude dos tentáculos para quase zero durante a fase camuflada.

### 3.2. Sentando em Cima da Pílula (`sit_on_pill`)
- **Conceito:** o mascote pula para o topo da pílula, senta-se confortavelmente na beirada balançando os tentáculos como perninhas e depois desce.
- **Duração:** ~3,4s.
- **Coreografia:**
  1. **(0,0s – 0,45s):** agacha brevemente (`scaleY: 0.78`) e faz um salto em arco até o topo central-esquerdo da pílula (`x: 50 + pillWidth * 0.25`, `y: -26`).
  2. **(0,45s – 2,55s):** pousa suavemente sentado (`scaleY: [0.85, 1.04, 1]`). Enquanto fica sentado no topo (`z-20`), um par de pontinhas de tentáculo pende levemente sobre a borda superior da pílula, balançando alternadamente para frente e para trás no ritmo de perninhas soltas. Os olhos ficam relaxados/felizes olhando para o horizonte.
  3. **(2,55s – 3,40s):** dá um impulso curto para a esquerda e desliza em arco de volta para a posição inicial (`x: 0, y: 0`).
- **Implementação técnica:**
  - Requer margem superior suficiente (`pt-[24px]` já existe; se necessário, ajustar para `pt-[30px]` ou sentar com `y: -22` para não encostar no topo da janela).
  - Durante a fase sentada, alterar o padrão do `raf` dos tentáculos para um balanço pendular alternado (`leftDx = sin(t) * 3.5`, `rightDx = -sin(t) * 3.5`).

### 3.3. Soprando Bolhas de Sabão (`blow_bubbles`)
- **Conceito:** o mascote infla as bochechas, solta bolhas translúcidas que sobem devagar e acompanha uma delas com os olhos até estourar.
- **Duração:** ~2,5s.
- **Coreografia:**
  1. **(0,0s – 0,35s):** o corpo infla levemente (`scaleX: 1.12, scaleY: 1.06`) e uma pequena boquinha circular (`<circle r="2.2" />`) aparece abaixo dos olhos.
  2. **(0,35s – 1,80s):** solta 4 bolhas translúcidas com brilho branco que sobem em zig-zag suave e aumentam de tamanho antes de estourar (mini anel expandindo + sumindo).
  3. **(0,60s – 2,10s):** as pupilas seguem a bolha principal subindo (`y: -0.9`) até o momento do "pop", quando o mascote dá uma piscadinha feliz.
  4. **(2,10s – 2,50s):** a boquinha some e o corpo volta ao volume normal.
- **Implementação técnica:**
  - Overlay de bolhas em `<AnimatePresence>` com keyframes senoidais em `x` e subida em `y`, sincronizado com atualizações de `targetLook.current` para os olhos acompanharem a trajetória da bolha líder.

### 3.4. Mergulho em Gravidade Zero (`zero_g_float`)
- **Conceito:** em vez de um giro brusco, o mascote entra em "câmera lenta espacial", flutuando suavemente de lado como se a gravidade tivesse desligado.
- **Duração:** ~2,8s.
- **Coreografia:**
  1. **(0,0s – 0,8s):** sobe um pouco e inclina devagar até ~`25°` para trás, com tentáculos alongando-se para baixo em câmera lenta (`speed: 1.1`, `amp: 6.0`).
  2. **(0,8s – 2,0s):** deriva suavemente num arco curto (`x: -18`, `y: +22`) com 3 pequenos brilhos/estrelinhas de "gravidade zero" ao redor e expressão maravilhada (pupilas ligeiramente dilatadas).
  3. **(2,0s – 2,8s):** retorna planando devagar ao ponto original.
- **Implementação técnica:**
  - Animação contínua em `raf` com curvas senoidais lentas e `AnimatePresence` para 3 partículas de brilho.

### 3.5. Sequência de Cliques Rápidos — Tonto / Envergonhado (`rapid_click_blush`)
- **Conceito:** *easter egg* quando o usuário clica 3 ou mais vezes seguidas em menos de 1,2s (mesmo durante outra reação curta).
- **Duração:** ~2,2s.
- **Coreografia:**
  1. O mascote dá uma espremida estilo gelatina (`scaleX: 1.28, scaleY: 0.72` → elástico).
  2. Aparecem duas bochechas rosadas suaves (`<ellipse fill="#FB7185" opacity="0.55" />`) abaixo dos olhos e os olhos ficam levemente arregalados ou em espiral/piscando rápido.
  3. Após ~1,8s, as bochechas desaparecem gradualmente e ele respira aliviado.
- **Implementação técnica:**
  - Contador `clickTimestampsRef` mantendo os últimos 3 cliques; ao detectar 3 cliques em `< 1200ms`, aciona o estado `blushing` por 2,2s.

### 3.6. Levitação Antigravity da Pílula (`levitate_pill`)
- **Conceito:** metáfora direta com o nome **Antigravity** — o mascote usa "poder antigravidade" para suspender a pílula no ar em gravidade zero.
- **Duração:** ~4,8s (4,0s de levitação contínua + liberação e queda com gravidade).
- **Coreografia:**
  1. **(0,0s – 4,0s):** o mascote permanece parado e concentrado, olhando fixamente para a pílula enquanto ergue o tentáculo direito (emitindo anéis sutis de energia). A pílula ganha um halo antigravidade com partículas subindo, decola suavemente para cima e flutua em 60fps combinando movimentos verticais, horizontais e rotacionais em gravidade zero — enquanto os olhos e o tentáculo erguido do mascote acompanham em tempo real a posição da pílula.
  2. **(4,0s – 4,8s):** o mascote abaixa o tentáculo desligando o campo antigravidade; a pílula acelera para baixo sob gravidade real, cai de volta à posição inicial e aterrissa com um leve quique elástico e compressão suave.

---

## 4. Reações ao Estado do Antigravity

Estas animações leem `island.status` e `island.activityLabel` diretamente de `DynamicIsland.tsx` (passados como props `status` e `activityLabel` para `AntigravityMascot`).

### 4.1. Pensando / Pesquisando (`status === "running"` e `activityLabel` em `Pensando` / `Pesquisando`)
- **Visual:** o mascote inclina levemente a cabeça (`rotate: -6`), olha para cima-direita (`targetLook = { x: 0.45, y: -0.7 }`) e faz aparecer 2 ou 3 pontinhos/bolhinhas de pensamento flutuando discretamente acima da cabeça.
- **Tentáculos:** ritmo calmo e reflexivo (`speed: 1.6`), com um leve encolhimento de um dos tentáculos simulando "mão no queixo".

### 4.2. Editando / Buildando / Executando (`activityLabel` em `Editando` / `Buildando` / `Executando`)
- **Visual:** inclina-se focado para frente (`rotate: 5`), olhar fixo na pílula (`x: 0.85, y: 0.15`), com sobrancelhas/olhos levemente concentrados.
- **Tentáculos:** batidinhas alternadas rápidas e ritmadas (`speed: 5.5`, `leftDy` e `rightDy` em oposição de fase), dando a impressão divertida de estar "digitando" no ar.

### 4.3. Tarefa Concluída (`running` → `idle` / `"Pronto"`)
- **Gatilho:** transição detectada via `useEffect` comparando `prevStatusRef.current === "running"` e `status === "idle"`.
- **Coreografia (~1,4s):** pulinho comemorativo elástico (`y: [0, 4, -10, 0]`), olhos felizes (`^ ^`) e 4 micro-estrelinhas coloridas (verde, azul, coral, amarelo — paleta do gradiente do mascote) irradiando ao redor.

### 4.4. Aguardando Você (`status === "waiting_user"`)
- **Visual:** a cada ~4 segundos enquanto estiver aguardando, o mascote se desloca suavemente `8px` para a direita dando dois "toquinhos" leves na lateral esquerda da pílula (`x: [0, 8, 2, 8, 0]`) com olhar voltado para o usuário, chamando atenção sem ser invasivo.

### 4.5. Debugando / Erro (`activityLabel === "Debugando"` ou `status === "error"`)
- **Visual:** puxa automaticamente a lupa do modo detetive (mesmo com a pílula recolhida, em escala menor `1.12x`) e examina a pílula de perto com olhos bem atentos até o estado mudar.

---

## 5. Animações Ociosas (Idle / Ambientais)

Controladas por um timer de inatividade (ex.: sem `mousemove` próximo e com `status === "idle"`).

### 5.1. Cochilo (`sleepy_nap`)
- **Gatilho:** após ~90 segundos sem interação e com o agente ocioso.
- **Coreografia:**
  1. Os olhos fecham lentamente (pálpebras abaixadas com linhas curvas tranquilas).
  2. O corpo desce `4px`, reduz a frequência de flutuação para uma respiração lenta (`speed: 0.85`, `scaleY` oscilando entre `0.97` e `1.03`).
  3. Pequenas letras `z`, `z`, `Z` flutuam lentamente para cima-esquerda e somem.
  4. **Despertar:** ao mover o mouse perto ou iniciar uma tarefa, ele acorda instantaneamente com um mini susto fofo (`scaleY: 1.15`, olhos bem abertos por 0,3s) e volta ao normal.

### 5.2. Bocejo / Espreguiçada (`yawn_stretch`)
- **Gatilho:** aleatoriamente a cada ~45–60 segundos em estado `idle` (antes do cochilo).
- **Duração:** ~2,0s.
- **Coreografia:**
  1. Olhos se fecham suavemente em arco relaxado, aparece uma pequena boca oval que abre e fecha devagar.
  2. Os dois tentáculos esticam bem para baixo e ligeiramente para fora (`dy: +8`, `dx: ±4`) enquanto o corpo alonga (`scaleY: 1.12`).
  3. Solta o ar voltando ao normal com duas piscadas rápidas.

### 5.3. Curioso com o Cursor (`cursor_poke`)
- **Gatilho:** quando o cursor do mouse fica parado a menos de ~90px do mascote por mais de 2,5 segundos (sem estar em cima dele).
- **Coreografia:**
  1. O mascote inclina o corpo em direção ao cursor (`rotate` até `±10°`) e fixa as pupilas exatamente no ponteiro.
  2. O tentáculo mais próximo do cursor estica devagar na direção dele como se estivesse tentando "cutucar" o ponteiro.
  3. Se o mouse se mexer, ele recolhe o tentáculo rapidamente como quem disfarça.

---

## 6. Matriz Final de Acionamento (Implementado)

| Grupo | Animações | Comportamento |
| :--- | :--- | :--- |
| **Por clique (aleatório)** | `hide_peek`, `ink_puff`, `camouflage`, `blow_bubbles`, `levitate_pill` | Sem repetição consecutiva; 3+ cliques em `< 1,2s` ativa *easter egg* `rapid_click_blush` (bochechas rosadas + gelatina) |
| **Passivas (ocioso)** | `yawn_stretch`, `blow_bubbles`, `camouflage`, `hide_peek` | Dispara após ~10s parado (cooldown de ~10s entre animações); **cochilo (`sleepy_nap`)** após ~90s; **curioso com cursor (`cursor_poke`)** após 2,2s parado perto do mascote |
| **Status do Antigravity** | `Pensando/Pesquisando`, `Editando/Buildando/Executando`, `Debugando/Erro`, `waiting_user`, transição `running → idle` | Reage automaticamente sem interferir em animações de clique ou no modo detetive |
| **Pílula expandida** | Modo detetive com lupa | Cresce `1.44x`, puxa a lupa, amplia o olho direito e acompanha digitação/menu |

---

## 7. Arquivos Implementados

- `apps/island-desktop/src/components/AntigravityMascot.tsx`: máquina de estados por prioridade, loop 60fps (`swim`, `zero_g_float`, tentáculos por estado), timers passivos, *easter egg* de cliques rápidos, expressões faciais e lupa.
- `apps/island-desktop/src/components/MascotParticles.tsx`: partículas (bolhas, tinta, estrelas comemorativas, brilhos zero-G, pontinhos de pensamento, `z z Z`) e overlay `PillGripTentacles` (`z-20`).
- `apps/island-desktop/src/components/DynamicIsland.tsx`: passagem de `status`, `activityLabel`, `focusTarget`, `typingPulse` e integração com `PillGripTentacles`.
