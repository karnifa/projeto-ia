// Real local inference and playback; independent of OpenCode/Basalt.
import assert from "node:assert/strict";
import { CompanionService } from "../app/server/services/companion/companion.ts";
import { VoiceService } from "../app/server/services/companion/voice.ts";
import { isShortSpeechText, speechText } from "../app/server/services/companion/speech-text.ts";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label, timeout = 120000) {
  const end = Date.now() + timeout;
  while (!check() && Date.now() < end) await sleep(100);
  assert.ok(check(), label);
}
const companion = new CompanionService(process.env.VISIUM_TEST_PROFILE);
const voice = new VoiceService("kokoro-alex");
const updates = [];
companion.subscribe(update => updates.push(update));
try {
  companion.start();
  await until(() => companion.status().state === "ready", "local model ready");
  const text = "## Resultado\n\n**Corrigi o envio duplicado** no formulário. Antes, um clique rápido podia enviar duas mensagens. Agora o botão fica bloqueado durante o envio e cada solicitação é enviada uma única vez. Também revisei a restauração do campo após uma falha de rede. O texto digitado permanece disponível para uma nova tentativa, sem exigir que o usuário escreva tudo novamente.\n\n**Validação:** rodei 12 testes e todos passaram. Ainda não testei no celular.\n\n**Próximo passo:** testar a tela no celular antes de publicar. A aplicação ainda não foi publicada.";
  assert.equal(isShortSpeechText(speechText(text)), false, "live inference sample must exceed the short-text threshold");
  companion.handle({ type: "session.execution.started", data: { sessionID: "speech-test" } });
  companion.handle({ type: "session.text.ended", data: { sessionID: "speech-test", text } });
  companion.handle({ type: "session.execution.succeeded", data: { sessionID: "speech-test" } });
  await companion.queue;
  assert.ok(updates.length > 0, `final summary emitted: ${companion.status().error ?? "empty response"}`);
  const summary = updates[0].text;
  assert.ok(summary.length < text.length * 0.8, "summary must substantially condense the source");
  assert.doesNotMatch(summary, /\*\*|```|<think>/);
  assert.match(summary, /duplicad/i);
  assert.match(summary, /celular/i);
  assert.match(summary, /não|falta|pendência|antes|próximo/i);
  console.log(JSON.stringify({ profile: companion.status().profile, summary }));
  if (process.env.VISIUM_TEST_TEXT_ONLY === "1") {
    console.log("OK: resumo local.");
  } else {
  voice.speak(summary, "speech-test", "final");
  await until(() => voice.status().phase === "speaking", "real playback started");
  const start = Date.now();
  companion.silence("speech-test");
  await voice.cancel("speech-test");
  assert.equal(voice.status().active, false);
  console.log(JSON.stringify({ cancelledInMs: Date.now() - start }));
  voice.speak("Teste concluído. A voz pode falar novamente.", "next-turn");
  await until(() => voice.status().completedRequests > 0, "new speech completed");
  console.log("OK: resumo local, interrupção real e nova fala.");
  }
} finally { await Promise.allSettled([companion.stop(), voice.stop()]); }
