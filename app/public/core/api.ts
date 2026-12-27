// Visium — cliente das rotas do próprio Visium + SSE (lado browser).
export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(path);
  return parseJson<T>(res);
}

export async function apiSend<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return parseJson<T>(res);
}

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const err = (data as { error?: string } | null)?.error;
    throw new Error(err ?? `HTTP ${res.status}`);
  }
  return data as T;
}

export interface BridgeEvent {
  type: string;
  data?: Record<string, unknown>;
}

export type EventHandler = (evt: BridgeEvent) => void;

/** Assina /api/events (fan-out do bridge). Reconexão: nativa (retry: 3000). */
export function connectEvents(onEvent: EventHandler): EventSource {
  const es = new EventSource("/api/events");
  es.onmessage = (e: MessageEvent<string>) => {
    if (!e.data) return;
    try {
      onEvent(JSON.parse(e.data) as BridgeEvent);
    } catch {
      // linha não-JSON — ignorada
    }
  };
  return es;
}
