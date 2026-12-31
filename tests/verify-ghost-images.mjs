// E2E: pega o texto REAL da mensagem com bug (session_part do opencode.db)
// e passa pelo renderMarkdown corrigido. Esperado: zero <img>, exemplos intactos.
import { DatabaseSync } from "node:sqlite";
import { renderMarkdown } from "../app/public/core/markdown.ts";

const db = new DatabaseSync("C:\\Users\\pauli\\Documents\\projetos\\visium\\data\\opencode\\opencode\\opencode.db", { readOnly: true });
const row = db.prepare(
  "SELECT data FROM session_part WHERE message_id='msg_2bdb330b2001UdYMEu99zwZRCT' AND type='text' LIMIT 1"
).get();
db.close();
let text = String(row.data);
try { text = JSON.parse(text).text ?? text; } catch {}

const html = renderMarkdown(text);
const imgs = html.match(/<img/g) ?? [];
const codes = html.match(/<code class="md-code">[^<]*!\[[^<]*<\/code>/g) ?? [];
console.log("imgs no HTML:", imgs.length);
console.log("exemplos de ![ preservados em <code>:", codes.length);
for (const c of codes) console.log("  ", c);
if (imgs.length === 0 && codes.length === 2) console.log("\nOK: fantasma morreu, exemplos voltaram a ser texto");
else { console.log("\nFALHOU"); console.log(html.slice(0, 800)); process.exitCode = 1; }