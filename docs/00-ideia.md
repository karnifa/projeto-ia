# Visium — 00 · Ideia original

> Registro da ideia como contada por Paulo em 27/12/2026, numa conversa de ideação.
> Organizada em blocos, sem perder o sentido original. As decisões que saíram dessa
> conversa estão em `01-design.md`.

## Contexto de onde a ideia nasceu

Testes de aplicativos tipo "Jarvis" (Open Jarvis e outros): você roda o app, ele
abre no navegador, pelo navegador você configura um provider — e passa a conversar
com a IA por ele.

## A ideia, em blocos

### 1 · Provider aberto e o mais simples possível

Cadastro de provider com o mínimo de fricção: colocar o **URL do provider** e ele
**vê os modelos que estão rodando lá** para selecionar. Não fechado — quisesse
usar um LLM local (LM Studio, llama.cpp), o Basalt, ou o que aparecer.

### 2 · MVC e bem modulado

O código fonte em MVC, bem modulado. O porquê: **poder acrescentar e retirar
coisas** com o tempo.

### 3 · Conversas = sessões

Gerenciar conversas. Cada conversa começa como uma **sessão do OpenCode** por
trás — como uma aba do navegador: criou uma aba, virou uma conversa. Nova
conversa = sessão nova; conversas antigas podem ser revisitadas.

### 4 · OpenCode como motor (o cérebro)

Por trás das conversas, o chat **não fala diretamente com o modelo**. O motor é o
OpenCode. Motivos declarados:

- pelo OpenCode já dá para **ver e colocar skills, MCPs e criar agentes** — e
  controlar tudo por esse mesmo sistema;
- viu um MCP novo no mercado? **pluga nele**, sem mexer no código;
- "se eu me enciper", expansível.

E mais: *"quero que ele veja tudo que a gente fala depois"* — o motor acumula,
vira o cérebro que cresce com o uso.

### 5 · v1 (o recorte inicial)

A tela; cadastrar provider; ter as conversas (cada uma = uma sessão); e, por ser
OpenCode por trás, **ver skills e MCPs** — "porque eu quero que ele faça tudo".

### 6 · Voz (cortada para depois)

Opção de voz — transcrever o que eu falar. **"Corta agora"**; fase 2.

### 7 · Documentação total

Documentar: a ideia inicial; o que foi feito; possíveis melhorias.

### 8 · Skins — visual desacoplado do código

A parte visual bem modular e **desacoplada do código fonte**, porque a ideia é
ter **skins**. Dizer assim: *"crie uma skin baseada nessa documentação"* — e a
skin se cria, sem atrapalhar nada no código. A skin precisa estar **documentada
como fazer exatamente**, para poder pedir uma skin de qualquer forma.

### 9 · Nome, primeira skin e pasta

- Nome do projeto: **Visium**.
- Primeira versão: **bem futurista e minimalista**.
- Projeto em `C:\Users\pauli\Documents\projetos\visium`.

---

## O que a conversa de ideação decidiu (resumo — detalhes em `01-design.md`)

| # | Decisão | Escolha |
|---|---------|---------|
| 1 | Topologia do motor | **OpenCode dedicado** dentro do projeto, config própria, sem misturar com o OpenCode do dia a dia |
| 2 | Profundidade das skins | **Opção A — tokens + CSS** (skin não contém comportamento; contrato à prova de quebra) |
| 3 | Stack | **Opção 1 — TypeScript full-stack no Bun**, frontend vanilla TS sem bundler |
| 4 | Respostas ricas | **Escada**: Markdown → fence ````visium` (cartão iframe) → artefatos (arquivo HTML + cartão de preview) |
| 5 | Estrutura de pastas | Estrutura rígida; raiz só com o launcher; `opencode/` (config do motor) separado de `workspace/` (cérebro) |
| 6 | Voz | Fase 2 (mapeada: a API do OpenCode já tem rotas de transcrição e voz) |
| 7 | Entrega | **QA visual + de usuário com evidência antes de dizer "pronto"** (`01-design.md` §14) |
| 8 | Permissões | Motor **pergunta por padrão** (cartão once/always/reject no chat) + switch fácil para auto-aprovar tudo |
| 9 | Skills no painel | Listar/ativar + **drop-in** (`workspace/skills/`); instalador de mercado = fase 2 |
| 10 | Cérebro | **Persistência** na v1 (sessões acumulam); recall de conversas passadas = fase 2 |
| 11 | Providers | **Múltiplos, sem lock-in**: cadastrar quantos quiser (Basalt, Ollama, LM Studio, Strata…) e selecionar o ativo |
