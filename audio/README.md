# Ditado integrado

Abra `Start-Visium.cmd` na raiz do Visium. O ditado inicia junto, usa o modelo
small local em português e mostra os diagnósticos com prefixo `[audio]` no
mesmo terminal. Segure **Ctrl direito** para falar; solte para inserir no campo
selecionado. A mensagem não é enviada automaticamente.

O atalho funciona também em outros aplicativos do Windows. A captura é do
microfone do PC que executa o Visium, mesmo ao acessar a interface pelo celular.
Configurações → Ditado offline permite desativar e tentar novamente. A escolha
é persistida em `data/visium.json` (`audioEnabled`, ligado por padrão).

Fechar o terminal ou pressionar Ctrl+C encerra o servidor, o ditado e o motor.
O supervisor `guard.py` associa o servidor e seus descendentes a um Windows
Job Object antes de iniciar os serviços. A perda do servidor ou do supervisor
encerra os processos restantes. A implementação usa a
[API de Job Objects do Windows](https://learn.microsoft.com/windows/win32/procthread/job-objects).
O processo supervisor não usa pacotes de terceiros; requer Python no ambiente
local ou no PATH. Se a proteção não puder ser iniciada, o servidor informa o
erro no terminal e não inicia os serviços sem supervisão.

## Instalação em outro ambiente

Requer Windows, Python 3.12 e o modelo `Systran/faster-whisper-small` já disponível
em `%USERPROFILE%\.cache\huggingface\hub\models--Systran--faster-whisper-small\snapshots`.
O aplicativo não baixa modelos automaticamente.

Na raiz do Visium:

```powershell
uv venv --python 3.12 audio/.venv
uv pip install --python audio/.venv/Scripts/python.exe -r audio/requirements.txt
```

Alternativa sem uv: criar o ambiente com `python -m venv audio/.venv` e instalar
com `audio\.venv\Scripts\python.exe -m pip install -r audio/requirements.txt`.
`VISIUM_PYTHON` permite configurar outro executável com as mesmas dependências.
Não copiar a `.venv` entre máquinas. Código e dependências do projeto original
foram incorporados; o modelo continua no cache do usuário.

Se `Ditado.bat` estiver aberto separadamente, feche-o antes de ativar o ditado
integrado. O mutex preserva a instância existente; o Visium não a encerra.
O áudio permanece em memória e não é salvo. Se o foco mudar antes da inserção,
o texto recuperável aparece apenas no terminal local, sem gravação em logs.

## Verificação

```powershell
npm run test:audio
audio\.venv\Scripts\python.exe -X utf8 tests/console-close.py
node tests/audio-live.mjs
audio\.venv\Scripts\python.exe -X utf8 tests/server-lifecycle.py
```

Os dois primeiros verificam o controle de processos sem capturar áudio.
Os dois últimos carregam o modelo e abrem o dispositivo real; gravam somente
se o Ctrl direito for pressionado. `audio-live.mjs` valida conflito de instâncias
e parada. `server-lifecycle.py` verifica o servidor com ditado real em console
isolado, fechando pelo X e por Ctrl+C, sem abrir navegador nem motor OpenCode.
