# Planejamento guiado e verificação da interface

## Como usar

Clique em **Novo plano** e descreva o objetivo, o que já está decidido e as restrições. Uma conversa nova usa o agente Plan desde o primeiro envio. Também é possível começar com `@plan` em uma conversa nova. Em uma conversa existente, a menção adiciona contexto ao turno e mantém o agente da sessão.

O agente recebe instruções para perguntar em rodadas curtas e adaptar as próximas perguntas às respostas. As perguntas e o número de rodadas dependem do modelo e do suporte à ferramenta `question`. Se os requisitos já estiverem claros, ele pode apresentar o plano diretamente.

- Nos campos de escolha única, digitar substitui a opção marcada e marcar uma opção limpa o texto.
- Na escolha múltipla, o texto complementa as opções. Use o campo livre para delegar uma decisão ao agente.
- O rodapé mostra quantas perguntas foram respondidas. Ao tentar enviar sem completar a rodada, a tela leva à primeira pendência.
- É possível alternar entre conversas na mesma aba sem perder o formulário em edição. Quando o armazenamento da aba está disponível, recarregar também restaura as respostas parciais. Veja a [rodada seguinte de testes](08-cenarios.md).

## Teste com o motor real

No Chromium, com OpenCode 2.5.0 e Qwen4, pedi um plano para uma feira de livros no bairro. O agente apresentou três perguntas sobre público, espaço e data. Escolhi famílias com crianças, centro comunitário e sábado das 9h às 12h. A rodada seguinte tratou de livros, equipe e orçamento. Marquei doação e troca, selecionei a faixa de cinco a dez voluntários e digitei o limite de R$ 450. O histórico mostrou as seis respostas após recarregar. A tabela do plano fechou em R$ 450.

[Primeira rodada no computador](qa/plan-desktop.png) · [Segunda rodada em 390 × 844](qa/plan-mobile.png) · [Decisões no histórico](qa/plan-historico.png) · [Orçamento e verificações](qa/plan-resultado.png)

Também testei o planejamento de um site e de um aplicativo de receitas. A seleção múltipla e o texto complementar chegaram juntos ao modelo. No aplicativo de receitas, a troca de conversa manteve três respostas e o plano incorporou o prazo informado.

## Roteiro de regressão

| Fluxo | Verificação realizada |
| --- | --- |
| Conversas | Criação, envio, resposta em streaming, alternância, recarga, exclusão confirmada de sessões de teste e retorno ao histórico anterior. |
| Agentes e modelos | Autocomplete com Tab, fechamento com Esc, menção sem mensagem, botão Novo plano e persistência do modelo escolhido antes da criação. |
| Respostas | Estatísticas, cartão HTML, abertura e fechamento de artefato após recarregar. |
| Tela estreita | Navegação pelos cinco painéis e pelo chat em viewport de 390 px. A tabela larga rola dentro da mensagem. |
| Configuração isolada | Cadastro manual e ativação de provider local de teste, troca de skin e aprovação automática ligada e desligada. |
| Integrações isoladas | Cadastro, desconexão, reconexão e remoção de um MCP local de teste. Desativação e reativação da skill spike-test. |
| Falhas simuladas no navegador | HTTP 503 na criação e no envio de respostas. Texto preservado e reenvio do formulário ao motor real. |
| Permissões simuladas no navegador | Aprovar, Sempre e Recusar enviaram respectivamente once, always e reject. A ação real de leitura não exigiu autorização do motor. |

A emulação de largura não cobre teclado virtual de aparelho físico. Os testes de integração usaram uma cópia temporária com portas e configuração próprias. Não incluíram autenticação em providers externos, conexão com MCP remoto nem todos os modelos disponíveis.
