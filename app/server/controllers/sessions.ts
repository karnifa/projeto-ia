// Visium — controller: conversas (sessões do motor).
// Sidebar = lista de sessões do workspace; criar/renomear/deletar/mensagens/
// modelo por conversa são rotas nativas do motor (design §8.9/§8.10).
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AppContext } from "../lib/context.ts";
import { sendJson, readBody, fail } from "../lib/http.ts";

interface EngineSession {
  id: string;
  title?: string;
  model?: { id: string; providerID: string };
  parentID?: string | null;
  time?: { created?: number; updated?: number; busy?: number; idle?: number };
}

interface SessionSummary {
  id: string;
  title: string;
  updated: number;
  busy: boolean;
  model?: EngineSession["model"];
}

function summarize(s: EngineSession): SessionSummary {
  return {
    id: s.id,
    title: s.title?.trim() || "Sem título",
    model: s.model,
    busy: (s.time?.busy ?? 0) > (s.time?.idle ?? 0),
    updated: s.time?.updated ?? s.time?.created ?? 0,
  };
}

export async function list(ctx: AppContext, _req: IncomingMessage, res: ServerResponse): Promise<void> {
  const r = await ctx.engine.request<{ data?: EngineSession[] }>("GET", "/api/session");
  const sessions = (r.data ?? [])
    .filter((s) => !s.parentID) // sub-sessões/forks fora da sidebar (filtro fino: F4)
    .map(summarize)
    .sort((a, b) => b.updated - a.updated);
  sendJson(res, 200, { ok: true, sessions });
}

export async function create(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody<{ title?: string; agent?: string }>(req);
  // agent: executor da conversa (provado na F10.1 — só no creation-time;
  // PATCH do motor ignora agent em silêncio)
  const init: Record<string, unknown> = {};
  if (body?.title) init.title = body.title;
  if (body?.agent) init.agent = body.agent;
  const r = await ctx.engine.request<{ data?: EngineSession }>("POST", "/api/session", init);
  const s = r.data;
  if (!s?.id) {
    fail(res, 502, "motor nao criou sessao");
    return;
  }
  ctx.state.lastSessionId = s.id;
  ctx.persist();
  sendJson(res, 201, { ok: true, session: summarize(s) });
}

export async function destroy(ctx: AppContext, _req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  await ctx.engine.request("DELETE", `/api/session/${params[0]}`);
  if (ctx.state.lastSessionId === params[0]) {
    ctx.state.lastSessionId = null;
    ctx.persist();
  }
  sendJson(res, 200, { ok: true });
}

export async function rename(ctx: AppContext, req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const body = await readBody<{ title?: string }>(req);
  if (!body?.title?.trim()) {
    fail(res, 400, "title obrigatorio");
    return;
  }
  await ctx.engine.request("PATCH", `/api/session/${params[0]}`, { title: body.title.trim() });
  sendJson(res, 200, { ok: true });
}

/** Sessão completa do motor — tokens acumulados, cost, time (stats da UI). */
export async function getOne(ctx: AppContext, _req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const r = await ctx.engine.request<{ data?: Record<string, unknown> }>(
    "GET",
    `/api/session/${params[0]}`,
  );
  sendJson(res, 200, { ok: true, session: r.data ?? null });
}

export async function messages(ctx: AppContext, _req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const r = await ctx.engine.request<{ data?: unknown[] }>("GET", `/api/session/${params[0]}/message`);
  sendJson(res, 200, { ok: true, messages: r.data ?? [] });
}

export async function setModel(ctx: AppContext, req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const body = await readBody<{ id?: string; providerID?: string; variant?: string }>(req);
  if (!body?.id || !body.providerID) {
    fail(res, 400, "id e providerID obrigatorios");
    return;
  }
  await ctx.engine.request("POST", `/api/session/${params[0]}/model`, {
    model: { id: body.id, providerID: body.providerID, variant: body.variant },
  });
  sendJson(res, 200, { ok: true });
}

export async function permissions(ctx: AppContext, _req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const r = await ctx.engine.request<{ data?: unknown[] }>("GET", `/api/session/${params[0]}/permission`);
  sendJson(res, 200, { ok: true, permissions: r.data ?? [] });
}

export async function replyPermission(ctx: AppContext, req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const body = await readBody<{ decision?: string }>(req);
  if (!body?.decision || !["once", "always", "reject"].includes(body.decision)) {
    fail(res, 400, "decision obrigatoria (once|always|reject)");
    return;
  }
  await ctx.engine.request("POST", `/api/session/${params[0]}/permission/${params[1]}/reply`, {
    decision: body.decision,
  });
  sendJson(res, 200, { ok: true });
}

export async function forms(ctx: AppContext, _req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const r = await ctx.engine.request<{ data?: unknown[] }>("GET", `/api/session/${params[0]}/form`);
  sendJson(res, 200, { ok: true, forms: r.data ?? [] });
}

export async function replyForm(ctx: AppContext, req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const body = await readBody<{ answer?: Record<string, unknown> }>(req);
  if (!body?.answer) {
    fail(res, 400, "answer obrigatorio (objeto campo→valor)");
    return;
  }
  await ctx.engine.request("POST", `/api/session/${params[0]}/form/${params[1]}/reply`, {
    answer: body.answer,
  });
  sendJson(res, 200, { ok: true });
}

export async function folders(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if(req.method === "POST") {
    const b = await readBody<{action: string; id?: string; name?: string; sessionId?: string}>(req);
    if (!b) return fail(res,400,"Dados obrigatorios");
    if(b.action === "create" && b.name?.trim()) ctx.state.folders.push({id: crypto.randomUUID(), name:b.name.trim().slice(0,100)});
    else if(b.action === "move" && b.sessionId && (!b.id || ctx.state.folders.some(f=>f.id===b.id))) {
      if(b.id) ctx.state.sessionFolders[b.sessionId]=b.id;
      else delete ctx.state.sessionFolders[b.sessionId];
    } else if(b.action === "delete") {
      ctx.state.folders=ctx.state.folders.filter(f=>f.id!==b.id);
      for(const sid of Object.keys(ctx.state.sessionFolders)) if(ctx.state.sessionFolders[sid]===b.id) delete ctx.state.sessionFolders[sid];
    } else if(b.action === "rename" && b.name?.trim()) {
      const f=ctx.state.folders.find(f=>f.id===b.id); if(f) f.name=b.name.trim().slice(0,100);
    } else return fail(res,400,"Operacao inv?lida");
    ctx.persist();
  }
  sendJson(res,200,{folders:ctx.state.folders,sessionFolders:ctx.state.sessionFolders});
}
