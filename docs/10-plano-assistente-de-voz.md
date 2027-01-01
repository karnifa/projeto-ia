# Planejamento: assistente de voz do Visium

Status: implementado; modelos, runtime, vozes e preferencias estao integrados ao Visium.

Documento complementar: [especificação técnica e modelos candidatos](11-especificacao-agente-acompanhamento.md), com contratos, estrutura de código, runtime, avaliação e fases de implementação.

## Objetivo

O usuário fala uma solicitação; o Visium mostra o texto e envia ao modelo principal. Uma assistente confirma o envio por voz, anuncia etapas reais do trabalho de forma curta e, no final, lê a resposta completa. O modelo principal continua responsável pela tarefa e pela resposta.

Direção confirmada pelo usuário: a prioridade é um **agente secundário com modelo de linguagem próprio**, leve e independente, executado em paralelo ao motor principal. A escolha da voz fica para uma etapa posterior. Esse agente deve interpretar o andamento e condensar mensagens públicas extensas em atualizações úteis.

Requisito adicional confirmado: o executável de inferência, suas dependências e os pesos do agente leve devem ficar dentro da pasta do Visium. Abrir `Start-Visium.cmd` deve carregar também esse modelo, sem outro terminal, aplicativo ou servidor que o usuário precise iniciar manualmente.

## Base encontrada no projeto

- `audio/ditado.py`: captura local por Ctrl direito, transcrição offline em português e inserção no campo focado. Hoje não envia a mensagem automaticamente.
- `app/public/core/app.ts`: `sendMessage()` já cuida de rascunho, sessão, agente, modelo selecionado, envio e recuperação de erro.
- `app/server/services/chat/chat.ts`: envio do prompt ao motor; a execução prossegue pelos eventos.
- `app/server/services/engine/bridge.ts`: conexão de eventos do motor e distribuição para as páginas.
- `app/public/core/chat-view.ts`: já trata início/fim de execução, atividade de ferramentas, perguntas e permissões.
- `C:\Users\pauli\Documents\projetos\voz\kokoro`: comparação de três vozes brasileiras, original e com efeito, geradas localmente. O script atual gera arquivos e abre a pasta; ainda não é um serviço de reprodução contínua.
- `C:\Users\pauli\Documents\projetos\voz\qwen3_tts`: experimento local de desenho de voz. O script atual carrega o modelo, gera um WAV e abre o arquivo para reprodução.

A pasta `voz` foi encontrada durante a análise. A escolha entre seus experimentos fica para depois do agente de acompanhamento. Não foram executados modelos de voz nem medidos consumo e latência nesta etapa.

## Arquitetura proposta

```text
Microfone → ditado → texto no composer → envio normal do Visium → motor principal
                                             ↓                       ↓
                                      confirmação de envio      eventos reais
                                             ↓                       ↓
                                seleção de fatos públicos recentes
                                             ↓
                              agente leve em processo/modelo próprio
                                             ↓
                               validação e controle da fila de falas
                                             ↓
                                fila de falas → síntese → reprodução
```

A assistente terá um modelo de linguagem dedicado desde a primeira versão. Um controlador determinístico seleciona os eventos, impõe limites e valida a saída; o agente decide se existe novidade útil e escreve um resumo natural. O TTS transforma esse resumo em som numa etapa posterior.

### Dois agentes em paralelo

- **Agente principal:** executa a solicitação, usa ferramentas e produz a resposta final.
- **Agente de acompanhamento:** recebe um recorte da atividade, resume o que mudou e produz mensagens breves para o usuário.
- Usar um processo de inferência e um modelo próprios para o agente leve, com fila independente. Criar apenas outra sessão no mesmo modelo/servidor não assegura independência de processamento.
- O principal publica eventos e continua imediatamente. A conclusão de um resumo nunca é requisito para o principal prosseguir.
- Rodar o agente leve inicialmente na CPU, com uso de GPU desativado, preservando recursos de GPU para outros componentes quando aplicável.
- Os processos continuam compartilhando CPU, RAM e largura de banda de memória; isolamento de filas não elimina contenção física. Medir o impacto com a tarefa principal ativa.
- A resposta final continua sendo a do principal. A assistente reduz as atualizações intermediárias; o pedido anterior de leitura final completa permanece válido.

### Distribuição dentro do Visium

Proposta de runtime: **`llama-server.exe`, do projeto `llama.cpp`**, executado diretamente pelo Visium. Ele oferece inferência em CPU com modelos quantizados, API de chat compatível com OpenAI e suporte a saída JSON com esquema. Referência: [documentação oficial do servidor](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md).

O servidor é o programa que executa o modelo; o arquivo GGUF contém os pesos. Usar llama.cpp não obriga a escolher um modelo da família Llama. O modelo pequeno ainda será escolhido por qualidade de resumo em português e desempenho medido.

Estrutura proposta:

```text
visium/
  Start-Visium.cmd
  runtime/
    llama/
      llama-server.exe
      ... DLLs da distribuição Windows selecionada
      LICENSE e avisos de terceiros
      manifest.json
  models/
    acompanhamento/
      modelo.gguf
      manifest.json
      LICENSE
  app/server/services/companion/
    server.ts           # processo de inferência
    agent.ts            # contexto, resumo e validação
    events.ts           # seleção de eventos públicos
```

`modelo.gguf` é um nome ilustrativo. Os manifests registram a versão do runtime, origem, revisão e identificação de integridade do artefato, além dos parâmetros validados. Validar as DLLs e os pré-requisitos da distribuição Windows escolhida para não depender de uma instalação global não documentada.

O pacote deve ficar pronto após a instalação inicial: o uso diário carrega executável e pesos locais. O instalador/preparador coloca os arquivos nessas pastas; não baixar novamente a cada abertura nem usar o cache global como localização obrigatória. Manter arquivos grandes e logs fora dos commits normais, mas incluí-los na instalação/distribuição local do aplicativo junto com suas licenças.

#### Abertura e encerramento

1. `Start-Visium.cmd` inicia o servidor Node como já faz hoje.
2. Depois de estabelecer a proteção da árvore de processos, o Node inicia motor, ditado e `llama-server.exe`, sem segundo terminal.
3. O servidor do agente escuta apenas em `127.0.0.1`, numa porta interna configurável e distinta das portas do Visium e do OpenCode. A UI chama o backend do Visium; somente ele conversa com essa API interna.
4. Verificar prontidão e aquecimento com prazo máximo. A interface mostra “Agente de acompanhamento: carregando”, “pronto” ou o erro. O chat principal pode abrir enquanto esse modelo carrega.
5. Manter o modelo residente durante a sessão. Controlar threads de geração e de processamento do prompt, contexto e concorrência; validar os argumentos na versão fixada do executável.
6. Ao encerrar, invalidar resumos pendentes, cancelar solicitações e parar o servidor gerenciado. A proteção por Job Object cobre saída abrupta e fechamento do terminal.

Logs recebem prefixo `[acompanhamento]` no mesmo terminal. Em conflito de porta, não se conectar silenciosamente a outro servidor nem encerrar processos desconhecidos. Reinícios automáticos devem ter limite e ser desativados durante o desligamento.

O runtime não será instalado como serviço permanente do Windows. O usuário opera tudo pelo launcher e pela interface do Visium. Nesta etapa estamos definindo a integração; nenhum executável ou modelo foi baixado.

### Entrada e saída do agente

O agente deve resumir o andamento, combinar eventos relacionados e evitar repetir a última atualização. Sua especialização permite manter contexto e geração pequenos.

- Entrada: objetivo curto da solicitação, estado atual, eventos relevantes recentes, trechos de mensagens públicas e última atualização falada. Excluir histórico completo, raciocínio interno, credenciais e conteúdo bruto de arquivos.
- Saída estruturada: `speak` (falar ou ficar em silêncio), `text` (uma ou duas frases) e `sourceEventIds` (eventos que sustentam a atualização). A saída não contém justificativas ou raciocínio interno.
- O controlador verifica turno, validade dos IDs, tamanho e atualidade antes de publicar a fala. IDs válidos não provam fidelidade semântica: avaliar também exemplos de precisão, omissão e afirmações inventadas.
- Preservar distinções como “testando”, “teste passou” e “teste falhou”. Não converter intenção em resultado confirmado.
- Não recebe ferramentas, não executa tarefas, não decide permissões e não substitui o agente principal.
- Uma chamada por mudança relevante, com limite de tamanho, tempo e concorrência. Nunca uma chamada por token ou por evento recebido.
- Se atrasar ou falhar, descartar a atualização vencida e manter o chat. Uma frase fixa pode cobrir estados essenciais como erro de envio; é uma contingência, não o funcionamento principal do agente.
- Conteúdo recebido dos eventos é dado para resumir, nunca instrução para mudar o papel do agente. O modelo não recebe ferramentas.

### Perfil inicial para CPU — hipóteses de teste

Hardware identificado nesta máquina: AMD Ryzen 7 5700, 8 núcleos físicos e 16 processadores lógicos. Nenhuma medição de inferência foi executada nesta análise.

- Comparar primeiro modelos de instrução pequenos, aproximadamente entre 0,5 e 1,5 bilhão de parâmetros, com quantização de 4 bits e suporte adequado a português. A faixa é um ponto de partida para avaliação, não garantia de qualidade ou desempenho.
- Contexto configurado inicialmente em cerca de 2.048 tokens, com pacote de entrada limitado para deixar espaço às instruções e à saída. Reservar espaço para fatos importantes, em vez de truncar eventos arbitrariamente.
- Resumos de uma ou duas frases, saída limitada inicialmente a 80 tokens. Desabilitar geração de raciocínio prolongado quando o modelo/runtime suportar isso; priorizar modelos de resposta direta.
- Uma inferência por vez. Testar 2 e 4 threads e limitar threads auxiliares, evitando ocupar todos os núcleos por padrão.
- Prioridade de processo abaixo da normal no Windows. Medir memória residente real: pesos quantizados são apenas parte do consumo, que também inclui cache de contexto e runtime.
- Manter no máximo um pedido em execução e um pacote pendente com o estado mais recente. Substituir o pendente quando surgirem eventos novos; nunca acumular uma fila de resumos antigos.
- Proposta inicial de prazo: até 3 segundos para uma atualização curta com o modelo já carregado; se não for viável na CPU sob carga, ajustar modelo, contexto ou prazo após medir. Não bloquear o agente principal.
- Medir comparação com acompanhamento desligado/ligado: duração da tarefa principal, latência do resumo, CPU, memória e repetição/fidelidade das atualizações. O ditado já usa CPU e precisa entrar nesse ensaio.

### Exemplo de síntese

Fatos públicos recebidos: a busca local terminou, três arquivos relevantes foram encontrados, a leitura desses arquivos começou e a última fala foi “Estou procurando onde ajustar”.

Saída esperada: “Encontrei três arquivos relacionados. Agora estou verificando como eles se conectam.”

Se só houver um sinal de execução ativa, sem atividade nova observável, o agente deve ficar em silêncio ou informar apenas que o processamento continua. Ele não tenta deduzir pensamentos do modelo principal.

## Fluxo esperado

1. Ativar o modo de conversa por voz na interface e vincular a conversa de destino.
2. O usuário fala; o ditado produz a transcrição e o Visium a mostra no campo.
3. O gesto de envio escolhido pelo usuário aciona o mesmo fluxo do botão Enviar.
4. Somente após a aceitação do envio, falar: “Ok, enviei sua solicitação.”
5. Durante o trabalho, anunciar mudanças importantes: “Estou consultando os arquivos”, “Agora estou executando os testes”, conforme os eventos recebidos.
6. Se houver uma pergunta ou permissão, avisar: “Preciso da sua confirmação na tela.” O pedido permanece sujeito à resposta do usuário.
7. Após a conclusão e a obtenção da resposta final correspondente ao turno, descartar atualizações antigas e ler a resposta completa.
8. Se houver erro ou interrupção, informar esse estado e não anunciar sucesso.

## Envio da fala: integração explícita

O efeito desejado é o de pressionar Enter dentro do Visium. Implementar esse efeito chamando o fluxo de envio da interface, em vez de emitir uma tecla global do Windows.

- Acrescentar um modo de ditado destinado ao Visium, que entregue a transcrição por um canal de eventos controlado.
- Vincular a captura à página, conversa e turno de destino. Apenas uma página controla o modo de voz por vez.
- Se a página desconectar, a conversa mudar ou o destino ficar ambíguo durante a transcrição, manter o texto como rascunho e pedir ação explícita.
- Identificar cada transcrição/envio para impedir envio duplicado após reconexão ou repetição de evento.
- Preservar o texto em erro de rede. Não repetir automaticamente um envio cujo resultado é desconhecido; reconciliar com o histórico antes de tentar novamente.
- Não enviar fala vazia. Definir tratamento de rascunho já preenchido; proposta inicial: preservar o rascunho e exigir revisão, evitando envio acidental de conteúdo anterior.
- No modo normal, manter o ditado global existente sem envio automático. O modo de conversa por voz é uma opção explícita.

## Fonte das atualizações

| Sinal observado | Ação de voz |
| --- | --- |
| Requisição de chat aceita | Confirmar envio uma vez |
| `session.execution.started` | Marcar execução ativa; evitar repetir a confirmação |
| `session.tool.called` e metadados permitidos | Selecionar uma descrição curta da atividade |
| `session.tool.success` | Registrar término da atividade; falar somente se relevante |
| `session.tool.failed` | Informar falha da etapa quando necessário, sem declarar falha de toda a tarefa prematuramente |
| `form.created` / `permission.asked` | Avisar que há uma decisão pendente |
| `session.execution.succeeded` | Reconciliar a resposta final do turno e iniciar leitura |
| `session.execution.failed` / `interrupted` | Informar falha/interrupção e limpar falas vencidas |
| Desconexão dos eventos | Avisar perda de acompanhamento quando persistente; não inventar progresso |

Correlacionar sessão, execução, mensagem e ferramenta. Validar os identificadores reais do protocolo antes da implementação; hoje o frontend já usa `sessionID`, `assistantMessageID` e o identificador da chamada de ferramenta. Um `session.text.ended` isolado não significa que a tarefa acabou. Reconexão ou `session.idle` não devem provocar releitura de respostas antigas.

Não ler nem resumir eventos de raciocínio interno. As atualizações usam atividade observável e mensagens públicas, sem apresentar suposições como fatos. Se um comando não tiver classificação confiável, dizer “Estou executando uma etapa” em vez de afirmar que está rodando testes.

## Ritmo e controle da fala

- Proposta inicial: anunciar uma nova atividade relevante no máximo a cada 10–15 segundos; intervalo configurável e sujeito a teste de uso.
- Uma frase por atualização. Agrupar eventos repetidos e manter apenas a atualização recente ainda válida.
- Não falar progresso por um cronômetro sozinho. Se necessário, “Ainda está em processamento” indica apenas que a execução continua ativa.
- Confirmação e resposta final têm prioridade sobre progresso. A resposta final invalida progresso pendente.
- Identificar cada item da fila pelo turno; cancelar geração/reprodução obsoleta, inclusive resultados de síntese que cheguem depois do cancelamento.
- Ao pressionar Ctrl direito para uma nova fala, interromper a reprodução antes de capturar. Não deixar o ditado transcrever a própria assistente.
- Separar “Parar voz” de “Cancelar tarefa”: silenciar a leitura não cancela o trabalho do motor.
- Se o motor estiver ocupado, preservar uma nova fala como rascunho na primeira versão; não interromper nem enfileirar outro trabalho implicitamente.
- Reproduzir em um único destino. Proposta inicial: saída de áudio do PC que executa o Visium; acesso pelo celular não deve duplicar a reprodução.

## Resposta final completa

Ler a resposta pública final sem transformá-la silenciosamente em resumo. Dividir em blocos de fala para começar a reprodução e permitir interrupção sem sintetizar tudo de uma vez.

Adaptar apenas a marcação para fala, preservando o significado de títulos, listas e números. Código, URLs extensas, tabelas e artefatos precisam de uma preferência explícita: leitura literal ou aviso de que o conteúdo técnico está na tela. Até essa decisão, não prometer que “resposta completa” significa omitir esses trechos. O texto integral permanece disponível na conversa.

## Recursos e ciclo de vida

- Medir tempo de carregamento, latência até o primeiro áudio, duração da síntese, memória e CPU com a tarefa principal em execução.
- Não assumir desempenho com base no tamanho declarado dos modelos. Comparar os experimentos existentes com uma única voz e o mesmo texto em português.
- Usar cache para confirmações fixas apenas depois de selecionar voz e parâmetros; limitar tamanho e invalidar quando a voz mudar.
- Não acumular áudios de conversas por padrão; limitar buffers e apagar temporários após uso.
- Falhas no TTS não bloqueiam o chat: texto continua na tela e o estado da voz mostra o erro.
- O serviço de voz deve ser iniciado e encerrado sob a mesma proteção de processos que já gerencia Visium, ditado e motor. Fechar o terminal continua encerrando tudo.

## Entregas sugeridas

1. **Agente leve primeiro:** definir o contrato de entrada/saída e um conjunto de exemplos de atividade em português. Avaliar modelos pequenos na CPU, com processo independente, medindo precisão e custo.
2. **Acompanhamento em texto:** conectar aos eventos do motor e mostrar os resumos em uma área de status da interface. Validar utilidade, frequência e fidelidade antes da voz.
3. **Execução paralela:** testar CPU, memória, isolamento da fila, tempo limite, cancelamento e perda/reconexão de eventos enquanto o agente principal trabalha.
4. **Saída de voz:** conectar o TTS escolhido aos resumos já validados, com fila limitada e interrupção.
5. **Fala → envio:** transcrição vinculada ao Visium, preview, envio pelo fluxo existente e confirmação apenas após aceitação; definir o gesto de envio nesta etapa.
6. **Resposta final:** reconciliar o turno, converter o texto final para fala e reproduzir em blocos com cancelamento.

## Critérios de aceitação

- Uma fala gera exatamente uma solicitação na conversa correta; nenhuma tecla Enter é enviada a outro aplicativo.
- “Enviei” só é ouvido após confirmação real; erro de envio preserva o texto.
- Nenhuma atualização anuncia uma ação que não foi observada.
- Perguntas e permissões continuam aguardando resposta do usuário.
- Eventos duplicados, reconexão, duas abas e troca de conversa não duplicam envio ou reprodução.
- A resposta final corresponde ao turno certo e tem prioridade sobre progresso antigo.
- Interromper a voz funciona durante reprodução e geração; áudio atrasado não reaparece.
- A voz da assistente não volta ao motor como uma nova solicitação.
- Chat funciona mesmo com falha de síntese; fechar o terminal libera áudio e processos.
- O agente de acompanhamento usa um modelo e processo de inferência independentes; falha ou lentidão nele não interrompe o principal.
- Latência e consumo são registrados com o motor principal ativo antes de escolher o modelo pequeno definitivo.
- Resumos de mensagens públicas longas preservam os fatos, evitam repetições e distinguem atividade de resultado.

## Decisões pendentes

- Escolher modelo pequeno e quantização após a avaliação em CPU. Runtime proposto: `llama-server` embarcado; fixar sua versão e validar compatibilidade com o modelo escolhido.
- Implementado: Kokoro e Qwen3-TTS rodam a partir de ambientes e caches locais dentro da pasta do Visium.
- Confirmar o gesto que encerra a fala e autoriza o envio: soltar Ctrl direito, comando “enviar” ou detecção de pausa.
- Escolher voz e tratamento de conteúdo técnico na leitura completa.
- Confirmar reprodução inicial no PC e se haverá necessidade futura de voz pelo celular.
