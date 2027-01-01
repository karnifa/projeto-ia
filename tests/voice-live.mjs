import assert from "node:assert/strict";
import { VoiceService } from "../app/server/services/companion/voice.ts";
const voice = new VoiceService("kokoro-alex");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label, timeout = 180000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    assert.notEqual(voice.status().state, "error", `${label}: ${voice.status().error ?? "worker error"}`);
    if (check()) return;
    await sleep(500);
  }
  assert.fail(`${label}: timeout; state=${voice.status().state}, error=${voice.status().error}`);
}
async function speak(profile, text) {
  if (voice.status().profile !== profile) await voice.select(profile);
  await until(() => voice.status().state === "ready", `${profile} load`);
  const before = voice.status().completedRequests;
  voice.speak(text);
  await until(() => voice.status().completedRequests > before, `${profile} synthesis/playback`);
  console.log(JSON.stringify({ profile, state: voice.status().state, completed: voice.status().completedRequests }));
}
voice.start();
await speak("kokoro-alex", "Teste real da voz Alex.");
await speak("kokoro-dora", "Teste real da voz Dora.");
await speak("kokoro-santa", "Teste real da voz Santa.");
await speak("qwen3-design", "Teste real da voz Qwen tres.");
await voice.stop();
console.log("OK: quatro perfis sintetizaram e tocaram audio localmente.");



