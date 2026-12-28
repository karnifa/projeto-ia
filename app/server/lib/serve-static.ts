// Visium — static serving.
// Montagens: /skins/* → skins/ (identidades) · resto → app/public/ (casca).
// .ts no browser = transpile on-the-fly via stripTypeScriptTypes (zero build).
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { join, normalize, extname, sep } from "node:path";
import type { ServerResponse } from "node:http";
import { projectRoot } from "./state.ts";

const ROOT = projectRoot();

const MOUNTS: ReadonlyArray<{ prefix: string; dir: string }> = [
  { prefix: "/skins/", dir: join(ROOT, "skins") },
  { prefix: "/", dir: join(ROOT, "app", "public") },
];

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".ts": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

function resolveFile(urlPath: string): string | null {
  let p: string;
  try {
    p = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (p.endsWith("/")) p += "index.html";
  for (const mount of MOUNTS) {
    const isRoot = mount.prefix === "/";
    if (!isRoot && !p.startsWith(mount.prefix)) continue;
    const rel = isRoot ? p.slice(1) : p.slice(mount.prefix.length);
    const dir = normalize(mount.dir);
    const full = normalize(join(dir, rel));
    if (full !== dir && !full.startsWith(dir + sep)) continue; // trava de traversal
    return full;
  }
  return null;
}

export async function serveStatic(res: ServerResponse, urlPath: string): Promise<boolean> {
  const candidate = resolveFile(urlPath);
  if (!candidate) return false;
  let data: Buffer;
  try {
    data = await readFile(candidate);
  } catch {
    return false;
  }
  const ext = extname(candidate).toLowerCase();
  let body: Buffer | string = data;
  if (ext === ".ts") {
    body = stripTypeScriptTypes(data.toString("utf8"), { mode: "strip" });
  }
  res.writeHead(200, {
    "content-type": MIME[ext] ?? "application/octet-stream",
    "cache-control": "no-store",
  });
  res.end(body);
  return true;
}
