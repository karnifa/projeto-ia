@ECHO off
REM ============================================================
REM  Visium — o botão.
REM  Sobe o app (que sobe e gerencia o motor OpenCode dedicado)
REM  e abre o navegador. Ctrl+C encerra.
REM ============================================================
SETLOCAL
CD /D "%~dp0"
REM Porta do app — override do estado (data/visium.json).
SET "VISIUM_PORT=80"
SET "VISIUM_HOST=0.0.0.0"

WHERE node >NUL 2>&1
IF ERRORLEVEL 1 (
  ECHO [visium] node nao encontrado no PATH ^(precisa de Node ^>= 22.18^).
  PAUSE
  EXIT /B 1
)

ECHO [visium] subindo...
node app\server\index.ts %*
IF ERRORLEVEL 1 PAUSE
