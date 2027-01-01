// Visium — servidor (bootstrap HTTP).
// Roda: node app/server/index.ts  (Node >= 22.18, type stripping nativo)
// Flags: --no-browser · env VISIUM_NO_BROWSER=1 · VISIUM_PORT · VISIUM_HOST · VISIUM_MDNS_NAME
// Camadas: routes/api → controllers → services → engine (design §8.3).
import { createServer } from "node:http";
import { exec } from "node:child_process";
import { networkInterfaces } from "node:os";
import { loadState, saveState } from "./lib/state.ts";
import { serveStatic } from "./lib/serve-static.ts";
import { startMdns, startLlmnr } from "./lib/mdns.ts";
import { EngineService } from "./services/engine/engine.ts";
import { EventBridge } from "./services/engine/bridge.ts";
import { handleApi } from "./routes/api.ts";
import type { AppContext } from "./lib/context.ts";
import { AudioService } from "./services/audio/audio.ts";
import { protectProcessTree } from "./services/lifecycle/guard.ts";
import { CompanionService } from "./services/companion/companion.ts";
import { VoiceService } from "./services/companion/voice.ts";

try {
  await protectProcessTree();
} catch (err) {
  console.error("[visium] Não foi possível proteger o encerramento conjunto:", err);
  process.exit(1);
}

const state = loadState();
// VISIUM_PORT tem prioridade (o botão .cmd fixa a porta — o estado em
// data/visium.json é sobrescrito a cada mensagem pelo chat); o estado
// converge no boot, então log, /api/config e persistem coerentes.
const port = Number(process.env.VISIUM_PORT) || state.ports.app;
state.ports.app = port;
const host = process.env.VISIUM_HOST ?? state.host;
state.host=host;

/** Endereços IPv4 não-loopback da máquina — pra logar os acessos de rede. */
function lanUrls(): string[] {
  const urls: string[] = [];
  for (const nets of Object.values(networkInterfaces())) {
    for (const net of nets ?? []) {
      if (net.family === "IPv4" && !net.internal) urls.push(`http://${net.address}:${port}`);
    }
  }
  return urls;
}

const engine = new EngineService(state, {
  onReady: () => console.log(`[visium] motor pronto (${engine.status().version ?? "?"})`),
  onDown: () => console.log("[visium] motor parado"),
});
const bridge = new EventBridge(engine);
const audio = new AudioService(state.audioEnabled);
const companion = new CompanionService(state.companionProfile, state.speechMode);
const voice = new VoiceService(state.voiceProfile);
bridge.subscribeEngine(event => {
  if (event.type === "session.execution.started") void voice.cancel();
  if (["session.execution.failed", "session.execution.interrupted"].includes(event.type)) void voice.cancel(String(event.data?.sessionID ?? ""));
  companion.handle(event);
});
voice.subscribe(() => bridge.publishLocal({ type: "voice.status", data: voice.status() }));
companion.subscribe(update => { voice.speak(update.text, update.sessionId, update.kind, true); bridge.publishLocal({ type: "companion.update", data: update as unknown as Record<string, unknown> }); });

const ctx: AppContext = {
  state,
  persist: () => saveState(state),
  engine,
  bridge,
  audio,
  companion,
  voice,
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? `127.0.0.1:${port}`}`);
  void (async () => {
    try {
      if (await handleApi(ctx, req, res, url)) return;
      if (await serveStatic(res, url.pathname)) return;
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("404 — Visium");
    } catch (err) {
      console.error("[visium] erro:", err);
      if (res.headersSent) res.end();
      else {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
        res.end("500 — Visium");
      }
    }
  })();
});

// ---------- boot ----------

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`[visium] porta ${String(port)} ja em uso — libere a porta ou ajuste data/visium.json`);
  } else {
    console.error("[visium] erro no listen:", err.message);
  }
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`[visium] app em http://127.0.0.1:${port} (skin: ${state.activeSkin})`);
  if (host !== "127.0.0.1" && host !== "localhost") {
    for (const u of lanUrls()) console.log(`[visium] rede: ${u}`);
  }
  startLlmnr(process.env.VISIUM_MDNS_NAME ?? "visium");
  startMdns(process.env.VISIUM_MDNS_NAME ?? "visium");
  const noBrowser = process.argv.includes("--no-browser") || process.env.VISIUM_NO_BROWSER === "1";
  if (!noBrowser) exec(`start "" "http://127.0.0.1:${port}"`);
  // Motor sobe em paralelo: o HTTP não espera; o chip da UI mostra o ciclo.
  bridge.begin();
  void engine.start();
  audio.start();
  companion.start();
  voice.start();
});

// ---------- shutdown ----------

let shuttingDown = false;
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const) {
  process.on(sig, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[visium] ${sig} — desligando...`);
    // The Windows guardian cleans descendants even if cleanup stalls.
    setTimeout(() => process.exit(0), 5000).unref();
    bridge.stop();
    void Promise.allSettled([audio.shutdown(), companion.stop(), voice.stop(), engine.stop()]).then(() => {
      server.close(() => process.exit(0));
      server.closeAllConnections();
    });
  });
}
