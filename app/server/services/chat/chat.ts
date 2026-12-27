// Visium — chat: orquestra mensagem → sessão → prompt (design §8.9).
// 1 conversa = 1 sessão; sem sessionId, cria uma (cada conversa nova é uma
// aba nova). O envio é 202: a execução vive nos eventos do bridge.
import type { EngineService } from "../engine/engine.ts";

export interface ChatSendInput {
  sessionId?: string | null;
  text: string;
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
  await engine.request("POST", `/api/session/${sessionId}/prompt`, { text });
  return { sessionId };
}
