# Leitura por voz: resumo, texto integral e interrupção

Atualização de 2027-01-01, sobre a integração descrita em `12-contexto-retomada-agente-e-voz.md`.

## Pedidos atendidos

1. Escolher entre ouvir resumos e ouvir o texto integral.
2. Parar a fala pela tela da sessão sem interromper a tarefa principal.
3. Evitar a leitura dos símbolos de formatação e comentários fora de ordem.
4. Ler mensagens pequenas na íntegra mesmo com o resumo ativado.
5. Corrigir o visual das configurações e o status desatualizado de carregamento.
6. Encerrar o Visium e seus processos após qualquer teste.

## Comportamento

- `speechMode` persiste em `data/visium.json`: `summary` (padrão para instalações existentes) ou `full`.
- Configurações → Voz do acompanhamento → O que você quer ouvir? permite escolher o modo.
- Resumo acompanha textos públicos parciais e eventos de ferramentas, com intervalo mínimo de 12 segundos. A resposta final também passa pelo modelo local.
- Exceção para mensagens curtas: até 60 palavras e 400 caracteres após a limpeza da formatação. São lidas na íntegra ao terminar o bloco, sem inferência nem repetição no fim do turno. Prefixos curtos de mensagens ainda em streaming aguardam a conclusão ou crescimento; eventos internos de ferramentas continuam usando o narrador. Uma nova síntese preserva essas mensagens completas que ainda aguardam na fila de voz.
- Respostas longas são divididas e resumidas em etapas, incluindo o fim do texto. Uma resposta pouco condensada recebe até duas tentativas adicionais. Falha aparece no status; não há fallback para ler o original inteiro no modo resumo.
- Texto integral lê cada bloco público quando ele termina, sem repetir tudo ao encerrar o turno e sem o antigo limite de 20 blocos.
- Markdown é convertido para texto falável. No modo integral, conteúdo de código é preservado e tabelas têm suas células separadas; marcação visual não é pronunciada. O chat original não é alterado.
- Preparando voz / Falando e Parar fala aparecem na tela da sessão. O botão interrompe síntese ou reprodução e silencia o restante daquele turno. O motor principal continua trabalhando; uma nova solicitação reativa a voz.
- Uma nova execução assume a saída de voz e cancela a fala anterior. A interface indica quando a voz pertence a outra conversa e permite pará-la. Comentários são guardados separadamente por sessão e não são sobrescritos pelo polling de saúde.

## Implementação

- `companion.ts`: identidade de turno, cancelamento, fila de inferência serial, descarte de respostas antigas, resumo incremental e final.
- `speech-text.ts`: limpeza da apresentação e divisão de texto sem cortar o fim de respostas longas.
- `voice.ts` / `voice.py`: protocolo por ID de pedido, estados de síntese/reprodução e interrupção do worker. Temporários de cada worker são removidos ao encerrar o processo.
- `app/public/core/voice.ts`: indicador, comentários por sessão e botão de interrupção.
- `POST /api/config/speech-mode`: `{ "mode": "summary" | "full" }`.
- `POST /api/voice/stop`: `{ "sessionId": "..." }`.
- `/api/health` inclui modo de acompanhamento, sessão da voz, atividade e fase. `voice.status` transmite as mudanças por SSE.

## Verificação

- `npm run test:speech`: formatação, blocos longos, resumo final, leitura integral, eventos parciais, cancelamento, respostas atrasadas, protocolo do worker e endpoints HTTP.
- `npm run test:ui`: preferência de leitura, persistência do comentário durante polling e interrupção na interface, inclusive em 390 px.
- `npm run test:audio` e `npm run test:unit`: regressões do ditado, encerramento de processos e Markdown.
- `node tests/speech-live.mjs`: inferência local, reprodução Kokoro, interrupção real e nova fala. `VISIUM_TEST_TEXT_ONLY=1` verifica apenas o resumo; `VISIUM_TEST_PROFILE` escolhe o modelo.
- `node tests/voice-live.mjs`: síntese/reprodução nos quatro perfis de voz.

A qualidade e a latência variam entre modelos. Os testes de resumo verificam condensação e preservação do resultado central e da pendência de um exemplo, não garantem fidelidade de qualquer resposta. Não foram alterados os pesos, os ambientes Python ou os perfis escolhidos pelo usuário.

Na primeira etapa, passaram 9 testes de fala/API, 7 de Markdown, 5 de áudio e
8 resultados da suíte de interface. Os três perfis Qwen produziram
resumos no teste real; Alex, Dora, Santa e Qwen3-TTS sintetizaram e reproduziram
fala. A interrupção durante reprodução Kokoro encerrou o worker em 4 ms no
teste, e a fala seguinte completou normalmente. O Qwen3 de 0.6B precisou das
tentativas adicionais de condensação no exemplo. Persistiram os avisos já
conhecidos de Torch e da ausência de SoX, sem impedir esses testes.

## Correção visual de Configurações

Os cartões de áudio, acompanhamento e voz ocultam erros vazios. O estado da
voz e do acompanhamento acompanha o polling de saúde; mudanças da voz também
chegam por SSE. Carregamento e prontidão aparecem em português, e erros reais
continuam visíveis até a recuperação. Seletores usam a largura do cartão, com
rótulos e descrições separados.

Verificado no Visium real em 1280 px e 390 px, com voz carregada, sem erro de
navegador ou cartões de erro vazios. A suíte de interface inclui transições de
carregamento, troca de voz, erro e recuperação sem reabrir Configurações.
Capturas em `docs/qa/config-voice-after-desktop.png` e
`docs/qa/config-voice-after-mobile.png`. O navegador de teste e a árvore do Visium
foram encerrados após a inspeção; as portas 80, 4311 e 4312 ficaram livres.

## Verificações mais recentes e retomada

- Após a exceção para textos curtos: 14 testes de fala/API passaram, incluindo
  limites de tamanho, texto parcial, ausência do modelo local, ausência de
  repetição e preservação de mensagens curtas na fila.
- Após o ajuste visual: 9 resultados da suíte de interface passaram, incluindo
  carregamento, troca de voz, erro real, recuperação e largura de 390 px.
- As verificações de sintaxe dos arquivos alterados e `git diff --check` passaram.
- Os testes reais dos três modelos e das quatro vozes foram feitos na etapa
  inicial; não foram repetidos após cada alteração de interface ou da regra de
  texto curto. Essas alterações tiveram as verificações específicas acima.
- As capturas anteriores à correção estão em `qa/config-voice-before.png`; a
  captura isolada do cartão corrigido está em `qa/config-voice-card.png`.
- A regra permanente de encerrar aplicativo, navegador de teste e processos
  auxiliares está em [AGENTS.md](../AGENTS.md).
- Para usar as alterações, abrir `Start-Visium.cmd`. Para futuras verificações,
  fechar a instância ao terminar e confirmar a liberação das portas utilizadas.

Este registro documenta alterações locais; não representa publicação nem commit.
