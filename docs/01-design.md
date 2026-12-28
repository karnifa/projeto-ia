# Visium — 01 · Design

**Data:** 27/12/2026 · **Status:** aguardando aprovação · **Fonte:** conversa de ideação + brainstorming (ver `00-ideia.md`)

---

## 1. Intenção e porquê

Apps tipo "Jarvis" (Open Jarvis e outros) seguem o mesmo padrão: roda, abre no
navegador, configura um provider, conversa. O Visium adota esse padrão, mas com
uma inversão de arquitetura: **o chat nunca fala com o modelo diretamente — o
motor é o OpenCode.**

Consequência: tudo que o Visium precisa já existe como conceito de primeira classe
no OpenCode V2 — sessões (conversas), providers com descoberta de modelos, MCPs,
skills, agentes, eventos de streaming, credenciais. O Visium não é um app de chat
que reimplementa um motor: é um **plano de controle** sobre um OpenCode dedicado.

O porquê, na voz do autor:

- **Controle total por uma só casca:** skills, MCPs e agentes gerenciados pela
  própria interface; MCP novo do mercado plugado sem tocar em código.
- **Cérebro que acumula:** cada conversa é uma sessão num workspace próprio; o
  motor "vê tudo que a gente fala depois" e cresce com o uso.
- **Extensível sem medo:** MVC modulado para acrescentar/retirar peças, e skin
  desacoplada do código para trocar a identidade visual sem risco.

## 2. Resumo do que é

Um appliance local, single-user: `Start-Visium.cmd` sobe um servidor Visium (Bun)
e um `opencode serve` privado (config e workspace do próprio projeto), abre o
navegador em `http://127.0.0.1:4310`. A interface tem sidebar de conversas (abas),
chat com streaming e cartões HTML ricos, e painéis de Providers, Skills, MCPs,
Agentes e Config. A identidade visual é uma **skin** plugável (primeira: futurista
e minimalista).

## 3. Goals (v1)

| # | Goal | Critério de pronto |
|---|------|--------------------|
| G1 | Launcher | Duplo clique em `Start-Visium.cmd` → motor sobe saudável → navegador abre |
| G2 | Motor dedicado | `opencode serve` privado com `OPENCODE_CONFIG_DIR` = `opencode/`, cwd = `workspace/`; ciclo de vida (spawn, health check, restart) sob controle do servidor Visium |
| G3 | Providers | Cadastrar por **URL + chave opcional** → modelos descobertos aparecem na UI → selecionável; preset para runtime local (LM Studio/Ollama) e genérico OpenAI-compatible |
| G4 | Conversas | Sidebar de abas: criar, retomar, renomear, deletar; **1 conversa = 1 sessão** do OpenCode; modelo selecionável por conversa |
| G5 | Chat com streaming | Resposta ao vivo via SSE (texto, raciocínio recolhido, atividade de tools recolhida), Markdown, a **escada de respostas ricas** (§8.7) e **cartão de permissão** quando uma tool pede aprovação — once/always/reject — com switch de config para auto-aprovar tudo (§8.9.1) |
| G6 | Painéis do motor | Skills (listar/ativar/desativar + **drop-in**: pasta no diretório de skills aparece — instalador de mercado é fase 2), MCPs (listar/adicionar/remover/conectar), Agentes (listar/trocar por sessão), Status do motor |
| G7 | Skins | Contrato §8.6 funcionando: trocar de skin sem tocar em `app/`; skin v1 `neon-minimal` (futurista minimalista); guia `03-skins.md` |
| G8 | Documentação | `00-ideia`, `01-design`, `02-arquitetura` (como ficou + achados do spike), `03-skins` (guia), `CHANGELOG`, `README` da raiz |

## 4. Non-goals (v1)

- **Voz/transcrição** — fase 2 (mapeada: o OpenCode já expõe
  `generate/transcription` e rotas de voice session; o histórico do autor tem
  peças em `projetos/voz`).
- **Multi-user, auth, acesso remoto** — appliance local single-user, sem login.
- **SSR, bundler ou framework de UI** — frontend vanilla TS, módulos nativos.
- **Banco de dados do Visium** — OpenCode é a fonte de verdade de conversas,
  modelos e config; `data/` guarda só estado fino de UI.
- **Marketplace/registry de skins** — convenção de pasta basta.
- **Plugin system do próprio Visium** — o ponto de extensão é o OpenCode (plugins,
  MCPs, skills), não o Visium.
- **i18n** — UI em pt-BR.

## 5. Anti-goals (o que seria fracasso, mesmo funcionando)

1. Skin exigir edição em `app/` para existir.
2. Provider exigir mais que URL + chave opcional (ou um preset do motor) para entrar.
3. Conversa exigir contabilidade manual de sessão (criar/listar/titular na mão).
4. Config do Visium vazar para o OpenCode diário — ou o diário para o Visium.
5. Alguém "enciper" e o chat voltar a falar com o modelo direto, contornando o OpenCode.
6. Documentação que mente: `02-arquitetura` e `03-skins` divergem do código.

## 6. Restrições

- **Plataforma:** Windows 11, local, single-user. Projeto em
  `C:\Users\pauli\Documents\projetos\visium` (fora do OneDrive — de propósito).
- **Motor:** OpenCode **2.5.0** (V2). A API HTTP tem 214 operações, mas várias
  rotas são marcadas *experimental* — o Visium isola o acesso delas numa camada
  própria (`services/engine`) para que mudança de shape não vaze para os
  controllers.
- **Runtime:** Bun (fallback Node 22+, mesmo código TS). Sem bundler.
- **Servidor compartilhado já roda na máquina** (o do TUI diário) — o Visium sobe
  o seu próprio servidor privado; convivência com o compartilhado é parte do spike.
- **Portas:** app Visium `4310`, motor `4311` (defaults em `data/visium.json`,
  configuráveis).

## 7. Approaches (decididas na conversa)

### 7.1 Topologia do motor

| Alternativa | Trade-off | |
|---|---|---|
| **A. OpenCode dedicado no projeto** | Visium sobe/gerencia o próprio servidor com config própria. Bolha isolada: MCP torto no Visium não estraga o diário; cérebro acumula em `workspace/`. | ✅ **escolhida** |
| B. Conectar no serviço compartilhado | Tudo disponível de imediato (providers, skills do dia a dia), um servidor só — mas Visium passa a ler/gravar a config do OpenCode diário e o acoplamento é forte. | descartada |

Casou com o padrão appliance ("roda e abre no navegador") e com a bolha que se
quebra à vontade.

### 7.2 Stack

| Alternativa | Trade-off | |
|---|---|---|
| **1. TS full-stack (Bun)** | OpenCode é Bun/TS; `@opencode/client` gerado (sessões, providers, eventos tipados); uma linguagem na pilha; o módulo mais difícil (chat streaming) é JS de qualquer forma. | ✅ **escolhida** |
| 2. Python backend + JS frontend | Habitat do autor no backend (novo-jarvis, voz), mas frontend é JS igual e a camada OpenCode vira HTTP escrito à mão. | descartada |
| 3. Python + Jinja + htmx (SSR) | MVC mais "puro", mas htmx ajuda nas partes fáceis e briga com a difícil (streaming + iframes + event bus). | descartada |

### 7.3 Profundidade das skins

| Alternativa | Trade-off | |
|---|---|---|
| **A. Tokens + CSS** | Skin = pasta com manifest + tokens.css + assets. Skin não contém comportamento → "não quebra nada" é estrutural. Cobre identidade visual inteira (neon, vidro, terminal). | ✅ **escolhida** |
| B. Tokens + composição (slots) | Skin rearranjaria painéis; core precisaria de slots estáveis; contrato mais pesado. | evolução futura |
| C. Templates | Liberdade máxima, mas cada skin seria um fork da UI. | descartada |

### 7.4 Respostas ricas no chat

| Alternativa | Trade-off | |
|---|---|---|
| 1. Markdown puro | Piso, não resposta. | base |
| **2. Fence ````visium` → cartão iframe** | Modelo embrulha HTML rico; renderer monta iframe sandbox quando a cerca fecha. Zero mudança no motor. | ✅ **degrau 1** |
| **3. Arquivo artefato + cartão** | Para respostas grandes/interativas: modelo grava `workspace/artifacts/*.html` (tool nativa); Visium detecta pelos eventos SSE e cola cartão de preview. Chat leve, arquivo persiste. | ✅ **degrau 2** |
| 4. MCP próprio com tool `render` | Mesmo resultado, exige embutir servidor MCP no v1. | evolução futura ("Visium Kit") |

Quem ensina o modelo a usar a escada são as **instruções do cérebro**
(`workspace/AGENTS.md`) — comportamento ajustável sem código.

## 8. Arquitetura

### 8.1 Processos

```
┌─────────────┐   HTTP + SSE    ┌──────────────────┐   REST + SSE   ┌─────────────────────┐
│  Navegador   │ ──────────────> │  Visium Server    │ ─────────────> │  opencode serve      │
│  (skin ativa)│ <── tokens/JS ─ │  (Bun, :4310)     │ <── eventos ── │  (:4311, privado)    │
└─────────────┘                  │  serve View+skins │                │  config: opencode/   │
                                 │  ciclo de vida ↻  │                │  cwd:    workspace/  │
                                 │  proxy + bridge   │                └─────────┬───────────┘
                                 └──────────────────┘                          │ API de modelo
                                                                        ┌──────▼──────┐
                                                                        │ LM Studio · │
                                                                        │ Basalt · …  │
                                                                        └─────────────┘
```

O navegador só conversa com o **Visium Server** (mesma origem, sem CORS, um único
stream SSE mesmo com várias abas — o bridge faz fan-out de uma assinatura do
motor).

### 8.2 Estrutura de pastas

```
visium/
├── Start-Visium.cmd        ← O botão: sobe app (que sobe o motor) e abre o navegador
├── README.md               ← o quê é, como rodar (~10 linhas)
├── .gitignore
│
├── app/                    ← CÓDIGO-FONTE (o MVC)
│   ├── server/             ← Model — backend
│   │   ├── index.ts        ←   bootstrap: HTTP serve, lifecycle do motor
│   │   ├── routes/         ←   portas de entrada (chat, sessions, providers,
│   │   │                      skins, engine, artifacts)
│   │   ├── controllers/    ←   orquestram requisições (sem regra de negócio)
│   │   ├── services/       ←   lógica de negócio
│   │   │   ├── engine/     ←     cliente OpenCode: spawn/health/restart,
│   │   │   │                      REST (@opencode/client), bridge SSE
│   │   │   ├── providers/  ←     cadastro + descoberta + presets
│   │   │   ├── chat/       ←     conversa ↔ sessão, escada de respostas ricas
│   │   │   ├── skins/      ←     listagem/resolução de skins, injeção de tokens
│   │   │   └── artifacts/  ←     artefatos: detecção, preview, view
│   │   └── lib/            ←     utilitários
│   └── public/             ← View — casca do navegador
│       ├── index.html      ←   shell
│       ├── core/           ←     app TS: componentes, store, event bus,
│       │                      renderer de chat, renderer de cartões
│       └── styles/         ←     CSS estrutural — LAYOUT apenas, nenhuma
│                              identidade (consome tokens com fallback)
│
├── skins/                  ← IDENTIDADES (contrato §8.6)
│   ├── _template/          ←   esqueleto + manifest para skin nova
│   └── neon-minimal/       ←   skin v1 (futurista minimalista)
│       ├── skin.json       ←     manifest: id, nome, versão, descrição
│       ├── tokens.css      ←     :root { --visium-*: … }
│       └── assets/         ←     logo, fundos, ícones
│
├── opencode/               ← OPENCODE DEDICADO (config do motor)
│   └── opencode.json       ←   providers, mcp, skills, agents do Visium
│
├── workspace/              ← CÉREBRO (cwd das sessões)
│   ├── AGENTS.md           ←   instruções do Visium (incl. a escada de cartões)
│   ├── skills/             ←   drop-in: pasta criada aqui = skill disponível
│   └── artifacts/          ←   HTMLs ricos gerados nas conversas
│
├── docs/
│   ├── 00-ideia.md         ←   ideia original (existe)
│   ├── 01-design.md        ←   este documento
│   ├── 02-arquitetura.md   ←   como ficou de fato + achados do spike passo 0
│   ├── 03-skins.md         ←   guia: criar uma skin do zero
│   └── CHANGELOG.md        ←   o que foi feito, quando
│
└── data/                   ← RUNTIME (gitignored)
    ├── visium.json         ←   estado fino: skin ativa, última conversa, portas
    └── logs/               ←   log do motor e do app
```

### 8.3 MVC — mapeamento

| Camada | Onde | Papel |
|---|---|---|
| **Model** | `app/server/services/` | Regra de negócio pura; fala com `services/engine` (único ponto que conhece o OpenCode) |
| **Controller** | `app/server/controllers/` | Recebe request do route, orquestra services, responde |
| **View** | `app/public/` + `skins/` | Shell + componentes TS + CSS estrutural; identidade injetada pela skin |

Regra de dependência: `routes → controllers → services → engine`. A View fala com
o backend só pela API HTTP/SSE do próprio Visium.

### 8.4 Ciclo de vida do motor

1. `Start-Visium.cmd` → `bun app/server` (ou fallback Node).
2. O servidor Visium checa health em `127.0.0.1:4311/api/info`; se morto, faz
   spawn: `opencode serve --port 4311` com `cwd = workspace/` e
   `OPENCODE_CONFIG_DIR = opencode/` (ver §8.5).
3. Aguarda health → abre o navegador em `:4310` → serve View + API.
4. Crash do motor: restart com backoff; indicador de status do motor na UI;
   botão "reiniciar motor".
5. Encerramento: matar a árvore de processos (Windows: `taskkill /T`), logs em
   `data/logs/`.

### 8.5 Isolamento (e o spike passo 0)

**Já comprovado:** `OPENCODE_CONFIG_DIR` redireciona a config (o workspace
`opencode` do autor funciona assim); `serve --port/--hostname`; flag global
`--standalone`; `serve` aceita `<directory>`.

**A verificar no spike (passo 0 do plano, resultado vai para `02-arquitetura.md`):**

- (a) `opencode serve --port 4311` com `OPENCODE_CONFIG_DIR` apontando para
  `opencode/` e cwd `workspace/` sobe **servidor privado** convivendo com o
  serviço compartilhado já ativo;
- (b) onde ficam os dados de sessão (data dir global keyado por projeto vs dentro
  do config dir) e se é preciso isolar o data dir (ex.: `XDG_DATA_HOME`);
- (c) escrita de config do Visium: gravar `opencode/opencode.json` +
  `POST /api/location/reload` **vs** `PATCH /api/experimental/config` — escolher a
  mais estável;
- (d) shape dos eventos SSE relevantes (`session.text.delta`, `session.tool.*`,
  `session.idle`) para o renderer;
- (e) caminhos de descoberta de skills (entries relativas resolvem do cwd) para
  cravar `workspace/skills/`, e o shape das rotas de permissão
  (`permission.asked` → reply) para o cartão.

Critério: sessões, credenciais e config do Visium não aparecem no OpenCode
diário, e vice-versa.

### 8.6 Contrato de skin (opção A)

- **Skin** = pasta em `skins/<id>/` com `skin.json` (manifest), `tokens.css`
  (`:root { --visium-* }`) e `assets/`.
- **Core** (`app/public/styles/`) define **layout apenas** — grades, espaçamentos,
  hierarquia — e consome tokens **com fallback**, nunca define cor/fonte própria.
- **Troca de skin** = apontar `data/visium.json` para outra pasta + recarregar
  (link de tokens + atributo `data-skin`). Zero código.
- **Catálogo de tokens** (lista fechada e documentada em `03-skins.md`): cores de
  superfície/texto/acento, fontes (UI + código), raios, sombras, bordas, densidade,
  fundos/texturas, logo.
- **Cartões rich herdam a skin:** o renderer injeta os tokens computados
  (`--visium-*`) no bootstrap do iframe.
- `skins/_template/` é o esqueleto documentado para skin nova — é o que o guia
  `03-skins.md` ensina a preencher.

### 8.7 Respostas ricas (contrato)

| Degrau | Gatilho | Comportamento |
|---|---|---|
| 0 · Markdown | padrão | Render Markdown normal (o piso) |
| 1 · Cartão inline | bloco ````visium` na resposta | Streaming mostra placeholder "montando cartão…"; cerca fechou → monta **iframe sandbox** (origem opaca, `allow-scripts`, bootstrap injetado: tokens da skin + auto-resize) |
| 2 · Artefato | modelo grava `workspace/artifacts/<slug>.html` | Detecção via SSE (`session.tool.*` do write com path sob `artifacts/`) **ou** menção do path no texto → cartão de preview na mensagem → "abrir" leva ao iframe em cheio (painel lateral/modal). O arquivo é a fonte de verdade: persiste, re-renderiza, evolui |

Segurança: iframe sandbox, origem opaca; single-user local. Quem decide quando
usar cada degrau: `workspace/AGENTS.md` (cérebro, ajustável sem código).

### 8.8 Fluxo: provider (múltiplos, sem lock-in)

**Nenhum provider vem gravado no produto.** O primeiro uso não tem nenhum — o
onboarding leva para Providers. O autor cadastra o **Basalt** como ativo, mas o
recorte é: cadastrar quantos quiser (Ollama, LM Studio, Strata, genérico
OpenAI-compatible) e **selecionar qual está ativo** quando quiser.

1. UI: nome, URL, chave opcional, tipo (auto-detectar; presets Ollama/LM Studio +
   genérico). Cada provider tem estado **ativo/inativo** (um por vez).
2. `services/providers` valida (GET `<url>/models`), grava no config do motor:
   `providers.<id>` com `package: "@opencode/ai/providers/openai-compatible"`,
   `settings.baseURL`, `discovery: { format: "openai" }` (+ chave via
   `/api/credential` ou `settings.apiKey` — decisão no spike 8.5c).
3. Motor descobre os modelos (refresh nativo); `GET /api/model` lista na UI.
4. Seleção: o **provider ativo** define o pool de modelos default; modelo por
   conversa sobrepõe (`POST /api/session/{id}/model`). Trocar o provider ativo
   reflete no default das novas conversas (conversa aberta mantém o que escolheu
   — comportamento fino é do builder).

### 8.9 Fluxo: mensagem

1. UI → `POST /api/chat` { sessionId, texto } → controller → `POST
   /api/session/{id}/prompt` no motor.
2. Motor emite eventos; bridge SSE do Visium faz fan-out para as abas do
   navegador.
3. Renderer: mensagem do usuário imediata; deltas de texto ao vivo; raciocínio
   e tools recolhidos em "atividade"; cercas `visium` viram cartões;
   `session.idle` encerra o turno.
4. Conversas: sidebar = `GET /api/session` (cwd do workspace); criar =
   `POST /api/session`; renomear/deletar/fork nativos; títulos vindos do motor.

#### 8.9.1 Permissões no loop (decisão do autor)

**Por padrão o motor pergunta**; o Visium torna o "sim" visível e o "automático"
configurável:

- Evento `permission.asked` chega pelo bridge → renderer monta **cartão de
  permissão** na conversa (o que a tool quer fazer; botões **once / always /
  reject**) → `POST /api/session/{id}/permission/{requestID}/reply`. Forms são a
  mesma classe de round-trip e o renderer trata os dois.
- **Switch "auto-aprovar tudo"**: uma opção na UI (painel Config) grava regras de
  allow no config do motor (`opencode/opencode.json`) — "muito fácil configurar
  para fazer tudo sem perguntar". Default: pergunta.
- O cartão é o **fallback estrutural** contra travamento em silêncio: qualquer
  regra `ask` que sobreviva ao switch vira cartão na conversa, nunca um turno
  congelado.

#### 8.9.2 Armadilhas do bridge (notas de calibragem do revisor)

- O contrato de `GET /api/event` **perde eventos durante desconexão** → ao
  reconectar, o bridge faz resync relendo as mensagens da sessão (não só os
  deltas).
- `POST /api/location/reload` **cancela permissões/forms pendentes** → o bridge
  fica ciente: reload com cartão aberto o descarta, e o estado é re-lido.

### 8.10 Painéis do motor (mapa de rotas)

| Painel | Rotas do motor usadas |
|---|---|
| Status | `GET /api/info`, `GET /api/provider`, `GET /api/model/default` |
| Providers | `GET /api/provider`, config (8.8), `/api/credential` |
| Skills | `GET /api/skill`, leitura de arquivos, drop-in em `workspace/skills/`, ativar por sessão (`POST /api/experimental/session/{id}/skill`) e default via config |
| MCPs | `GET /api/mcp`, `PUT/DELETE /api/experimental/mcp/{server}`, `POST .../connect` |
| Agentes | `GET /api/agent`, `POST /api/session/{id}/agent` |
| Modelos | `GET /api/model`, `POST /api/session/{id}/model` |
| Permissões | `GET /api/permission/*`, `POST /api/session/{id}/permission*` (cartão no chat); switch auto-aprovar grava no config do motor |

Todas atrás de `services/engine` (camada anti-experimental: rotas V2 mudam de
shape; controllers não).

### 8.11 Estado fino

`data/visium.json`: `{ activeSkin, lastSessionId, defaultModel?, ports, ... }`.
Conversas, modelos, skills e config **não** duplicam nada — vivem no motor.

## 9. Primeira skin — `neon-minimal`

Direção: base escura, **um** acento neon (definir ciano × violeta no taste),
tipografia display + mono para código, muito espaço negativo, bordas finas, glow
sutil, textura de fundo discreta (grid/ruído). A direção de arte final sai na fase
de skin com `ui-ux-pro-max` — o contrato §8.6 é o que importa agora.

## 10. Documentação do projeto

| Arquivo | Conteúdo | Quando |
|---|---|---|
| `00-ideia.md` | Ideia original, na voz do autor | ✅ existe |
| `01-design.md` | Este documento | ✅ existe (aguardando aprovação) |
| `02-arquitetura.md` | Como ficou de fato: achados do spike passo 0, contratos fechados, decisões de implementação | com a implementação |
| `03-skins.md` | Guia: criar skin do zero a partir do `_template` (manifest, tokens, assets, exemplo) | com a skin v1 |
| `CHANGELOG.md` | O que foi feito, quando | contínuo |
| `README.md` (raiz) | ~10 linhas: o quê, como rodar | com o launcher |

## 11. O que fica para o builder

1. **Spike passo 0** (§8.5 a–d) — antes de qualquer feature.
2. Catálogo final de tokens (lista fechada da §8.6).
3. Decomposição de componentes do frontend (sidebar, chat, composer, painéis,
   renderer de cartões).
4. Parser de cercas + bootstrap do iframe (auto-resize, injeção de tokens).
5. Shapes exatos dos eventos SSE para detecção de artefatos e rendering.
6. Mecanismo de escrita de config do motor (resultado de 8.5c).
7. Versão do `@opencode/client` a pinar; validar Bun vs Node no Windows.
8. Estados de vazio/erro/onboarding (sem provider → guia para Providers) e copy
   pt-BR.
9. Estratégia de testes (services contra motor real; fixtures p/ parser de cercas).
10. Decisões já delegadas pelo revisor: botão de parar/interrupt, troca de skin
    via UI, conteúdo do painel Config, filtro de subsessões na sidebar.

## 12. Fase 2 e evoluções (mapeadas, não prometidas)

- **Voz entrada:** transcrição (`generate/transcription` do motor, ou pipeline
  próprio a partir de `projetos/voz`).
- **Voz saída:** kokoro / qwen3-tts (mesma origem).
- **Visium Kit MCP:** tools `render` formalizadas (§7.4 degrau 4).
- **Recall/memória:** o modelo consulta conversas passadas — a persistência já é
  v1 (sessões acumulam); recall é instrução no cérebro + leitura de sessões
  antigas via rotas do motor.
- **Instalador de skills pela UI:** URL/repositório → pasta em
  `workspace/skills/` (hoje: drop-in manual).
- **Artifacts nativos:** plugar cartões no concept de artifacts da API quando
  estabilizar.
- **Skins B:** slots de composição (rearranjo de painéis por skin).
- **Automations** do motor (rotas já existem) como agendador do Visium.

## 13. Critério de aceite global (história de primeiro uso)

1. Duplo clique no `Start-Visium.cmd` → navegador abre em `:4310`.
2. Providers → cadastrar o Basalt (ou LM Studio) só com URL+chave → modelos
   aparecem; cadastrar um segundo provider e **trocar o ativo** → o pool de
   modelos default acompanha.
3. Nova conversa → mensagem → resposta em streaming com um cartão HTML-rich;
   uma tool que pergunta dispara o cartão de permissão (aprovar → continua).
4. Criar segunda conversa → abas na sidebar → voltar e alternar sem perder nada.
5. Trocar a skin → visual muda, **zero** código tocado.
6. Reiniciar o motor (botão/crash) → conversas intactas.
7. Uma sessão nova (ou uma IA), lendo só `03-skins.md`, cria uma skin que funciona
   sem tocar em `app/`.

> A história acima é o **roteiro funcional** do gate de entrega — o processo que
> prova essa história é a §14.

## 14. Gate de entrega: QA visual antes de "pronto"

> Regra do autor (27/12/2026): a v1 não é entregue no "escrevi o código" — é
> entregue depois de um ciclo completo de **QA visual e de usuário, com
> evidência**. O gate vale para a v1 e para toda release futura (skin nova,
> fase 2, o que vier).

### O ciclo

1. **Rodar de verdade** — `Start-Visium.cmd` sobe app + motor; o QA acontece no
   app **servido** (`:4310`), nunca em `file://`.
2. **Captura por resolução** — todas as telas (chat, sidebar, providers, skills,
   MCPs, agentes, config, skin picker, onboarding, estados vazios/erro) em
   desktop (1920, 1440, 1280) e mobile (390), via Playwright/DevTools MCP.
3. **Avaliação visual** — o modelo da sessão tem visão (`qwen4`, input text+image):
   layout, alinhamento, hierarquia, contraste ≥ 4.5:1, skin aplicada (tokens
   chegando nos cartões iframe), tipografia. Achados viram lista de correção.
4. **Corrigir e re-capturar** — itera até a tela passar.
5. **Navegação de usuário** — clicar de verdade pelos fluxos: cadastrar provider
   (URL → modelos aparecem), trocar o provider ativo, criar conversa, mandar
   mensagem e ver o streaming, cartão-rich montando, cartão de permissão (aprovar
   e recusar), trocar de skin, abrir cada painel, voltar a conversa antiga,
   reiniciar o motor. **Erro de console conta como bug.**
6. **Piso de qualidade** (vale sempre): responsivo até 390px sem scroll
   horizontal, `prefers-reduced-motion` respeitado, foco visível.
7. **Evidência** — working shots em `%TEMP%\opencode\qa-visium\`; galeria curada +
   relatório em `docs/qa/`, com proveniência dos dados (o que foi medido vs.
   juízo editorial).

### Critério

Só se diz **"pronto"** depois de: ciclo completo passado + relatório final com
proveniência + revisão `code-reviewer` no diff.

---

*Qualquer builder talentoso deve conseguir planejar a partir deste documento sem
voltar ao autor. O que ficou deliberadamente em aberto está em §11.*
