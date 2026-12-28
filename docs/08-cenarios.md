# Mais cenários no Visium

A rodada de 27/12/2026 deixou 12 conversas na barra lateral. O motor dedicado gerou as respostas com Qwen4. Os 17 envios e as oito respostas a perguntas foram conferidos depois de reiniciar a aplicação. Use o lápis ao lado de um título para renomear uma conversa.

[Ver o histórico com as duas rodadas de planejamento](qa/cenarios-historico.png)

| Conversa | O que foi verificado |
| --- | --- |
| Exposição de fotos · Plan | Na segunda rodada, a pergunta sobre montagem usou a escolha de fotografia da primeira. [Tela de resposta](qa/cenarios-exposicao.png). |
| Oficina de fotografia | O Plan considerou local e data já definidos. Duas respostas parciais voltaram após recarregar a página. A terceira definiu a duração em 90 minutos. |
| Horta na varanda | Duas escolhas e um complemento digitado chegaram juntos ao motor. Clique duplo enviou apenas um pedido. [Tela estreita](qa/cenarios-horta.png). |
| Plano de xadrez | Quatro encontros em tabela, sem rodada de perguntas. Uma segunda mensagem pediu a correção de um erro do modelo sobre vitória no xadrez. |
| Meta de leitura | Os botões mudaram a contagem de 4 para 5, 6, 5 e 4 livros. [Cartão](qa/cenarios-cartao.png). |
| Agenda interativa | As três caixas de seleção atualizaram o indicador. Esc fechou o painel mesmo com foco interno. [Agenda](qa/cenarios-agenda.png). |
| Estoque da cafeteria | A simulação manteve o contexto e calculou duas unidades de café e duas de chá para reposição. O motor gravou o estoque inicial em `workspace/data/estoque.json`. |
| Agente Explore | O subagente retornou ao chat com os formatos de resposta do Visium. A sessão auxiliar não apareceu como conversa separada. |
| Código e símbolos | Blocos de código, aspas, acentos, moeda, emoji e sinais de comparação. |
| Permissões no terminal | O motor pediu autorização para `echo Visium` somente nesta sessão de teste. Uma recusa e duas aprovações pontuais, incluindo recarga com o pedido em aberto. [Cartão de permissão](qa/cenarios-permissao.png). |
| Versão do Node.js | A ferramenta retornou v26.13.0. Pedi uma correção para a comparação incorreta de versões menores feita pelo modelo. |
| Skill de exemplo | A leitura de SKILL.md apareceu na atividade e nas estatísticas da conversa. |

## Cobertura e limites

As conversas foram geradas no Chromium. Chromium, Firefox e WebKit reabriram as 12 conversas locais, verificaram 17 mensagens do usuário e oito respostas do formulário, interagiram com o cartão e o artefato e renderizaram o código. Nenhum erro de página foi registrado nessa verificação. As respostas da IA podem conter erros e os exemplos preservam também os pedidos de correção.

O aviso **Responder** identifica conversas com perguntas pendentes. O navegador guarda textos e respostas parciais em `sessionStorage` na aba atual. Se o armazenamento estiver bloqueado, os rascunhos permanecem apenas na memória durante a navegação. Após envio bem-sucedido, o formulário deixa de guardar o rascunho. O histórico do motor continua contendo as respostas enviadas.

A aprovação permanente foi simulada na rodada anterior. A rodada atual não concedeu aprovação permanente. Não foram testados dispositivos físicos, todos os modelos, autenticação de serviços externos ou falhas de infraestrutura fora da máquina.

## Repetir a suíte isolada

A suíte em `tests/interface.test.mjs` abre a interface servida localmente em porta temporária e intercepta a API com dados de teste. Ela não liga o OpenCode nem acessa as conversas reais. Os cinco grupos cobrem validação, alternância e recarga, falha de envio com recuperação em 390 px e rascunhos com erros de criação e cancelamento de exclusão, além do cadastro e uso de agentes personalizados.

O Playwright é dependência de desenvolvimento. Para preparar uma nova instalação e executar pelo PowerShell, use os comandos abaixo.

```powershell
npm ci
npx playwright-core install chromium firefox webkit
$env:VISIUM_SHOW = '1'
foreach ($browser in 'chromium', 'firefox', 'webkit') {
  $env:VISIUM_BROWSER = $browser
  npm run test:ui
  if ($LASTEXITCODE -ne 0) { throw "Falha em $browser" }
}
```

Sem as variáveis de ambiente, `npm run test:ui` usa Chromium em segundo plano. O uso normal pelo Start-Visium.cmd continua sem instalação de pacotes.
