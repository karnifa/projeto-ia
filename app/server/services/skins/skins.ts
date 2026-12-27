// Visium — skins: descoberta de pastas em skins/ (contrato A, design §8.6).
// Skin = pasta com skin.json (manifest) + tokens.css + assets/.
// Pasta _template/ é o esqueleto (não é skin listável).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { projectRoot } from "../../lib/state.ts";

export interface SkinInfo {
  id: string;
  name: string;
  version?: string;
  description?: string;
  author?: string;
  path: string;
  hasTokens: boolean;
}

function skinsDir(): string {
  return join(projectRoot(), "skins");
}

export function listSkins(): SkinInfo[] {
  const dir = skinsDir();
  if (!existsSync(dir)) return [];
  const out: SkinInfo[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith("_")) continue;
    const folder = join(dir, entry.name);
    const manifestPath = join(folder, "skin.json");
    let manifest: Partial<SkinInfo> = {};
    if (existsSync(manifestPath)) {
      try {
        manifest = JSON.parse(readFileSync(manifestPath, "utf8").replace(/^\uFEFF/, "")) as Partial<SkinInfo>;
      } catch {
        // manifest quebrado: usa o nome da pasta
      }
    }
    out.push({
      id: manifest.id ?? entry.name,
      name: manifest.name ?? entry.name,
      version: manifest.version,
      description: manifest.description,
      author: manifest.author,
      path: folder,
      hasTokens: existsSync(join(folder, "tokens.css")),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function skinExists(id: string): boolean {
  const folder = join(skinsDir(), id);
  return existsSync(join(folder, "skin.json")) || existsSync(join(folder, "tokens.css"));
}

export function readSkinTokens(id: string): string {
  const p = join(skinsDir(), id, "tokens.css");
  return existsSync(p) ? readFileSync(p, "utf8") : "";
}
