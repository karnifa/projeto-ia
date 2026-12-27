// Visium — motor OpenCode dedicado: ciclo de vida.
// Spawn do exe DIRETO (o shim npm hardcodes OPENCODE_CONFIG_DIR e clobbera
// herança de env — achado do spike F0) · parse da senha do stdout ·
// health poll considerando materialização assíncrona (~20-35 s) ·
// restart com backoff · taskkill /T na árvore (MCPs filhos).
import { spawn, execFile, type ChildProcess } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { join } from "node:path";
import { engineRequest, type EngineAuth } from "./client.ts";
import { projectRoot, type VisiumState } from "../../lib/state.ts";

export type EngineState = "idle" | "starting" | "ready" | "degraded" | "stopped" | "restarting";

export interface EngineStatus {
  managed: boolean;
  state: EngineState;
  url: string | null;
  version: string | null;
  pid: number | null;
  restarts: number;
  lastError: string | null;
}

interface EngineInfo {
  version: string;
  pid: number;
  urls: string[];
}

interface ModelsResponse {
  data: Array<{ id: string; providerID: string }>;
}

interface ProvidersResponse {
  data: Array<{ id: string; activation: string }>;
}

export interface EngineHooks {
  onReady?: () => void;
  onDown?: () => void;
}

const HOST = "127.0.0.1";
const PASSWORD_RE = /server password (\S+)/;
const RESTART_DELAYS_MS = [2000, 5000, 10_000, 30_000];
const MAX_RESTARTS = 6;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class EngineService {
  private child: ChildProcess | null = null;
  private password = "";
  private stopping = false;
  private readonly hooks: EngineHooks;
  private readonly port: number;
  private readonly url: string;
  private readonly exePath: string;
  private readonly configDir: string;
  private readonly workspaceDir: string;
  private readonly dataDir: string;
  private readonly logDir: string;
  private _status: EngineStatus = {
    managed: false,
    state: "idle",
    url: null,
    version: null,
    pid: null,
    restarts: 0,
    lastError: null,
  };

  constructor(state: VisiumState, hooks: EngineHooks = {}) {
    this.port = state.ports.engine;
    this.url = `http://${HOST}:${this.port}`;
    this.hooks = hooks;
    const root = projectRoot();
    this.exePath =
      process.env.VISIUM_ENGINE_EXE ??
      join(process.env.APPDATA ?? "", "npm", "node_modules", "@opencode", "cli", "bin", "opencode.exe");
    this.configDir = join(root, "opencode");
    this.workspaceDir = join(root, "workspace");
    this.dataDir = join(root, "data", "opencode");
    this.logDir = join(root, "data", "logs");
  }

  status(): EngineStatus {
    return { ...this._status };
  }

  auth(): EngineAuth | null {
    return this.password ? { url: this.url, password: this.password } : null;
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const auth = this.auth();
    if (!auth) throw new Error("engine: senha ainda nao parseada (stdout)");
    return engineRequest<T>(auth, method, path, body);
  }

  async models(): Promise<ModelsResponse> {
    return this.request<ModelsResponse>("GET", "/api/model");
  }

  /** Sobe o motor e espera readiness (non-blocking para o HTTP). */
  async start(): Promise<void> {
    this.stopping = false;
    this._status = { ...this._status, managed: true, state: "starting", lastError: null };
    this.spawnChild();
  }

  /** Mata a árvore de processos (MCPs filhos inclusos) — taskkill /T. */
  async stop(): Promise<void> {
    this.stopping = true;
    const child = this.child;
    this.child = null;
    if (child?.pid) {
      await new Promise<void>((resolve) => {
        execFile("taskkill", ["/PID", String(child.pid), "/T", "/F"], () => resolve());
      });
    }
    this._status = { ...this._status, managed: false, state: "stopped", pid: null };
    this.hooks.onDown?.();
  }

  // ---------- internals ----------

  private spawnChild(): void {
    if (!existsSync(this.exePath)) {
      this._status = {
        ...this._status,
        state: "degraded",
        lastError: `engine exe nao encontrado: ${this.exePath}`,
      };
      return;
    }
    const out = createWriteStream(join(this.logDir, "engine-out.log"), { flags: "a" });
    const err = createWriteStream(join(this.logDir, "engine-err.log"), { flags: "a" });
    const child = spawn(this.exePath, ["serve", "--port", String(this.port)], {
      cwd: this.workspaceDir,
      env: {
        ...process.env,
        OPENCODE_CONFIG_DIR: this.configDir,
        XDG_DATA_HOME: this.dataDir,
        NO_COLOR: "1",
      },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.child = child;
    this._status = { ...this._status, pid: child.pid ?? null };

    let buf = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      out.write(chunk);
      buf += chunk.toString("utf8");
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const m = PASSWORD_RE.exec(line);
        if (m && !this.password) {
          this.password = m[1] ?? "";
          void this.waitForReady();
        }
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      err.write(chunk);
    });
    child.on("exit", (code) => {
      out.end();
      err.end();
      if (this.child === child) this.child = null;
      if (this.stopping) {
        this._status = { ...this._status, state: "stopped", pid: null };
        return;
      }
      this._status = {
        ...this._status,
        state: "restarting",
        lastError: `motor saiu (code ${String(code)})`,
      };
      this.scheduleRestart();
    });
  }

  private scheduleRestart(): void {
    const restarts = this._status.restarts + 1;
    if (restarts > MAX_RESTARTS) {
      this._status = {
        ...this._status,
        state: "degraded",
        lastError: `motor caindo em loop (${String(restarts)} restarts) — intervencionar`,
      };
      return;
    }
    const delay = RESTART_DELAYS_MS[Math.min(restarts - 1, RESTART_DELAYS_MS.length - 1)] ?? 30_000;
    this._status = { ...this._status, restarts };
    setTimeout(() => {
      if (this.stopping) return;
      this.password = ""; // senha nova a cada boot
      this.spawnChild();
    }, delay);
  }

  private async waitForReady(): Promise<void> {
    // 1) /api/info responde
    let info: EngineInfo | null = null;
    const deadlineInfo = Date.now() + 120_000;
    while (Date.now() < deadlineInfo) {
      const a = this.auth();
      if (a) {
        try {
          info = await engineRequest<EngineInfo>(a, "GET", "/api/info");
          break;
        } catch {
          // ainda subindo
        }
      }
      await sleep(2000);
    }
    if (!info) {
      this._status = {
        ...this._status,
        state: "degraded",
        lastError: "engine nao respondeu /api/info em 120s",
      };
      return;
    }
    this._status = { ...this._status, version: info.version, url: this.url };
    // 2) materialização estabiliza: modelos > 0 + assinatura de providers
    //    idêntica em duas amostras seguidas (spike F0: assíncrona, ~20-35 s)
    let lastSig = "";
    let stable = 0;
    const deadlineReady = Date.now() + 120_000;
    while (Date.now() < deadlineReady) {
      try {
        const models = await this.models();
        const providers = await this.request<ProvidersResponse>("GET", "/api/provider");
        const sig = providers.data.map((p) => p.id).sort().join(",") + "|" + String(models.data.length);
        if (sig === lastSig) stable += 1;
        else {
          stable = 0;
          lastSig = sig;
        }
        if (models.data.length > 0 && stable >= 2) {
          this._status = { ...this._status, state: "ready", lastError: null };
          this.hooks.onReady?.();
          return;
        }
      } catch {
        // tenta de novo no próximo tick
      }
      await sleep(4000);
    }
    this._status = {
      ...this._status,
      state: "degraded",
      lastError: "materializacao de providers/modelos nao estabilizou em 120s",
    };
  }
}
