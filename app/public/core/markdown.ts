// Visium — Markdown mínimo e seguro: escapa primeiro, transforma depois.
// Cobre: cercas de código, headings, bold/italic, inline code, links,
// ul/ol, blockquote, hr, tabelas pipe e parágrafos.
// A cerca ```visium é resolvida antes, em cards.ts (splitFences) — aqui o
// que sobra de cerca vira <pre>.
export function renderMarkdown(src: string): string {
  const fences: Array<{ lang: string; code: string }> = [];
  let text = src.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_m, lang: string, code: string) => {
    fences.push({ lang, code });
    return `\u0000F${fences.length - 1}\u0000`;
  });
  text = text.replace(/```([\w-]*)\n([\s\S]*)$/, (_m, lang: string, code: string) => {
    fences.push({ lang, code });
    return `\u0000F${fences.length - 1}\u0000`;
  });

  const lines = text.split("\n");
  const out: string[] = [];
  let para: string[] = [];
  let i = 0;

  const flushPara = (): void => {
    if (para.length > 0) {
      out.push(`<p>${inline(para.join(" "))}</p>`);
      para = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (/^\s*$/.test(line)) {
      flushPara();
      i++;
      continue;
    }
    const ph = /^\u0000F(\d+)\u0000$/.exec(line.trim());
    if (ph) {
      flushPara();
      const f = fences[Number(ph[1])];
      if (f) out.push(`<pre class="md-pre" data-lang="${esc(f.lang)}"><code>${esc(f.code)}</code></pre>`);
      i++;
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      flushPara();
      const lvl = (h[1] ?? "#").length;
      out.push(`<h${lvl} class="md-h">${inline(h[2] ?? "")}</h${lvl}>`);
      i++;
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flushPara();
      out.push("<hr>");
      i++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      flushPara();
      const quote: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i] ?? "")) {
        quote.push((lines[i] ?? "").replace(/^>\s?/, ""));
        i++;
      }
      out.push(`<blockquote class="md-quote">${inline(quote.join(" "))}</blockquote>`);
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      flushPara();
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i] ?? "")) {
        items.push(`<li>${inline((lines[i] ?? "").replace(/^\s*[-*+]\s+/, ""))}</li>`);
        i++;
      }
      out.push(`<ul class="md-ul">${items.join("")}</ul>`);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushPara();
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i] ?? "")) {
        items.push(`<li>${inline((lines[i] ?? "").replace(/^\s*\d+[.)]\s+/, ""))}</li>`);
        i++;
      }
      out.push(`<ol class="md-ol">${items.join("")}</ol>`);
      continue;
    }
    if (line.includes("|") && isTableSep(lines[i + 1] ?? "")) {
      flushPara();
      const headerCells = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").includes("|")) {
        rows.push(splitRow(lines[i] ?? ""));
        i++;
      }
      const head = headerCells.map((c) => `<th>${inline(c)}</th>`).join("");
      const body = rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("");
      out.push(`<div class="table-scroll"><table class="md-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`);
      continue;
    }
    para.push(line);
    i++;
  }
  flushPara();
  return out.join("\n");

  function isTableSep(line: string): boolean {
    return /^[\s|:-]+$/.test(line) && line.includes("-");
  }

  function splitRow(line: string): string[] {
    return line
      .replace(/^\s*\|/, "")
      .replace(/\|\s*$/, "")
      .split("|")
      .map((s) => s.trim());
  }

  function inline(s: string): string {
    // Code spans viram placeholders antes das demais transformações: o que
    // está escrito entre `crases` é exemplo, não markup. Sem isso, img/link/
    // bold/italic vazavam para dentro do <code> (bug real: `![nome](/api/uploads/…)`
    // virava <img> quebrada no chat).
    const codes: string[] = [];
    let r = esc(s);
    // Crase dupla primeiro (conteúdo pode ter crase simples dentro; CommonMark
    // tira um espaço de cada ponta se não for tudo espaço), depois a simples.
    r = r.replace(/``([\s\S]+?)``/g, (_m, c: string) => {
      const body = c.length > 1 && c.startsWith(" ") && c.endsWith(" ") && c.trim().length > 0 ? c.slice(1, -1) : c;
      codes.push(body);
      return `\u0000C${codes.length - 1}\u0000`;
    });
    r = r.replace(/`([^`]+)`/g, (_m, c: string) => {
      codes.push(c);
      return `\u0000C${codes.length - 1}\u0000`;
    });
    r = r.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    r = r.replace(/(^|[^*])\*([^*\n]+)\*/g, (_m, pre: string, c: string) => `${pre}<em>${c}</em>`);
    r = r.replace(/!\[([^\]]*)\]\((https?:[^)\s]+|\/api\/uploads\/[^)\s]+)\)/g,
      (_m,t,u)=>`<img class="chat-image" src="${u}" alt="${t}" loading="lazy">`);
    r = r.replace(
      /\[([^\]]+)\]\((https?:[^)\s]+|\/api\/uploads\/[^)\s]+)\)/g,
      (_m, t: string, u: string) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`,
    );
    return r.replace(/\u0000C(\d+)\u0000/g, (_m, i: string) => `<code class="md-code">${codes[Number(i)]}</code>`);
  }
}

export function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
