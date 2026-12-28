# Visium — QA Gate (F9) · 27/12/2026

Relatório do ciclo de QA visual + de usuário do design §14. App **servido**
em `:4310` (nunca `file://`), motor dedicado `:4311` v2.5.0, captura via
Playwright MCP (Chromium), avaliação visual pelo modelo da sessão (visão).

## Proveniência (o que foi medido × juízo editorial)

| Afirmação | Tipo | Evidência |
|---|---|---|
| `scrollWidth 390 = innerWidth 390` (sem h-scroll) | **medido** | `document.documentElement.scrollWidth` pós-fix |
| Header 390px em 1 linha (h=60, título h=23) | **medido** | `getBoundingClientRect` |
| Coluna de mensagens centrada (col 860px em cont 1632) | **medido** | rects de `.message` |
| Cartão rich montado em 9s do prompt | **medido** | polling DOM + screenshot |
| Cartão de permissão: action `shell`, resource `echo permission-qa` | **medido** | texto do `.perm-card` |
| Recusar limpa a zona em 1s; chip vira `error`/`done` | **medido** | polling + `data-status` |
| Chip de artefato em 3s; painel com `src=/api/artifacts/qa-live2.html`; iframe com title/h1 do modelo | **medido** | DOM + `contentDocument` |
| Ativação de provider move badge em 9s (2 ciclos) | **medido** | polling + screenshot |
| Restart do motor: `restarting` t+3s → `ready` t+15s, restarts=1, chat ok depois | **medido** | polling `/api/health` + turno real |
| Toggle de skills move pasta + some/volta da lista | **medido** | filesystem + API |
| Console: 0 erros em todos os ciclos | **medido** | `browser_console_messages` (3 leituras) |
| Foco visível no composer (ring violeta) | **medido** (screenshot) | `chat-centrado-1920` |
| `prefers-reduced-motion` | **verificado por CSSOM** | bloco `@media` em `base.css` (transitions/animations → 0.01ms) |
| Contraste ≥ 4.5:1 (text/bg, accent/card) | **juízo editorial** sobre screenshots | tokens neon-minimal (#e2e8f0/#0f0f23 ≈ 15:1; #a78bfa sobre #16162a ≈ 5.9:1) |
| Hierarquia, alinhamento, tipografia, densidade | **juízo editorial** | avaliação visão dos 63 shots |
| Onboarding capturado por injeção de DOM (sessões já existiam) | nota de método | mesmo markup do `index.html` |

## Bugs achados pelo QA (todos corrigidos, commit `F9/QA`)

1. **h-scroll em 390px** — `.status-chip` estourava o header `nowrap`
   (measure: `right: 484 > 390`). Fix: title com ellipsis + `min-width:0`,
   chip `flex:none`, select 150px no media 900.
2. **BOM quebra `readEngineConfig`** — `Set-Content -Encoding UTF8` do PS 5.1
   grava BOM; `JSON.parse` → 500 em `/api/config`. Fix: strip
   `^\uFEFF` em engine-config e no manifest de skin (Notepad-safe).
3. **Chip de artefato nunca acendia** — `session.tool.input.ended` nem sempre
   carrega `name`. Fix: casa pelo `callId` do chip (mapa), fallback
   `lastTool`, path relativo/absoluto via segmento `artifacts/`.
4. **Providers vazios pós-cadastro** — janela de re-materialização do motor
   (~20–35s) deixava `/api/model` vazio → lista e select vazios. Fix triplo:
   fallback de modelos pelo config no servidor (`listProviders`/`activate`),
   retry do `loadModels` (5/15/30s), repoll do painel; `defaultModel` aceita
   string **ou** objeto.

## Fluxos clicados (navegação de usuário)

| # | Fluxo | Resultado |
|---|---|---|
| 1 | Nova conversa → prompt → **cartão rich vivo** (modelo gerou a cerca) | ✅ 9s, iframe com tokens |
| 2 | **Permissão**: forçar ask → cartão → **Recusar** (chip vermelho) → repetir → **Aprovar** (chip verde) | ✅ 2 ciclos |
| 3 | **Artefato**: write em `artifacts/` → chip "abrir" → painel overlay | ✅ (após fix #3) |
| 4 | **Provider**: cadastrar URL (descobriu 1 modelo) → Ativar → badge/select mudam → restaurar Basalt | ✅ (após fix #4) |
| 5 | **Restart do motor**: kill → backoff → ready → resync + chat | ✅ t+15s |
| 6 | **Skin**: select Config → sepia total → voltar | ✅ (F7) |
| 7 | **Skills**: toggle spike-test off/on | ✅ (F6) |
| 8 | Painéis: abrir os 5, voltar à conversa, renomear (auto via engine) | ✅ |
| 9 | Seletor de modelo (24 opções, optgroup por provider) | ✅ |

## Captura por resolução

9 telas × 4 resoluções (1920/1440/1280/390) = 36 shots + fluxos = **63 brutos**
(`%TEMP%\opencode\qa-visium\raw\`). Curadoria abaixo.

## Galeria

| Shot | Tela |
|---|---|
| `hero.png` / `hero-chat-1920.png` | chat com cartão rich vivo (modelo) |
| `chat-centrado-1920.png` | coluna centrada 860px + foco visível |
| `perm-card-1920.png` | cartão de permissão + chip shell |
| `perm-aprovado-1920.png` | chips error/done + novo cartão |
| `artifact-vivo-1920.png` | painel de artefato (HTML do modelo) |
| `providers-1920.png` · `providers-ativo-1920.png` | painel + estado "ativo" com ring |
| `skills-1920.png` · `mcps-1920.png` · `agents-1920.png` · `config-1920.png` | painéis |
| `onboarding-1920.png` | onboarding |
| `skin-sepia-1920.png` | skin descartável (prova do contrato A) |
| `chat-390.png` · `providers-390.png` · `sidebar-mobile-390.png` | mobile pós-fix |

## Resíduos conhecidos (aceitos)

- 3 sessões de teste no brain ("Cartao rich QA F9", "APIOK response test",
  "Sem título") + `RESTARTOK` — evidência viva do QA; apagar pelo próprio app.
- `artifacts/qa-test.html`, `qa-live.html`, `qa-live2.html` — mesmos.
- `spike-test` skill mantida como demo do drop-in/toggle.
- Onboarding exigiu injeção de DOM (não dá para zerar sessões sem apagar as
  de teste) — mesmo markup, nota de método acima.

## Critério do §14

> Ciclo completo + relatório com proveniência + revisão code-reviewer.

Ciclo ✅ · proveniência ✅ · code-reviewer → **F10**.