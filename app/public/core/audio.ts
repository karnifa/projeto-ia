export interface AudioStatus {
  enabled: boolean;
  state: string;
  lastError: string | null;
}

const labels: Record<string, string> = {
  idle: "iniciando", disabled: "desativado", loading: "carregando",
  ready: "pronto · Ctrl direito", recording: "gravando…", transcribing: "transcrevendo…",
  stopping: "encerrando", stopped: "parado", error: "erro — veja Configurações",
};

export function updateAudioStatus(audio?: AudioStatus): void {
  const label = audio ? (labels[audio.state] ?? audio.state) : "indisponível";
  for (const node of document.querySelectorAll<HTMLElement>("[data-audio-status]")) {
    node.textContent = `Ditado: ${label}`;
    node.dataset.state = audio?.state ?? "offline";
    node.title = audio?.lastError ?? "Microfone deste PC. Segure Ctrl direito para falar e solte para inserir.";
  }
  const toggle = document.querySelector<HTMLInputElement>("#audio-enabled");
  if (toggle && !toggle.disabled && audio) toggle.checked = audio.enabled;
  const error = document.querySelector<HTMLElement>("#audio-error");
  if (error) { error.textContent = audio?.lastError ?? ""; error.hidden = !error.textContent; }
}
