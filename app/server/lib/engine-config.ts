// Visium — config do motor dedicado (opencode/opencode.json).
// Escrita: read → mutate → write + POST /api/location/reload (spike F0 §8.5c:
// arquivo+reload comprovado; PATCH experimental desnecessário).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EngineService } from "../services/engine/engine.ts";
import { projectRoot } from "./state.ts";

export interface PermissionRule {
  action: string;
  resource: string;
  effect: "allow" | "deny" | "ask";
}

export interface EngineConfig {
  $schema?: string;
  model?: string;
  providers?: Record<string, Record<string, unknown>>;
  permissions?: PermissionRule[];
  skills?: string[];
  [key: string]: unknown;
}

export function engineConfigPath(): string {
  return join(projectRoot(), "opencode", "opencode.json");
}

export function readEngineConfig(): EngineConfig {
  // BOM: editado no Notepad/PS 5.1 quebra JSON.parse — QA F9 achou ao vivo
  const raw = readFileSync(engineConfigPath(), "utf8").replace(/^\uFEFF/, "");
  return JSON.parse(raw) as EngineConfig;
}

export async function writeEngineConfig(
  engine: EngineService,
  mutate: (cfg: EngineConfig) => void,
): Promise<EngineConfig> {
  const cfg = readEngineConfig();
  mutate(cfg);
  writeFileSync(engineConfigPath(), JSON.stringify(cfg, null, 2), "utf8");
  await engine.request("POST", "/api/location/reload");
  return cfg;
}
