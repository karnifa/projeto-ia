# Changelog

Todas as mudanças relevantes do Visium. Formato inspirado em
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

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