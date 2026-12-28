import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { projectRoot } from "../../lib/state.ts";
import type { EngineService } from "../engine/engine.ts";

interface Definition {
  description: string;
  system: string;
  mode: "primary" | "subagent" | "all";
}
interface EngineAgent extends Partial<Definition> {
  id: string;
  name: string;
  hidden?: boolean;
}
interface WorkspaceConfig {
  agents?: Record<string, Definition>;
  [key: string]: unknown;
}

const folder = join(projectRoot(), "workspace", ".opencode");
const file = join(folder, "opencode.json");
const reserved = new Set(["build", "plan", "general", "explore", "summary", "compaction", "title", "constructor", "prototype"]);
const validId = /^[a-z][a-z0-9_-]{0,63}$/;
let saving = false;

export class AgentError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function readLocal() {
  const raw = existsSync(file) ? readFileSync(file, "utf8") : null;
  const config: WorkspaceConfig = raw === null ? {} : JSON.parse(raw.replace(/^\uFEFF/, ""));
  if (!config || typeof config !== "object" || Array.isArray(config) ||
      (config.agents !== undefined && (!config.agents || typeof config.agents !== "object" || Array.isArray(config.agents)))) {
    throw new AgentError("Confira o formato de workspace/.opencode/opencode.json.");
  }
  return { raw, config };
}

function replaceFile(content: string): void {
  mkdirSync(folder, { recursive: true });
  const temp = file + ".visium.tmp";
  writeFileSync(temp, content, { flag: "wx" });
  try { renameSync(temp, file); }
  catch (error) { unlinkSync(temp); throw error; }
}

function editable(id: string, config: WorkspaceConfig): boolean {
  const local = config.agents?.[id];
  return validId.test(id) && !reserved.has(id) && !!local && typeof local.system === "string"
    && Object.keys(local).every(key => ["description", "system", "mode"].includes(key));
}

async function inventory(engine: EngineService): Promise<EngineAgent[]> {
  const result = await engine.request<{ data: EngineAgent[] }>("GET", "/api/agent");
  return result.data;
}

export async function listAgents(engine: EngineService) {
  const all = await inventory(engine);
  const { config } = readLocal();
  return all.filter(a => !a.hidden).map(({ id, name, description, mode }) => ({
    id, name, description, mode,
    instructions: editable(id, config) ? config.agents![id]!.system : undefined,
  }));
}

function definition(input: Record<string, unknown>): Definition {
  const mode = input.mode;
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const system = typeof input.instructions === "string" ? input.instructions.trim() : "";
  if (!description || description.length > 500) throw new AgentError("Informe uma descrição de até 500 caracteres.");
  if (!system || system.length > 32000) throw new AgentError("Informe instruções de até 32.000 caracteres.");
  if (mode !== "primary" && mode !== "subagent" && mode !== "all") throw new AgentError("Escolha um modo válido.");
  return { description, system, mode };
}

export async function changeAgent(engine: EngineService, method: string, id: string, input: Record<string, unknown>) {
  if (!validId.test(id)) throw new AgentError("Use até 64 caracteres. Comece por uma letra e use minúsculas, números, hífen ou _.");
  if (reserved.has(id)) throw new AgentError("Este identificador é reservado pelo motor.", 409);
  if (saving) throw new AgentError("Outra alteração está em andamento. Tente novamente.", 409);
  saving = true;
  try {
    const next = method === "DELETE" ? null : definition(input);
    const all = await inventory(engine);
    const { raw, config } = readLocal();
    const local = config.agents ??= {};
    if (method === "POST") {
      if (Object.hasOwn(local, id) || all.some(a => a.id.toLowerCase() === id || a.name.toLowerCase() === id)) {
        throw new AgentError("Já existe um agente com esse identificador.", 409);
      }
    } else if (!editable(id, config)) {
      throw new AgentError("Este agente não é editável pelo Visium.", 403);
    }
    if (next) local[id] = next;
    else delete local[id];
    const content = JSON.stringify(config, null, 2) + "\n";
    replaceFile(content);
    try {
      await engine.request("POST", "/api/location/reload");
      // O reload retorna antes de o novo inventário ficar disponível.
      for (let i = 0; i < 20; i++) {
        await delay(300);
        const agents = await inventory(engine).catch(() => []);
        if (!agents.some(a => a.id === "build")) continue;
        const found = agents.find(a => a.id === id);
        if (next ? found?.system === next.system && found.mode === next.mode &&
            found.description === next.description : !found) return;
      }
      throw new Error("Tempo de recarga excedido");
    } catch {
      if (readFileSync(file, "utf8") !== content) {
        throw new AgentError("A configuração mudou durante a recarga. Confira o painel.", 409);
      }
      if (raw === null) unlinkSync(file);
      else replaceFile(raw);
      await engine.request("POST", "/api/location/reload").catch(() => undefined);
      throw new AgentError("O motor não confirmou a alteração. A configuração anterior foi restaurada.", 502);
    }
  } finally {
    saving = false;
  }
}
