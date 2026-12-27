# Visium — 03 · Guia de Skins

> Skin é uma **pasta em `skins/`** com `skin.json` + `tokens.css`. Nenhum
> outro CSS do app é tocado: o shell inteiro — conversas, markdown, painéis,
> cartões rich dentro do iframe — é dirigido pelos tokens `--visium-*`
> (contrato A, design §8.6). Provado na F7: uma skin descartável trocou
> fundo, fontes, acentos e raios do app inteiro sem rebuild.

## Criar uma skin em 4 passos

1. **Copie o esqueleto**

   ```
   skins/
   └── _template/        ← esqueleto (prefixo _ = não é listado)
       ├── skin.json
       └── tokens.css
   ```

   Copie para `skins/<minha-skin>/` (nome em kebab-case; `_` no início
   esconde a pasta da lista).

2. **Ajuste o `skin.json`**

   ```json
   {
     "id": "minha-skin",
     "name": "Minha Skin",
     "version": "0.1.0",
     "description": "Uma linha sobre a skin.",
     "author": "Seu nome"
   }
   ```

3. **Troque os tokens no `tokens.css`** — só `--visium-*`, só valores.
   O catálogo completo (comentado linha a linha) está no próprio
   `_template/tokens.css`; resumido por grupo:

   | Grupo | Tokens | Notas |
   |---|---|---|
   | Superfícies | `bg` `surface` `surface-2` `card` | ordem de elevação: bg < surface < surface-2/card |
   | Texto | `text` `text-muted` `text-dim` | `text` sobre `bg` ≥ **4.5:1** (WCAG AA) |
   | Acentos | `accent` `accent-2` `on-accent` `ring` | `accent` = identidade/marca; `on-accent` legível sobre `accent` |
   | Estados | `success` `warning` `danger` `on-danger` | chips de tool, badges MCP, toasts |
   | Bordas | `border` `border-strong` | sutil vs. marcada (cards/botões) |
   | Raios | `radius-sm/md/lg/pill` | px; `pill` costuma ser 999px |
   | Sombras | `shadow-sm/md/lg` `glow` | `glow` = brilho do item ativo (ring do card) |
   | Tipografia | `font-ui` `font-mono` `text-sm/base/lg/xl` | `@import` do Google Fonts é aceito (topo do CSS) |
   | Espaços | `space-1..6` | escala do layout |
   | Layout | `sidebar-w` `header-h` | px |
   | Efeitos | `bg-texture` `transition` | `bg-texture` aceita gradientes (fundo do app) |
   | Marca | `logo` `logo-height` | `logo: url(...)` opcional (assets/ da pasta) |

4. **Ative**: `Start-Visium.cmd` → painel **Config** → select **Skin** →
   sua skin aparece na hora (descoberta por pasta, sem restart). A ativação
   persiste em `data/visium.json` e vale para o próximo boot.

## Como a skin alcança o app (mecânica)

```text
index.html
  <link id="skin-css" href="/skins/<ativa>/tokens.css">   ← shell inteiro
  body[data-skin="<ativa>"]

cartões rich (cards.ts → mountCard)
  GET /api/skins/<ativa>/tokens  → CSS injetado no srcdoc do iframe
  (cache por skin; applySkin() limpa o cache na troca)

painel de artefatos
  iframe src=/api/artifacts/<nome>.html  ← artefato usa os mesmos tokens
  (o arquivo é HTML livre; para receber tokens, o autor do artefato
   deve incluir o <link> ou copiar o bloco — convenção do brain: AGENTS.md)
```

## Regras do contrato (o que NÃO fazer)

- **Não** definir tokens fora do prefixo `--visium-*` no `tokens.css`
  (a skin não conhece o DOM do app; só tokens viajam para o iframe).
- **Não** sobrescrever CSS do app a partir da skin — se precisar de um
  comportamento novo, é limitation do contrato: peça o token correspondente
  (a lista de tokens consumíveis está em `app/public/styles/base.css`).
- **Não** esquecer contraste: teste `text`/`bg`, `accent`/`card` e
  `on-accent`/`accent` (regra do design system: 4.5:1 para texto).
- `bg-texture` e `transition` aceitam qualquer valor CSS válido — mas
  mantenha transições entre **150–300 ms** (anti-pattern do design §12).

## Assets próprios

Pasta `skins/<id>/assets/` é servida em `/skins/<id>/assets/...`. Use com
`--visium-logo: url("/skins/<id>/assets/logo.svg")`. (Favicon é do app, não
da skin — fica em `app/public/favicon.svg`.)

## Referências

- `skins/neon-minimal/` — skin de referência (dark futurista).
- `skins/_template/` — esqueleto comentado.
- `design-system/visium/MASTER.md` — origem dos tokens (AI-Native UI).
- `docs/01-design.md` §8.6 (contrato A) e §12 (anti-patterns).