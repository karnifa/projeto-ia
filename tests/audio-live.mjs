// Opt-in hardware smoke test. No recording unless Ctrl direito is held.
import assert from "node:assert/strict";
import { AudioService } from "../app/server/services/audio/audio.ts";

const audio = new AudioService();
const duplicate = new AudioService();
async function waitFor(service, states) {
  const end = Date.now() + 60000;
  while (!states.includes(service.status().state) && Date.now() < end) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  console.log(service.status());
}
try {
  audio.start();
  await waitFor(audio, ["ready", "error"]);
  assert.equal(audio.status().state, "ready");
  duplicate.start();
  await waitFor(duplicate, ["error"]);
  assert.match(duplicate.status().lastError, /já está aberto/);
} finally {
  await Promise.all([duplicate.shutdown(), audio.shutdown()]);
}
assert.equal(audio.status().pid, null);
console.log("OK: modelo, microfone, instância única e encerramento do ditado real.");
