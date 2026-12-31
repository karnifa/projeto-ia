// Regressão do renderer de markdown do chat (app/public/core/markdown.ts).
// Caso real: uma mensagem do Visium trouxe `![nome](/api/uploads/…)` dentro
// de crases (exemplo de sintaxe) e o inline() transformava em <img> quebrada
// (src "/api/uploads/…" → 400 no controller de uploads) — duas imagens fantasma.
import assert from "node:assert/strict";
import test from "node:test";
import { renderMarkdown } from "../app/public/core/markdown.ts";

test("imagem real em /api/uploads renderiza", () => {
  const html = renderMarkdown("Veja:\n\n![Imagem de teste](/api/uploads/teste-imagem-visium.png)\n");
  assert.match(
    html,
    /<img class="chat-image" src="\/api\/uploads\/teste-imagem-visium\.png" alt="Imagem de teste" loading="lazy">/,
  );
});

test("imagem real https renderiza", () => {
  const html = renderMarkdown("![foto](https://exemplo.com/a.png)");
  assert.match(html, /<img class="chat-image" src="https:\/\/exemplo\.com\/a\.png"/);
});

test("sintaxe de imagem dentro de code span fica como texto", () => {
  const html = renderMarkdown("a mensagem chega com a referência `![nome](/api/uploads/…)` no meio");
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /<code class="md-code">!\[nome\]\(\/api\/uploads\/…\)<\/code>/);
});

test("code span protege img, link, bold e italic", () => {
  const html = renderMarkdown("`![a](/api/uploads/x.png)` `[b](https://x.io)` `**negrito**` `*italico*`");
  assert.doesNotMatch(html, /<img|<a href|<strong|<em/);
  assert.equal((html.match(/<code class="md-code">/g) ?? []).length, 4);
});

test("bold, italic e code fora de contextos protegidos continuam funcionando", () => {
  const html = renderMarkdown("**negrito** e *italico* e `code` com [link](https://x.io)");
  assert.match(html, /<strong>negrito<\/strong>/);
  assert.match(html, /<em>italico<\/em>/);
  assert.match(html, /<code class="md-code">code<\/code>/);
  assert.match(html, /<a href="https:\/\/x\.io"[^>]*>link<\/a>/);
});

test("crase dupla protege exemplo com crase simples dentro", () => {
  // Caso real: a mensagem de relatório escreveu `` `![nome](/api/uploads/…)` ``
  // e o par simples casava as crases internas, deixando o exemplo nu → ghost.
  const html = renderMarkdown("escrevi `` `![nome](/api/uploads/…)` `` em crases");
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /<code class="md-code">`!\[nome\]\(\/api\/uploads\/…\)`<\/code>/);
});

test("crase dupla mantém crase interna como texto", () => {
  const html = renderMarkdown("``a`b`` e `c`");
  assert.match(html, /<code class="md-code">a`b<\/code>/);
  assert.match(html, /<code class="md-code">c<\/code>/);
});