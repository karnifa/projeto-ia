// Visium — servidor (bootstrap HTTP).
// Roda: node app/server/index.ts  (Node >= 22.18, type stripping nativo)
// Flags: --no-browser · env VISIUM_NO_BROWSER=1
// Camadas: routes/api → controllers → services → engine (design §8.3).
import { createServer } from "node:http";
import { exec } from "node:child_process";
import { loadState, saveState } from "./lib/state.ts";
import { serveStatic } from "./lib/serve-static.ts";
import { EngineService } from "./services/engine/engine.ts";
import { EventBridge } from "./services/engine/bridge.ts";
import { handleApi } from "./routes/api.ts";
import type { AppContext } from "./lib/context.ts";

const state = loadState();
const port = state.ports.app;

const engine = new EngineService(state, {
  onReady: () => console.log(`[visium] motor pronto (${engine.status().version ?? "?"})`),
  onDown: () => console.log("[visium] motor parado"),
});
const bridge = new EventBridge(engine);

const ctx: AppContext = {
  state,
  persist: () => saveState(state),
  engine,
  bridge,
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

server.listen(port, "127.0.0.1", () => {
  console.log(`[visium] app em http://127.0.0.1:${port} (skin: ${state.activeSkin})`);
  const noBrowser = process.argv.includes("--no-browser") || process.env.VISIUM_NO_BROWSER === "1";
  if (!noBrowser) exec(`start "" "http://127.0.0.1:${port}"`);
  // Motor sobe em paralelo: o HTTP não espera; o chip da UI mostra o ciclo.
  bridge.begin();
  void engine.start();
});

// ---------- shutdown ----------

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    console.log(`[visium] ${sig} — desligando...`);
    bridge.stop();
    void engine.stop().then(() => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 3000).unref();
    });
  });
}
