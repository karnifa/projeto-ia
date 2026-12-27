// Visium — skills: drop-in em workspace/.opencode/skills (spike F0 §e:
// config dir NÃO é varrido; ~/.agents/skills é home-leak). O motor não tem
// desabilite por skill no config (`skills` só ACRESCE paths), então o
// toggle é físico: mover a pasta entre skills/ e skills-disabled/ + reload.
// Skills globais (skill://… embutidas, ~/.agents/skills) são somente-leitura.
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { projectRoot } from "../../lib/state.ts";
import type { EngineService } from "../engine/engine.ts";

export function workspaceSkillsDir(): string {
  return join(projectRoot(), "workspace", ".opencode", "skills");
}

export function disabledSkillsDir(): string {
  return join(projectRoot(), "workspace", ".opencode", "skills-disabled");
}

/** Skill vem da pasta drop-in do workspace? (toggleável) */
export function isWorkspaceSkill(skillPath: string): boolean {
  const norm = skillPath.toLowerCase();
  return norm.startsWith(workspaceSkillsDir().toLowerCase() + "\\");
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
  renameSync(from, to);
  await engine.request("POST", "/api/location/reload");
  return { name, enabled };
}