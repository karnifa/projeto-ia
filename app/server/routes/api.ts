// Visium — router da API (table-driven, zero framework).
// Convenção MVC: routes → controllers → services → engine. O router só
// faz match e extrai params; controllers orquestram; services têm regra.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AppContext } from "../lib/context.ts";
import { sendJson, fail, BodyParseError } from "../lib/http.ts";
import * as sessions from "../controllers/sessions.ts";
import * as uploads from "../controllers/uploads.ts";
import * as chat from "../controllers/chat.ts";
import * as engineData from "../controllers/engine-data.ts";
import * as providersCtl from "../controllers/providers.ts";
import * as misc from "../controllers/misc.ts";

export const VERSION = "0.1.0";

type Handler = (
  ctx: AppContext,
  req: IncomingMessage,
  res: ServerResponse,
  params: string[],
) => Promise<void>;

interface Route {
  method: string;
  pattern: RegExp;
  handler: Handler;
}

async function health(ctx: AppContext, _req: IncomingMessage, res: ServerResponse): Promise<void> {
  const st = ctx.engine.status();
  sendJson(res, 200, {
    ok: true,
    name: "visium",
    version: VERSION,
    time: new Date().toISOString(),
    skin: ctx.state.activeSkin,
    audio: ctx.audio.status(),
    companion: ctx.companion.status(),
    voice: ctx.voice.status(),
    engine: {
      managed: st.managed,
      state: st.state,
      url: st.url,
      pid: st.pid,
      version: st.version,
      restarts: st.restarts,
      lastError: st.lastError,
    },
    events: { subscribers: ctx.bridge.subscriberCount() },
  });
}

async function events(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  ctx.bridge.handle(req, res);
}

const routes: Route[] = [
 {method:"POST",pattern:/^\/api\/uploads$/,handler:uploads.upload},
 {method:"GET",pattern:/^\/api\/uploads\/([^/]+)$/,handler:uploads.file},
  {method:"GET",pattern:/^\/api\/folders$/,handler:sessions.folders},
  {method:"POST",pattern:/^\/api\/folders$/,handler:sessions.folders},
  { method: "GET", pattern: /^\/api\/health$/, handler: health },
  { method: "GET", pattern: /^\/api\/events$/, handler: events },
  // conversas
  { method: "GET", pattern: /^\/api\/sessions$/, handler: sessions.list },
  { method: "POST", pattern: /^\/api\/sessions$/, handler: sessions.create },
  { method: "GET", pattern: /^\/api\/sessions\/([^/]+)\/messages$/, handler: sessions.messages },
  { method: "GET", pattern: /^\/api\/sessions\/([^/]+)$/, handler: sessions.getOne },
  { method: "PATCH", pattern: /^\/api\/sessions\/([^/]+)$/, handler: sessions.rename },
  { method: "DELETE", pattern: /^\/api\/sessions\/([^/]+)$/, handler: sessions.destroy },
  { method: "POST", pattern: /^\/api\/sessions\/([^/]+)\/model$/, handler: sessions.setModel },
  { method: "GET", pattern: /^\/api\/sessions\/([^/]+)\/permissions$/, handler: sessions.permissions },
  { method: "POST", pattern: /^\/api\/sessions\/([^/]+)\/permissions\/([^/]+)\/reply$/, handler: sessions.replyPermission },
  { method: "GET", pattern: /^\/api\/sessions\/([^/]+)\/forms$/, handler: sessions.forms },
  { method: "POST", pattern: /^\/api\/sessions\/([^/]+)\/forms\/([^/]+)\/reply$/, handler: sessions.replyForm },
  // chat
  { method: "POST", pattern: /^\/api\/chat$/, handler: chat.post },
  // motor: dados
  { method: "GET", pattern: /^\/api\/models$/, handler: engineData.models },
  { method: "GET", pattern: /^\/api\/skills$/, handler: engineData.skills },
  { method: "POST", pattern: /^\/api\/skills\/([^/]+)\/toggle$/, handler: engineData.skillToggle },
  { method: "GET", pattern: /^\/api\/mcp-servers$/, handler: engineData.mcpList },
  { method: "PUT", pattern: /^\/api\/mcp-servers\/([^/]+)$/, handler: engineData.mcpAdd },
  { method: "DELETE", pattern: /^\/api\/mcp-servers\/([^/]+)$/, handler: engineData.mcpRemove },
  { method: "POST", pattern: /^\/api\/mcp-servers\/([^/]+)\/connect$/, handler: engineData.mcpConnect },
  { method: "POST", pattern: /^\/api\/mcp-servers\/([^/]+)\/disconnect$/, handler: engineData.mcpDisconnect },
  { method: "GET", pattern: /^\/api\/agents$/, handler: engineData.agents },
  { method: "POST", pattern: /^\/api\/agents$/, handler: engineData.saveAgent },
  { method: "PUT", pattern: /^\/api\/agents\/([^/]+)$/, handler: engineData.saveAgent },
  { method: "DELETE", pattern: /^\/api\/agents\/([^/]+)$/, handler: engineData.saveAgent },
  // providers
  { method: "GET", pattern: /^\/api\/providers$/, handler: providersCtl.list },
  { method: "POST", pattern: /^\/api\/providers$/, handler: providersCtl.create },
  { method: "POST", pattern: /^\/api\/providers\/([^/]+)\/activate$/, handler: providersCtl.setActive },
  // config do Visium
  { method: "GET", pattern: /^\/api\/config$/, handler: misc.visiumConfig },
  { method: "POST", pattern: /^\/api\/config\/auto-approve$/, handler: misc.setAutoApprove },
  { method: "POST", pattern: /^\/api\/config\/audio$/, handler: misc.setAudio },
  { method: "POST", pattern: /^\/api\/config\/companion-model$/, handler: misc.companionModel },
  { method: "POST", pattern: /^\/api\/config\/companion-voice$/, handler: misc.companionVoice },
  { method: "POST", pattern: /^\/api\/config\/speech-mode$/, handler: misc.speechMode },
  { method: "POST", pattern: /^\/api\/voice\/stop$/, handler: misc.stopVoice },
  // skins
  { method: "GET", pattern: /^\/api\/skins$/, handler: misc.skins },
  { method: "POST", pattern: /^\/api\/skins\/active$/, handler: misc.setActiveSkin },
  { method: "GET", pattern: /^\/api\/skins\/([^/]+)\/tokens$/, handler: misc.skinsTokens },
  // artefatos
  { method: "GET", pattern: /^\/api\/artifacts$/, handler: misc.artifacts },
  { method: "GET", pattern: /^\/api\/artifacts\/([^/]+)$/, handler: misc.artifactFile },
];

export async function handleApi(
  ctx: AppContext,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/")) return false;
  const method = req.method ?? "GET";
  for (const route of routes) {
    if (route.method !== method) continue;
    const m = route.pattern.exec(url.pathname);
    if (!m) continue;
    try {
      await route.handler(ctx, req, res, m.slice(1).map(decodeURIComponent));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (res.headersSent) {
        res.end();
        return true;
      }
      if (err instanceof BodyParseError) {
        fail(res, 400, msg);
      } else {
        const upstream = /engine|HTTP \d|-> \d|ECONNREFUSED|fetch failed|timeout/i.test(msg);
        fail(res, upstream ? 502 : 500, msg);
      }
    }
    return true;
  }
  fail(res, 404, `rota nao encontrada: ${method} ${url.pathname}`);
  return true;
}
