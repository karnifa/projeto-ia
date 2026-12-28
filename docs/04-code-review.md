# Visium — 04 · Code Review (F10)

**Intent (uma frase):** Visium é uma casca de controle local, single-user,
zero-dependências, sobre um OpenCode dedicado — chat com streaming ao vivo,
painéis de providers/skills/MCPs/agentes/config, cartões rich em iframe
sandbox e skins por contrato de tokens.

**Escopo:** todo o codebase (8 commits, `e6c072d..HEAD`), lido em passada
fria por módulo: server (routes/controllers/services/lib), frontend (core +
panels), CSS, configs e docs. Método: checklist do skill code-reviewer +
OWASP Top 10 como baseline + os 4 bugs achados ao vivo no QA F9 como âncora.

---

## 1. Avaliação geral

Arquitetura **coerente com o documento**: router table-driven → controllers
orquestrando → services com regra → lib mecânica; shapes do motor isolados
nos controllers (camada anti-experimental); frontend em módulos finos com
um único dono por responsabilidade. O código reflete os achados do spike F0
com precisão rara (exe direto, senha do stdout, readiness por assinatura
estável, reload por arquivo). Os 4 bugs do QA F9 foramachados **ao vivo** e
corrigidos no mesmo dia — o pipeline funcionou.

## 2. Critical (bloqueiam entrega)

**Nenhum.** Candidatos avaliados e rebaixados:

- *Engine travado → requests pendurados*: real, mas recovery local (kill) e
  UX visível no chip — classificado como Major #1.
- *Loop duplo de `waitForReady` após crash-restart*: partilham senha/URL
  mutáveis e o loop velho pode pisar `ready→degraded` no deadline — flicker,
  não perda de estado — classificado como Major #2.

## 3. Major (corrige em seguida)

| # | Onde | Problema | Correção |
|---|---|---|---|
| 1 | `services/engine/client.ts` | `engineRequest` **sem timeout** — motor deadlockado deixa todo request pendurado (chat POST nunca resolve, bridge para no fetch) | ✅ `AbortSignal.timeout(30s)` aplicado nesta revisão |
| 2 | `services/engine/engine.ts` | `waitForReady` de um boot morto continua vivo por até 120s após crash-restart (loop concorrente, escreve status) | anotar (generation token na próxima fase 2); hoje inócuo porque a senha é partilhada |
| 3 | `panels/providers.ts` | `repollProviders` repintava o painel inteiro a cada 8s — **apagava o formulário de cadastro** se o usuário digitasse durante a janela de re-materialização | ✅ skip quando o form está "sujo" |
| 4 | `lib/http.ts` | `JSON.parse` do body → 500 (erro do cliente reportado como servidor) | ✅ `BodyParseError` → 400 no router |

## 4. Minor (nice-to-have)

1. `lib/state.ts` — `saveState` não é atômico (write em tmp + rename) e não
   tira BOM (a lição do QA #2 vale para o `visium.json` também).
2. `services/engine/engine.ts` — logs do motor são append sem rotação
   (crescem para sempre; phase 2: rotação por tamanho).
3. `services/engine/bridge.ts` — stream que termina *limpo* dispara
   `bridge.disconnected` + `resync` no reconnect (reload extra inofensivo).
4. `services/engine/bridge.ts` — `consume()` acumula `buf` sem limite se
   vier uma linha gigante sem `\n` (teórico em SSE local).
5. `core/markdown.ts` — itálico com regex simples (edge com `**` aninhado);
   tabelas sem coluna de alinhamento. Cosmético.
6. `services/artifacts/artifacts.ts` — ✅ corrigido nesta revisão:
   `readArtifact` agora exige `.html` (antes servia qualquer basename do
   diretório como text/html).
7. `services/engine/engine.ts` — `stop()` marca `managed:false` antes do
   taskkill concluir (cosmético no health).
8. `app/public/core/api.ts` — sem `accept` header nas chamadas (cosmético).

## 5. Security (OWASP baseline)

| Vetor | Estado |
|---|---|
| XSS via mensagem do modelo | ✅ escape-first (`markdown.ts`) — entidades antes das regex; fence `visium` é a única via de HTML vivo |
| XSS via cartão/artefato | ✅ iframe sandbox **sem** `allow-same-origin` (sem DOM/cookies do parent); artefato é same-origin *deliberado* (HTML do próprio usuário, design §8.7) |
| Injection em atributos (links) | ✅ scheme restrito a `http(s)`, `"` escapado, `rel="noopener noreferrer"` |
| Path traversal (static) | ✅ `normalize` + `startsWith(dir + sep)` pós-decode |
| Path traversal (artefatos) | ✅ `basename` + (novo) extensão `.html` |
| Path traversal (skills toggle) | ✅ `safeName` (sem separadores, sem `.`/`..`) |
| SSRF-ish (registro de provider) | ⚠️ aceito: URL arbitrary por design (single-user local; o próprio app é a ameaça) |
| DoS por body | ✅ `readBody` 2MB |
| Segredos | ⚠️ senha do motor em Basic header local + logs append (aceito, documentado); apiKey de provider no config do motor (padrão do OpenCode) |
| Auth | ✅ Basic no motor; app sem auth por design (localhost single-user — documentado) |
| Clickjacking do painel de artefato | ⚠️ overlay full-screen do próprio app; frame interno é same-origin intencional |

## 6. Pontos fortes (merecem registro)

- **Readiness por assinatura estável** (2 amostras idênticas de
  providers+modelos) em vez de sleep fixo — absorve a materialização
  assíncrona do motor sem adivinhar tempo.
- **Camada anti-experimental** (§8.10): shapes vivos do motor num só arquivo
  por domínio; o renderer nunca toca o motor diretamente.
- **Bridge SSE**: uma assinatura upstream → fan-out N abas + sintéticos
  `bridge.*` + resync por gap. Elegante e barato.
- **Toggle de skills físico** (move pasta): não depende de forma nenhuma de
  config do motor — funciona com o que o motor souber ou não.
- **Markdown escape-first** com placeholder `\u0000F<n>\u0000` para cercas:
  textbook.
- **QA com proveniência** (`docs/qa/README.md`): medido × editorial separado;
  4 bugs com causa raiz e correção no mesmo commit.

## 7. Perguntas para o autor

1. Rotação de log do motor (tamanho? dias?) — phase 2 ou agora?
2. `VISIUM_ENGINE_EXE` cobre outro install do OpenCode? (testar com shim
   alternativo quando houver segundo install.)
3. Artefato same-origin é definitivo ou phase 2 quer sandbox+bridge?
   (Hoje: definitivo por design.)

## 8. Veredito

**Approve** — 4 Majors: 3 corrigidos nesta revisão (timeout, repoll-form,
BodyParseError) + 1 anotado (generation token, phase 2). 0 critical.
Minors viram backlog de phase 2.

---

*Revisão: 27/12/2026, skill `code-reviewer` (workflow completo: contexto →
estrutura → detalhes → segurança → veredito). Diff: 8 commits, ~4.500 LOC.*