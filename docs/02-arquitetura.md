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

## Parte II — Arquitetura final (completar na F8)

_Pendente: implementação F1–F7._

- Contratos da API do Visium (routes/controllers/services)
- Bridge SSE (fan-out, resync, reconexão)
- Ciclo de vida do motor no `services/engine` (spawn, auth parse, poll, restart)
- Catálogo final de tokens `--visium-*`
- Frontend: componentes e renderer (streaming, cartões, permissão)
- Skins: resolução, injeção de tokens no iframe, `_template`
