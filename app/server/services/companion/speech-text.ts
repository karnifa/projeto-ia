/** Apply to complete, already-cleaned public text, never a streaming prefix. */
export function isShortSpeechText(text: string): boolean {
  const normalized = text.trim().replace(/\s+/g, " ");
  return normalized.length > 0 && normalized.length <= 400 && normalized.split(" ").length <= 60;
}

/** Visible text for speech: preserve content, remove presentation syntax. */
export function speechText(source: string): string {
  const code: string[] = [];
  const protect = (text: string) => `\uE000${code.push(text) - 1}\uE001`;
  return source
    .replace(/<think\b[^>]*>[\s\S]*?(?:<\/think>|$)/gi, "")
    .replace(/```[^\n]*\n([\s\S]*?)(?:```|$)/g, (_match, text: string) => protect(text))
    .replace(/~~~[^\n]*\n([\s\S]*?)(?:~~~|$)/g, (_match, text: string) => protect(text))
    .replace(/(`+)([^\n]*?)\1/g, (_match, _ticks: string, text: string) => protect(text))
    .replace(/!\[([^\]]*)\]\([^\n]*?\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^\n]*?\)/g, "$1")
    .replace(/<https?:\/\/[^>]+>/g, match => match.slice(1, -1))
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s*|[-+*]\s+(?:\[[ xX]\]\s*)?)/gm, "")
    .replace(/^\s*[-*_]{3,}\s*$/gm, "")
    .replace(/^\s*\|?\s*:?-{3,}[^\n]*$/gm, "")
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, "$1$2")
    .replace(/\*([^*\n]+)\*|(?<!\w)_([^_\n]+)_(?!\w)/g, "$1$2")
    .replace(/~~([^~]+)~~/g, "$1").replace(/`+/g, "")
    .replace(/\|/g, "; ").replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n/g, "\n")
    .replace(/\uE000(\d+)\uE001/g, (_match, index: string) => code[Number(index)] ?? "")
    .trim();
}

/** Split at sentence/word boundaries, without dropping the end of long answers. */
export function speechChunks(text: string, limit = 700): string[] {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    const head = rest.slice(0, limit + 1);
    let end = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "), head.lastIndexOf("\n"));
    if (end < limit / 3) end = head.lastIndexOf(" ");
    if (end <= 0) end = limit; else end++;
    chunks.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}
