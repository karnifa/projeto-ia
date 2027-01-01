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
- **Python 3.12** e ambiente `audio/.venv` para ditado offline e proteção de
  encerramento no Windows. [Instalação e uso do ditado](audio/README.md).

## Rodar

```
Start-Visium.cmd        ← o botão (ou: npm start / npm run dev)
```

Abre em `http://127.0.0.1` (porta 80). Na primeira volta o motor leva **~40–50 s**
para materializar providers (o chip "motor: …" no header mostra o estado).
Ctrl+C no console derruba app + motor juntos.

O **ditado offline** inicia no mesmo terminal. Segure **Ctrl direito** para falar
e solte para inserir no campo selecionado. Em Configurações → Ditado offline,
você pode desativar ou tentar novamente. Fechar o terminal ou usar Ctrl+C encerra
app, motor e ditado juntos. O estado aparece acima do campo de mensagem.

### Acesso pela rede

O app escuta em `0.0.0.0:80` — na URL de qualquer aparelho da rede:

- **`http://visium`** — Windows resolve o nome puro via LLMNR/NetBIOS depois
  que o PC se chama `visium` (Configurações > Sistema > Renomear este PC, ou
  `Rename-Computer -NewName visium -Restart` no PowerShell admin).
- **`http://visium.local`** — mDNS embutido: o Visium responde no grupo
  224.0.0.251:5353 com o próprio IP. Zero config (Windows/Apple resolvem
  `.local` nativo); funciona mesmo antes do rename. `VISIUM_MDNS_NAME` troca
  o nome.
- **`http://<ip-do-pc>`** — o boot loga (`[visium] rede: …`). O IP é DHCP e
  pode mudar — fixe uma reservation no roteador se for caso.

Firewall: `node.exe` precisa de regra de entrada TCP/UDP (as do instalador
cobrem; no primeiro bind 0.0.0.0 o Windows pode mostrar o alerta — **permita**).
Local-only de volta: `host: "127.0.0.1"` em `data/visium.json` ou
`VISIUM_HOST=127.0.0.1`. Porta: o `Start-Visium.cmd` fixa `VISIUM_PORT=80`
(override do estado — cada mensagem do chat reescreve `data/visium.json`).
O motor (4311) continua em loopback — só o app fala com ele.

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
| [docs/13-ajustes-leitura-voz.md](docs/13-ajustes-leitura-voz.md) | registro dos ajustes de voz, resumo, textos curtos, configurações e testes |
| `docs/plano-implementacao.md` | fases F0–F10 |
| `CHANGELOG.md` | o que mudou em cada fase |

## Agentes personalizados

Em **Agentes → Novo agente**, preencha o identificador (por exemplo, `revisor`), a descrição, o modo e as instruções. Clique em **Criar agente**. O motor recarrega a configuração e o painel confirma o cadastro. [Ver formulário](docs/qa/agente-criar.png).

- **Principal** conduz uma conversa. Clique em **Conversar** ou comece uma nova mensagem com `@revisor` e o texto.
- **Subagente** recebe tarefas delegadas por outro agente.
- **Principal e subagente** aceita as duas formas de uso.

O identificador fica fixo após criar. Para atualizar as instruções, abra **Editar** e teste em uma nova conversa. **Excluir** pede confirmação e mantém o histórico. Os agentes personalizados são locais deste workspace e ficam em `workspace/.opencode/opencode.json`, fora do Git. Agentes nativos aparecem apenas para consulta. [Edição no celular](docs/qa/agente-editar-mobile.png) · [Resposta após reiniciar](docs/qa/agente-resposta.png).

## Testes de interface

Veja os [12 cenários com capturas e instruções para rodar a suíte](docs/08-cenarios.md). A aplicação usa apenas Node e OpenCode em execução. O Playwright é usado nos testes de navegador.

## Fluxo rápido

1. **Providers** → cadastre uma URL (`http://127.0.0.1:1234/v1` = LM Studio;
   chave opcional) → **Ativar**.
2. **Novo plano** → descreva sua ideia para o agente Plan. Responda às perguntas na tela e confira as decisões no histórico. [Exemplo e testes](docs/07-planejamento.md).
   **Nova conversa** → converse; o modelo sai no seletor do header.
   A sessão nasce na primeira mensagem (lazy).
3. **Agentes** → digite `@` no composer para o autocomplete
   (`@plan …` numa conversa nova = o agente executa a conversa; numa aberta =
   anexo ao turno). Subagentes também rodam sozinhos via `task()`.
4. Peça algo rich: *"responda com um cartão `visium` mostrando X"* →
   iframe sandbox com a skin; páginas inteiras viram **artefatos**
   (`workspace/artifacts/*.html`) abertos em painel.
5. **Perguntas** → quando o modelo usa a tool `question`, um card com as
   opções (escolha única, múltipla ou resposta livre) aparece acima do composer; responda e o
   turno continua.
6. **Strip no header** (sempre visível) → pedidos, tempo e tokens da
   conversa; durante o turno mostra **tokens ao vivo + tok/s** (rate real,
   calibrado por step — spec do footer do TUI). Clique → detalhes (TTFT,
   entrada/cache, skills totais + da chamada atual). Cada mensagem encerra
   com footer próprio: `agente · modelo · duração · tok/s · tokens` + skills.
   A tool `question` mostra card com opções **e** o Q&A fica no transcript.
7. **Skills** → solte `workspace/.opencode/skills/<nome>/SKILL.md` → aparece
   na lista. Use **Desativar** e **Reativar** para mover a pasta entre skills e skills-disabled.
8. **Config** → auto-aprovar tudo, trocar skin, ver o motor.

## Notas

- **Senha do motor**: rotativa, parseada do stdout — nada pra configurar.
- **Encerrar o Visium**: pelo `Start-Visium.cmd` o Ctrl+C derruba app + motor
  juntos (o motor é filho do app). Headless, mate a árvore da porta:
  `Get-NetTCPConnection -LocalPort 80 -State Listen | Select -Expand OwningProcess -Unique | ForEach { taskkill /PID $_ /T /F }`
  — e a **regra é: sempre encerrar após tarefas/sessões de teste** (o app
  headless sobe com `Win32_Process Create`, senão morre junto com o shell).
- **Leaks conhecidos** (aceitos com visibilidade): `Documents/opencode.json`
  ancestral entra no config (providers = benefício, 8 MCPs = imposto, tudo
  visível no painel MCPs); `~/.agents/skills` home-level aparece como
  skill "global". Details: `docs/02-arquitetura.md` Parte I.
- **Dados**: sessões/db do motor em `data/opencode/` (XDG isolado);
  estado do app em `data/visium.json`.


## Acompanhamento por IA e voz

O Visium inicia um agente local leve em CPU junto com o motor principal. Em Configuracoes, escolha entre Qwen2.5 1.5B, Qwen3 0.6B e Qwen3 1.7B, e selecione uma voz Kokoro ou Qwen3-TTS. Os pesos, o runtime llama.cpp, os ambientes Python da voz e os caches Hugging Face ficam em `models/`, `runtime/` e `audio/voices/` dentro deste projeto. As escolhas ficam em `data/visium.json`. Fechar o terminal do Visium encerra os processos filhos.

Os pacotes locais de voz e seus pesos nao entram no Git. Para reinstalar os tres modelos de acompanhamento e o runtime: `py -3 tools/download_companion.py`. As vozes foram copiadas dos ambientes locais ja instalados nesta maquina.

Em **Configurações → Voz do acompanhamento → O que você quer ouvir?**, escolha
**Resumo** (padrão: novidades e resultado final resumidos pelo modelo local) ou
**Texto integral** (todas as mensagens públicas, lidas quando cada bloco termina).
A leitura remove a marcação visual de Markdown; na opção integral, mantém o
conteúdo de código e tabelas. O texto original do chat permanece intacto.
Mesmo no modo Resumo, mensagens completas de até 60 palavras e 400 caracteres
(medidos após remover a formatação) são lidas na íntegra, sem consultar o modelo
de resumo e sem repetir a leitura ao encerrar o turno.

Na sessão, **Preparando voz… / Falando…** indica a atividade e o botão
**Parar fala** interrompe síntese ou reprodução e silencia o restante daquele
turno, sem cancelar a tarefa. Uma nova solicitação reativa a voz. Se outra
conversa estiver falando, a indicação identifica essa situação e permite pará-la.
O áudio é reproduzido no PC que executa o Visium.

Verificação: `npm run test:speech` e `npm run test:ui`. O teste
`node tests/speech-live.mjs` usa o modelo local e reproduz voz real, verificando
resumo, interrupção e nova fala; não depende do OpenCode ou do Basalt.
