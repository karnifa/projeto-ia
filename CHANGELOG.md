# Changelog

Todas as mudanças relevantes do Visium. Formato inspirado em
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

## Não publicado — 01/01/2027

- Escolha persistida entre resumo por IA local e leitura integral da resposta.
- Mensagens curtas (até 60 palavras e 400 caracteres após remover a formatação)
  são lidas na íntegra mesmo no modo resumo, sem repetir a leitura no fim do turno.
- Conversão de Markdown para fala e divisão de respostas longas sem descartar o fim.
- Indicador de preparação/reprodução e botão **Parar fala** na sessão; interrompe
  a voz e silencia o restante do turno sem cancelar o trabalho do agente.
- Fila de voz preserva mensagens completas pendentes; comentários atrasados são
  descartados e o status periódico não apaga o texto de acompanhamento.
- Configurações de voz com seletores legíveis, status atualizado automaticamente
  e mensagens de erro exibidas somente quando há erro real.
- Testes de fala/API, regressões de interface e inspeção visual no Visium real,
  em desktop e tela de 390 px. Navegador e processos do Visium encerrados ao final.
- Regra de encerramento após testes registrada em `AGENTS.md`.

Registro detalhado, arquivos envolvidos e evidências:
[Ajustes de leitura e voz](docs/13-ajustes-leitura-voz.md).

## Não publicado — 31/12/2026

- Ditado offline incorporado em `audio/`, iniciado pelo Visium no mesmo terminal.
- Ctrl direito mantém captura em português e inserção no campo selecionado.
- Estado do áudio na conversa e controles de ativação/recuperação em Configurações.
- Fechar o terminal ou usar Ctrl+C encerra o conjunto; supervisão por Windows Job
  Object impede processos filhos remanescentes após saída abrupta.
- Testes de ciclo de vida, console real, microfone e controles de interface.

## [0.4.0] — 27/12/2026

### Acesso pela rede: digitar `visium` na URL

- App HTTP escuta em **`0.0.0.0:80`** (antes: `127.0.0.1:4310` fixo) —
  `http://visium` sem porta. Host configurável (`host` em `data/visium.json`,
  default `0.0.0.0`; env `VISIUM_HOST` tem prioridade) e listen com mensagem
  amigável em `EADDRINUSE`. `VISIUM_PORT` (fixado no `Start-Visium.cmd`)
  vence o estado — o chat persiste a cada mensagem e o botão nunca sobe na
  porta errada. Boot loga os endereços (`[visium] rede: …`, via
  `os.networkInterfaces()`).
- **mDNS embutido** (`lib/mdns.ts`, zero deps — DNS/UDP na mão): responde
  `visium.local` (e o nome puro) no grupo 224.0.0.251:5353 com o IPv4 da
  máquina, reconsultando a cada resposta (IP DHCP à prova). Resposta vai ao
  **grupo**, não ao origin: no Windows o 5353 é compartilhado (`reuseAddr` —
  Chrome + svchost + a gente) e unicast pra `:5353` vira corrida entre os
  donos da porta. Announcements no boot, **sem `setMulticastLoopback(false)`
  de propósito** (no Windows o flag mata a recepção do socket — A/B
  comprovado; o eco próprio é inofensivo, QR=1 cai no descarte do handler)
  e **Self-heal**:
  re-join IGMP a cada 30s + re-anuncia a cada 60s — a membership do grupo
  pode ser perdida em silêncio pelo adaptador/driver (capturado na primeira
  noite: socket bound e surdo, o celular parou do nada), e socket que erra
  reboota em 30s. `VISIUM_MDNS_NAME` renomeia. Com o PC renomeado pra
  `visium`, o Windows resolve o nome puro (LLMNR/NetBIOS) e todos os
  aparelhos resolvem `.local` nativo.
- Frontend já usava URLs relativas em tudo (`fetch`, SSE) — zero mudança no
  browser. O motor OpenCode continua em loopback (falado só com o app).
- `GET /api/config` passa a expor `host`.

## [0.3.0] — 27/12/2026

### Observabilidade visível (reclamação do autor: "está faltando um bocado")

As cinco queixas, todas atacadas com **o TUI do OpenCode como especificação**
(código extraído de `anomalyco/opencode` v2.5.0 — `cli-rs/crates/tui/`:
`routes/session/messages/footer.rs`, `messages/skill.rs`, `tools/question.rs`
+ `protocol/openapi.json` + capturas SSE ao vivo):

1. **Stats invisíveis** (o ⓘ era um ícone que ninguém acha) → **strip sempre
   visível no header**: `N ped · T · X tok · N skills` + célula ao vivo
   `▲N (+R/s)` durante o turno. Clique = popover de detalhes (existente).
   Mobile ≤640px: strip cai para a própria linha, centralizado.
2. **tok/s que não parecia real** → duas causas provadas: (a) o chip mostrava
   **média cumulativa desde o início do turno** (4.1→66.3 subindo sempre —
   amostragem ao vivo comprovou); (b) o engine **só reporta usage no fim de
   cada step** (captura: 1 usage.updated por turno) então a estimativa ia
   100% em chars/4 — e o reasoning nem contava (−44%: 1619 vs 2920 reais).
   Agora: exato dos steps concluídos + estimativa do step corrente com
   **charPerTok calibrado por step** (EWMA 1.8–6) e **rate = estimativa ÷
   tempo de streaming do step** (mesma fórmula do footer TUI, ao vivo).
   Medido: +129→+144.5 tok/s estável vs footer real 166.4 tok/s (−13%);
   antes: 4→66 falso. Ground truth: steps 185+92+21 = 298 = strip exato.
3. **"Piscando"** → o chip live tinha `animation: pulse` literal no CSS
   (linha 997!) + nascia/morria + texto saltando. Agora: strip fixo,
   `tabular-nums`, texto trocado no lugar, sem animação (modo live = só
   borda/cor).
4. **Footer por mensagem** (spec footer.rs): `Agent · model · duração do
   turno · tok/s · N tok` + chips de skill — ao vivo (atualizado a cada
   `step.ended`) e no histórico (duração = prompt→completed; tps =
   `Σ(out+reasoning) ÷ Σ(streamed−firstToken)` do turno até a mensagem).
5. **Skills** (spec skill.rs + openapi): o sinal definitivo do motor é
   **`session.skill.activated`** (evento, sessionID no topo) + mensagem
   **`type:"skill"`** no stream — não o regex de `read` (skill ativada por
   anexo/autoinvoke nunca é lida como arquivo; comprovado: 0 mensagens
   skill no DB antes). Agora: chip ao vivo nos dois sinais + anexo via
   `session.inbox.enqueued`, **aviso `→ Skill <nome>` no transcript** (como
   o TUI), contagem no strip, totais + "nesta chamada" no popover, e o
   regex de read continua como sinal secundário.

### Question (complemento do F10.4)

- Card com título **"Perguntas do modelo"** quando `metadata.kind ===
  "question"` (schema `form.created` confirma o sessionID aninhado — o fix
  do F10.4 era o correto pelo contrato).
- **Q&A no transcript** (spec question.rs): tool part `question` com
  `state.metadata.answers` (comprovado: `[["Verde"],[],[]]`) renderiza bloco
  "Perguntas" com par pergunta/resposta — ao recarregar a conversa.
- `POST /api/experimental/session/{id}/skill {id}` → 204 → `skill.activated`
  + mensagem skill + retoma execução (provado ao vivo no SKILLOK).

### Bateria (tudo ao vivo, instância própria)

- Strip: load `7 ped · 15m16s · 22,8k tok` (Saudação) → turno `▲16 → +144.5/s`
  → `2 ped · 7.6s · 456 tok` (questão) — sem mistura entre sessões
  (`bindSession` agora reseta sessionMsgs/usage).
- Footers: 16 no histórico da Saudação + 3 ao vivo no turno integrado
  (`Build · qwen4 · 1.1s · 166.4 tok/s · 185 tok ●skill: spike-test`).
- Skill: ativação ao vivo → chip; read → chip; aviso no transcript; strip
  `1 skill`; dedup de chip (skill message + read não duplicavam).
- Question: card live → Verde → OK → reload → bloco Q&A.
- 390px: strip na 2ª linha, sem h-scroll. Console: 0 erros em todos os testes.
- Evidências: `docs/qa/f11-strip-*.png`, `f11-question-card-*.png`,
  `f11-transcript-*.png`, `f11-mobile-390-*.png`.

### Registro do autor (pedido: "registra tudo no arquivo")

- `docs/06-registro.md`: **tudo o que foi pedido e tudo o que foi feito** —
  pedidos R1–R6 (ideia original → os cinco pós-entrega → os dois bugs
  reportados → a reclamação de qualidade → o registro), fases F0–F11 com
  commits, bugs (reportado → causa raiz → correção), mapa do motor (todos os
  contratos provados ao vivo), decisões técnicas com o porquê, operações
  (subir/encerrar/armadilhas PS 5.1), estado atual e fase 2 mapeada.
  Indexado no README.

## [0.2.1] — 27/12/2026

### Tool `question` invisível (bug reportado pelo autor)

O modelo chamou a tool `question` e nada apareceu. Causa raiz provada por
captura SSE ao vivo + banco do motor (`node:sqlite` no `opencode.db`):

- O motor 2.5.0 materializa `question` como um **form** (`metadata.kind:
  "question"`): `GET /api/session/{id}/form` lista, `POST .../form/{id}/reply`
  responde com `{answer: {q0: "…"}}`. O turno **bloqueia** até responder.
- O evento `form.created` traz o `sessionID` **aninhado** em
  `data.form.sessionID` — os demais eventos trazem no topo do payload.
- O gate de eventos do chat-view (`if (!sid || sid !== currentSessionId)
  return`) derivava o id só do topo → `form.created` era **descartado antes
  do switch** → `refreshForms` nunca disparava → card nunca aparecia ao
  vivo. (`form.replied` traz id no topo — comprovado na captura; o load
  também chamava refreshForms, por isso o reload "salvava", mas nada ao
  vivo.)
- **Fix 1**: fallback `data.form.sessionID` na derivação do `sid`.
- **Fix 2**: `renderFormCards` reescrito para o shape real — `title` +
  `description` (antes usava `label`, que não existe → mostrava "q0"),
  `options` como **radios com descrição** + campo livre quando
  `custom !== false`; coleta por `.form-field` (livre > opção marcada >
  checkbox > número > texto; vazios ficam de fora — o motor marca
  "Unanswered" no tool result).
- CSS novo: `.form-field`, `.form-desc`, `.form-opts`, `.form-opt`
  (`:has(input:checked)` com accent), `.form-opt-desc`, `.form-custom`.

Ciclo completo comprovado (captura SSE): `session.tool.input.started/ended`
→ `session.tool.called` → **`form.created`** (turno bloqueia) → reply
`{answer}` → `form.replied` → `session.tool.success` (tool result "User has
answered…") → turno continua.

Verificado na instância do autor: o form preso do teste dele (plano Spring,
4 perguntas) renderizou na sessão "Saudação" → respondido pelo card → turno
destravou com "OK"; sessão nova → question apareceu **live em 4 s** sem
reload → respondido → "OK."; console 0 erros. Evidências:
`docs/qa/question-card-*.png`.

## [0.2.0] — 27/12/2026

### Durante a verificação (bugs achados nos testes ao vivo)

- Filtro do dropdown casava a **descrição** (`@ex` listava os 4 agentes
  porque "executes" continha "ex") → agora só prefixo de id/nome.
- Soma de skills no popover podia **double-countar** (histórico + turno ao
  vivo) → turno ao vivo soma no total sem tocar o histórico.
- Chip live piscava `0.0 tok/s` no primeiro tick → só aparece após 0.8s
  com output > 0.
- `Pedidos` só atualizava no reload → sync do histórico bruto a cada
  `session.execution.succeeded` (`session.idle` não existe no motor 2.5.0 —
  a captura SSE provou; fica nos dois casos por segurança).
- `loadAgents` sem retry morria no 502 do cold start (app abre o browser
  antes do motor bindar) → retry 5/15/30/60/90s + re-checada no health
  ready + nudge no detect do dropdown (**bug reportado pelo autor**:
  `@Plan` não aparecia).

### Observabilidade + @autocomplete (pedido do autor)

- **@menção com autocomplete**: digitar `@` abre o dropdown de agentes
  (filtro por prefixo de id/nome, setas + Enter/Tab completam, Esc fecha,
  badge primary/subagent). Sem adivinhar nomes.
- **Stats por conversa** (botão ⓘ no header): pedidos (turnos), tempo total
  de geração + média, TTFT da última, tokens gerados (saída + raciocínio),
  entrada e cache read — tokens do uso **cumulativo do motor**
  (`session.usage.updated` + `GET /api/sessions/{id}`), não estimativa.
- **Tokens ao vivo**: chip no header durante o processamento
  (`N tok/s · M tok`) — usage cumulativo − baseline do turno + estimativa
  chars/4 do trecho em streaming.
- **Skills**: chip `skill: <nome>` no turno quando uma tool lê
  `…skills/<nome>/SKILL.md`; no popover, total da conversa (×contagem) e
  quais estão na chamada atual.
- Rota nova `GET /api/sessions/{id}` (sessão completa do motor: tokens/cost/time).
- Fix: tool part no histórico usa `part.name` (não `call.name` — chips de
  histórico saíam "tool").
- Sincronização do histórico bruto no fim do turno (`execution.succeeded`;
  `session.idle` não existe no motor 2.5.0 — captura SSE comprovou).
- Evidências: `docs/qa/mention-dropdown-1920.png`, `live-tokens-1920.png`,
  `stats-skills-1920.png`.

### Mapa do motor (probes ao vivo que sustentam tudo acima)

| Contrato | Comportamento |
|---|---|
| `POST /api/session {agent}` | executa com o agente (só no creation-time) |
| `POST prompt {agents:[{name}]}` | anexo ao turno (`Prompt.AgentAttachment`) |
| `POST prompt {skills:[{id}]}` | anexo (`SkillAttachment`, chave `id`) |
| `PATCH session {agent}` / `prompt {agent}` | ignorados em silêncio |
| `session.usage.updated` | uso **cumulativo** da sessão (input/output/reasoning/cache) |
| `session.step.ended` | tokens por passo + finish |
| mensagem `time` | `created/firstToken/streamed/completed` (TTFT de graça) |
| tool part no histórico | `name` direto na part; `state.input.path` |

## [0.1.1] — 27/12/2026

### Chamada de agentes por conversa (@menção)

Investigação ao vivo no motor (5 probes) fechou o mapa: agent só é aceito
**no creation-time da sessão** (`POST /api/session {agent}` — PATCH e campo
`agent` no prompt são ignorados em silêncio); o prompt aceita
`agents:[{name}]` como **anexo** (`Prompt.AgentAttachment`).

- Composer: `@plan responda…` — conversa nova cria a sessão já com o agente;
  sessão aberta anexa o agente à mensagem.
- `/api/sessions` aceita `{agent}`; `/api/chat` aceita `{agent}` (anexo).
- Painel Agentes documenta a chamada; brain (AGENTS.md) ganha a seção.

## [0.1.0] — 27/12/2026

Primeira build completa: do spike ao app funcional com QA.

### F0 — Spike de isolamento do motor ✅
- OpenCode dedicado comprovado: `serve --port 4311` + exe direto (shim npm
  clobbera `OPENCODE_CONFIG_DIR`), auth Basic com senha parseada do stdout,
  `XDG_DATA_HOME` isolando db/logs, escrita de config por arquivo +
  `POST /api/location/reload`, SSE com shapes vivos, skills drop-in em
  `workspace/.opencode/skills/`. Evidência: `docs/02-arquitetura.md` Parte I.

### F1 — Scaffolding ✅
- Estrutura strict (root = launcher + essenciais), `node:http` zero-dep,
  TS nativo (type stripping) no servidor, strip on-the-fly no browser,
  `Start-Visium.cmd`, shell do app (sidebar + header + composer),
  `base.css` com catálogo de tokens `--visium-*`.

### F2 — Serviço de motor ✅
- `services/engine`: spawn/exec/parser de auth/health-poll até estabilizar/
  restart com backoff (`taskkill /T`), ciclo starting→ready→killed→restarting
  testado ao vivo.
- `services/engine/bridge`: SSE fan-out + `bridge.resync` em reconexão.

### F3 — API core ✅
- Router table-driven + controllers (sessions, chat, engine-data, providers,
  misc) + services (chat, providers/registry, skins, artifacts).
- Registro de provider por URL (valida `<url>/models`, fallback manual),
  ativação (modelo default), auto-approve por regra curinga no config.
- F3.5: rotas de permissões e forms por sessão.

### F4 — Frontend core ✅
- Chat com streaming ao vivo (buffer + rAF), markdown seguro (escape
  primeiro), raciocínio recolhido, chips de tool.
- **Escada rich**: fence ` ```visium ` → iframe sandbox com tokens da skin
  + auto-resize; artefatos (`write` em `artifacts/*.html`) detectados no
  `tool.input.ended` → chip "abrir" → painel overlay.
- Zonas de permissão (vez/sempre/recusar) e forms; sidebar de conversas;
  seletor de modelo (optgroup por provider); health; toasts; onboarding.
- Skin **neon-minimal** (1ª passada) + favicon.

### F5/F6 — Painéis ✅
- **Providers**: cadastro (nome/URL/chave/modelos manuais), lista com badges,
  ativar.
- **Skills**: lista com source (workspace/global); **toggle drop-in** move a
  pasta `skills/` ↔ `skills-disabled/` + reload (service + rota nova).
- **MCPs**: add (remote/local), conectar/desconectar/remover, status colorido.
- **Agentes**: inventário primary/subagent.
- **Config**: auto-aprovar (switch), skin ativa (troca imediata), status do
  motor.

### F7 — Skins ✅
- `skins/_template/` esqueleto comentado (contrato A documentado).
- Prova de desacoplamento: skin descartável trocou bg/font/raios do app
  inteiro pela UI e voltou — zero CSS de app tocado.

### F8 — Cérebro + documentação ✅
- `workspace/AGENTS.md`: identidade/voz/escada rich/permissões do brain.
- `docs/02-arquitetura.md` Parte II (arquitetura final), `docs/03-skins.md`
  (guia de skins), este changelog, `README.md`.

### F9 — QA gate
- Screenshots 1920/1440/1280/390 de todas as telas, avaliação visual,
  navegação clicada, console limpo, 390px sem h-scroll, reduced-motion.
  Evidências em `docs/qa/`. _(execução na própria F9)_

### F10 — Code review + relatório final
- Passada do code-reviewer + relatório consolidado. _(execução na F10)_

---

## Convenções do repo

- **Commits**: 1 por fase (`git log --oneline`).
- **TS**: erasable-syntax-only; imports com extensão `.ts`.
- **Payload**: tool calls ≤ ~10 KB (lição do bridge do motor).
- **Ports**: app 4310 · motor 4311 (em `data/visium.json`).
