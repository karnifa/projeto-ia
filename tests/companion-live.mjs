import assert from "node:assert/strict";
import { once } from "node:events";
import { CompanionService } from "../app/server/services/companion/companion.ts";

const samples = [
  ["search-start", ["Leitura de README e server/index.ts iniciada", "Busca por rotas concluída: 3 resultados", "Leitura de controllers iniciou"], /arquivo|leitura|busca|verific/i],
  ["tests", ["Ferramenta test começou npm test", "A ferramenta informou resultado com sucesso"], /teste|test|verific|execu|ferramenta|sucesso/i],
  ["failure", ["Ferramenta test falhou: 2 testes falharam", "A execução continua ativa e está corrigindo falhas"], /falh|erro|teste|corrig/i],
];
for (const profile of ["qwen25-1.5b-q4km", "qwen3-0.6b-q8", "qwen3-1.7b-q8"]) {
  const service = new CompanionService(profile);
  service.start();
  const deadline = Date.now() + 120000;
  while (service.status().state !== "ready" && service.status().state !== "error" && Date.now() < deadline) await new Promise(r => setTimeout(r, 250));
  assert.equal(service.status().state, "ready", `${profile}: ${service.status().error}`);
  const results = [];
  const unsubscribe = service.subscribe(u => results.push(u.text));
  for (let i = 0; i < samples.length; i++) {
    const [id, facts, expected] = samples[i];
    service.handle({ type: "session.execution.started", data: { sessionID: id } });
    service.handle({ type: "session.tool.called", data: { sessionID: id, name: facts[0] } });
    service.handle({ type: "session.tool.success", data: { sessionID: id, name: facts[1] } });
    service.handle({ type: "session.text.ended", data: { sessionID: id, text: facts[2] } });
    await new Promise(r => setTimeout(r, 14000));
    if (results.at(-1)) assert.match(results.at(-1).toLowerCase(), expected);
    else results.push("(silêncio)");
  }
  unsubscribe(); await service.stop();
  console.log(JSON.stringify({ profile, samples: results }));
}

// Basalt direct API smoke request, no OpenCode session mutation.
const basalt = await fetch("http://127.0.0.1:8090/v1/chat/completions", {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ model: "qwen4", max_tokens: 80, temperature: 0.2,
    messages: [{ role: "system", content: "Responda em português em uma frase." },
      { role: "user", content: "Resuma o andamento: encontrei 3 arquivos e agora estou validando as alterações." }] })
});
const basaltBody = await basalt.text();
assert.ok(basalt.ok, `Basalt HTTP ${basalt.status}: ${basaltBody}`);
const answer = JSON.parse(basaltBody);
assert.ok(answer.choices?.[0]?.message?.content);
console.log(JSON.stringify({ basalt: answer.choices[0].message.content }));
