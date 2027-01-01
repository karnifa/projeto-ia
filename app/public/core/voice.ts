import { apiSend } from "./api.ts";

export interface VoiceStatus { active: boolean; phase: string; sessionId: string | null; error?: string | null; }
const comments = new Map<string, string>();
let voice: VoiceStatus | undefined;
let currentId: string | null = null;
let engineState = "iniciando";
let stopping = false;

export function showVoiceSession(id: string | null): void { currentId = id; render(); }
export function updateVoiceStatus(status?: VoiceStatus): void { voice = status; render(); }
export function updateCompanionState(state: string): void { engineState = state; render(); }
export function updateCompanionText(sessionId: string, text: string): void {
  comments.set(sessionId, text);
  render();
}
export function clearCompanionText(sessionId: string): void { comments.delete(sessionId); render(); }

function render(): void {
  const comment = document.querySelector<HTMLElement>("#companion-comment");
  if (comment) {
    comment.textContent = currentId ? comments.get(currentId) ?? "" : "";
    comment.hidden = !comment.textContent;
  }
  const status = document.querySelector<HTMLElement>("#companion-status");
  if (status) status.textContent = `Acompanhamento: ${engineState}`;
  const activity = document.querySelector<HTMLElement>("#voice-activity");
  const label = document.querySelector<HTMLElement>("#voice-label");
  const button = document.querySelector<HTMLButtonElement>("#voice-stop");
  if (!activity || !label || !button) return;
  activity.hidden = !voice?.active;
  label.textContent = voice?.phase === "speaking" ? "Falando…" : "Preparando voz…";
  if (voice?.active && voice.sessionId !== currentId) label.textContent += " em outra conversa";
  button.disabled = stopping;
  button.textContent = stopping ? "Parando…" : "Parar fala";
  button.onclick = async () => {
    const sessionId = voice?.sessionId;
    if (!sessionId || stopping) return;
    stopping = true; render();
    try {
      const result = await apiSend<{ voice: VoiceStatus }>("POST", "/api/voice/stop", { sessionId });
      voice = result.voice;
    } catch {
      label.textContent = "Não foi possível parar. Tente novamente.";
    } finally { stopping = false; button.disabled = false; button.textContent = "Parar fala"; activity.hidden = !voice?.active; }
  };
}
