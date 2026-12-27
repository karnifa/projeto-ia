// Visium — motor: cliente REST fino (fetch + Basic auth).
// Achado do spike F0: user `opencode`, senha = linha "server password <pw>"
// do stdout no boot do motor.
export interface EngineAuth {
  url: string;
  password: string;
}

export async function engineRequest<T>(
  auth: EngineAuth,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const pair = Buffer.from(`opencode:${auth.password}`).toString("base64");
  const headers: Record<string, string> = { authorization: `Basic ${pair}` };
  let payload: string | undefined;
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${auth.url}${path}`, { method, headers, body: payload });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`engine ${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
  }
  if (text === "") return undefined as T;
  return JSON.parse(text) as T;
}
