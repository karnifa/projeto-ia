// Visium — artefatos: HTMLs ricos em workspace/artifacts (degrau 2 da escada,
// design §8.7). O arquivo é a fonte de verdade: persiste, re-renderiza, evolui.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { projectRoot } from "../../lib/state.ts";

export interface ArtifactInfo {
  name: string;
  size: number;
  modified: string;
}

function artifactsDir(): string {
  return join(projectRoot(), "workspace", "artifacts");
}

export function listArtifacts(): ArtifactInfo[] {
  const dir = artifactsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".html"))
    .map((e) => {
      const st = statSync(join(dir, e.name));
      return { name: e.name, size: st.size, modified: st.mtime.toISOString() };
    })
    .sort((a, b) => b.modified.localeCompare(a.modified));
}

export function readArtifact(name: string): { content: string } | null {
  const safe = basename(name); // trava de traversal: só o nome base
  if (!safe.toLowerCase().endsWith(".html")) return null; // review F10: só HTML
  const file = join(artifactsDir(), safe);
  if (!existsSync(file)) return null;
  return { content: readFileSync(file, "utf8") };
}
