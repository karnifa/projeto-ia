import { listAgents, changeAgent, AgentError } from "../services/agents/agents.ts";
// Visium — controller: dados do motor (models, skills, MCPs, agents).
// Passthrough fino: o shape bruto fica num só lugar (design §8.10 — camada
// anti-experimental: se o motor mudar de shape, só aqui muda).
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AppContext } from "../lib/context.ts";
import { sendJson, readBody, fail } from "../lib/http.ts";
import { workspaceSkillFolder, disabledSkills, toggleSkill } from "../services/skills/skills.ts";

export async function models(ctx: AppContext, _req: IncomingMessage, res: ServerResponse): Promise<void> {
  const [m, d] = await Promise.all([
    ctx.engine.request<{ data?: Array<{ id: string; providerID: string; name?: string }> }>("GET", "/api/model"),
    ctx.engine.request<{ data?: { id?: string; providerID?: string } }>("GET", "/api/model/default"),
  ]);
  sendJson(res, 200, { ok: true, models: m.data ?? [], default: d.data ?? null });
}

export async function skills(ctx: AppContext, _req: IncomingMessage, res: ServerResponse): Promise<void> {
  const r = await ctx.engine.request<{ data?: Array<Record<string, unknown>> }>("GET", "/api/skill");
  const list = (r.data ?? []).map((s) => {
    const path = (s.path as string) ?? "";
    const folder = path ? workspaceSkillFolder(path) : null;
    const ws = !!folder;
    return {
      id: s.id,
      name: s.name,
      description: s.description,
      path,
      source: ws ? "workspace" : "global",
      toggleable: ws,
      folder,
      enabled: true,
    };
  });
  sendJson(res, 200, { ok: true, skills: [...list, ...disabledSkills()] });
}

/** Toggle de skill drop-in: { enabled } move a pasta + reload do motor. */
export async function skillToggle(
  ctx: AppContext,
  req: IncomingMessage,
  res: ServerResponse,
  params: string[],
): Promise<void> {
  const body = await readBody<{ enabled?: boolean }>(req);
  if (typeof body?.enabled !== "boolean") {
    fail(res, 400, "enabled obrigatorio (boolean)");
    return;
  }
  const r = await toggleSkill(ctx.engine, params[0], body.enabled);
  sendJson(res, 200, { ok: true, ...r });
}

export async function mcpList(ctx: AppContext, _req: IncomingMessage, res: ServerResponse): Promise<void> {
  const r = await ctx.engine.request<{ data?: Array<Record<string, unknown>> }>("GET", "/api/mcp");
  sendJson(res, 200, { ok: true, servers: r.data ?? [] });
}

export async function mcpAdd(ctx: AppContext, req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const name = params[0];
  const body = await readBody<Record<string, unknown>>(req);
  if (!body || !body.type) {
    fail(res, 400, "config do MCP obrigatoria (type: remote|local)");
    return;
  }
  await ctx.engine.request("PUT", `/api/experimental/mcp/${name}`, { config: body });
  sendJson(res, 201, { ok: true, server: name });
}

export async function mcpRemove(ctx: AppContext, _req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  await ctx.engine.request("DELETE", `/api/experimental/mcp/${params[0]}`);
  sendJson(res, 200, { ok: true });
}

export async function mcpConnect(ctx: AppContext, _req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  await ctx.engine.request("POST", `/api/experimental/mcp/${params[0]}/connect`);
  sendJson(res, 200, { ok: true });
}

export async function mcpDisconnect(ctx: AppContext, _req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  await ctx.engine.request("POST", `/api/experimental/mcp/${params[0]}/disconnect`);
  sendJson(res, 200, { ok: true });
}

export async function agents(ctx: AppContext, _req: IncomingMessage, res: ServerResponse): Promise<void> {
  sendJson(res, 200, { ok: true, canManage: true, agents: await listAgents(ctx.engine) });
}

export async function saveAgent(ctx: AppContext, req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const body = await readBody<Record<string, unknown>>(req) ?? {};
  const id = params[0] ?? (typeof body.id === "string" ? body.id : "");
  try {
    await changeAgent(ctx.engine, req.method!, id, body);
    sendJson(res, req.method === "POST" ? 201 : 200, { ok: true });
  } catch (err) {
    if (err instanceof AgentError) fail(res, err.status, err.message);
    else throw err;
  }
}
