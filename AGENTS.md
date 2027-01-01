# Testes locais

- Ao abrir ou executar o Visium para testes, inclusive testes visuais, encerre o
  aplicativo e o navegador de teste ao terminar. Não deixe o Visium em segundo plano.
- Use limpeza em `finally` nos scripts que iniciam processos. Encerre a árvore
  da instância usada no teste, incluindo OpenCode, ditado, acompanhamento e voz.
- Verifique ao final que os processos foram encerrados e as portas usadas pela
  instância foram liberadas (normalmente 80, 4311 e 4312).
- Identifique os processos da instância antes de encerrar. Não mate processos
  globais de Node, Python ou navegadores pelo nome.
