// Visium — providers: cadastro + ativação (design §8.8).
// Fluxo: valida URL (GET <url>/models, formato openai) → grava no config do
// motor (package openai-compatible + models explícitos) → reload.
// Ativar = gravar config.model = "<provider>/<modelo>" + reload (o default do
// motor passa a ser o pool daquele provider; conversa aberta mantém o escolhido).
import type { EngineService } from "../engine/engine.ts";
import { writeEngineConfig } from "../../lib/engine-config.ts";

export interface ProviderModelInfo {
  id: string;
  providerID: string;
  name?: string;
}

export interface RegisterInput {
  name?: string;
  url: string;
  apiKey?: string;
  models?: string[]; // manuais (se a URL não expuser /models)
}

export interface RegisterResult {
  id: string;
  models: string[];
  discovered: boolean;
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "provider"
  );
}

function normalizeBaseURL(url: string): string {
  let u = url.trim().replace(/\/+$/, "");
  if (!/\/v\d+$/.test(u)) u += "/v1";
  return u;
}

async function fetchModels(url: string, apiKey?: string): Promise<string[]> {
  const base = normalizeBaseURL(url);
  const headers: Record<string, string> = { accept: "application/json" };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const res = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`GET ${base}/models -> ${res.status}`);
  const data = (await res.json()) as { data?: Array<{ id?: string }> };
  return (data.data ?? []).map((m) => m.id).filter((id): id is string => Boolean(id));
}

/** Modelos declarados no config (fonte estável enquanto o motor
 *  re-materializa após um reload — QA F9 achou o pool vazio na janela). */
function configModels(providerId: string): string[] {
  const cfg = readEngineConfig();
  const p = ((cfg.providers ?? {}) as Record<string, Record<string, unknown>>)[providerId];
  const mm = (p?.models ?? {}) as Record<string, unknown>;
  return Object.keys(mm);
}

export async function listProviders(engine: EngineService): Promise<unknown[]> {
  const [providers, models] = await Promise.all([
    engine.request<{ data: Array<{ id: string; name?: string; activation?: string }> }>("GET", "/api/provider"),
    engine.request<{ data: ProviderModelInfo[] }>("GET", "/api/model"),
  ]);
  return (providers.data ?? []).map((p) => {
    const fromEngine = (models.data ?? []).filter((m) => m.providerID === p.id).map((m) => m.id);
    return {
      id: p.id,
      name: p.name ?? p.id,
      activation: p.activation ?? "",
      models: fromEngine.length > 0 ? fromEngine : configModels(p.id),
    };
  });
}

export async function register(engine: EngineService, input: RegisterInput): Promise<RegisterResult> {
  if (!input.url || !/^https?:\/\//i.test(input.url)) throw new Error("url invalida (http/https)");
  let discovered: string[] = [];
  let discoveredOk = false;
  try {
    discovered = await fetchModels(input.url, input.apiKey);
    discoveredOk = discovered.length > 0;
  } catch {
    discoveredOk = false; // URL sem /models — cai nos manuais
  }
  const manual = (input.models ?? []).map((m) => m.trim()).filter(Boolean);
  const all = [...new Set([...discovered, ...manual])];
  if (all.length === 0) {
    throw new Error("sem modelos: a URL nao respondeu /models e nenhum foi informado");
  }
  const id = slugify(input.name ?? new URL(input.url).hostname);
  const base = normalizeBaseURL(input.url);
  await writeEngineConfig(engine, (cfg) => {
    const providers = (cfg.providers ?? {}) as Record<string, Record<string, unknown>>;
    cfg.providers = providers;
    const existing = providers[id] ?? {};
    const modelsMap = (existing.models ?? {}) as Record<string, Record<string, unknown>>;
    for (const m of all) {
      if (!modelsMap[m]) modelsMap[m] = { name: m, modelID: m };
    }
    const existingSettings = (existing.settings ?? {}) as Record<string, unknown>;
    providers[id] = {
      ...existing,
      name: input.name ?? (existing.name as string) ?? id,
      package: "@opencode/ai/providers/openai-compatible",
      settings: {
        ...existingSettings,
        baseURL: base,
        ...(input.apiKey ? { apiKey: input.apiKey } : {}),
      },
      models: modelsMap,
    };
  });
  return { id, models: all, discovered: discoveredOk };
}

export async function activate(engine: EngineService, providerId: string): Promise<{ model: string }> {
  const models = await engine.request<{ data: ProviderModelInfo[] }>("GET", "/api/model");
  const pool = (models.data ?? []).filter((m) => m.providerID === providerId);
  // pool vazio = janela de re-materialização pós-reload: cai no config
  const firstId = pool[0]?.id ?? configModels(providerId)[0];
  if (!firstId) throw new Error(`provider ${providerId} sem modelos`);
  const modelRef = `${providerId}/${firstId}`;
  await writeEngineConfig(engine, (cfg) => {
    cfg.model = modelRef;
  });
  return { model: modelRef };
}
