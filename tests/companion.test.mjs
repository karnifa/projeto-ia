import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { once } from "node:events";
import { handleApi } from "../app/server/routes/api.ts";
import { CompanionService } from "../app/server/services/companion/companion.ts";
import { VoiceService } from "../app/server/services/companion/voice.ts";
import { speechText, speechChunks, isShortSpeechText } from "../app/server/services/companion/speech-text.ts";

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn) {
  const end = Date.now() + 5000;
  while (!fn() && Date.now() < end) await sleep(20);
  assert.ok(fn(), "condition timed out");
}
const event = (service, type, data = {}) => service.handle({ type: `session.${type}`, data: { sessionID: "a", ...data } });
function companion(t, mode = "summary") {
  const service = new CompanionService(undefined, mode);
  service.state = "ready";
  const updates = [];
  service.subscribe(update => updates.push(update));
  t.after(() => service.stop());
  event(service, "execution.started");
  return { service, updates };
}

test("speech removes presentation while preserving visible content and long answer tail", () => {
  const text = speechText("# Resultado\n**Dois testes** e *um erro*.\n- [Documentação](https://example.com)\n```js\nconst total = 2;\n```\n| Item | Valor |\n| --- | --- |\n| Total | 2 |");
  assert.match(text, /Dois testes e um erro/);
  assert.match(text, /const total = 2/);
  assert.doesNotMatch(text, /\*|```|https:|---/);
  assert.equal(speechText("`a*b*c <tag>` e **negrito**"), "a*b*c <tag> e negrito");
  const long = ("Texto público. ").repeat(3000) + "FIM ÚNICO";
  const chunks = speechChunks(long);
  assert.ok(chunks.length > 20);
  assert.ok(chunks.every(c => c.length <= 700));
  assert.equal(chunks.join(" "), long);
});

test("summary mode summarizes final instead of reading source; full mode emits each text once", async t => {
  const { service, updates } = companion(t);
  service.summarize = async () => "Corrigi dois testes; falta revisar a tela.";
  event(service, "text.ended", { text: "**Texto completo** com detalhes extensos. ".repeat(20) });
  event(service, "execution.succeeded");
  await service.queue;
  assert.equal(updates.length, 1);
  assert.equal(updates[0].kind, "final");
  assert.equal(updates[0].text, "Corrigi dois testes; falta revisar a tela.");
  service.setMode("full");
  event(service, "execution.started");
  event(service, "text.ended", { text: "**Primeiro**", ordinal: 1 });
  event(service, "text.ended", { text: "**Primeiro**", ordinal: 1 });
  event(service, "text.ended", { text: "Segundo", ordinal: 2 });
  event(service, "execution.succeeded");
  assert.deepEqual(updates.slice(1).map(u => u.text), ["Primeiro", "Segundo"]);
});

test("late progress is discarded after final and cancellation silences the remainder of the turn", async t => {
  const { service, updates } = companion(t);
  let release;
  service.summarize = () => new Promise(resolve => { release = resolve; });
  event(service, "tool.called", { name: "read" });
  service.enqueue("a", service.turns.get("a"), false);
  await until(() => release);
  event(service, "text.ended", { text: "Trabalho concluído com detalhes da validação. ".repeat(20) });
  event(service, "execution.succeeded");
  service.summarize = async () => "Resultado final resumido.";
  release("Progresso antigo.");
  await service.queue;
  assert.deepEqual(updates.map(u => u.text), ["Resultado final resumido."]);
  event(service, "execution.started");
  service.silence("a");
  event(service, "text.ended", { text: "Não deve falar." });
  event(service, "execution.succeeded");
  await service.queue;
  assert.equal(updates.length, 1);
  event(service, "execution.started");
  event(service, "text.ended", { text: "Nova solicitação." });
  event(service, "execution.succeeded");
  await service.queue;
  assert.equal(updates.length, 2);
});

test("continuous deltas do not starve progress; switching session drops old summaries", async t => {
  const { service, updates } = companion(t);
  service.summarize = async () => "Lendo os arquivos.";
  event(service, "tool.called", { name: "read" });
  for (let i = 0; i < 12; i++) { event(service, "text.delta", { delta: "a" }); await sleep(100); }
  assert.equal(updates.length, 1);
  event(service, "execution.started", { sessionID: "b" });
  event(service, "text.ended", { text: "Final de outra sessão." });
  event(service, "execution.succeeded");
  await service.queue;
  assert.equal(updates.length, 1);
});

test("long answers are summarized in bounded pieces including their final facts", async t => {
  const { service, updates } = companion(t);
  const inputs = [];
  service.summarize = async text => { inputs.push(text); return text.includes("NÃO PUBLICADO") ? "Não publicado; falta validar." : "Arquivos revisados."; };
  event(service, "text.ended", { text: "Revisei os arquivos do projeto. ".repeat(400) + "NÃO PUBLICADO" });
  event(service, "execution.succeeded");
  await service.queue;
  assert.ok(inputs.length > 3);
  assert.ok(inputs.every(text => text.length <= 2600));
  assert.ok(inputs.some(text => text.includes("NÃO PUBLICADO")));
  assert.equal(updates.length, 1);
});

test("partial public text produces progress before text.ended", async t => {
  const { service, updates } = companion(t);
  service.summarize = async text => { assert.match(text, /dois arquivos/); return "Dois arquivos revisados."; };
  event(service, "text.delta", { delta: "Já revisei dois arquivos. Falta validar os testes. ".repeat(20) });
  await until(() => updates.length > 0);
  assert.equal(updates[0].kind, "progress");
});

test("short complete messages bypass inference even when the local model is unavailable", async t => {
  const { service, updates } = companion(t);
  service.state = "missing-files";
  service.summarize = async () => assert.fail("short text must not request a summary");
  event(service, "text.ended", { text: "**Pronto!** Corrigi o erro. Pode testar novamente.", ordinal: 1 });
  event(service, "text.ended", { text: "**Pronto!** Corrigi o erro. Pode testar novamente.", ordinal: 1 });
  event(service, "text.ended", { text: "O histórico foi preservado.", ordinal: 2 });
  event(service, "execution.succeeded");
  await service.queue;
  assert.deepEqual(updates.map(u => u.text), ["Pronto! Corrigi o erro. Pode testar novamente.", "O histórico foi preservado."]);
  assert.ok(updates.every(u => u.kind === "text"));
});

test("short streaming prefixes are not summarized or spoken before completion", async t => {
  const { service, updates } = companion(t);
  service.summarize = async () => assert.fail("short partial text must wait");
  event(service, "text.delta", { delta: "Estou verificando" });
  service.enqueue("a", service.turns.get("a"), false);
  await service.queue;
  assert.equal(updates.length, 0);
  event(service, "text.ended", { text: "Estou verificando os arquivos." });
  assert.equal(updates[0].text, "Estou verificando os arquivos.");
  service.silence("a");
  event(service, "text.ended", { text: "Mais uma mensagem curta.", ordinal: 2 });
  event(service, "execution.succeeded");
  await service.queue;
  assert.equal(updates.length, 1);
});

test("short-text limits use visible text and require both word and character limits", () => {
  assert.equal(isShortSpeechText("a ".repeat(60)), true);
  assert.equal(isShortSpeechText("a ".repeat(61)), false);
  assert.equal(isShortSpeechText("x".repeat(400)), true);
  assert.equal(isShortSpeechText("x".repeat(401)), false);
  assert.equal(isShortSpeechText(speechText("[Pronto](https://example.com/" + "x".repeat(500) + ")")), true);
  assert.equal(isShortSpeechText(" \n\t "), false);
});

test("mixed short and long messages summarize only the long content at turn end", async t => {
  const { service, updates } = companion(t);
  const inputs = [];
  service.summarize = async text => { inputs.push(text); return "Resumo do trabalho extenso."; };
  event(service, "text.ended", { text: "Vou começar pela configuração.", ordinal: 1 });
  event(service, "text.ended", { text: "Detalhes extensos sobre os arquivos revisados. ".repeat(20), ordinal: 2 });
  event(service, "execution.succeeded");
  await service.queue;
  assert.deepEqual(updates.map(u => u.text), ["Vou começar pela configuração.", "Resumo do trabalho extenso."]);
  assert.ok(inputs.every(text => !text.includes("Vou começar")));
});

test("final summary retries silence and overlong answers instead of speaking the source", async t => {
  const service = new CompanionService();
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const replies = ["SILENCIO", "Detalhes repetidos. ".repeat(40), "Corrigi o envio duplicado. Falta validar no celular."];
  let requests = 0;
  globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: replies[requests++] } }] }), { headers: { "content-type": "application/json" } });
  const source = "Corrigi o envio duplicado. ".repeat(10) + "Ainda falta validar no celular.";
  const result = await service.summarize(source, true, "");
  assert.equal(result, replies[2]);
  assert.equal(requests, 3);
});

test("voice waits for readiness and matching completion; cancel interrupts playback and allows next turn", async t => {
  const voice = new VoiceService("kokoro-alex", { executable: process.execPath, args: [fileURLToPath(new URL("./fixtures/voice-worker.mjs", import.meta.url))] });
  t.after(() => voice.stop());
  voice.speak("LONG texto", "a");
  voice.speak("Segundo bloco", "a");
  assert.equal(voice.status().active, true);
  await until(() => voice.status().phase === "speaking");
  assert.equal(voice.status().completedRequests, 0);
  await voice.cancel("b");
  assert.equal(voice.status().active, true);
  await voice.cancel("a");
  assert.equal(voice.status().active, false);
  voice.speak("Nova fala", "b");
  await until(() => voice.status().completedRequests === 1);
  assert.equal(voice.status().active, false);
  assert.equal(voice.status().sessionId, "b");
});

test("HTTP validates and persists reading preference; stop affects voice only", async t => {
  const calls = [];
  const ctx = {
    state: { speechMode: "summary" },
    persist() { calls.push(["persist", this.state.speechMode]); },
    companion: { setMode(mode) { calls.push(["mode", mode]); }, silence(id) { calls.push(["silence", id]); } },
    voice: { async cancel(id) { calls.push(["cancel", id]); }, status() { return { active: false }; } },
  };
  const server = createServer(async (req, res) => {
    await handleApi(ctx, req, res, new URL(req.url, "http://localhost"));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const post = (path, body) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  assert.equal((await post("/api/config/speech-mode", { mode: "bad" })).status, 400);
  assert.deepEqual(calls, []);
  assert.equal((await post("/api/config/speech-mode", { mode: "full" })).status, 200);
  assert.equal(ctx.state.speechMode, "full");
  assert.deepEqual(calls, [["mode", "full"], ["cancel", undefined], ["persist", "full"]]);
  assert.equal((await post("/api/voice/stop", {})).status, 400);
  assert.equal((await post("/api/voice/stop", { sessionId: "a" })).status, 200);
  assert.deepEqual(calls.slice(-2), [["silence", "a"], ["cancel", "a"]]);
});

test("a final summary preserves short messages waiting in the speech queue", async t => {
  const voice = new VoiceService("kokoro-alex", { executable: process.execPath, args: [fileURLToPath(new URL("./fixtures/voice-worker.mjs", import.meta.url))] });
  t.after(() => voice.stop());
  voice.speak("Progresso antigo", "a", "progress");
  voice.speak("Mensagem curta completa", "a", "text");
  voice.speak("Resumo final", "a", "final");
  await until(() => voice.status().completedRequests === 2 && !voice.status().active);
});
