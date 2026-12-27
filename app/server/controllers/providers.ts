// Visium — controller: providers (design §8.8).
// GET  /api/providers            → lista + modelos por provider + default atual
// POST /api/providers            → cadastrar { name?, url, apiKey?, models? }
// POST /api/providers/{id}/activate → provider ativo (grava config.model)
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AppContext } from "../lib/context.ts";
import { sendJson, readBody, fail } from "../lib/http.ts";
import { listProviders, register, activate } from "../services/providers/registry.ts";
import { readEngineConfig } from "../lib/engine-config.ts";

export async function list(ctx: AppContext, _req: IncomingMessage, res: ServerResponse): Promise<void> {
  const providers = await listProviders(ctx.engine);
  const cfg = readEngineConfig();
  // cfg.model: string "prov/model" (Visium ativa) ou objeto {providerID, model} (seed)
  let defaultModel: string | null = null;
  if (typeof cfg.model === "string") defaultModel = cfg.model;
  else if (cfg.model && typeof cfg.model === "object") {
    const m = cfg.model as { providerID?: string; model?: string };
    if (m.providerID && m.model) defaultModel = `${m.providerID}/${m.model}`;
  }
  sendJson(res, 200, { ok: true, providers, defaultModel });
}

export async function create(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody<{ name?: string; url?: string; apiKey?: string; models?: string[] }>(req);
  if (!body?.url) {
    fail(res, 400, "url obrigatoria");
    return;
  }
  try {
    const result = await register(ctx.engine, {
      name: body.name,
      url: body.url,
      apiKey: body.apiKey,
      models: body.models,
    });
    sendJson(res, 201, { ok: true, provider: result });
  } catch (err) {
    fail(res, 422, err instanceof Error ? err.message : String(err));
  }
}

export async function setActive(ctx: AppContext, _req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  try {
    const result = await activate(ctx.engine, params[0]);
    sendJson(res, 200, { ok: true, ...result });
  } catch (err) {
    fail(res, 422, err instanceof Error ? err.message : String(err));
  }
}
