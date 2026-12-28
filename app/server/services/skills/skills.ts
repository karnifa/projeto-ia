// Visium — skills: drop-in em workspace/.opencode/skills (spike F0 §e:
// config dir NÃO é varrido; ~/.agents/skills é home-leak). O motor não tem
// desabilite por skill no config (`skills` só ACRESCE paths), então o
// toggle é físico: mover a pasta entre skills/ e skills-disabled/ + reload.
// Skills globais (skill://… embutidas, ~/.agents/skills) são somente-leitura.
import { existsSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import { join, dirname, basename, resolve } from "node:path";
import { projectRoot } from "../../lib/state.ts";
import type { EngineService } from "../engine/engine.ts";

export function workspaceSkillsDir(): string {
  return join(projectRoot(), "workspace", ".opencode", "skills");
}

export function disabledSkillsDir(): string {
  return join(projectRoot(), "workspace", ".opencode", "skills-disabled");
}

/** Skill vem da pasta drop-in do workspace? (toggleável) */
export function workspaceSkillFolder(skillPath: string): string | null {
  const folder = dirname(resolve(skillPath));
  return dirname(folder) === workspaceSkillsDir() ? basename(folder) : null;
}

export function disabledSkills() {
  const dir = disabledSkillsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && existsSync(join(dir, entry.name, "SKILL.md")))
    .map(({ name }) => ({
      id: name, name, folder: name, path: join(dir, name, "SKILL.md"),
      description: "Desativada neste workspace.", source: "workspace",
      enabled: false, toggleable: true,
    }));
}

function safeName(name: string): boolean {
  return name.length > 0 && !name.includes("/") && !name.includes("\\") && name !== "." && name !== "..";
}

/**
 * Liga/desliga uma skill drop-in movendo a pasta. Depois do movimento,
 * reload do motor (mesmo padrão comprovado da config: arquivo + reload).
 */
export async function toggleSkill(
  engine: EngineService,
  name: string,
  enabled: boolean,
): Promise<{ name: string; enabled: boolean }> {
  if (!safeName(name)) throw new Error("nome de skill invalido");
  const from = enabled ? join(disabledSkillsDir(), name) : join(workspaceSkillsDir(), name);
  const toDir = enabled ? workspaceSkillsDir() : disabledSkillsDir();
  const to = join(toDir, name);
  if (!existsSync(from)) throw new Error(`skill drop-in nao encontrada: ${name}`);
  if (!existsSync(toDir)) mkdirSync(toDir, { recursive: true });
  if (existsSync(to)) throw new Error("Já existe uma skill com esse nome no destino.");
  renameSync(from, to);
  try {
    await engine.request("POST", "/api/location/reload");
  } catch (err) {
    renameSync(to, from);
    throw err;
  }
  return { name, enabled };
}