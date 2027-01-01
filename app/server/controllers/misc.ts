import { networkInterfaces } from "node:os";
// Visium — controller: config do Visium (+ switch auto-aprovar), skins e
// artefatos. Auto-aprovar = regra de permissão curinga no config do motor
// (Permission.Ruleset do spike F0: [{action:"*", resource:"*", effect:"allow"}]).
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AppContext } from "../lib/context.ts";
import { sendJson, readBody, fail, sendText } from "../lib/http.ts";
import { readEngineConfig, writeEngineConfig, type PermissionRule } from "../lib/engine-config.ts";
import { listSkins, skinExists, readSkinTokens } from "../services/skins/skins.ts";
import { listArtifacts, readArtifact } from "../services/artifacts/artifacts.ts";

const AUTO_APPROVE_RULES: PermissionRule[] = [{ action: "*", resource: "*", effect: "allow" }];

export async function setAudio(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody<{ enabled?: boolean }>(req);
  if (typeof body?.enabled !== "boolean") {
    fail(res, 400, "enabled obrigatório (boolean)");
    return;
  }
  ctx.state.audioEnabled = body.enabled;
  ctx.persist();
  await ctx.audio.setEnabled(body.enabled);
  sendJson(res, 200, { ok: true, audio: ctx.audio.status() });
}

export async function companionModel(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody<{ id?: string }>(req);
  if (!body?.id) { fail(res, 400, "modelo obrigatório"); return; }
  await ctx.companion.select(body.id as never);
  ctx.state.companionProfile = body.id;
  ctx.persist();
  sendJson(res, 200, { ok: true, companion: ctx.companion.status() });
}

export async function companionVoice(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody<{ id?: string }>(req);
  if (!body?.id) { fail(res, 400, "voz obrigatória"); return; }
  await ctx.voice.select(body.id);
  ctx.state.voiceProfile = body.id;
  ctx.persist();
  sendJson(res, 200, { ok: true, voice: ctx.voice.status() });
}

export async function speechMode(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody<{ mode?: string }>(req);
  if (body?.mode !== "summary" && body?.mode !== "full") { fail(res, 400, "Modo inválido"); return; }
  ctx.companion.setMode(body.mode);
  await ctx.voice.cancel();
  ctx.state.speechMode = body.mode; ctx.persist();
  sendJson(res, 200, { ok: true, mode: body.mode });
}

export async function stopVoice(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody<{ sessionId?: string }>(req);
  if (typeof body?.sessionId !== "string" || !body.sessionId) { fail(res, 400, "Sessão obrigatória"); return; }
  ctx.companion.silence(body.sessionId);
  await ctx.voice.cancel(body.sessionId);
  sendJson(res, 200, { ok: true, voice: ctx.voice.status() });
}

function isCatchAll(r: PermissionRule): boolean {
  return r.action === "*" && r.resource === "*";
}

export async function visiumConfig(ctx: AppContext, _req: IncomingMessage, res: ServerResponse): Promise<void> {
  const cfg = readEngineConfig();
  const perms = Array.isArray(cfg.permissions) ? cfg.permissions : [];
  sendJson(res, 200, {
    ok: true,
    visium: {
      version: "0.1.0",
      ports: ctx.state.ports,
      host: ctx.state.host,
      lanUrls: Object.values(networkInterfaces()).flat().filter(n=>n && n.family==="IPv4" && !n.internal && !n.address.startsWith("169.254.")).map(n=>`http://${n!.address}:${ctx.state.ports.app}`),
      activeSkin: ctx.state.activeSkin,
      lastSessionId: ctx.state.lastSessionId,
      autoApprove: perms.some(isCatchAll),
      engine: ctx.engine.status(),
    },
  });
}

export async function setAutoApprove(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody<{ enabled?: boolean }>(req);
  if (typeof body?.enabled !== "boolean") {
    fail(res, 400, "enabled obrigatorio (boolean)");
    return;
  }
  await writeEngineConfig(ctx.engine, (cfg) => {
    const perms = (Array.isArray(cfg.permissions) ? cfg.permissions : []).filter((r) => !isCatchAll(r));
    if (body.enabled) perms.push(...AUTO_APPROVE_RULES);
    cfg.permissions = perms;
  });
  sendJson(res, 200, { ok: true, autoApprove: body.enabled });
}

export async function skins(ctx: AppContext, _req: IncomingMessage, res: ServerResponse): Promise<void> {
  sendJson(res, 200, { ok: true, skins: listSkins(), active: ctx.state.activeSkin });
}

export async function setActiveSkin(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody<{ id?: string }>(req);
  if (!body?.id || !skinExists(body.id)) {
    fail(res, 404, "skin nao encontrada");
    return;
  }
  ctx.state.activeSkin = body.id;
  ctx.persist();
  sendJson(res, 200, { ok: true, activeSkin: body.id });
}

export async function skinsTokens(_ctx: AppContext, _req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const id = params[0];
  if (!skinExists(id)) {
    fail(res, 404, "skin nao encontrada");
    return;
  }
  sendText(res, 200, readSkinTokens(id), "text/css; charset=utf-8");
}

export async function artifacts(_ctx: AppContext, _req: IncomingMessage, res: ServerResponse): Promise<void> {
  sendJson(res, 200, { ok: true, artifacts: listArtifacts() });
}

export async function artifactFile(_ctx: AppContext, _req: IncomingMessage, res: ServerResponse, params: string[]): Promise<void> {
  const art = readArtifact(params[0]);
  if (!art) {
    fail(res, 404, "artefato nao encontrado");
    return;
  }
  sendText(res, 200, art.content, "text/html; charset=utf-8");
}
