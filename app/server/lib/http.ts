// Visium — helpers HTTP (routes/controllers).
import type { IncomingMessage, ServerResponse } from "node:http";

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

export function sendText(
  res: ServerResponse,
  status: number,
  text: string,
  contentType = "text/plain; charset=utf-8",
): void {
  res.writeHead(status, { "content-type": contentType, "cache-control": "no-store" });
  res.end(text);
}

export function fail(res: ServerResponse, status: number, error: string): void {
  sendJson(res, status, { ok: false, error });
}

/** Review F10: JSON inválido é erro do cliente (400), não do servidor. */
export class BodyParseError extends Error {
  constructor() {
    super("body JSON invalido");
    this.name = "BodyParseError";
  }
}

export async function readBody<T>(req: IncomingMessage, limitBytes = 2_000_000): Promise<T | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const c = chunk as Buffer;
    size += c.length;
    if (size > limitBytes) throw new Error("body muito grande");
    chunks.push(c);
  }
  if (chunks.length === 0) return null;
  const raw = Buffer.concat(chunks).toString("utf8");
  if (raw.trim() === "") return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new BodyParseError();
  }
}
