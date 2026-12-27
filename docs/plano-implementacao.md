# Visium — Plano de Implementação

**Design:** `01-design.md` (aprovado 27/12/2026) · **Regra do autor:** não parar
para perguntar (decisão que aparecer = call do builder, registrado); construir
**por partes, testando cada parte**; só parar quando **pronto** (gate §14 do
design).

## Decisões de runtime (fechadas no inventário de ambiente)

| Tema | Decisão | Motivo |
|---|---|---|
| Runtime | **Node v26** (sem Bun) | type stripping nativo: `node app/server/index.ts` roda direto |
| Servidor | `node:http` + builtins, **zero dependências** | single-user local; menos peças pra quebrar |
| Frontend | **TS servido com transpile on-the-fly** (`module.stripTypeScriptTypes`) | TS na pilha toda sem bundler |
| Cliente do motor | **fetch wrapper fino** em `services/engine` (não `@opencode/client`) | client 2.6.7 vs motor 2.5.0 (drift); SSE sob controle próprio; §11.8 resolvido |
| Launcher | `Start-Visium.cmd` → `node app/server/index.ts` | um botão |
| Git | `git init` no projeto; commit por fase | CHANGELOG/cultura de doc |
| Portas | app `4310`, motor `4311` | defaults em `data/visium.json` |
| Basalt (seed) | `http://127.0.0.1:8090/v1`, sem chave, 4 modelos com `modelID` explícito | provider dedicado nasce com o do autor |

## Fases — cada uma termina com verificação obrigatória

### F0 · Spike de isolamento (design §8.5 a–e)
Spawn de `opencode serve --port 4311` com `OPENCODE_CONFIG_DIR=visium\opencode`
e cwd `visium\workspace`:
- (a) servidor privado coexistindo com o compartilhado (pids/urls distintos);
- (b) onde moram os dados de sessão; isolar data dir se necessário;
- (c) escrita de config: arquivo + `POST /api/location/reload` vs `PATCH /api/experimental/config`;
- (d) shape dos eventos SSE (criar sessão → prompt basalt → capturar eventos);
- (e) descoberta de skills (drop-in em `workspace/skills/`) + rotas de permissão;
- Basalt: o servidor local responde `/v1/models`? (descoberta vs. models explícitos).

**Saída:** achados gravados em `02-arquitetura.md`; decisões travadas.
**✅ Verificação:** `/api/info` no 4311 responde; sessão criada e prompt respondido
via API privada; evento SSE capturado; skill drop-in listada; nada vazou pro
OpenCode diário.

### F1 · Scaffolding
Estrutura de pastas (§8.2 do design), `package.json`, `.gitignore`, `git init`,
server hello (`node:http` servindo shell + `/api/health`), launcher stub,
`data/visium.json`, **catálogo de tokens `--visium-*` definido aqui** (o
frontend consome token desde o dia 1 — nada de hex solto no core; pre-mortem #4).
**✅ Verificação:** `node app/server/index.ts` sobe; `/api/health` responde;
shell abre no navegador; caminho `.ts` no browser (transpile on-the-fly)
comprovado de ponta a ponta.

### F2 · Engine service
`services/engine`: spawn/health/restart com backoff, REST wrapper (fetch),
bridge SSE com fan-out p/ abas + resync em desconexão (design §8.9.2).
**✅ Verificação:** motor sobe pelo serviço do Visium; lista sessões via API do
Visium; kill/restart funciona; bridge entrega evento de teste a um assinante.

### F3 · API core do Visium
routes/controllers/services: sessions (CRUD + lista), chat (prompt + eventos),
models, providers (CRUD + ativo), skills (lista/toggle), mcp (CRUD/conectar),
agents (lista/trocar), config (switch auto-approve), skins (lista/ativa),
artifacts, SSE do navegador.
**✅ Verificação:** curl em cada rota contra o motor real com basalt seed.

### F4 · Frontend core
Shell + CSS estrutural (layout apenas); sidebar de conversas; chat com streaming;
markdown; renderer de cartões (fence `visium` → iframe sandbox com tokens);
cartão de permissão (once/always/reject) + forms; atividade (reasoning/tools
recolhidos); composer; seletor de modelo/conversa; status do motor; onboarding
vazio (sem provider → leva pra Providers).
**✅ Verificação:** smoke no navegador (Playwright): criar conversa, mensagem,
streaming ao vivo, cartão-rich montando.

### F5 · Providers UI
Painel: listar, cadastrar (nome/URL/chave/tipo + preset), ativar/inativo, modelos
descobertos por provider.
**✅ Verificação:** cadastrar basalt pela UI → modelos aparecem; cadastrar um
segundo (ou stub) e trocar o ativo → default acompanha.

### F6 · Painéis do motor
Skills (lista + ativar/desativar + drop-in visível), MCPs (lista + add/remove +
conectar/status), Agentes (lista + trocar por sessão), Config (switch auto-aprovar
+ estado do motor), troca de skin via UI.
**✅ Verificação:** navegar por cada painel; skill drop-in aparece; MCP inócuo
add/remove; switch auto-approve grava no config do motor.

### F7 · Skin `neon-minimal` + catálogo de tokens
`skins/neon-minimal/` (manifest, tokens.css, assets) + `skins/_template/`;
direção de arte via design system (ui-ux-pro-max); tokens injetados nos cartões.
**✅ Verificação:** inspeção visual; tokens chegando no iframe; `_template` cria
skin nova só lendo `03-skins.md`.

### F8 · Cérebro + documentação
`workspace/AGENTS.md` (escada de cartões, permissões, tom do Visium);
`02-arquitetura.md` (achados do spike + decisões finais); `03-skins.md` (guia
completo); `CHANGELOG.md`; `README.md` da raiz.
**✅ Verificação:** docs coerentes com o código; AGENTS.md vigente no motor.

### F9 · Gate de QA (design §14)
Ciclo completo: captura 4 resoluções × todas as telas; avaliação visual com
evidência; correção e re-captura; navegação de usuário pelos fluxos (§13 +
permissão aprovar/recusar + provider ativo + skin); console limpo; 390px sem
scroll horizontal; `prefers-reduced-motion`; foco visível.
**Saída:** working shots em `%TEMP%\opencode\qa-visium\`; galeria curada +
relatório com proveniência em `docs/qa/`.
**✅ Verificação:** relatório QA fechado, todos os fluxos verdes; **troca de skin
provada com uma skin de teste descartável** construída só a partir de
`03-skins.md` (prova do contrato — pre-mortem #4).

### F10 · code-reviewer + relatório final
Revisão do diff completo (skill code-reviewer); relatório final com proveniência
dos dados (medido vs. juízo editorial).

## Critério de parada

Só depois de F10: **"pronto" = F9 passado + relatório + revisão.**
