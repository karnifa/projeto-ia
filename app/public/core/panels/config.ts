// Visium — painel Config (F6): auto-aprovar (switch), skin ativa (troca
// imediata via applySkin) e status do motor dedicado.
import { apiGet, apiSend } from "../api.ts";
import { applySkin } from "../cards.ts";
import { updateAudioStatus, type AudioStatus } from "../audio.ts";
import type { Toast } from "./providers.ts";

interface SkinInfo {
  id: string;
  name: string;
  version?: string;
  description?: string;
  hasTokens: boolean;
}

interface Health {
  companion?: { mode?: "summary" | "full"; state: string; error: string | null; profile: string; profiles: Array<{ id: string; name: string }> };
  voice?: { profile: string; state: string; error: string | null; profiles: Array<{ id: string; name: string }> };
  audio?: AudioStatus;
  engine: {
    managed: boolean;
    state: string;
    url: string;
    pid: number | null;
    version: string | null;
    restarts: number;
    lastError: string | null;
  };
  skin: string;
  events: { subscribers: number };
}

interface ServiceStatus { state?: string; error?: string | null; profile?: string; }
export interface ConfigServiceHealth { companion?: ServiceStatus; voice?: ServiceStatus; }

/** Reuse the app health polling; no panel-specific timer survives navigation. */
export function updateConfigServiceStatus(health: ConfigServiceHealth): void {
  for (const [name, service] of [["companion", health.companion], ["voice", health.voice]] as const) {
    if (!(name in health)) continue;
    const status = document.querySelector<HTMLElement>(`#config-${name}-status`);
    const error = document.querySelector<HTMLElement>(`#config-${name}-error`);
    const select = document.querySelector<HTMLSelectElement>(`#config-${name}-profile`);
    const labels: Record<string, string> = {
      ready: name === "voice" ? "Pronta" : "Pronto", starting: "Iniciando…", loading: "Carregando…",
      stopped: "Em espera", error: "Erro", "missing-files": "Arquivos ausentes", disabled: "Desativado",
    };
    if (status) {
      status.textContent = service ? labels[service.state ?? ""] ?? "Indisponível" : "Sem conexão";
      status.dataset.state = service?.state ?? "offline";
    }
    if (error) { error.textContent = service?.error ?? ""; error.hidden = !error.textContent; }
    if (select && !select.disabled && service?.profile) select.value = service.profile;
  }
}

function serviceHeader(title: string, name: "companion" | "voice"): HTMLElement {
  const head = document.createElement("div"); head.className = "panel-card-head";
  const heading = document.createElement("h3"); heading.textContent = title;
  const status = document.createElement("span"); status.id = `config-${name}-status`; status.className = "config-service-status";
  status.setAttribute("role", "status");
  head.append(heading, status);
  return head;
}

function serviceError(name: "companion" | "voice"): HTMLElement {
  const error = document.createElement("p"); error.id = `config-${name}-error`; error.className = "panel-error"; error.hidden = true;
  return error;
}

function configField(labelText: string, select: HTMLSelectElement): HTMLElement {
  const field = document.createElement("div"); field.className = "config-field";
  const label = document.createElement("label"); label.htmlFor = select.id; label.textContent = labelText;
  field.append(label, select);
  return field;
}

export async function renderConfigPanel(body: HTMLElement, toast: Toast): Promise<void> {
  body.innerHTML = '<p class="empty-hint">carregando config…</p>';
  let cfg: { visium: { autoApprove: boolean; lanUrls?: string[]; ports?: { app?: number; engine?: number } } };
  let skins: { skins: SkinInfo[]; active: string };
  let health: Health;
  try {
    [cfg, skins, health] = await Promise.all([
      apiGet<{ visium: { autoApprove: boolean; lanUrls?: string[]; ports?: { app?: number; engine?: number } } }>("/api/config"),
      apiGet<{ skins: SkinInfo[]; active: string }>("/api/skins"),
      apiGet<Health>("/api/health"),
    ]);
  } catch (err) {
    body.innerHTML = "";
    const p = document.createElement("p");
    p.className = "panel-error";
    p.textContent = err instanceof Error ? err.message : String(err);
    body.appendChild(p);
    return;
  }
  body.innerHTML = "";

  const network=document.createElement("div");network.className="panel-card config-card";
  const title=document.createElement("h3");title.textContent="Acesso pelo celular";network.append(title);
  const hint=document.createElement("p");hint.textContent="Conecte o celular ao mesmo Wi-Fi e abra um dos enderecos abaixo. Mantenha o Visium aberto neste computador.";network.append(hint);
  for(const url of ["http://visium.local", "http://visium"]) {const link=document.createElement("a");link.href=url;link.textContent=url;link.style.display="block";network.append(link);}
  body.append(network);
  const audioCard = document.createElement("div");
  audioCard.className = "panel-card config-card";
  audioCard.innerHTML = `
    <h3>Ditado offline</h3>
    <p data-audio-status role="status"></p>
    <p>Segure Ctrl direito para falar e solte para inserir no campo selecionado.
    Usa o microfone deste PC e funciona também em outros aplicativos.
    Fechar o terminal do Visium encerra o ditado junto.</p>
    <label class="switch-row"><input id="audio-enabled" type="checkbox"> Ativar ditado com o Visium</label>
    <button id="audio-retry" class="panel-btn" type="button">Tentar novamente</button>
    <p id="audio-error" class="panel-error" hidden></p>`;
  body.append(audioCard);
  const companionCard = document.createElement("div");
  companionCard.className = "panel-card config-card";
  const companionSelect = document.createElement("select"); companionSelect.id = "config-companion-profile"; companionSelect.className = "model-select";
  for (const profile of health.companion?.profiles ?? []) { const option = document.createElement("option"); option.value = profile.id; option.textContent = profile.name; companionSelect.append(option); }
  companionSelect.value = health.companion?.profile ?? "";
  companionSelect.addEventListener("change", async () => {
    const previous = health.companion?.profile ?? "";
    companionSelect.disabled = true;
    try {
      const r = await apiSend<{ companion: NonNullable<Health["companion"]> }>("POST", "/api/config/companion-model", { id: companionSelect.value });
      health.companion = r.companion;
      updateConfigServiceStatus(health);
      toast("Modelo de acompanhamento alterado");
    } catch (err) { toast(String(err)); companionSelect.value = previous; }
    finally { companionSelect.disabled = false; }
  });
  companionCard.append(serviceHeader("Agente de acompanhamento", "companion"), configField("Modelo local", companionSelect), serviceError("companion"));
  body.append(companionCard);
  const voiceCard = document.createElement("div"); voiceCard.id = "config-voice-card"; voiceCard.className = "panel-card config-card";
  const voiceSelect = document.createElement("select"); voiceSelect.id = "config-voice-profile"; voiceSelect.className = "model-select";
  for (const profile of health.voice?.profiles ?? []) { const option = document.createElement("option"); option.value = profile.id; option.textContent = profile.name; voiceSelect.append(option); }
  voiceSelect.value = health.voice?.profile ?? "kokoro-alex";
  voiceSelect.addEventListener("change", async () => {
    const previous = health.voice?.profile ?? "";
    voiceSelect.disabled = true;
    try {
      const r = await apiSend<{ voice: NonNullable<Health["voice"]> }>("POST", "/api/config/companion-voice", { id: voiceSelect.value });
      health.voice = r.voice;
      updateConfigServiceStatus(health);
      toast("Voz alterada");
    } catch (err) { toast(String(err)); voiceSelect.value = previous; }
    finally { voiceSelect.disabled = false; }
  });
  const modeSelect = document.createElement("select"); modeSelect.id = "speech-mode"; modeSelect.className = "model-select";
  for (const [value, text] of [["summary", "Resumo"], ["full", "Texto integral"]]) {
    const option = document.createElement("option"); option.value = value; option.textContent = text; modeSelect.append(option);
  }
  let savedMode = health.companion?.mode ?? "summary"; modeSelect.value = savedMode;
  const modeHint = document.createElement("p"); modeHint.className = "config-hint";
  modeHint.textContent = "Resumo: ouça as novidades e os resultados importantes. Mensagens curtas, de até 60 palavras e 400 caracteres sem formatação, são lidas na íntegra.";
  const fullHint = document.createElement("p"); fullHint.className = "config-hint";
  fullHint.textContent = "Texto integral: ouça todas as mensagens, incluindo código e tabelas. A marcação visual não é lida.";
  const stopHint = document.createElement("p"); stopHint.className = "config-hint";
  stopHint.textContent = "Na conversa, Parar fala silencia o restante do turno sem cancelar a tarefa. Uma nova solicitação reativa a voz.";
  modeSelect.setAttribute("aria-describedby", "config-reading-hint"); modeHint.id = "config-reading-hint";
  modeSelect.addEventListener("change", async () => {
    modeSelect.disabled = true;
    try { await apiSend("POST", "/api/config/speech-mode", { mode: modeSelect.value }); savedMode = modeSelect.value as "summary" | "full"; toast("Preferência de leitura salva"); }
    catch (err) { modeSelect.value = savedMode; toast(String(err)); }
    finally { modeSelect.disabled = false; }
  });
  voiceCard.append(serviceHeader("Voz do acompanhamento", "voice"), configField("Voz", voiceSelect), serviceError("voice"), configField("O que você quer ouvir?", modeSelect), modeHint, fullHint, stopHint);
  body.append(voiceCard);
  updateConfigServiceStatus(health);
  updateAudioStatus(health.audio);
  const audioToggle = audioCard.querySelector<HTMLInputElement>("#audio-enabled")!;
  const audioRetry = audioCard.querySelector<HTMLButtonElement>("#audio-retry")!;
  async function setAudio(enabled: boolean): Promise<void> {
    audioToggle.disabled = audioRetry.disabled = true;
    try {
      const result = await apiSend<{ audio: AudioStatus }>("POST", "/api/config/audio", { enabled });
      audioToggle.checked = result.audio.enabled;
      updateAudioStatus(result.audio);
    } catch (err) {
      audioToggle.checked = !enabled;
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      audioToggle.disabled = audioRetry.disabled = false;
    }
  }
  audioToggle.addEventListener("change", () => void setAudio(audioToggle.checked));
  audioRetry.addEventListener("click", () => void setAudio(true));
  // ---------- motor ----------
  const eng = health.engine;
  const engCard = document.createElement("div");
  engCard.className = "panel-card config-card";
  const engHead = document.createElement("div");
  engHead.className = "panel-card-head";
  const engName = document.createElement("span");
  engName.className = "panel-card-name";
  engName.textContent = "Motor OpenCode dedicado";
  const engBadge = document.createElement("span");
  engBadge.className = "provider-badge mcp-badge";
  engBadge.dataset.status = eng.state;
  engBadge.textContent = eng.state;
  engHead.appendChild(engName);
  engHead.appendChild(engBadge);
  engCard.appendChild(engHead);
  const engMeta = document.createElement("div");
  engMeta.className = "panel-card-meta";
  engMeta.textContent = [
    eng.url,
    eng.pid ? `pid ${eng.pid}` : "pid —",
    eng.version ? `v${eng.version}` : null,
    eng.managed ? "gerenciado" : "externo",
    `restarts: ${eng.restarts}`,
  ]
    .filter(Boolean)
    .join(" · ");
  engCard.appendChild(engMeta);
  if (eng.lastError) {
    const errP = document.createElement("p");
    errP.className = "panel-card-desc";
    errP.textContent = `último erro: ${eng.lastError}`;
    engCard.appendChild(errP);
  }
  body.appendChild(engCard);

  // ---------- auto-aprovar ----------
  const aaCard = document.createElement("div");
  aaCard.className = "panel-card config-card";
  const aaRow = document.createElement("label");
  aaRow.className = "switch-row";
  const sw = document.createElement("input");
  sw.type = "checkbox";
  sw.checked = cfg.visium.autoApprove;
  const swTxt = document.createElement("span");
  swTxt.innerHTML =
    "<strong>Aprovar tudo automaticamente</strong><br>" +
    "Sem isto, tools sensíveis disparam cartão de permissão (vez / sempre / recusar). " +
    "Com isto, o motor recebe a regra curinga allow e nada pergunta.";
  aaRow.appendChild(sw);
  aaRow.appendChild(swTxt);
  sw.addEventListener("change", () => {
    void apiSend("POST", "/api/config/auto-approve", { enabled: sw.checked })
      .then((r) => toast(r.autoApprove ? "auto-aprovar: ligado" : "auto-aprovar: desligado"))
      .catch((err) => {
        toast(err instanceof Error ? err.message : String(err));
        sw.checked = !sw.checked;
      });
  });
  aaCard.appendChild(aaRow);
  body.appendChild(aaCard);

  // ---------- skins ----------
  const skinCard = document.createElement("div");
  skinCard.className = "panel-card config-card";
  const skinTitle = document.createElement("div");
  skinTitle.className = "panel-card-name";
  skinTitle.textContent = "Skin";
  skinCard.appendChild(skinTitle);
  const skinRow = document.createElement("div");
  skinRow.className = "skin-row";
  const sel = document.createElement("select");
  sel.className = "model-select";
  for (const s of skins.skins) {
    const opt = document.createElement("option");
    opt.value = s.id;
    opt.textContent = `${s.name}${s.version ? ` v${s.version}` : ""}`;
    sel.appendChild(opt);
  }
  sel.value = skins.active;
  sel.addEventListener("change", () => {
    void apiSend("POST", "/api/skins/active", { id: sel.value })
      .then(async () => {
        await applySkin();
        toast(`skin ativa: ${sel.value}`);
      })
      .catch((err) => toast(err instanceof Error ? err.message : String(err)));
  });
  skinRow.appendChild(sel);
  const active = skins.skins.find((s) => s.id === skins.active);
  if (active?.description) {
    const d = document.createElement("p");
    d.className = "panel-card-desc";
    d.textContent = active.description;
    skinRow.appendChild(d);
  }
  skinCard.appendChild(skinRow);
  body.appendChild(skinCard);
}
