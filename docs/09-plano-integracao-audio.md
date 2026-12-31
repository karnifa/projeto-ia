# Planejamento: ditado integrado ao Visium

Data: 31/12/2026. Status: integração implementada e validada nesta máquina.

## Entrega

- Código incorporado em `audio/`, ambiente Python recriado e dependências fixadas.
- Inicialização automática no mesmo terminal, controle em Configurações e estado acima do composer.
- Encerramento coordenado e proteção por Windows Job Object para quedas e fechamento do console.
- Validado com modelo small e microfone Lenovo USB Headset, incluindo conflito de instâncias e liberação do processo.
- Transcrição offline validada com `teste.wav` do projeto original.
- Testes de processos verificam encerramento normal/forçado e preservação de processos independentes.
- Testes com o servidor e ditado reais confirmaram fechamento do console e Ctrl+C, com liberação da porta. O motor foi substituído por configuração indisponível nesse teste para preservar seus dados; uma árvore simulada valida filhos e netos.
- Suíte de interface inclui os controles do ditado. Fixtures antigas de pastas e exclusão de conversas foram atualizadas ao comportamento atual.
- Durante carga das bibliotecas nativas, a parada usa o limite de tempo e finalização da árvore; a leitura de comandos começa após essa carga para evitar um bloqueio observado no Windows.
- Não houve gravação de fala ao vivo nem teste de inserção em outro aplicativo nesta execução. O comportamento de foco e inserção do código original foi preservado.

As seções abaixo registram o planejamento que orientou a implementação. Instalação e operação estão em [audio/README.md](../audio/README.md).

## Objetivo

Incorporar o projeto `C:\Users\pauli\Documents\projetos\audio` ao Visium, iniciar o ditado pelo próprio aplicativo e encerrar os processos gerenciados quando o Visium for encerrado. O usuário deixa de precisar abrir `Ditado.bat` separadamente.

## Situação encontrada

- O Visium é uma aplicação web local em Node. `Start-Visium.cmd` inicia `app/server/index.ts`, que abre uma URL no navegador.
- O servidor já inicia o OpenCode por `EngineService`. O encerramento por SIGINT/SIGTERM chama `engine.stop()`, que usa `taskkill` na árvore do processo gerenciado.
- Fechar a aba ou janela do navegador atualmente não encerra o servidor.
- `audio/ditado.py` captura o microfone do Windows enquanto o Ctrl direito está pressionado, transcreve localmente em português e insere texto no campo originalmente focado. O atalho é global, não exclusivo do Visium.
- O ditado usa faster-whisper, modelo small, CPU/int8, sounddevice, NumPy e PyAV. O modelo é procurado no cache do usuário. A `.venv` existente usa Python 3.12.10.
- Há um mutex para impedir duas instâncias do ditado. Ainda não há protocolo de controle e estado para o Visium.
- O Visium também permite acesso pela rede. O ditado atual captura o microfone do computador servidor, não o de um celular conectado.

## Comportamento proposto

1. Abrir `Start-Visium.cmd` inicia a interface, o motor e uma única instância do ditado, habilitado por padrão, sob o mesmo terminal.
2. A interface mostra: desativado, carregando, pronto, gravando, transcrevendo ou erro.
3. Na primeira entrega, manter o Ctrl direito e a inserção no campo focado, como no programa original. Não enviar a mensagem automaticamente.
4. Configurações permitem habilitar/desabilitar o ditado e tentar novamente após erro. Falhas no áudio não impedem o uso do chat.
5. Fechar o terminal do Visium ou usar Ctrl+C interrompe captura/transcrição e encerra ditado, motor e servidor, sem deixar processos próprios em segundo plano.

### Definição de “fechar” — confirmada pelo usuário

O usuário confirmou que hoje abre o Visium pelo terminal e encerra o aplicativo fechando esse terminal. O ditado deve acompanhar exatamente esse fluxo.

- Manter `Start-Visium.cmd` como ponto único de abertura.
- Executar o ditado sob o controle do Visium, sem segundo terminal e sem abrir `Ditado.bat` separadamente.
- Exibir os diagnósticos do ditado no mesmo terminal, identificados com o prefixo `[audio]`.
- Fechar a janela/aba do terminal que executa o Visium ou usar Ctrl+C deve encerrar o conjunto.
- Validar especificamente o fechamento pelo X do terminal, além do encerramento por sinais.
- Manter a interface no navegador; esta entrega não precisa de contêiner desktop nem botão HTTP de encerramento.

Não usar saída de página como único mecanismo de encerramento: recarregar a página, fechar uma aba secundária ou perder a conexão não devem desligar o aplicativo. O acesso remoto não deve assumir a propriedade do ciclo de vida local.

## Estrutura proposta

```text
visium/
  audio/
    ditado.py
    requirements.txt
    README.md
    .venv/                     # ambiente local, fora do Git
  app/server/services/audio/
    audio.ts                   # inicia, monitora e encerra o Python
  app/server/services/lifecycle/
    shutdown.ts                # encerramento único dos serviços
  docs/09-plano-integracao-audio.md
```

Copiar o código para o projeto e recriar o ambiente virtual no destino, com dependências registradas a partir do ambiente que funciona. Não mover a `.venv` como se fosse portável. Manter o projeto original disponível até validar a integração. Ignorar `.venv`, `__pycache__`, gravações e modelos no Git. Manter o modelo no cache existente inicialmente, com diagnóstico claro caso esteja ausente.

## Etapas de implementação

### 1. Incorporar o ditado

- Trazer `ditado.py` e documentar instalação, modelo local, microfone e atalho.
- Registrar as versões necessárias e validar o ambiente recriado.
- Separar execução independente e execução gerenciada, preservando o uso atual.
- Tratar uma instância independente já aberta como conflito visível; não assumir controle nem encerrar processos externos.

### 2. Gerenciar o processo pelo Visium

- Criar `AudioService` com `start()`, `stop()` e `status()` e adicioná-lo a `AppContext`.
- Iniciar o executável Python diretamente, sem console adicional, com caminhos relativos à raiz do projeto, saída sem buffer e modo offline.
- Usar mensagens JSON por linha para estados e comandos, com tratamento de linhas parciais. Manter logs de diagnóstico separados do protocolo.
- Implementar comando de parada e detecção da perda do processo controlador. A parada precisa continuar funcionando enquanto o modelo carrega ou transcreve.
- Não registrar áudio ou texto ditado por padrão. Se a inserção falhar, apresentar o texto recuperável apenas à sessão local apropriada.
- Limitar tentativas de reinício e impedir reinício durante o desligamento.

### 3. Encerramento coordenado

- Centralizar a rotina de encerramento, torná-la idempotente e impedir novas inicializações durante a parada.
- Parar captura e serviços; aguardar por um prazo limitado; finalizar somente árvores de processos pertencentes à instância quando necessário.
- Tratar Ctrl+C, erro de inicialização e fechamento da janela/aba do terminal que executa o Visium.
- Validar uma proteção de ciclo de vida no Windows para fechamento abrupto; considerar supervisão com Job Object e encerramento dos processos associados ao fechar o controlador. Apenas criar um processo filho não garante essa propriedade.

### 4. Integrar à interface

- Adicionar estado do áudio à API de saúde e controles em Configurações.
- Mostrar indicação visível de gravação e instrução “Segure Ctrl direito para falar”.
- Explicar que o atalho permanece global e que a captura é do PC nesta versão.
- Informar que o ditado acompanha o terminal do Visium e manter a aplicação ativa durante recarregamentos da interface.

### 5. Validar a entrega

- Abrir uma vez: uma instância do ditado, sem abrir `Ditado.bat` manualmente.
- Ditar em português no campo do Visium: texto inserido corretamente, sem envio automático.
- Trocar o foco durante a transcrição: não inserir texto em outro campo.
- Testar modelo ausente, microfone indisponível, Python ausente e instância independente já aberta; chat permanece utilizável e mostra erro compreensível.
- Encerrar em espera, durante carga do modelo, gravação e transcrição: liberar o microfone e confirmar saída dos processos gerenciados.
- Fechar pelo X a janela/aba do terminal em espera, durante carga do modelo, gravação e transcrição: verificar ausência de processos órfãos e liberação do microfone.
- Repetir os cenários de encerramento com Ctrl+C.
- Abrir novamente: funcionamento normal, sem mutex ou porta presos.
- Recarregar a página e fechar uma aba secundária: não desligar o controlador.
- Manter processos independentes de Python/OpenCode intactos.
- Executar os testes existentes do Visium e acrescentar testes de ciclo de vida com processo simulado; validar microfone e fechamento real manualmente no Windows.

## Escopo posterior

Botão de microfone no composer, captura pelo navegador/celular, seleção de dispositivo e atalho exclusivo do Visium podem entrar em outra etapa. Captura remota exige um fluxo diferente do ditado Windows atual.

## Critério de conclusão

Uma única abertura de `Start-Visium.cmd` disponibiliza Visium e ditado no mesmo terminal; fechar esse terminal ou usar Ctrl+C encerra todos os processos que essa instância iniciou. A funcionalidade original de ditado permanece utilizável, com estado e falhas visíveis na interface.
