# Visium

> O plano de controle web do seu OpenCode dedicado — conversas em abas,
> providers por URL, skills/MCPs/agentes pela UI, respostas HTML-rich e
> skins plugáveis. Local, single-user, zero dependências.

![Visium](docs/qa/hero.png)

## O que é

Um **OpenCode dedicado** roda ao lado do seu diário (porta 4311, config
própria, brain próprio em `workspace/`). O Visium é a casca sobre ele:
cada conversa é uma sessão do motor com streaming ao vivo, cartões rich
(iframe sandbox), detecção de artefatos, cartões de permissão, cadastro de
providers (Basalt, LM Studio, Ollama, qualquer openai-compatible) e cinco
painéis de controle. O visual inteiro é dirigido por **tokens** — a skin
`neon-minimal` é só um exemplo (guia: `docs/03-skins.md`).

## Requisitos

- **Node ≥ 22.18** (roda TypeScript nativo — sem build, sem npm install)
- **OpenCode CLI** instalado (`npm i -g @opencode-ai/opencode` ou equivalente
  — o app chama o `opencode.exe` de `%APPDATA%\npm\node_modules\@opencode\cli\bin`)
- Windows (testado); a lógica é multiplataforma, o launcher é `.cmd`

## Rodar

```
Start-Visium.cmd        ← o botão (ou: npm start / npm run dev)
```

Abre em `http://127.0.0.1:4310`. Na primeira volta o motor leva **~40–50 s**
para materializar providers (o chip "motor: …" no header mostra o estado).
Ctrl+C no console derruba app + motor juntos.

## Estrutura

```
visium/
├── Start-Visium.cmd      o botão
├── app/
│   ├── server/           app Visium (routes → controllers → services)
│   └── public/           frontend (core/*.ts stripados no server)
├── opencode/             config do motor dedicado (opencode.json)
├── workspace/            cwd do motor = o brain (AGENTS.md, artifacts/,
│                         .opencode/skills/ ← drop-in)
├── skins/                neon-minimal + _template (contrato de tokens)
├── data/                 visium.json (estado) + logs/ + opencode/ (XDG)
├── design-system/        origem dos tokens (AI-Native UI)
└── docs/                 00-ideia · 01-design · 02-arquitetura · 03-skins
```

## Documentação

| Doc | Conteúdo |
|---|---|
| `docs/00-ideia.md` | a ideia e as decisões de produto |
| `docs/01-design.md` | design aprovado (contratos §8, QA gate §14) |
| `docs/02-arquitetura.md` | Parte I: spike F0 · Parte II: arquitetura final |
| `docs/03-skins.md` | criar skins (token catalog + mecânica) |
| `docs/04-code-review.md` | review frio F10 (0 critical, 4 major, backlog) |
| `docs/05-relatorio-final.md` | relatório consolidado v0.1.0 |
| `docs/06-registro.md` | **o registro do autor**: tudo que foi pedido e tudo que foi feito, com commits e evidências |
| `docs/plano-implementacao.md` | fases F0–F10 |
| `CHANGELOG.md` | o que mudou em cada fase |

## Fluxo rápido

1. **Providers** → cadastre uma URL (`http://127.0.0.1:1234/v1` = LM Studio;
   chave opcional) → **Ativar**.
2. **Nova conversa** → converse; o modelo sai no seletor do header.
   A sessão nasce na primeira mensagem (lazy).
3. **Agentes** → digite `@` no composer para o autocomplete
   (`@plan …` numa conversa nova = o agente executa a conversa; numa aberta =
   anexo ao turno). Subagentes também rodam sozinhos via `task()`.
4. Peça algo rich: *"responda com um cartão `visium` mostrando X"* →
   iframe sandbox com a skin; páginas inteiras viram **artefatos**
   (`workspace/artifacts/*.html`) abertos em painel.
5. **Perguntas** → quando o modelo usa a tool `question`, um card com as
   opções (radio + resposta livre) aparece acima do composer; responda e o
   turno continua.
6. **Strip no header** (sempre visível) → pedidos, tempo e tokens da
   conversa; durante o turno mostra **tokens ao vivo + tok/s** (rate real,
   calibrado por step — spec do footer do TUI). Clique → detalhes (TTFT,
   entrada/cache, skills totais + da chamada atual). Cada mensagem encerra
   com footer próprio: `agente · modelo · duração · tok/s · tokens` + skills.
   A tool `question` mostra card com opções **e** o Q&A fica no transcript.
7. **Skills** → solte `workspace/.opencode/skills/<nome>/SKILL.md` → aparece
   na lista (toggle = mover/desmover pasta).
8. **Config** → auto-aprovar tudo, trocar skin, ver o motor.

## Notas

- **Senha do motor**: rotativa, parseada do stdout — nada pra configurar.
- **Encerrar o Visium**: pelo `Start-Visium.cmd` o Ctrl+C derruba app + motor
  juntos (o motor é filho do app). Headless, mate a árvore da porta:
  `Get-NetTCPConnection -LocalPort 4310 -State Listen | Select -Expand OwningProcess -Unique | ForEach { taskkill /PID $_ /T /F }`
  — e a **regra é: sempre encerrar após tarefas/sessões de teste** (o app
  headless sobe com `Win32_Process Create`, senão morre junto com o shell).
- **Leaks conhecidos** (aceitos com visibilidade): `Documents/opencode.json`
  ancestral entra no config (providers = benefício, 8 MCPs = imposto, tudo
  visível no painel MCPs); `~/.agents/skills` home-level aparece como
  skill "global". Details: `docs/02-arquitetura.md` Parte I.
- **Dados**: sessões/db do motor em `data/opencode/` (XDG isolado);
  estado do app em `data/visium.json`.