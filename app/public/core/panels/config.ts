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

  const network=document.createElement("div");network.className="panel-card";
  const title=document.createElement("h3");title.textContent="Acesso pelo celular";network.append(title);
  const hint=document.createElement("p");hint.textContent="Conecte o celular ao mesmo Wi-Fi e abra um dos enderecos abaixo. Mantenha o Visium aberto neste computador.";network.append(hint);
  for(const url of ["http://visium.local", "http://visium"]) {const link=document.createElement("a");link.href=url;link.textContent=url;link.style.display="block";network.append(link);}
  body.append(network);
  const audioCard = document.createElement("div");
  audioCard.className = "panel-card";
  audioCard.innerHTML = `
    <h3>Ditado offline</h3>
    <p data-audio-status role="status"></p>
    <p>Segure Ctrl direito para falar e solte para inserir no campo selecionado.
    Usa o microfone deste PC e funciona também em outros aplicativos.
    Fechar o terminal do Visium encerra o ditado junto.</p>
    <label class="switch-row"><input id="audio-enabled" type="checkbox"> Ativar ditado com o Visium</label>
    <button id="audio-retry" type="button">Tentar novamente</button>
    <p id="audio-error" class="panel-error"></p>`;
  body.append(audioCard);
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
  engCard.className = "panel-card";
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
  aaCard.className = "panel-card";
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
  skinCard.className = "panel-card";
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
