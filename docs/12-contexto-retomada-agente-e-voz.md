# Contexto de retomada: agente de acompanhamento e voz

Atualizado em 2027-01-01. Documento de passagem para continuar, revisar ou depurar a implementacao sem reconstruir o historico da conversa.

## Estado atual

A funcionalidade foi implementada e passou pelos testes locais descritos abaixo. O Visium inicia um agente pequeno de acompanhamento em CPU, separado do motor OpenCode principal, e pode ler as atualizacoes com uma das vozes selecionadas na configuracao.

O usuario pode iniciar testes manuais. Reiniciar o Visium pelo `Start-Visium.cmd` carrega as mudancas. As alteracoes ainda nao foram commitadas nem enviadas ao remoto.

## Requisitos e decisoes do usuario

- O motor OpenCode/Basalt segue executando o trabalho principal.
- Um segundo modelo leve acompanha eventos publicos do motor e produz comentarios curtos em paralelo, sem entrar na fila do modelo principal.
- A inferencia do acompanhamento roda em CPU e usa um processo local separado.
- O runtime, os modelos e as configuracoes operacionais ficam dentro da pasta `visium`.
- Abrir o Visium deve iniciar os processos auxiliares; encerrar o terminal do Visium deve encerrar a arvore de processos.
- Deve ser possivel trocar os tres modelos de acompanhamento e as vozes em Configuracoes.

## Arquitetura implementada

### Modelos de acompanhamento

`app/server/services/companion/companion.ts` gerencia o processo local `llama-server.exe`, verifica `/health`, troca de perfil, resumos e encerramento.

Perfis disponiveis na UI:

| ID | Modelo | Arquivo | Tamanho local |
|---|---|---|---:|
| `qwen25-1.5b-q4km` | Qwen2.5 1.5B Instruct Q4_K_M | `models/acompanhamento/qwen25-1.5b-q4km.gguf` | 1,117,320,736 bytes |
| `qwen3-0.6b-q8` | Qwen3 0.6B Q8_0 | `models/acompanhamento/qwen3-0.6b-q8.gguf` | 639,446,688 bytes |
| `qwen3-1.7b-q8` | Qwen3 1.7B Q8_0 | `models/acompanhamento/qwen3-1.7b-q8.gguf` | 1,834,426,016 bytes |

SHA-256 registrado em `models/acompanhamento/install-manifest.json`:

- Qwen2.5 1.5B: `6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e`
- Qwen3 0.6B: `9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031`
- Qwen3 1.7B: `061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a`
- llama.cpp b13876 ZIP: `f9ee04668118a060b0241e739dcd237df5a3deb3b9b4a1397f13be7da133c01e`

O servidor llama.cpp e a versao b13876, instalado em `runtime/llama/b13876/`. Ele escuta apenas em `127.0.0.1:4312`, usa dois threads de CPU e um slot/contexto de 2048 tokens. Apenas um dos tres modelos e carregado por vez; ao trocar, o processo atual e encerrado e o escolhido e carregado.

O acompanhamento ouve eventos da ponte do motor. Junta fatos publicos do turno e tenta resumir depois de 900 ms, com intervalo minimo de 12 segundos entre comentarios por sessao. A resposta final publica e preservada. O prompt pede frases curtas em portugues, baseadas nos eventos observaveis e sem revelar raciocinio privado.

### Voz

`app/server/services/companion/voice.ts` gerencia uma fila de falas e um worker Python. `app/server/services/companion/voice.py` sintetiza e reproduz o audio no dispositivo local.

Opcoes:

- Kokoro Dora (`kokoro-dora`, voz `pf_dora`)
- Kokoro Alex (`kokoro-alex`, voz `pm_alex`)
- Kokoro Santa (`kokoro-santa`, voz `pm_santa`)
- Qwen3-TTS VoiceDesign (`qwen3-design`, instrucao de voz masculina brasileira, natural e calma)

Ambientes Python locais:

- `audio/voices/kokoro/.venv312/`
- `audio/voices/qwen3_tts/.venv312/`

Pesos/caches locais:

- `models/voz/huggingface/hub/models--hexgrad--Kokoro-82M/`
- `models/voz/huggingface/hub/models--Qwen--Qwen3-TTS-12Hz-1.7B-VoiceDesign/`

O worker Qwen usa diretamente o snapshot local em `models/voz/.../snapshots/`, para nao consultar Hugging Face pela rede. Os ambientes e caches foram copiados dos ambientes locais existentes em `projetos/voz`; a copia nao removeu nem alterou os originais.

### Integracao e configuracao

- `app/server/services/engine/bridge.ts`: distribui eventos do motor e permite publicar atualizacoes locais.
- `app/server/lib/context.ts`: expoe servicos de acompanhamento e voz ao contexto HTTP.
- `app/server/lib/state.ts`: define e carrega `companionProfile` e `voiceProfile`.
- `app/server/index.ts`: inicia os servicos no boot e encerra acompanhamento, voz, audio e motor no shutdown.
- `app/server/routes/api.ts`: expoe status em `/api/health` e endpoints de selecao.
- `app/server/controllers/misc.ts`: persiste as selecoes de modelo e voz.
- `app/public/core/panels/config.ts`: inclui os seletores em Configuracoes.
- `app/public/core/app.ts`: mostra o estado e as atualizacoes do agente na conversa.
- `data/visium.json`: preferencias locais atuais (`qwen25-1.5b-q4km` e `kokoro-alex`).

Endpoints para diagnostico:

- `GET /api/health`
- `POST /api/config/companion-model` com `{ "id": "qwen3-0.6b-q8" }` (um dos tres IDs acima)
- `POST /api/config/companion-voice` com `{ "id": "kokoro-dora" }` (um dos quatro IDs acima)

## Arquivos de instalacao e tamanho

- `tools/download_companion.py`: baixa os tres GGUF e o zip llama.cpp b13876 e extrai `llama-server.exe` e DLLs.
- `models/acompanhamento/install-manifest.json`: resultado local dos downloads e hashes gerados na instalacao inicial.
- `runtime/llama/b13876/llama-b13876-bin-win-cpu-x64.zip`: arquivo do runtime mantido junto aos binarios extraidos.
- `.gitignore`: ignora GGUF, runtime, cache Hugging Face e ambientes Python para nao enviar gigabytes ao Git.

Observacao: `tools/download_companion.py` reinstala os tres modelos de acompanhamento e o runtime llama.cpp. A instalacao/copia dos ambientes Python e dos caches TTS foi feita manualmente para este projeto e nao esta automatizada por esse script. Os arquivos existem localmente no Visium, mas nao estao versionados.

## Testes executados

Testes reais, autorizados pelo usuario:

- `node tests/companion-live.mjs`: os tres perfis iniciaram llama.cpp e produziram resumos para eventos de busca, testes e falha; no fim enviou uma chamada de smoke test ao Basalt em `127.0.0.1:8090/v1/chat/completions`. Todos passaram. A resposta Basalt resumiu que havia tres arquivos e que as alteracoes estavam sendo validadas.
- `node tests/voice-live.mjs`: Kokoro Alex, Dora e Santa e Qwen3-TTS carregaram, sintetizaram e reproduziram fala localmente. O teste confirma a conclusao de cada pedido pelo worker.
- `npm run test:ui`: 7 testes passaram.
- `node --test tests/audio.test.mjs`: 5 testes passaram, incluindo encerramento de processos Windows.
- `node --check` nos arquivos TypeScript alterados e nos testes JS: passou.
- `py -3 -m py_compile tools/download_companion.py`: passou.
- `git diff --check`: passou; Git exibiu apenas avisos de conversao LF/CRLF em dois arquivos.

O teste de voz mostrou avisos nao fatais do pacote (SoX nao esta instalado no PATH e avisos de `torch`/`transformers`). A sintese e reproducao ainda terminaram com sucesso para os quatro perfis.

Os testes de runtime encerraram seus proprios processos. O listener Basalt na porta 8090 permaneceu disponivel depois do smoke test.

## Retomada recomendada

1. Para teste manual, iniciar `Start-Visium.cmd`, abrir **Configuracoes** e experimentar os tres modelos e as quatro vozes.
2. Se um modelo local nao iniciar, consultar `/api/health` e o log do terminal. Confirmar primeiro a existencia do GGUF e de `runtime/llama/b13876/llama-server.exe`.
3. Se uma voz falhar, olhar o campo `voice.error` em `/api/health`; confirmar o ambiente local em `audio/voices` e o snapshot em `models/voz/huggingface/hub`.
4. Se retomar desenvolvimento, revisar `app/server/services/companion/companion.ts`, `voice.ts` e `voice.py` antes de mexer na logica. Evitar iniciar outro `llama-server` na porta 4312 durante o Visium.
5. Depois de qualquer alteracao, rodar os testes live e os testes UI/audio acima. Para os testes live, Basalt precisa continuar disponivel em `127.0.0.1:8090`.
6. Decidir separadamente se os arquivos locais grandes devem continuar fora do Git (com downloader/instalador) ou ser armazenados em outro mecanismo de distribuicao. Nao adicionar GGUF, caches ou venvs por engano a um commit.

## Commits

Nenhum commit foi criado nesta implementacao. O codigo, os documentos e os testes aparecem como alteracoes locais. Os modelos, ambientes Python, caches TTS e runtime tambem estao locais, mas sao ignorados pelo Git conforme `.gitignore`.
