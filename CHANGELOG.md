# Changelog

Todas as mudanças relevantes do Visium. Formato inspirado em
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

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