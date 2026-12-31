import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { projectRoot } from "../../lib/state.ts";

// Keep the guardian alive until Node exits; never stop it during normal cleanup.
let guardian: ChildProcess | null = null;

export async function protectProcessTree(): Promise<void> {
  if (process.platform !== "win32") return;
  const localPython = join(projectRoot(), "audio", ".venv", "Scripts", "python.exe");
  const python = process.env.VISIUM_PYTHON ?? (existsSync(localPython) ? localPython : "python");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(python, ["-I", "-u", join(projectRoot(), "audio", "guard.py"), String(process.pid)], {
      windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    });
    guardian = child;
    let ready = false;
    let output = "";
    let errors = "";
    const timeout = setTimeout(() => {
      reject(new Error("Proteção de processos não respondeu em 10s."));
      child.kill();
    }, 10_000);
    child.stderr?.on("data", chunk => { errors = (errors + chunk.toString()).slice(-4000); });
    child.stdout?.on("data", chunk => {
      output += chunk.toString();
      if (!ready && output.replaceAll("\r", "").includes("READY\n")) {
        ready = true;
        clearTimeout(timeout);
        resolve();
      }
    });
    child.on("error", err => { clearTimeout(timeout); reject(err); });
    child.on("exit", () => {
      clearTimeout(timeout);
      guardian = null;
      if (!ready) reject(new Error(`Falha na proteção de processos: ${errors.trim()}`));
      else process.exit(1); // Fail closed if the guardian unexpectedly disappears.
    });
  });
}
