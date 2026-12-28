// Visium — chat: orquestra mensagem → sessão → prompt (design §8.9).
// 1 conversa = 1 sessão; sem sessionId, cria uma (cada conversa nova é uma
// aba nova). O envio é 202: a execução vive nos eventos do bridge.
import type { EngineService } from "../engine/engine.ts";

export interface ChatSendInput {
  sessionId?: string | null;
  text: string;
  /** @menção no composer: anexa o agente à mensagem (Prompt.AgentAttachment
   *  {name} — shape provado ao vivo na F10.1). O executor continua sendo o
   *  agente da sessão; anexar injeta o contexto do agente no turno. */
  agent?: string | null;
}

export interface ChatSendResult {
  sessionId: string;
}

interface SessionCreateResponse {
  data?: { id?: string };
  id?: string;
}

export async function send(engine: EngineService, input: ChatSendInput): Promise<ChatSendResult> {
  const text = input.text?.trim();
  if (!text) throw new Error("texto vazio");
  let sessionId = input.sessionId ?? null;
  if (!sessionId) {
    const created = await engine.request<SessionCreateResponse>("POST", "/api/session", {});
    sessionId = created.data?.id ?? created.id ?? null;
    if (!sessionId) throw new Error("motor nao criou sessao");
  }
  const body: Record<string, unknown> = { text };
  if (input.agent) body.agents = [{ name: input.agent }];
  await engine.request("POST", `/api/session/${sessionId}/prompt`, body);
  return { sessionId };
}
