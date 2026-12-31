import { spawn, execFile, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { projectRoot } from "../../lib/state.ts";

export interface AudioStatus {
  enabled: boolean;
  state: string;
  pid: number | null;
  lastError: string | null;
}

export class AudioService {
  private child: ChildProcess | null = null;
  private stopping: Promise<void> | null = null;
  private closing = false;
  private current: AudioStatus;
  private readonly python: string;
  private readonly args: string[];

  constructor(enabled = true, command?: { python: string; args: string[] }) {
    this.current = { enabled, state: enabled ? "idle" : "disabled", pid: null, lastError: null };
    this.python = command?.python ?? process.env.VISIUM_PYTHON ?? join(projectRoot(), "audio", ".venv", "Scripts", "python.exe");
    this.args = command?.args ?? ["-I", "-X", "utf8", "-u", join(projectRoot(), "audio", "ditado.py"), "--managed"];
  }

  status(): AudioStatus { return { ...this.current }; }

  async setEnabled(enabled: boolean): Promise<void> {
    this.current.enabled = enabled;
    if (!enabled) await this.stop();
    else {
      if (this.stopping) await this.stopping;
      this.start();
    }
  }

  start(): void {
    if (this.closing || this.child || !this.current.enabled) return;
    this.current = { ...this.current, state: "loading", lastError: null };
    const child = spawn(this.python, this.args, {
      cwd: join(projectRoot(), "audio"), windowsHide: true,
      env: { ...process.env, HF_HUB_OFFLINE: "1", PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child = child;
    this.current.pid = child.pid ?? null;
    child.stdin?.on("error", () => {}); // A concurrent exit can close the control pipe.
    const failed = (message: string) => {
      this.current.state = "error";
      this.current.lastError = message;
      console.error(`[audio] ${message}`);
    };
    child.on("error", err => {
      failed(`Não foi possível iniciar o ditado: ${err.message}. Confira audio/.venv.`);
    });
    const lines = createInterface({ input: child.stdout! });
    lines.on("line", line => {
      try {
        const event = JSON.parse(line);
        if (["loading", "ready", "recording", "transcribing", "error"].includes(event.state)) {
          this.current.state = event.state;
          this.current.lastError = typeof event.error === "string" ? event.error : null;
          if (event.error) console.error(`[audio] ${event.error}`);
          return;
        }
      } catch { /* Human-readable diagnostics go to the same terminal. */ }
      console.log(`[audio] ${line}`);
    });
    const errors = createInterface({ input: child.stderr! });
    errors.on("line", line => console.error(`[audio] ${line}`));
    child.on("close", code => {
      lines.close();
      errors.close();
      if (this.child !== child) return;
      this.child = null;
      this.current.pid = null;
      if (this.stopping || this.closing || !this.current.enabled) {
        this.current.state = this.current.enabled ? "stopped" : "disabled";
      } else if (this.current.state !== "error") {
        failed(`Ditado encerrado (código ${String(code)}). Use Tentar novamente em Configurações.`);
      }
    });
  }

  stop(): Promise<void> {
    if (this.stopping) return this.stopping;
    const child = this.child;
    if (!child) {
      this.current.state = this.current.enabled ? "stopped" : "disabled";
      return Promise.resolve();
    }
    this.current.state = "stopping";
    this.stopping = new Promise<void>(resolve => {
      const force = setTimeout(() => {
        if (child.pid && child.exitCode === null && child.signalCode === null) {
          if (process.platform === "win32") {
            execFile("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 2000 }, () => {});
          } else child.kill("SIGKILL");
        }
      }, 1800);
      child.once("close", () => { clearTimeout(force); resolve(); });
      child.stdin?.end('{"command":"stop"}\n');
    }).finally(() => { this.stopping = null; });
    return this.stopping;
  }

  shutdown(): Promise<void> {
    this.closing = true;
    return this.stop();
  }
}
