// Visium — estado fino da UI (data/visium.json).
// O motor OpenCode é a fonte de verdade de conversas/modelos/config;
// aqui só o que é do próprio Visium: portas, host, skin ativa, última conversa.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface VisiumState {
  audioEnabled: boolean;
  companionProfile: string;
  voiceProfile: string;
  speechMode: "summary" | "full";
  ports: { app: number; engine: number };
  /** Interface que o app escuta: "0.0.0.0" (rede local) ou "127.0.0.1" (só local). */
  host: string;
  activeSkin: string;
  lastSessionId: string | null;
  folders: {id: string; name: string}[];
  sessionFolders: Record<string, string>;
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const STATE_FILE = join(ROOT, "data", "visium.json");

const DEFAULTS: VisiumState = {
  audioEnabled: true,
  companionProfile: "qwen25-1.5b-q4km",
  voiceProfile: "kokoro-alex",
  speechMode: "summary",
  ports: { app: 4310, engine: 4311 },
  host: "0.0.0.0",
  activeSkin: "neon-minimal",
  lastSessionId: null,
  folders: [],
  sessionFolders: {},
};

export function projectRoot(): string {
  return ROOT;
}

export function loadState(): VisiumState {
  try {
    const raw = JSON.parse(readFileSync(STATE_FILE, "utf8")) as Partial<VisiumState>;
    return {
      audioEnabled: raw.audioEnabled ?? true,
      companionProfile: raw.companionProfile ?? DEFAULTS.companionProfile,
      voiceProfile: raw.voiceProfile ?? DEFAULTS.voiceProfile,
      speechMode: raw.speechMode === "full" ? "full" : "summary",
      folders: raw.folders ?? [],
      sessionFolders: raw.sessionFolders ?? {},
      ports: { ...DEFAULTS.ports, ...raw.ports },
      host: raw.host ?? DEFAULTS.host,
      activeSkin: raw.activeSkin ?? DEFAULTS.activeSkin,
      lastSessionId: raw.lastSessionId ?? null,
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function saveState(state: VisiumState): void {
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
}
