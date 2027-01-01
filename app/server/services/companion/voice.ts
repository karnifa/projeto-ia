import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { projectRoot } from "../../lib/state.ts";
import { speechText, speechChunks } from "./speech-text.ts";

export type VoiceProfile = "kokoro-dora" | "kokoro-alex" | "kokoro-santa" | "qwen3-design";
export class VoiceService {
  private child: ChildProcess | null = null;
  private profile: VoiceProfile = "kokoro-alex";
  private busy = false;
  private pending: Array<{ text: string; kind: "progress" | "text" | "final" }> = [];
  private error: string | null = null;
  private initialized = false;
  private completedRequests = 0;
  private sessionId: string | null = null;
  private phase = "idle";
  private requestId = 0;
  private listeners = new Set<() => void>();
  private closing = false;
  private command?: { executable: string; args: string[] };
  constructor(initial = "kokoro-alex", command?: { executable: string; args: string[] }) {
    this.command = command;
    if (["kokoro-dora", "kokoro-alex", "kokoro-santa", "qwen3-design"].includes(initial)) this.profile = initial as VoiceProfile;
  }
  status() { return { profile: this.profile, state: this.error ? "error" : this.child ? (this.initialized ? "ready" : "loading") : "stopped", phase: this.phase, active: this.busy || this.pending.length > 0, sessionId: this.sessionId, error: this.error, completedRequests: this.completedRequests, profiles: [{ id: "kokoro-dora", name: "Kokoro · Dora" }, { id: "kokoro-alex", name: "Kokoro · Alex" }, { id: "kokoro-santa", name: "Kokoro · Santa" }, { id: "qwen3-design", name: "Qwen3-TTS · voz Jarvis" }] }; }
  subscribe(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private notify() { for (const fn of this.listeners) fn(); }
  start() { this.launch(); }
  private launch() {
    if (this.child || this.closing) return;
    const root = projectRoot(); const kokoro = this.profile.startsWith("kokoro");
    const py = join(root, "audio", "voices", kokoro ? "kokoro" : "qwen3_tts", ".venv312", "Scripts", "python.exe");
    this.initialized = false; this.error = null;
    const tempDirectory = mkdtempSync(join(tmpdir(), "visium-voice-"));
    const child = spawn(this.command?.executable ?? py, this.command?.args ?? ["-I", "-X", "utf8", "-u", join(root, "app", "server", "services", "companion", "voice.py"), kokoro ? "kokoro" : "qwen3"], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, HF_HOME: join(root, "models", "voz", "huggingface"), HF_HUB_OFFLINE: "1", VISIUM_VOICE_TEMP_DIR: tempDirectory } });
    this.child = child;
    const fail = (message: string) => {
      if (this.child !== child) return;
      this.error = message; this.pending = []; this.busy = false; this.phase = "idle"; this.notify();
    };
    child.stdin?.on("error", e => fail(e.message));
    const lines = createInterface({ input: child.stdout! });
    lines.on("line", line => {
      if (this.child !== child) return;
      let r: { ready?: boolean; id?: number; phase?: string; ok?: boolean; error?: string };
      try { r = JSON.parse(line); } catch { return; }
      if (r.ready) { this.initialized = true; this.drain(); this.notify(); return; }
      if (r.id !== this.requestId) return;
      if (r.phase === "speaking") { this.phase = "speaking"; this.notify(); return; }
      if (typeof r.ok !== "boolean") return;
      if (r.ok) this.completedRequests++;
      else this.error = r.error ?? "Falha na voz";
      this.busy = false; this.phase = "idle";
      if (this.error) this.pending = []; else this.drain();
      this.notify();
    });
    child.stderr?.on("data", b => console.error(`[voz] ${String(b).trim()}`));
    child.on("error", e => fail(e.message));
    child.on("close", code => {
      lines.close();
      try { rmSync(tempDirectory, { recursive: true, force: true }); } catch (err) { console.error("[voz] limpeza de temporários:", err); }
      if (this.child !== child) return;
      this.child = null; this.initialized = false; this.busy = false; this.pending = []; this.phase = "idle";
      if (code !== 0) this.error = `Worker de voz encerrou (${code})`;
      this.notify();
    });
    this.notify();
  }
  async select(id: string): Promise<void> {
    if (!["kokoro-dora", "kokoro-alex", "kokoro-santa", "qwen3-design"].includes(id)) throw new Error("Voz inválida");
    await this.cancel(undefined, true); this.profile = id as VoiceProfile; this.error = null; this.launch();
  }
  speak(text: string, sessionId = "preview", kind: "progress" | "text" | "final" = "text", plainText = false) {
    const chunks = speechChunks(plainText ? text : speechText(text)); if (!chunks.length || this.closing) return;
    if (this.sessionId !== sessionId) void this.cancel();
    this.sessionId = sessionId;
    // A new summary replaces old summaries, but preserves complete messages awaiting speech.
    const queued = kind === "text" ? this.pending : this.pending.filter(item => item.kind === "text");
    this.pending = [...queued, ...chunks.map(text => ({ text, kind }))];
    this.launch(); this.drain(); this.notify();
  }
  private drain() {
    if (this.busy || !this.initialized || !this.pending.length || !this.child?.stdin || this.error) return;
    const { text } = this.pending.shift()!; this.busy = true; this.phase = "synthesizing";
    this.child.stdin.write(JSON.stringify({ id: ++this.requestId, text, voice: this.profile.replace("kokoro-", "") }) + "\n");
    this.notify();
  }
  async cancel(sessionId?: string, release = false): Promise<void> {
    if (sessionId && sessionId !== this.sessionId) return;
    const interrupt = this.busy || release;
    this.pending = []; this.busy = false; this.phase = "idle"; this.requestId++;
    const child = interrupt ? this.child : null;
    if (interrupt) { this.child = null; this.initialized = false; }
    this.sessionId = null;
    // Killing the worker interrupts both synthesis and synchronous Windows playback.
    const stopped = child ? new Promise<void>(resolve => { child.once("close", () => resolve()); child.kill(); }) : Promise.resolve();
    this.notify(); await stopped;
  }
  async stop() { this.closing = true; await this.cancel(undefined, true); }
}
