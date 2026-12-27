// Visium — servidor (bootstrap HTTP).
// Roda: node app/server/index.ts  (Node >= 22.18, type stripping nativo)
// Flags: --no-browser · env VISIUM_NO_BROWSER=1
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { exec } from "node:child_process";
import { loadState } from "./lib/state.ts";
import { serveStatic } from "./lib/serve-static.ts";

const state = loadState();
const port = state.ports.app;
const VERSION = "0.1.0";

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (url.pathname === "/api/health" && req.method === "GET") {
    sendJson(res, 200, {
      ok: true,
      name: "visium",
      version: VERSION,
      time: new Date().toISOString(),
      skin: state.activeSkin,
      engine: { managed: false, url: null }, // F2: ciclo de vida em services/engine
    });
    return true;
  }
  return false;
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? `127.0.0.1:${port}`}`);
  void (async () => {
    try {
      if (await handleApi(req, res, url)) return;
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

server.listen(port, "127.0.0.1", () => {
  console.log(`[visium] app em http://127.0.0.1:${port} (skin: ${state.activeSkin})`);
  const noBrowser = process.argv.includes("--no-browser") || process.env.VISIUM_NO_BROWSER === "1";
  if (!noBrowser) {
    exec(`start "" "http://127.0.0.1:${port}"`);
  }
});
