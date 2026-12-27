# Visium — 06 · Registro do autor

> **Tudo o que foi pedido e tudo o que foi feito**, em ordem cronológica, com
> causa raiz, correção, commit e evidência de cada item. Este arquivo é o
> registro vivo do projeto: pedidos novos e trabalhos novos são **apendados**
> nas seções 1 e 2.
>
> Fontes: `docs/00-ideia.md` (ideia original), `01-design.md` (decisões),
> `plano-implementacao.md` (fases F0–F10), `CHANGELOG.md`, capturas SSE e
> probes ao vivo no motor, código do TUI extraído de `anomalyco/opencode`
> v2.5.0, `git log` e `docs/qa/` (29 arquivos de evidência).

---

## 1 · Pedidos do autor (cronológico)

### R1 — A ideia original (sessão de ideação, 27/12/2026)

Contada em `00-ideia.md`; reproduzida aqui em resumo para o registro ficar
completo num só lugar. Nasceu de testes de apps "Jarvis": roda o app, abre no
navegador, configura o provider pelo navegador e conversa com a IA.

| # | Bloco pedido | O que dizia |
|---|---|---|
| 1 | Provider aberto e simples | Colocar o **URL** e ver os modelos rodando lá; não fechado (LM Studio, llama.cpp, Basalt, o que aparecer) |
| 2 | MVC bem modulado | Para **acrescentar e retirar coisas** com o tempo |
| 3 | Conversas = sessões | Cada conversa é uma **sessão do OpenCode** por trás, como uma aba do navegador; novas e revisitáveis |
| 4 | OpenCode como motor | O chat não fala com o modelo — fala com o OpenCode: skills, MCPs, agentes e controle por ele; pluga MCP novo sem código; **"veja tudo que a gente fala depois"** (o motor acumula) |
| 5 | v1 | A tela; cadastrar provider; conversas (= sessões); **ver skills e MCPs** — "porque eu quero que ele faça tudo" |
| 6 | Voz | Transcrever o que eu falar — **"corta agora"**, fase 2 |
| 7 | Documentação total | A ideia inicial; o que foi feito; possíveis melhorias |
| 8 | Skins desacopladas | Visual modular **fora do código**; "crie uma skin baseada nessa documentação" — documentada para pedir skin de qualquer forma |
| 9 | Nome e pasta | **Visium**; primeira skin futurista e minimalista; `C:\Users\pauli\Documents\projetos\visium` |

**Decisões saídas da ideação** (detalhes em `01-design.md`): motor dedicado
(porta 4311, config própria) · skins = contrato A (tokens + CSS) · TypeScript
full-stack sem bundler · escada rich (markdown → fence `visium` → artefatos) ·
estrutura rígida (`opencode/` ≠ `workspace/`) · voz fase 2 · **QA com evidência
antes de "pronto"** (§14) · permissões pergunta por padrão + switch auto-aprovar
· skills drop-in · persistência na v1 · múltiplos providers sem lock-in.

**Entregue**: F0–F10 → v0.1.0 (seção 2, linhas F0–F10).

---

### R2 — Cinco pedidos pós-entrega (27/12/2026)

| # | Pedido (como foi dito) | Entregue | Fase/commit |
|---|---|---|---|
| a | *"Sempre que fizer alguma tarefa encerre a chamada do Visium"* (o app tinha ficado de pé) | Regra ops: `taskkill` na árvore do 4310 após cada tarefa/sessão de teste; documentada no README + CHANGELOG; aplicada em toda tarefa seguinte | 108657a (docs) |
| b | **`@` autocomplete**: digitar `@` lista os agentes registrados, sem adivinhar nomes | Dropdown no composer: filtro por prefixo de id/nome, setas + Enter/Tab completam, Esc fecha, badge primary/subagent | F10.1–F10.2 (9486ff8, d9f19bf) |
| c | **Stats por sessão**: quantos pedidos, tempo total, tokens gerados e total de tokens | Pedidos, tempo de geração + média, TTFT, tokens (saída+raciocínio), entrada/cache — do uso **cumulativo do motor** (`session.usage.updated` + `GET /api/sessions/{id}`) | F10.2 (popover) → F11 (strip visível) |
| d | **Tokens em tempo real**: quantos tokens gerando enquanto processa | Célula ao vivo durante o turno | F10.2 (chip) → F11 (strip + rate real) |
| e | **Skills**: total usadas + quais na chamada atual, *"como é feito nesse opencode"* | Chips no turno + total (×contagem) + "nesta chamada" no popover | F10.2 (regex read) → F11 (`skill.activated` + aviso no transcript) |

**Entregue**: F10.1 (@menção + sessão lazy), F10.2 (observabilidade +
autocomplete), F10.3 (fix cold start), follow-up de verificação.

---

### R3 — Bug reportado: `@Plan` não aparece

> *"Eu coloco no chat: @Plan as não aparece o agente plan"*
> *"Nem maiúsculo e nem minúsculo aparece"*

- **Diagnóstico**: não era case — era **lista vazia**. `loadAgents()` roda no
  init; no cold start o app abre o browser antes o motor bindar, `/api/agents`
  responde 502, o `catch` zerava a lista **sem retry**. (Meus testes passavam
  porque o motor já estava pronto.)
- **Correção** (F10.3, `84d72bd`): retry 5/15/30/60/90s + re-checada quando o
  health fica `ready` + nudge no `detect` do dropdown.
- **Provado**: `@plan` digita e lista; `@Plan` maiúsculo executou com `plan`
  (`assistant.agent = plan` na API).

---

### R4 — Bug reportado: question invisível

> *"Ele colocou question mas não apareceu nada"*

- **Diagnóstico** (captura SSE + `node:sqlite` no `opencode.db`): o motor 2.5.0
  materializa `question` como **form** (`metadata.kind: "question"`; o turno
  bloqueia até `POST /form/{id}/reply`). O evento **`form.created`** traz o
  `sessionID` **aninhado** em `data.form.sessionID` (os demais trazem no topo);
  o gate do chat-view derivava o id só do topo → evento **descartado antes do
  switch** → `refreshForms` nunca disparava ao vivo. (Reload "salvava": o
  `loadSession` chama refresh direto.)
- **Correção** (F10.4, `a35ad6b`): fallback `data.form.sessionID` +
  `renderFormCards` no shape real (`title`/`description`/`options` como radios
  com descrição + campo livre `custom`; coleta livre > opção > checkbox >
  número > texto).
- **Provado na instância do autor**: o form preso dele (plano Spring, 4
  perguntas) renderizou na sessão "Saudação" → respondido pelo card → turno
  destravou com "OK"; sessão nova → question **live em 4s** sem reload.

---

### R5 — Reclamação de qualidade (6 itens) + a pista do TUI

> *"A qualidade dá um pouquinho a desejar… está muito a desejar"*

| # | Queixa | Causa provada | Correção (F11, `66ada74`) |
|---|---|---|---|
| 1 | *"Não estou vendo [os stats], não sei onde você colocou"* | O ⓘ era um **ícone** no header — invisível para quem não sabe que existe | **Strip sempre visível**: `N ped · T · X tok · N skills`; clique = popover de detalhes; ≤640px cai para linha própria |
| 2 | *"O número não parece real — o log do Basalt mostra outra velocidade"* | (a) rate era **média cumulativa desde o início do turno** (amostragem: 4.1→66.3 subindo sempre); (b) o engine **só reporta usage no fim do step** → estimativa 100% chars/4 e **reasoning nem contava** (1619 vs 2920 reais = −44%) | Exato dos steps concluídos + estimativa do step corrente com **charPerTok calibrado por step** (EWMA 1.8–6) + **rate = estimativa ÷ tempo de streaming do step** (fórmula do footer TUI ao vivo). Medido: +129→+144.5 estável vs footer real 166.4; ground truth 185+92+21=298=strip |
| 3 | *"O token fica piscando, quero ver a quantidade acontecendo"* | `body.is-busy .live-chip { animation: pulse }` **literal no CSS** (linha 997) + chip nascia/morria + texto saltava | Strip fixo, `tabular-nums`, texto trocado no lugar, sem animação (modo live = borda/cor) |
| 4 | *"Quando termina o texto deveria mostrar embaixo, pequeno, quanto é"* | Footer por mensagem **não existia** | `Agent · model · duração do turno · tok/s · N tok` + chips de skill — ao vivo (a cada `step.ended`) e no histórico (duração prompt→completed; tps = `Σ(out+reasoning) ÷ Σ(streamed−firstToken)`) |
| 5 | *"Cadê as skills utilizadas na sessão e as do momento da chamada"* | Detecção só por regex de `read` de SKILL.md — skill ativada por anexo/autoinvoke **nunca é lida como arquivo** (DB: 0 mensagens skill) | `session.skill.activated` (evento) + mensagem `type:"skill"` do stream + anexo via `session.inbox.enqueued`; **aviso `→ Skill <nome>` no transcript** (spec TUI); strip `N skills`; popover total + chamada atual; regex continua como secundário |
| 6 | *"Cadê as questões para eu escolher, como aparece no OpenCode?"* | Testado antes do fix do F10.4 (card não existia ao vivo) | Card **"Perguntas do modelo"** com options + campo livre; **Q&A no transcript** (`state.metadata.answers` → bloco "Perguntas", spec `question.rs`) |

**A pista** (pedido subsequente):

> *"Você está sendo executado pelo OpenCode, certo? Se pegar esse exemplo do
> OpenCode vai ver que está tudo funcionando… pode pegar ela e usar como
> exemplo."*

Feito literalmente: o código-fonte do TUI foi extraído de
`anomalyco/opencode` v2.5.0 (`packages/cli-rs/crates/tui/src/`:
`routes/session/messages/footer.rs`, `messages/skill.rs`,
`tools/question.rs`) + `packages/protocol/openapi.json` (170 rotas, schemas
`form.created/replied/cancelled`, `session.skill.activated`,
`Session.Message.Skill`, `TokenUsage.Info`, `Skill.Info`) e cada peça do
Visium foi reconstruída contra ela.

---

### R6 — O registro (este arquivo)

> *"Registra tudo o que eu pedi, tudo o que foi feito, num arquivo dentro do
> projeto. Tudo registrado."*

→ `docs/06-registro.md` (este arquivo), indexado no README e no CHANGELOG.

---

## 2 · Trabalho feito (fases e commits)

| Commit | Fase | O que entrou |
|---|---|---|
| `e6c072d` | **F0** | Spike de isolamento do motor: `serve --port 4311` + exe direto (shim npm clobbera `OPENCODE_CONFIG_DIR`), Basic auth com senha do stdout, `XDG_DATA_HOME` isolando db/logs, config por arquivo + `POST /api/location/reload`, SSE com shapes vivos, skills drop-in. Evidência: `02-arquitetura.md` Parte I |
| `e6c072d` | **F1** | Scaffolding: estrutura MVC strict, `node:http` zero-dep, TS nativo (type stripping) server + browser on-the-fly, `Start-Visium.cmd`, shell (sidebar/header/composer), `base.css` com catálogo `--visium-*` |
| `1d00690` | **F2** | `services/engine`: spawn (exe direto), parser de auth, health-poll até estabilizar (~40–55s), restart com backoff (`taskkill /T`), ciclo starting→ready→killed→restarting testado; **bridge SSE**: uma assinatura upstream → fan-out N abas + `bridge.resync` |
| `c088f02` | **F3** | API core: router table-driven + controllers (sessions, chat, engine-data, providers, misc) + services (chat, providers/registry, skins, artifacts); provider por URL (valida `<url>/models`, fallback manual), ativação, auto-approve por regra curinga; F3.5: rotas de permissões/forms |
| `4ec34fe` | **F4** | Frontend core: streaming ao vivo (buffer+rAF), markdown seguro (escape primeiro), raciocínio recolhido, chips de tool; **escada rich**: fence ````visium` → iframe sandbox + tokens + auto-resize; artefatos (`write` em `artifacts/*.html`) → chip → painel; zonas de permissão/form; sidebar; seletor de modelo; health; toasts; onboarding; skin **neon-minimal** |
| `f90e45d` | **F5/F6** | Painéis: Providers (cadastro/ativar), Skills (toggle drop-in move pasta + reload), MCPs (add/connect/disconnect/remove), Agentes (inventário), Config (auto-aprovar, skin, status do motor) |
| `fa74d3c` | **F7** | Skins: `_template` comentado (contrato A); prova de desacoplamento com skin descartável (zz-test) trocando bg/font/raios do app todo pela UI e voltando |
| `dd97663` | **F8** | Cérebro + docs: `workspace/AGENTS.md` (voz, escada rich, permissões), `02-arquitetura` Parte II, `03-skins` (guia), CHANGELOG, README |
| `0c3dfb9` + `b10e7a3` | **F9** | QA gate: 63 shots (4 resoluções × 9 telas + fluxos), galeria curada 17, relatório com proveniência; **4 bugs**: h-scroll 390px, BOM no config (PS 5.1), chip de artefato via callId, providers pós-materialização; fluxos provados: cartão rich vivo, permissão recusar/aprovar, artefato, provider, restart do motor, skin switch |
| `fd2a31d` | **F10** | Code review + relatório final: 0 critical, 4 major (3 corrigidos: timeout do engine client, repoll não apaga form, `BodyParseError`→400; 1 anotado), 8 minor backlog, 12 vetores de segurança mapeados; `04-code-review` + `05-relatorio-final` |
| `9486ff8` | **F10.1** | **@menção de agentes**: 5 probes ao vivo fecharam o mapa (agent só no creation-time; prompt aceita `agents:[{name}]` como anexo); Nova conversa **lazy** (sessão nasce na 1ª mensagem); `bindSession` (events não dropados); fix `sessionId ?? lastSessionId` resurrecting; `/api/sessions` + `/api/chat` aceitam `agent` |
| `d9f19bf` | **F10.2** | Observabilidade + autocomplete (R2 b–e): dropdown de agentes, stats por conversa (popover ⓘ), chip live tok/s, skills (regex read + popover), rota `GET /api/sessions/{id}`, fix `part.name` no histórico, sync em `execution.succeeded` |
| `84d72bd` | **F10.3** | Fix cold start dos agentes (R3): retry loadAgents + health hook + detect nudge |
| `108657a` | **F10.2 follow** | Fixes da verificação ao vivo: filtro prefixo (descrição casava "@ex"), totals de skills sem double-count, guard do chip live (flash 0.0), sync de pedidos; **regra ops "encerrar após tarefas"**; evidências |
| `a35ad6b` | **F10.4** | Fix question invisível (R4): fallback sid aninhado + renderFormCards no shape real + CSS form-* |
| `66ada74` | **F11** | Observabilidade visível (R5): strip no header, rate real calibrado, sem pulse, footers por mensagem (spec footer.rs), skills via `skill.activated`/mensagem skill/aviso no transcript (spec skill.rs), Q&A no transcript + "Perguntas do modelo" (spec question.rs), `bindSession` reseta stats, mobile 390 |

---

## 3 · Bugs: reportado → causa raiz → correção

| Bug | Quem viu | Causa raiz (provada) | Correção | Commit |
|---|---|---|---|---|
| `@Plan` não aparecia no dropdown | Autor | Cold start: `/api/agents` 502 antes do motor bindar; sem retry | Retry 5/15/30/60/90s + health hook + nudge | `84d72bd` |
| Tool `question` sem card | Autor | `form.created` com sessionID aninhado; gate descartava antes do switch | Fallback `data.form.sessionID` | `a35ad6b` |
| Card de form mostrava "q0" + input vazio | (mesma sessão do autor) | `renderFormCards` lia `label` (inexistente); options ignoradas | Shape real: title/description/options/custom | `a35ad6b` |
| `@ex` listava os 4 agentes | Verificação | Filtro casava a **descrição** ("executes" ∋ "ex") | Prefixo puro de id/nome | `108657a` |
| Skills podiam double-countar | Verificação | Histórico + turno ao vivo somavam juntos | Turno ao vivo soma no total sem tocar histórico | `108657a` |
| Chip live piscava "0.0 tok/s" | Verificação | Primeiro tick sem output | Guard 0.8s + output>0 | `108657a` |
| "Pedidos" só atualizava no reload | Verificação | Sync só no load | Sync em `execution.succeeded` | `108657a` |
| Chips de tool no histórico saíam "tool" | F10.2 | Tool part usa `part.name`, não `call.name` | `(part.name as string) ?? call?.name` | `d9f19bf` |
| tok/s não batia com o Basalt | Autor | Média cumulativa (4→66) + chars/4 sem reasoning (−44%) | Rate do step + charPerTok calibrado | `66ada74` |
| Token "piscando" | Autor | `animation: pulse` literal no chip + hidden toggle | Strip fixo, tabular-nums, sem animação | `66ada74` |
| Footer de duração step vs histórico | F11 verificação | Live usava início do step; histórico usava prompt→completed | Live usa `turnT0` (duração do turno) | `66ada74` |
| Strip misturava sessões na troca | F11 verificação | `bindSession` não zerava sessionMsgs/usage | Reset no bind | `66ada74` |
| Chip de skill duplicado no footer | F11 verificação | skill message + read somavam o mesmo nome | Dedup em `turnSkillNames`/`foot.skills` | `66ada74` |
| App subido via `Start-Process` morria com a chamada | Ops | Árvore do processo shell | `Win32_Process Create` (CIM) detachado | docs (ops) |
| H-scroll 390px, BOM no config, chip artefato, providers pós-materialização | QA F9 | — | — | `0c3dfb9`/`b10e7a3` |
| Timeout engine client, repoll apagava form, BodyParseError 500 | Review F10 | — | — | `fd2a31d` |

---

## 4 · Mapa do motor (contratos provados ao vivo)

Tudo comprovado por probe/captura contra o engine 2.5.0 — não deduzido.

### Sessão e prompt

| Contrato | Comportamento |
|---|---|
| `POST /api/session {title?, agent?, model?}` | Creation-time; `agent` **só aqui** (PATCH e `prompt {agent}` ignorados em silêncio) |
| `POST /api/session/{id}/prompt {text, agents?:[{name}], skills?:[{id}], files?}` | `agents`/`skills` são **anexos** (`Prompt.AgentAttachment` / `SkillAttachment` com chave `id`) |
| `GET /api/session/{id}` | `{tokens, cost, outcome, time:{created,updated,busy,idle}, title}` |
| `GET /api/session/{id}/message` | Stream **newest-first** com tipos: `user`, `assistant`, **`skill`**, `idle`, `model-switched`, `system`, `synthetic` |

### Eventos (SSE `/api/event`)

| Evento | Payload / comportamento |
|---|---|
| `session.execution.started/succeeded/failed/interrupted` | Turno; baseline de uso |
| `session.step.started` | `{agent, model, assistantMessageID}` |
| `session.step.first-token` | Início do streaming do step |
| `session.step.ended` | `{finish, tokens (por step), cost}` |
| `session.text.delta` / `session.reasoning.delta` | `{ordinal, delta}` |
| `session.usage.updated` | **Cumulativo** da sessão — e **só no fim de cada step** (1 por step; comprovado por captura) |
| `session.inbox.enqueued/delivered` | Fila do prompt; `item.payload` traz `text`/`skills`/`agents` |
| `session.skill.activated` | `{sessionID, id, name, text}` — skill ativada (anexo/autoinvoke/endpoint) |
| `session.tool.input.started/ended`, `session.tool.called`, `session.tool.success/failed` | Tools; `input.ended.text` = args JSON |
| `permission.asked/replied`, `session.permissions` | Permissões (sessionID no topo) |
| `form.created` | **`{form: {sessionID aninhado…}}`** — único evento com id aninhado (schema openapi confirma) |
| `form.replied` / `form.cancelled` | `{id, sessionID, answer?}` no topo |
| `session.renamed`, `session.created`, `session.status` | Ciclo de vida |
| `bridge.connected/resync` (synthetic) | Reconexão do bridge → recarrega mensagens |
| **`session.idle`** | **Não existe no 2.5.0** (captura provou) — sync vai em `execution.succeeded` |

### Messages (shapes)

| Shape | Detalhe |
|---|---|
| assistant | `{id, time:{created, firstToken, streamed, completed}, agent, model, content:[reasoning\|text\|tool], tokens:{input,output,reasoning,cache:{read,write}}, cost, finish}` |
| tool part | `{type:"tool", id:"call_*", name (direto), state:{status, input:{path,…}, content, metadata}}` |
| question tool part | `state.metadata.answers: [["resposta"],[], …]` (spec `question.rs`) |
| skill message | `{id, time:{created}, type:"skill", skill, name, text}` |
| idle message | `{time:{created}, outcome:"succeeded"\|"interrupted"}` — fronteira de turno |

### Endpoints experimentais/skills

| Rota | Comportamento |
|---|---|
| `GET /api/skill` | Catálogo `{location, data: Skill.Info[]}` (`id, name, description, autoinvoke, path, content`) |
| `POST /api/experimental/session/{id}/skill {id}` | **204** → adiciona mensagem skill + emite `skill.activated` + **retoma execução** |
| `GET /api/session/{id}/form` / `POST …/form/{id}/reply` | Forms (question materializa aqui); reply `{answer: {q0: "…"}}` |
| `GET /api/experimental/session/{id}/context/usage` | Uso por item de contexto |

### Ciclo do question (captura completa)

`tool.input.started/ended` → `tool.called` → **`form.created`** (turno
bloqueia) → reply `{answer}` → `form.replied` → `tool.success` ("User has
answered…") → turno continua. Campos sem resposta viram **"Unanswered"** no
tool result.

---

## 5 · Decisões técnicas (o porquê de cada coisa)

| Decisão | Escolha | Por quê |
|---|---|---|
| Topologia | App 4310 + motor 4311 (dedicado) | Config/brain/db próprios; não mistura com o OpenCode do dia a dia |
| Runtime | Node ≥22.18 TS nativo (type stripping) | Zero deps, zero build; frontend `.ts` stripado no server |
| Cliente do engine | `opencode.exe` **direto** (não o shim npm) | Shim clobbera `OPENCODE_CONFIG_DIR` |
| Auth | Basic `opencode:<senha>` parseada do stdout | Senha rotativa; nada pra configurar |
| Readiness | Poll providers/models até estabilizar (~40–55s) | Motor materializa config em warmup |
| Config writes | Arquivo + `POST /api/location/reload`, **sem BOM** | PS 5.1 `Set-Content -Encoding UTF8` adiciona BOM (bug do QA F9) |
| Sessão lazy | Nasce na 1ª mensagem (`bindSession`) | `@agente` na 1ª mensagem já escolhe o executor |
| `@menção` | Nova conversa → creation-time; aberta → anexo | Mapa provado: agent só no creation-time |
| Stats | Usage **cumulativo do motor**, não soma de mensagens | `session.usage.updated` é a fonte da verdade |
| Rate ao vivo | Exato dos steps + charPerTok EWMA + rate do step | Engine só reporta no fim do step; chars/4 puro errava 44% |
| Footer/tps | Fórmula do TUI: `Σ(out+reasoning) ÷ Σ(streamed−firstToken)` | Spec extraída de `footer.rs` |
| Skills | `skill.activated` + mensagem skill (regex read = secundário) | Autoinvoke/anexo nunca lê arquivo; spec `skill.rs` |
| Question | form.created (card) + `metadata.answers` (transcript) | Spec `question.rs` + schemas openapi |
| Skins | Contrato A: só `--visium-*` tokens | Skin documentada p/ pedir de qualquer forma (R1.8) |
| Servidor headless | `Win32_Process Create` (CIM) | `Start-Process` morria junto com a chamada do shell |

---

## 6 · Operações

### Subir

```
Start-Visium.cmd            ← o botão (console: Ctrl+C derruba app + motor)
```

Headless (agente): `Invoke-CimMethod Win32_Process Create` com
`CommandLine = "cmd.exe /c node app/server/index.ts --no-browser > data\logs\dev-out.log 2>&1"`
e `CurrentDirectory = $vis` — **sobrevive à chamada do shell** e preserva o log
(o app tee-á o stdout do motor em `data/logs/engine-out.log`; a senha está na
última linha `server password <pw>`).

### Encerrar (regra do autor — R2a)

> Sempre encerrar após tarefas/sessões de teste.

```powershell
Get-NetTCPConnection -LocalPort 4310 -State Listen | Select -Expand OwningProcess -Unique |
  ForEach { taskkill /PID $_ /T /F }   # a árvore do app leva o motor (filho)
```

Verificar: `4310: 0 | 4311: 0`.

### Armadilhas do Windows/PS 5.1 (descobertas no caminho)

- `Set-Content -Encoding UTF8` grava **BOM** → usar `[IO.File]::WriteAllText` + `UTF8Encoding($false)`
- Redireção `>` do PowerShell grava **UTF-16** (leitura binária no read tool)
- `curl -d`/`-H` com espaços → arquivo (`-InFile`) ou args citados
- `@{}` de elemento único unwrapa em pipelines
- `node -e "…"` com `*`/aspas → gravar em arquivo

---

## 7 · Estado atual (fim de F11, 27/12/2026)

- **Versão**: v0.3.0 (CHANGELOG). 16 commits, tree limpo, portas liberadas.
- **App**: 4310 · **Motor**: 4311 (2.5.0, `Qwen4 35B-A3B` via Basalt em `:8090`).
- **Documentação**: `docs/00-ideia` · `01-design` · `02-arquitetura` ·
  `03-skins` · `04-code-review` · `05-relatorio-final` · `06-registro` (este) ·
  `plano-implementacao` · `pre-mortem` · `qa/` (29 arquivos).
- **Frontend**: core (`app.ts`, `chat-view.ts`, `mention.ts`, `markdown.ts`,
  `cards.ts`, `api.ts`) + 5 painéis; styles `base.css` (tokens F11 incluídos).
- **Evidências-chave**: F9 (17 curados) · F10.2 (mention/live/stats) ·
  F10.4 (question-card-*) · F11 (f11-strip-skills, f11-question-card,
  f11-transcript, f11-mobile-390).

---

## 8 · Fase 2 (mapeada, não feita)

Do próprio plano e das ideias cortadas:

- **Voz** (R1.6 — "corta agora"): a API do OpenCode já tem rotas de
  transcrição/voz mapeadas.
- **Mercado de skills** (R1/decisão 9): instalador além do drop-in.
- **Recall de conversas passadas** (R1.4 — "veja tudo que a gente fala"):
  persistência existe (sessões acumulam); recall = fase 2.
- **Anexo de skills no composer** (UI): o motor aceita `skills:[{id}]` no
  prompt; o app ainda não expõe anexo pela interface (detecção F11 já cobre
  `session.inbox.enqueued`).
- Backlog minors da F10: 8 itens anotados em `04-code-review.md`.
- Anotação F10: corrida do generation-token no `waitForReady`.

---

*Registro mantido pelo agente de build. Pedidos novos: apendar em §1;
trabalho novo: apendar em §2; bugs: §3; contratos novos do motor: §4.*