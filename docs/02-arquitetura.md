# Visium — 02 · Arquitetura

> Documento vivo: começa com o **spike F0** (27/12/2026, completo) e ganha a
> arquitetura final na F8. Evidências brutas em `data/logs/` (gitignored).

---

## Parte I — Spike F0: isolamento do motor ✅ (27/12/2026)

### Contrato do motor (como o Visium sobe o OpenCode)

| Item | Valor | Observação |
|---|---|---|
| Executável | `%APPDATA%\npm\node_modules\@opencode\cli\bin\opencode.exe` | **exe direto** — o shim npm (`opencode.cmd`) tem `OPENCODE_CONFIG_DIR` hardcoded (`SETLOCAL`+`SET`) e clobbera a herança de env |
| Comando | `opencode.exe serve --port 4311` | |
| cwd | `<visium>\workspace` | vira o location/diretório do projeto |
| env `OPENCODE_CONFIG_DIR` | `<visium>\opencode` | config dedicated |
| env `XDG_DATA_HOME` | `<visium>\data\opencode` | data dir = `<visium>\data\opencode\opencode\` (db + logs) — **funciona no Windows** |
| Auth | HTTP Basic, user `opencode`, senha = linha `server password <pw>` do **stdout** do child | parser no `services/engine` |
| Boot | `GET /api/info` responde → **poll providers/models até estabilizar** (~20–35 s; materialização é assíncrona — t+18 s vazio, t+32 s completo) | |
| Convivência | servidor privado (pid próprio) ao lado do serviço compartilhado | comprovado: pid 21144 vs 6064 |

### Achados por item (design §8.5)

- **(a) Servidor privado** ✅ — `serve --port` + exe direto + env limpo; `/api/info` com pid/porta próprios; coexiste com o compartilhado.
- **(b) Data dir** ✅ — `XDG_DATA_HOME` isolou db, logs e caches. Sem ele: db compartilhado de 222 MB keyado por projeto (sessões ok, mas caches de provider e conexões MCP do DB vazavam — notion 401 em todo boot, modelos lmstudio stale).
- **(c) Escrita de config** ✅ — **arquivo + `POST /api/location/reload`** (teste strata: provider + modelo apareceram e sumiram). `PATCH /api/experimental/config` desnecessário.
- **(d) Eventos SSE** ✅ — shapes vivos abaixo. Stream: `data: {"id","created","type","location","data",...}` + `: heartbeat`.
- **(e) Skills** ✅ — convenção **`workspace/.opencode/skills/<nome>/SKILL.md`** (config dir NÃO é varrido; `~/.agents/skills` home-level TAMBÉM é — vetor de leak a documentar no painel).

### Shapes vivos (evidência pro renderer)

```text
session.text.delta   data: { sessionID, assistantMessageID, ordinal, delta }
session.text.ended   data: { …, text }            (texto final do turno)
session.tool.input.started  data: { sessionID, assistantMessageID, id: "call_…", name: "write" }
session.tool.input.ended    data: { …, text: "<JSON dos args>" }   ← detecção de artefato:
                                                              name=write + path sob artifacts/
session.reasoning.delta / .started / .ended       (raciocínio do modelo)
session.step.started / .streamed / .ended / .first-token
session.execution.started / .succeeded            (busy/idle)
session.inbox.enqueued / .delivered               (payload do user message)
session.renamed                                   ← título da conversa vem de graça
user / text                                       (eventos de mensagem)
```

- **Prompt**: `POST /api/session/{id}/prompt` body `{"text": "…"}` (+ `files`, `agents`, `skills` mentions, `delivery: steer|queue`, `metadata`, `resume`)
- **Criar sessão**: `POST /api/session` body `{}` (+ `title`, `agent`, `model {id, providerID, variant}`, `location`, `metadata`, `permissions [{action, resource, effect}]`)
- **Permissão reply**: `POST /api/session/{id}/permission/{requestID}/reply` body `{"decision": "once"|"always"|"reject"}`
- **Mensagens**: `GET /api/session/{id}/message` → `{location, data: [...]}`
- **Modelos**: `GET /api/model` → `{location, data: [{id, providerID, …}]}`; default em `/api/model/default`
- **Diagnóstico útil**: `opencode debug config` (lista fontes de config), `opencode debug agents`

### Permissões (comportamento default observado)

`write` e `bash` rodaram **sem pedir** (regras default permissivas no escopo do
projeto). O cartão de permissão acende para tools que **pedem** — na F4, forçar
ask via config (`permission` rules) para validar o cartão ao vivo. Reply e
listagem já têm shape confirmado (openapi + rotas).

### Leaks e resíduos conhecidos

1. **`C:\Users\pauli\Documents\opencode.json`** (ancestral no walk de discovery)
   entra no motor do Visium: **providers/modelos = benefício** (catálogo local
   do autor: ollama + lmstudio 6 modelos + basalt, merge profundo comprovado) e
   **8 MCPs = imposto** (5 conectam, 2 needs_auth, 1 disabled). Decisão:
   **aceitar com visibilidade** — o painel MCP do Visium lista/status/desconecta;
   o que incomodar, remove-se pelo painel.
2. **`~/.agents/skills`** (home) é varrido na descoberta de skills — mesmo padrão:
   visibilidade no painel, remoção pelo usuário.
3. **DB velho**: 3 sessões do spike keyadas no projeto `visium\workspace` (inertes;
   o motor dedicado usa o db novo).
4. **LM Studio offline**: provider built-in some da lista (descoberta falha);
   modelos do config ainda listam. Com data dir isolado, o cache stale não vaza.

### Basalt (provider do autor)

- `http://127.0.0.1:8090/v1` **sem chave**; `/v1/models` responde (modelo único
  `basalt-local`) — descoberta viável; **modelos do config vencem** sobre a
  descoberta (4 modelos com `modelID` explícito).
- Registro dedicado seedado em `opencode/opencode.json` (bloco do config diário).

---

## Parte II — Arquitetura final (F1–F7 implementados, 27/12/2026)

### Topologia de processos

```text
Start-Visium.cmd → node app/server/index.ts          (:4310, app Visium)
                     └── opencode.exe serve --port 4311   (motor dedicado)
                         env: OPENCODE_CONFIG_DIR=visium\opencode
                              XDG_DATA_HOME=visium\data\opencode
                         cwd: visium\workspace        (vira o "location")
                         auth: Basic opencode:<senha do stdout>
```

Zero dependências npm. Node ≥ 22.18 roda **TypeScript nativo** (type stripping)
no servidor; no browser, os `.ts` são servidos com `stripTypeScriptTypes`
on-the-fly (convenção **erasable-syntax-only**: sem enums/namespaces/params
decorators; imports sempre com extensão `.ts`).

### Camadas do servidor (MVC)

```text
app/server/
├── index.ts                    bootstrap: ctx → boot → shutdown
├── routes/api.ts               router table-driven (match + params)
├── controllers/                sessions · chat · engine-data · providers · misc
├── services/
│   ├── engine/engine.ts        ciclo de vida (spawn/auth/poll/restart)
│   ├── engine/client.ts        fetch wrapper fino (Basic auth, timeout)
│   ├── engine/bridge.ts        SSE: motor → N navegadores (+ resync)
│   ├── chat/chat.ts            prompt + sessão preguiçosa
│   ├── providers/registry.ts   cadastro/ativação (valida <url>/models)
│   ├── skills/skills.ts        toggle drop-in (move pasta + reload)
│   ├── skins/skins.ts          descoberta de skins/ (pasta = skin)
│   └── artifacts/artifacts.ts  listagem/leitura de workspace/artifacts
└── lib/                        http · context · state · engine-config
```

Regra: **routes** fazem match, **controllers** orquestram e traduzem shapes do
motor (camada anti-experimental — shapes vivos num só lugar), **services** têm
regra de negócio, **lib** é mecânica.

### Contrato da API do Visium (:4310)

| Rota | Método | Função |
|---|---|---|
| `/api/health` | GET | app + estado do motor (state/pid/version/restarts) + assinantes SSE |
| `/api/events` | GET | bridge SSE (mesmo envelope do motor + `bridge.*` sintéticos) |
| `/api/sessions` | GET/POST | lista / cria conversa |
| `/api/sessions/{id}` | PATCH/DELETE | renomear / apagar |
| `/api/sessions/{id}/messages` | GET | histórico (engine, cronológico no client) |
| `/api/sessions/{id}/model` | POST | `{id, providerID}` → troca modelo da sessão |
| `/api/sessions/{id}/permissions` | GET | requests pendentes (`per_*`) |
| `/api/sessions/{id}/permissions/{rid}/reply` | POST | `{decision: once\|always\|reject}` |
| `/api/sessions/{id}/forms` (+ `/reply`) | GET/POST | formulários + `{answer: {...}}` |
| `/api/chat` | POST | `{sessionId?, text}` → 202 (cria sessão se preciso) |
| `/api/models` | GET | modelos do motor + default completo |
| `/api/skills` / `/api/skills/{n}/toggle` | GET/POST | lista (+source/toggleable) / move pasta |
| `/api/mcp-servers[/{n}]` (+connect/disconnect) | GET/PUT/DELETE/POST | inventário + ciclo |
| `/api/agents` | GET | inventário (oculta `hidden`) |
| `/api/providers` (+`/{id}/activate`) | GET/POST | lista / cadastra / ativa |
| `/api/config` | GET | estado do Visium (skin, auto-approve, portas, motor) |
| `/api/config/auto-approve` | POST | `{enabled}` → regra curinga no config do motor |
| `/api/skins` (+`/active`, `/{id}/tokens`) | GET/POST/GET | descoberta / ativação / CSS |
| `/api/artifacts` (+`/{name}`) | GET | listagem / HTML served |

### Ciclo de vida do motor (services/engine)

1. **Spawn**: exe direto (shim npm clobbera `OPENCODE_CONFIG_DIR`), env limpo
   (herdado + overrides), stdout pipeado.
2. **Auth**: parser da linha `server password <pw>` no stdout → Basic auth.
3. **Ready-poll**: `GET /api/model` até a lista **estabilizar** (materialização
   assíncrona dos providers; ~20–35 s no frio — nunca "primeira resposta ok").
4. **Restart**: morte inesperada → backoff (1s/2s/4s, máx 5) com `taskkill /T`
   de resíduos na porta; estados visíveis no health (`starting/ready/dead/…`).
5. **Shutdown**: `taskkill /PID <tree> /F` no exit do app.

### Bridge SSE (services/engine/bridge)

- Upstream: `GET http://127.0.0.1:4311/api/event` (fetch stream, linha a linha).
- Fan-out: N assinantes (abas do browser) recebem o mesmo envelope
  `{id, created, type, location, data}`.
- Reconexão: upstream cai → retry com backoff; cada assinante que (re)conecta
  recebe `bridge.connected` e, se houve gap, `bridge.resync` → o client recarrega
  a sessão inteira (`loadSession`) em vez de adivinhar deltas perdidos.
- Sintéticos: `bridge.connected` / `bridge.resync` são injetados pelo Visium
  (o motor só conhece os eventos dele).

### Frontend (app/public)

```text
core/
├── api.ts          fetch helpers + connectEvents (SSE com retry)
├── markdown.ts     renderer Markdown→HTML seguro (escape primeiro, regex)
├── cards.ts        splitFences (```visium) · mountCard (iframe sandbox)
│                   · tokens da skin · auto-resize · painel de artefatos
├── chat-view.ts    histórico + streaming (rAF) + chips de tool + zonas
│                   de permissão/form + detecção de artefato (write em
│                   artifacts/*.html via session.tool.input.ended)
├── app.ts          shell: sidebar, composer, seletor de modelo, views,
│                   health, toasts, dispatch de painéis
└── panels/         providers · skills · mcps · agents · config
```

- **Streaming**: `session.text.delta` bufferizado por mensagem + render em
  `requestAnimationFrame` (coalesce); `text.ended` faz o render final que
  monta os cartões (fence fechado vira iframe).
- **Cartão rich**: iframe `sandbox="allow-scripts allow-popups"` com `srcdoc`
  = tokens da skin + HTML + bootstrap de ResizeObserver; o card manda
  `visiumCardHeight` via postMessage e o parent ajusta a altura (origem
  opaca, sem acesso ao DOM).
- **Permissão/form**: zona fixa acima do composer; `permission.asked` /
  `form.created` disparam refresh das listas; reply → re-fetch.
- **Skins**: `body[data-skin]` + `<link id="skin-css">` trocados por
  `applySkin()`; cartões buscam tokens frescos (cache por skin).

### Segurança (single-user, localhost)

| Vetor | Defesa |
|---|---|
| HTML do modelo no chat | Markdown com **escape primeiro** (html→entities, depois regex p/ tags permitidas); fence `visium` é a única via de HTML vivo |
| Cartão/artefato | iframe **sandbox** (sem `allow-same-origin`: sem DOM do parent, sem cookies, sem fetch relativo) |
| Motor :4311 | Basic auth (senha rotativa no stdout); bind local |
| Paths de artefato | `readArtifact` rejeita separadores/`..` (basename only) |
| Toggle de skills | `safeName` (sem separadores, sem `.`/`..`) |
| XSS dos args de tool | chips com `textContent`, nunca innerHTML |

### Catálogo de tokens (`--visium-*`)

Contrato A (design §8.6): o app inteiro (shell, markdown, cartões, painéis)
só consome tokens; a skin define os valores. Grupos: `bg/surface/surface-2/card`,
`text/text-muted/text-dim`, `accent/accent-2/on-accent/ring`, `success/warning/
danger/on-danger`, `border/border-strong`, `radius-{sm,md,lg,pill}`,
`shadow-{sm,md,lg}/glow`, `font-ui/font-mono`, `text-{sm,base,lg,xl}`,
`space-{1..6}`, `sidebar-w/header-h`, `bg-texture/transition`, `logo/logo-height`.
Guia de criação completo: **docs/03-skins.md**.
