# 14 — Superagentes: orquestração de cadeias de agentes

Status: planejado, não implementado. Documento técnico e funcional baseado no planejamento guiado com o autor (decisões confirmadas via rodada de perguntas, §2).

## 1. Objetivo

Superagente é um orquestrador nomeado (ex.: "Desenvolvimento de página") que executa uma cadeia de agentes pré-configurados. Cada passo chama um agente com uma tarefa específica; o resultado é validado automaticamente e um grafo decide seguir, voltar ou parar — até a solução ser entregue ou os limites estourarem.

Em resumo:

- O autor cria o superagente num painel novo do Visium: nome, passos, ramificações, limite de voltas.
- Os passos referenciam agentes já cadastrados (painel Agentes) ou personas cadastradas pela ferramenta.
- A execução é automática: não há aprovação entre passos; só cartões de permissão (se a aprovação automática estiver desligada) pausam a cadeia.
- O painel mostra a timeline da execução: passos, tentativas, decisões do validador e saídas.

## 2. Decisões confirmadas

| Decisão | Escolha do autor |
| --- | --- |
| Tipo de agente | Ambos: agentes existentes (config do OpenCode) e personas cadastradas pela ferramenta |
| Ordem | Híbrida: passos fixos com ramificações (sucesso segue; falha volta ou para) |
| Validação | Automática, mista: critério mecânico quando existir; juiz IA nos demais casos |
| Limite de voltas | Configurável por superagente |
| Interface | Painel novo no Visium (criar, editar, acompanhar) |

## 3. Glossário

- **Superagente**: orquestrador nomeado com um grafo de passos.
- **Passo**: nó do grafo com um agente, uma instrução, um critério opcional e duas arestas (`onSuccess`, `onFail`).
- **Persona**: agente cadastrado pela ferramenta (reutiliza o armazenamento do painel Agentes — ver suposição A3).
- **Validador**: quem decide se o passo deu certo. Critério mecânico (`criteria.ts`) ou juiz IA (`judge.ts`).
- **Execução (run)**: uma rodada de um superagente com uma tarefa, persistida em `data/superagentes-runs/`.
- **Runner**: serviço servidor que percorre o grafo (`runner.ts`).

## 4. Modelo funcional

### 4.1 Ciclo de vida de uma execução

```mermaid
flowchart TD
  Start[POST /api/superagents/:id/runs {tarefa}] --> S1[Criar run + sessão do passo atual]
  S1 --> Exec[Agente executa o passo]
  Exec --> Val{Validador}
  Val -->|com critério mecânico| Mech[Checar critério]
  Val -->|sem critério| AI[Juiz IA decide ok/fail]
  Mech -->|ok| E1{onSuccess}
  Mech -->|fail| E2{onFail}
  AI -->|ok| E1
  AI -->|fail| E2
  E1 -->|próximo passo| S1
  E1 -->|fim| Done[Solução entregue + relatório]
  E2 -->|voltar ao passo X| Loop{tentativas do passo < limiteVoltas?}
  Loop -->|sim| S1
  Loop -->|não| Stop[Parada: limite-excedido + relatório]
```

### 4.2 Passos e ramificações

- Cada passo tem: `id`, `agente`, `instrucao`, `criterio` (opcional), `onSuccess`, `onFail`.
- Valor de aresta: `id` de outro passo (pode ir para frente ou para trás), `"fim"` (solução entregue) ou `"parar"` (parada com falha).
- O primeiro passo é o que encabeça a lista de passos. Ciclos são permitidos (é o "voltar") e são contidos pelo `limiteVoltas`.
- Validação do grafo no salvamento (§5.3).

### 4.3 Validação (mista)

1. **Critério mecânico** — se o passo tem `criterio`, o runner o aplica à saída do passo. Tipos em v1:
   - `arquivo-existe`: `{ tipo, caminho }` — caminho relativo ao `workspace/`.
   - `arquivo-conteudo`: `{ tipo, caminho, padrao }` — regex contra o conteúdo do arquivo.
   - `saida-contem`: `{ tipo, padrao }` — regex contra a última mensagem do agente.
   - **Sem tipo `comando`** (execução de comando arbitrário) em v1 — ver §10.
2. **Juiz IA** — quando não há critério: sessão própria com o agente default do motor e prompt que recebe **a tarefa da execução + resumo do passo + última mensagem truncada (~2.000 caracteres)** e devolve JSON `{ status: "ok"|"fail", motivo: string, sugestao: string }`. JSON inválido → 1 retry; persistindo, vira `fail` com anotação "juiz inconclusivo".
   - Modelo: usa o default das sessões (suposição A4).
   - `motivo` e `sugestao` aparecem na timeline da execução (a sugestão alimenta a fase 2, quando o juiz puder propor persona nova).

### 4.4 Limites

- `limiteVoltas` (por superagente, padrão 3): máximo de tentativas do mesmo passo (tentativa = 1 + número de voltas). Estourou → run para com status `parada`, motivo `limite-voltas`, com relatório.
- Teto global: constante `MAX_PASSOS_POR_EXECUCAO = 30` no código (v1). Conta passos executados somando todas as tentativas; estourou → para com motivo `teto-global`.
- Uma execução simultânea por superagente; segundo `POST .../runs` devolve 409.

### 4.5 Contexto entre passos

O motor só aceita agente na criação da sessão (provado na F10.1 — ver `app/server/controllers/sessions.ts`), então **cada tentativa é uma sessão nova** com o agente do passo. O runner monta o prompt de cada tentativa assim:

```text
[Objetivo] <nome do superagente + tarefa de entrada da execução>
[Passos anteriores] <para cada passo concluído: agente, status, decisão do validador, resumo da saída>
[Sua tarefa] <instrucao do passo>
```

- Resumo = última mensagem do passo truncada em ~2.000 caracteres + motivo do validador. Sem sumarização por IA em v1 (suposição A5).
- Cada tentativa grava seu `sessionId` na execução — o painel pode abrir a sessão como conversa.

## 5. Modelo de dados

### 5.1 Definições — `data/superagents.json`

```jsonc
{
  "superagentes": [{
    "id": "desenvolvimento-de-pagina",        // ^[a-z][a-z0-9_-]{0,63}$ (mesma regra dos agentes)
    "nome": "Desenvolvimento de página",      // ≤ 80 caracteres
    "descricao": "Cria páginas estáticas do início ao fim.",
    "tarefaPadrao": "",                        // opcional; pré-preenche o "Rodar"
    "limiteVoltas": 3,                         // inteiro 1–10
    "passos": [{
      "id": "esqueleto",
      "agente": "build",                       // id de agente existente ou persona
      "instrucao": "Crie o HTML base da página de contato.",
      "criterio": { "tipo": "arquivo-existe", "caminho": "pagina-contato/index.html" },
      "onSuccess": "conteudo",                 // id de passo | "fim" | "parar"
      "onFail": "esqueleto"                    // id de passo (voltar) | "fim" | "parar"
    }]
  }]
}
```

### 5.2 Execuções — `data/superagentes-runs/<runId>.json`

```jsonc
{
  "id": "run_20270101_abc123",
  "superagenteId": "desenvolvimento-de-pagina",
  "tarefa": "Criar página de contato com formulário.",
  "status": "executando | concluida | parada | cancelada",
  "motivoParada": "solucao-entregue | ramo-parar | limite-voltas | teto-global | agente-inexistente | erro-motor | cancelado | servidor-reiniciado",
  "definicao": { "...cópia do grafo no momento do POST..." },
  "passos": [{
    "passoId": "esqueleto",
    "tentativa": 2,
    "sessaoId": "ses_...",
    "status": "pendente | executando | ok | fail",
    "decisao": { "origem": "mecanico | ia", "status": "ok | fail", "motivo": "..." },
    "resumo": "última mensagem truncada",
    "inicio": 1893456000000,
    "fim": 1893456060000
  }],
  "passosExecutados": 7,
  "criadoEm": 1893456000000,
  "atualizadoEm": 1893456120000
}
```

O run guarda uma **cópia do grafo** (`definicao`): editar o superagente não muda execuções em andamento nem o histórico. Todo fracasso é um `parada` com `motivoParada` específico — não existe estado `erro` separado.

### 5.3 Validações no salvamento (store)

- `id` único, no padrão acima; `nome` obrigatório.
- Arestas só apontam para: ids de passos existentes, `"fim"` ou `"parar"`.
- Nenhum passo órfão: todos alcançáveis a partir do primeiro via arestas (senão, rejeitar).
- `limiteVoltas` inteiro entre 1 e 10 (padrão 3).
- Todo `agente` referenciado existe no momento do salvamento (checar via `listAgents`); se o agente for removido depois, a execução falha naquele passo com motivo `agente-inexistente` (sem quebrar a definição).
- Escrita atômica: arquivo temporário + `rename` (mesmo padrão de `app/server/services/agents/agents.ts`).

## 6. API

| Método | Rota | Função |
| --- | --- | --- |
| GET | `/api/superagents` | Lista as definições |
| POST | `/api/superagents` | Cria (validação §5.3) |
| GET | `/api/superagents/:id` | Detalhe de uma definição |
| PUT | `/api/superagents/:id` | Atualiza |
| DELETE | `/api/superagents/:id` | Remove (histórico de execuções é preservado) |
| POST | `/api/superagents/:id/runs` | Inicia execução, body `{ tarefa }` → 202 `{ runId }` |
| GET | `/api/superagents/:id/runs` | Histórico de execuções do superagente |
| GET | `/api/superagents/runs/:runId` | Detalhe de uma execução (timeline completa) |
| POST | `/api/superagents/runs/:runId/cancel` | Cancela a execução |

- Registrar `GET /api/superagents/runs/:runId` **antes** de `/api/superagents/:id` no router (o match é por ordem de declaração em `app/server/routes/api.ts`).
- Convenção MVC existente: routes → controllers → services. Criar `app/server/controllers/superagents.ts`.
- Erros no formato já usado (`fail` de `lib/http.ts`): 400 validação, 404 não encontrado, 409 execução simultânea, 502 motor indisponível.
- Progresso em tempo real via EventBridge (SSE `/api/events`) com tópico novo `superagentes`, eventos: `run-iniciada`, `passo-iniciado`, `passo-fim`, `decisao`, `run-fim`. Painel consome com o `connectEvents()` existente; fallback de polling (GET do run a cada 2 s) se o SSE cair.

## 7. Arquitetura — arquivos

### Criar

| Arquivo | Responsabilidade |
| --- | --- |
| `app/server/services/superagents/store.ts` | CRUD + validação de `data/superagents.json` (escrita atômica, padrão de `agents.ts`) |
| `app/server/services/superagents/runner.ts` | Walker do grafo: tenta passos, conta voltas, cria sessões, monta contexto, persiste runs, emite eventos |
| `app/server/services/superagents/criteria.ts` | Critérios mecânicos (`arquivo-existe`, `arquivo-conteudo`, `saida-contem`) |
| `app/server/services/superagents/judge.ts` | Juiz IA: sessão curta com prompt de saída JSON + 1 retry |
| `app/server/controllers/superagents.ts` | Controller da API (rotas → services) |
| `app/public/core/panels/superagentes.ts` | Painel do front: lista, editor, visão de execução |
| `tests/superagents.test.mjs` | Testes unitários do runner/criteria com engine falso |

### Modificar

| Arquivo | Mudança |
| --- | --- |
| `app/server/routes/api.ts` | Rotas da tabela §6 (respeitando a ordem de match) |
| `app/server/lib/context.ts` + bootstrap (`app/server/index.ts`) | Instanciar o serviço de superagentes e injetar no `AppContext` (mesmo padrão de `audio`, `companion`, `voice`) |
| `app/public/core/app.ts` | Item de sidebar "Superagentes" + troca de view registrando o painel |
| `app/public/core/styles/` | Estilos do painel seguindo os tokens `--visium-*` |
| `package.json` | Script `test:superagents` (`node --test tests/superagents.test.mjs`) |

### Ciclo de vida do runner

- O runner vive no processo do servidor Visium (não no motor). Um `run` é um loop assíncrono: passo → sessão → espera fim da resposta → valida → aresta → próximo.
- Fim da resposta do passo: o runner assina os eventos do EventBridge filtrando pelo `sessionId` da tentativa — turno concluído dispara a validação; evento de permissão pausa o passo e o cartão aparece na visão de execução (§9). Sem timeout de passo em v1: um passo travado só sai por cancelamento manual (timeout automático é fase 2).
- No boot do servidor: varrer `data/superagentes-runs/` e marcar runs `executando` como `parada`/`servidor-reiniciado` (cleanup do bootstrap).
- Cancelamento: marcar `cancelado`, abortar a sessão corrente no motor. **Endpoint de abort do motor a confirmar na implementação** — o Visium ainda não usa (`POST /api/session/{id}/abort` é o candidato provável do OpenCode); plano B: parar de acompanhar e deixar a sessão terminar sozinha (registra "cancelado" assim mesmo).

## 8. Painel (UI/UX)

### 8.1 Lista

- Cards: nome, descrição, nº de passos, status da última execução (badge).
- Ações por card: **Rodar**, **Editar**, **Excluir** (confirmação; execuções são preservadas).
- Botão **Novo superagente**.

### 8.2 Editor

- Campos: nome, descrição, tarefa padrão (opcional), `limiteVoltas` (número 1–10).
- Lista de passos ordenada, com botões ↑/↓ para reordenar (v1 sem drag-and-drop). Cada passo expansível com:
  - Seletor de agente: opções agrupadas em "Existentes" (built-in do motor) e "Personas" (locais, as que têm `instructions` no config do workspace — mesmo critério de edição do painel Agentes); carrega via `GET /api/agents`, e o cadastro de persona continua naquele painel (A3).
  - Textarea de instrução.
  - Critério (recolhido por padrão): tipo + campos conforme o tipo.
  - Arestas: dois `<select>` (`Sucesso →`, `Falha →`) com todas as opções: passos, `Fim (solução)`, `Parar`.
- Validação client-side espelhando §5.3; servidor revalida sempre.

### 8.3 Execução

- Ao clicar **Rodar**: modal/campo de tarefa (pré-preenchido com `tarefaPadrao`) → POST → abre a visão da execução.
- Timeline por passo: agente, instrução, tentativa `n/limiteVoltas`, badge do validador (mecânico/IA) + motivo, resumo da saída, link "abrir conversa" quando houver `sessaoId` (abre a sessão do run no chat-view).
- Passo atual destacado; passos pendentes acinzentados.
- Botão **Cancelar** enquanto `status = executando`.
- Relatório final: `concluida` (caminho percorrido + saída do último passo) ou `parada` com o motivo.
- Aba "Histórico": execuções anteriores com data, tarefa, status e motivo.

### 8.4 Responsivo

- Em 390 px (mesma régua dos outros painéis): timeline em coluna única, editor com passos recolhidos por padrão, tabela de histórico rolando dentro do card.

## 9. Caminhos de erro e casos de borda

| Situação | Comportamento |
| --- | --- |
| Motor fora do ar ao iniciar | POST devolve 502; nada é gravado |
| Motor cai no meio do run | Run vira `parada`/`erro-motor`. Sem retomada automática em v1 (fase 2); o autor relança |
| Servidor reinicia com run ativo | Cleanup no boot marca `parada`/`servidor-reiniciado` (§7) |
| Criação de sessão falha | 1 retry; persistindo, `parada`/`erro-motor` |
| Agente do passo foi removido | `parada`/`agente-inexistente`; demais passos e runs intactos |
| Juiz IA devolve JSON inválido | 1 retry; depois `fail` com motivo "juiz inconclusivo" |
| Passo estoura `limiteVoltas` | `parada`/`limite-voltas` + relatório com histórico de tentativas |
| Teto global de passos | `parada`/`teto-global` |
| Cancelamento | `cancelada`; passos já executados permanecem no histórico |
| Permissão pedida durante um passo | O cartão de permissão aparece na visão de execução; a cadeia pausa até responder (vez/sempre/recusar). Com "aprovar tudo" ligado (config), o run anda sem intervenção |
| Execução simultânea do mesmo superagente | 409 |
| Editar superagente com run em andamento | Run continua usando o snapshot `definicao` do POST (§5.2) |
| Excluir superagente com run em andamento | Permite; o run termina usando o snapshot. Definição some da lista |
| Caminho de critério fora do workspace | Recusar no salvamento (normalizar e checar prefixo `workspace/`) |

## 10. Permissões e segurança

- Critérios mecânicos em v1 **não executam comandos arbitrários** (sem tipo `comando`): só inspeção de arquivo e regex. Leitura restrita à pasta `workspace/`.
- Agentes dos passos rodam com o modelo de permissões padrão do motor (ask por padrão; "aprovar tudo" é global). O runner não eleva permissões sozinho.
- Sem dependências novas e sem exposição de rede nova (a API continua no servidor local existente, single-user).
- Texto da tarefa, instruções e resumos entram como **dados** nos prompts; o prompt do runner instrui o agente a executar apenas a tarefa do passo, sem tentar alterar o grafo.

## 11. Testes e verificação

### Unitários — `tests/superagents.test.mjs` (engine falso)

1. Caminho feliz: passos com arestas de sucesso chegam a `fim` → `concluida`/`solucao-entregue`.
2. Falha com volta: `onFail` aponta para passo anterior → segunda tentativa acontece.
3. `limiteVoltas` corta o loop → `parada`/`limite-voltas`.
4. Teto global de passos interrompe ciclos longos.
5. Critérios mecânicos: `arquivo-existe` ok/fail, regex de conteúdo, regex de saída.
6. Juiz: JSON válido ok/fail; JSON inválido → retry → `fail` anotado.
7. Validação de grafo: aresta inválida, passo órfão, `id` duplicado, `limiteVoltas` fora de 1–10.
8. Concorrência: segundo POST com run ativo → 409.
9. Cancelamento interrompe e marca `cancelada`.

### UI — estender `tests/interface.test.mjs`

- Painel renderiza lista, editor cria superagente, visão de execução mostra timeline; viewport 390 px.

### Smoke ao vivo

- Script seguindo as regras do AGENTS.md da raiz: limpeza em `finally`, encerrar a árvore de processos da instância, conferir portas 80/4311/4312 ao final.
- Roteiro: criar "Desenvolvimento de página" com 2–3 passos triviais (ex.: um passo gera arquivo com critério `arquivo-existe`, arestas para o fim) → rodar até `concluida`; depois forçar falha (critério impossível) para ver a volta e o limite agirem.

## 12. Fases

**v1 (este documento):** tudo acima — grafo fixo, execução sequencial, validação mista, painel completo.

**Fase 2 (futuro, não comprometido):**

- Agente novo em tempo de execução (o "D chama um agente novo" original): juiz sugere persona, autor aprova.
- Passos paralelos e convergência de ramos.
- Orçamento de tokens por execução e por passo.
- Retomada automática de runs após restart do motor.
- Timeout configurável por passo (hoje, passo travado só sai por cancelamento manual).
- Poda do histórico de `data/superagentes-runs/` (v1 guarda tudo; o arquivo cresce sem limite).
- Templates de superagentes prontos (desenvolvimento de página, caça a bugs, etc.).

## 13. Suposições (não confirmadas em perguntas — corrigir se estiverem erradas)

- **A1.** v1 é sequencial; sem paralelismo.
- **A2.** Cada tentativa é uma sessão nova (o motor só aceita agente na criação).
- **A3.** Personas reutilizam o armazenamento do painel Agentes (`workspace/.opencode/opencode.json`); efeito colateral: aparecem também no painel Agentes. Alternativa: guardar em `data/superagents.json` com CRUD próprio.
- **A4.** O juiz IA usa o modelo default das sessões.
- **A5.** Resumo entre passos por truncamento, sem sumarização por IA.
- **A6.** "Execução automática" refere-se à validação entre passos; cartões de permissão continuam valendo e pausam a cadeia quando "aprovar tudo" está desligado.
- **A7.** Sem orçamento de tokens em v1; apenas o teto global de passos.

## 14. Critérios de aceite

- [ ] Criar, editar e excluir superagente pelo painel, com validação de grafo.
- [ ] Passo seleciona agente existente ou persona.
- [ ] Run executa de ponta a ponta até `fim`, com timeline e relatório.
- [ ] Ramo de falha volta ao passo anterior e o `limiteVoltas` para o loop.
- [ ] Critério mecânico decide sem chamar o juiz.
- [ ] Juiz inconclusivo vira `fail` anotado após 1 retry.
- [ ] Cancelar interrompe o run e preserva o histórico.
- [ ] Segunda execução simultânea devolve 409.
- [ ] Restart do servidor marca runs antigos como `servidor-reiniciado`.
- [ ] Testes unitários verdes; UI ok em 390 px; smoke ao vivo com limpeza de processos e portas.