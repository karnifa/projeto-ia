# Visium — Pre-Mortem do plano

> the-fool, modo pre-mortem (padrão do workspace para planos de design), rodado
> 27/12/2026 **antes** da implementação, contra `plano-implementacao.md` +
> `01-design.md`.

## Tese (steelmanned)

Visium v1 é um **plano de controle sobre um OpenCode dedicado**: servidor Visium
(Node 26, TS nativo, zero dependências) que sobe/gerencia `opencode serve`
privado (config `opencode/`, cérebro `workspace/`), frontend vanilla TS sem
bundler com skins plugáveis (tokens + CSS), respostas ricas por escada (fence →
iframe; artefato → cartão), cartão de permissão no loop, providers múltiplos com
seletor de ativo — entregue somente após o gate de QA visual completo (§14).

---

## Failure Narratives

### 1. Vazamento de isolamento entre os dois OpenCodes — Prob: Média-Alta | Impacto: Alta

Primeiro dia de uso real. O `opencode serve --port 4311` sobe **anexado ao
background service** em vez de privado (ou o `OPENCODE_CONFIG_DIR` não reaches o
child no Windows), e dados de sessão/credenciais ficam no data dir global sem
isolar por config dir. O Visium lista os providers do diário — ou o diário passa
a listar os do Visium; o autor deleta um provider pela UI e quebra o OpenCode do
TUI. Descobre-se quando `/api/info` na 4311 reporta o **mesmo pid** do serviço
compartilhado — tarde, depois das primeiras escritas.

**Cadeia:** config/credenciais misturam → anti-goal #4 violado (a bolha não é
bolha) → confiança no "cérebro dedicado" morre; retrabalho = plumbing de data dir
por processo + limpeza do que misturou.

**Sinal de alerta:** pid/urls do `/api/info` iguais nos dois ports; provider
"estranho" aparecendo na lista do motor privado.

**Mitigação:** spike F0 é **porta de entrada** (nada de feature antes); testar com
`--standalone` se `serve` colidir; provider-semente do dedicated escrito do zero
(só o bloco basalt, não cópia do config diário); verificar onde auth.json/sessões
moram antes e depois de escrever via 4311; isolar data dir por env do child se
precisar. Esforço: baixo-médio · corta o risco em ~80%.

### 2. Motor ao vivo vs. docs: eventos, permissões e descoberta — Prob: Alta | Impacto: Alta

O motor é 2.5.0 e metade da API é *experimental*. Na hora H: shapes de evento
diferem da referência; `permission.asked` não dispara como esperado (ou dispara e
ninguém renderiza → turno congelado em silêncio); o basalt em
`127.0.0.1:8090/v1` não expõe `/v1/models` (o config diário lista os 4 modelos
com `modelID` explícito — descoberta vazia na primeira tentativa de cadastro);
fence parser engasga com HTML aninhado/backticks.

**Cadeia:** chat renderiza meio-fio/stuck → usuário recarrega → caminho de resync
exercita mais bugs → "chat instável" vira a definição do app; cadastro de provider
parece quebrado → promessa "o mais simples possível" morre no primeiro uso.

**Sinal de alerta:** shapes capturados no F0 diferirem da doc; 404 no
`/v1/models` do basalt.

**Mitigação:** F0 captura **shapes reais** (prompt vivo + evento + permissão +
`/v1/models` do basalt) antes de codar; parser de fence é função pura com
fixtures; resync por releitura de mensagens (já spec §8.9.2); provider service
ganha **fallback de modelo manual** (ID digitado) além da descoberta; busy/idle
derivado de `session.execution.*` + reconciliação com releitura. Esforço: baixo ·
corta ~70%.

### 3. TS nativo no Node 26: onde o strip quebra — Prob: Média | Impacto: Média-Alta

O type stripping só aceita **sintaxe apagável** (sem `enum`, `namespace`,
parameter properties). Em algum momento entre F1 e F6 um arquivo usa uma forma
não-apagável → crash de runtime em vez de erro de build. Somam-se: transpile
on-the-fly do frontend com MIME/cache errado; launcher `.cmd` com quoting de
caminho no Windows; mismatch ESM entre server e browser.

**Cadeia:** módulo falha ao carregar → detour de debug no meio da fase →
tentação de adicionar bundler/tsc → **viola a decisão zero-build** e retrabalha o
frontend.

**Sinal de alerta:** primeiro `enum`/`namespace` que "seria só dessa vez".

**Mitigação:** F1 prova o caminho exato de ponta a ponta (server `.ts` + módulo
`.ts` no browser) antes de qualquer feature; convenção "só sintaxe apagável"
escrita no `workspace/AGENTS.md` e no `02-arquitetura.md`; launcher testado em
`cmd` real; fallback declarado: frontend em JS puro se o strip do browser
missestar (decisão registrada, não improvisada). Esforço: baixo · corta ~75%.

### 4. Vazamento do contrato de skin (core guardando identidade) — Prob: Média | Impacto: Alta

Durante F4–F6, cansaço e pressa: "só desse vez" um hex hardcoded no CSS
estrutural, um px de raio solto, uma sombra direta. Em F7, 40% da identidade já
mora no core; a troca de skin só muda metade; o catálogo de tokens nasceu fino
demais (sem glow/textura) e a `neon-minimal` não se expressa — uma segunda skin
exigiria mexer no core.

**Cadeia:** skins parciais → `03-skins.md` vira mentira ("peça uma skin e nada
quebra" morre) → o autor edita CSS do core na mão → acoplamento skin/código →
toda skin futura é mudança de código (anti-goal #1).

**Sinal de alerta:** grep de `#[0-9a-fA-F]{3,6}` em `app/public/styles/`
retornando algo.

**Mitigação:** **catálogo de tokens definido no F1** e consumido desde o dia 1
(já no plano); core CSS = layout apenas, revisado por grep a cada fase; o gate
F9 inclui **troca de skin com skin de teste descartável** construída só lendo
`03-skins.md` (prova estrutural do contrato); `skins/_template/` nasce no F7 e é
usado como base da skin de teste. Esforço: baixo · corta ~85%.

### 5. Dez fases e o gate de QA sendo comprimido — Prob: Média-Alta | Impacto: Média-Alta

O embalo dos painéis (F6: MCP/skills/agentes rendem mais que estimado),
cansaço no fim, e o F9 começa a virar "screenshots só, navegação pra depois". Ou
cartão de permissão + forms + artefatos + skins disputam a atenção do renderer e
um deles sai pela metade.

**Cadeia:** F9 comprimido → entrega sem o "provar" do autor → primeiro uso real
acha trava/bug na praça → custo de confiança.

**Sinal de alerta:** verificação de fase pulada "porque é pequena"; plano sendo
remexido no meio.

**Mitigação:** commit + entrada de CHANGELOG **por fase** (estado parcial fica
honesto); critério de parada fixo no plano (só parar após F10); **ordem de corte
pré-declarada**: se o tempo apertar, corta-se escopo (agentes read-only, forms
depois) — nunca QA; cada fase tem ✅ obrigatório. Esforço: ~zero (disciplina) ·
corta ~60%.

---

## Sinais de alerta (consolidado)

| Sinal | Falha que prevê | Quando checar |
|---|---|---|
| `/api/info`:4311 com pid do serviço compartilhado | #1 | F0, todo spawn |
| Shape de evento/permissão ≠ referência da doc | #2 | F0 |
| 404 em `http://127.0.0.1:8090/v1/models` | #2 | F0 |
| `enum`/`namespace` surgindo num `.ts` | #3 | toda fase |
| Hex/px solto em `app/public/styles/` (grep) | #4 | toda fase |
| Verificação de fase pulada | #5 | toda fase |

## Mitigação consolidada

| # | Falha | Mitigação-chave | Esforço | Corta o risco |
|---|---|---|---|---|
| 1 | Isolamento | F0 como porta + `--standalone` + config do zero + data dir por env | Baixo-médio | ~80% |
| 2 | Motor ao vivo | Shapes capturados vivos + fixtures do parser + fallback manual de modelo | Baixo | ~70% |
| 3 | TS nativo | F1 prova o caminho + convenção apagável + fallback JS declarado | Baixo | ~75% |
| 4 | Contrato de skin | Catálogo no F1 + grep por fase + skin de teste no gate | Baixo | ~85% |
| 5 | Compressão do QA | Commit por fase + ordem de corte pré-declarada (corta escopo, nunca QA) | ~Zero | ~60% |

## Inversion Check

**O que garantiria o fracasso:** (1) codar features antes do spike; (2) estilizar
o core com valores soltos; (3) comprimir o QA no fim.
**Existem agora?** Não — as três condições são exatamente o que o plano já
invert: F0 antes de tudo, catálogo de tokens no F1, critério de parada após F10
com ordem de corte que preserva o QA.
