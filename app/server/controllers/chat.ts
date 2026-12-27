// Visium — controller: envio de mensagem (conversa ↔ sessão).
// POST /api/chat { sessionId?, text } → garante sessão → prompt no motor.
// Resposta 202: a execução acontece nos eventos (bridge SSE → renderer).
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AppContext } from "../lib/context.ts";
import { sendJson, readBody, fail } from "../lib/http.ts";
import { send } from "../services/chat/chat.ts";

export async function post(ctx: AppContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody<{ sessionId?: string; text?: string; agent?: string }>(req);
  if (!body?.text?.trim()) {
    fail(res, 400, "text obrigatorio");
    return;
  }
  try {
    const result = await send(ctx.engine, {
      sessionId: body.sessionId ?? ctx.state.lastSessionId,
      text: body.text,
      agent: body.agent,
    });
    ctx.state.lastSessionId = result.sessionId;
    ctx.persist();
    sendJson(res, 202, { ok: true, ...result });
  } catch (err) {
    fail(res, 502, err instanceof Error ? err.message : String(err));
  }
}
