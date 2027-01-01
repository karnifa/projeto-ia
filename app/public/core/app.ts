import { showVoiceSession, updateVoiceStatus, updateCompanionState, updateCompanionText, clearCompanionText, type VoiceStatus } from "./voice.ts";
import { remember, recall, clearDrafts } from "./drafts.ts";
// Visium — shell do app: sidebar de conversas, composer, seletor de modelo,
// health, SSE e troca de views. Painéis (providers/skills/mcp/agents/config)
// ligam-se aqui nas fases F5/F6.
import { apiGet, apiSend, connectEvents } from "./api.ts";
import { applySkin, closeArtifact } from "./cards.ts";
import {
  initChatView,
  forgetSession,
  loadSession,
  handleEvent,
  currentSession,
  appendUserMessage,
  clearCanvas,
  bindSession,
  getSessionStats,
  getLiveTokens,
} from "./chat-view.ts";
import { initMention } from "./mention.ts";
import { renderProvidersPanel } from "./panels/providers.ts";
import { renderSkillsPanel } from "./panels/skills.ts";
import { renderMcpsPanel } from "./panels/mcps.ts";
import { renderAgentsPanel } from "./panels/agents.ts";
import { renderConfigPanel, updateConfigServiceStatus, type ConfigServiceHealth } from "./panels/config.ts";
import { updateAudioStatus, type AudioStatus } from "./audio.ts";

interface SessionSummary {
  id: string;
  title: string;
  updated: number;
  busy?: boolean;
  model?: ModelDefault;
}

interface ModelInfo {
  id: string;
  providerID: string;
  name?: string;
}

interface ModelDefault {
  id?: string;
  providerID?: string;
}

interface AgentRef {
  id: string;
  name: string;
  mode?: string;
  description?: string;
}

const state: {
  sessions: SessionSummary[];
  currentId: string | null;
  models: ModelInfo[];
  defaultModel: ModelDefault | null;
  agents: AgentRef[];
} = {
  sessions: [],
  currentId: null,
  models: [],
  defaultModel: null,
  agents: [],
};

/** Carrega o inventário de agentes (matcher de @menção no composer).
 *  Cold start: o motor leva ~40-50s e /api/agents responde 502 até lá —
 *  sem retry o dropdown de @ ficaria vazio (bug reportado pelo autor). */
let agentsRetryTimer: number | null = null;

async function loadAgents(retry = 0): Promise<void> {
  try {
    const r = await apiGet<{ agents: AgentRef[] }>("/api/agents");
    state.agents = r.agents ?? [];
  } catch {
    state.agents = [];
  }
  if (state.agents.length === 0 && retry < 5) {
    if (agentsRetryTimer !== null) window.clearTimeout(agentsRetryTimer);
    const delays = [5000, 15000, 30000, 60000, 90000];
    agentsRetryTimer = window.setTimeout(() => void loadAgents(retry + 1), delays[retry] ?? 90000);
  }
}

function qs<T extends HTMLElement>(sel: string): T | null {
  return document.querySelector(sel) as T | null;
}

function qsa(sel: string): HTMLElement[] {
  return Array.from(document.querySelectorAll(sel));
}

const messagesEl = qs("#messages") as HTMLElement;
const permZone = qs("#perm-zone") as HTMLElement;
const formZone = qs("#form-zone") as HTMLElement;
const sessionList = qs("#session-list") as HTMLElement;
const modelSelect = qs<HTMLSelectElement>("#model-select") as HTMLSelectElement;
const input = qs<HTMLTextAreaElement>("#composer-input") as HTMLTextAreaElement;
const statusChip = qs("#engine-status") as HTMLElement;
const chatTitle = qs("#chat-title") as HTMLElement;

// ---------- conversas ----------

async function loadSessions(): Promise<void> {
  try {
    const r = await apiGet<{ sessions: SessionSummary[] }>("/api/sessions");
    state.sessions = r.sessions ?? [];
    for (const s of state.sessions) {
      if (s.busy || recall("forms:" + s.id)) void checkPending(s.id);
    }
  } catch {
    state.sessions = [];
  }
  renderSessionList();
}

const awaitingAnswer = new Set<string>();
const checks = new Map<string, symbol>();

function indicatePending(sid: string, active: boolean): void {
  checks.delete(sid);
  if (awaitingAnswer.has(sid) === active) return;
  if (active) awaitingAnswer.add(sid);
  else awaitingAnswer.delete(sid);
  renderSessionList();
}

async function checkPending(sid: string): Promise<void> {
  const ticket = Symbol();
  checks.set(sid, ticket);
  try {
    const r = await apiGet<{ forms: unknown[] }>(`/api/sessions/${sid}/forms`);
    if (checks.get(sid) === ticket) indicatePending(sid, !!r.forms.length);
  } catch {
    if (checks.get(sid) === ticket) checks.delete(sid);
  }
}

let folders: {id:string;name:string}[] = [];
let sessionFolders: Record<string,string> = {};
async function folderAction(body?: object): Promise<void> {
 try {
 const r = body ? await apiSend<any>("POST","/api/folders",body) : await apiGet<any>("/api/folders");
 folders=r.folders; sessionFolders=r.sessionFolders; renderSessionList();
 } catch(e) {toast(String(e));}
}
void folderAction();
const closedFolders=new Set<string>();
function showFolderMenu(anchor:HTMLElement, actions:[string,()=>void][]) {
 document.querySelector(".folder-popover")?.remove();
 const menu=document.createElement("div");menu.className="folder-popover";menu.setAttribute("role","menu");
 for(const [label,action] of actions){const b=document.createElement("button");b.textContent=label;b.setAttribute("role","menuitem");b.onclick=()=>{menu.remove();action();};menu.append(b);}
 document.body.append(menu);const r=anchor.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(r.left,innerWidth-220))+"px";menu.style.top=Math.max(8,Math.min(r.bottom,innerHeight-menu.offsetHeight-8))+"px";
 (menu.firstElementChild as HTMLElement)?.focus();
 const close=(e:Event)=>{if(e.type==="keydown" && (e as KeyboardEvent).key!=="Escape")return;if(e.type==="pointerdown" && menu.contains(e.target as Node))return;menu.remove();document.removeEventListener("pointerdown",close);document.removeEventListener("keydown",close);};
 setTimeout(()=>document.addEventListener("pointerdown",close),0);document.addEventListener("keydown",close);
}
function renderSessionList(): void {
  sessionList.innerHTML = "";
  const add=document.createElement("button"); add.textContent="+ Nova pasta"; add.className="folder-create";
  add.onclick=()=>{const name=prompt("Nome do projeto");if(name?.trim()) void folderAction({action:"create",name});};sessionList.append(add);
  const groups=new Map<string,HTMLElement>();
  for(const f of folders) {
    const group=document.createElement("details");group.open=true;group.className="project-folder";
    const head=document.createElement("summary");head.textContent="\uD83D\uDCC1 "+f.name;group.append(head);
    const menu=document.createElement("button");menu.className="folder-menu";menu.textContent="\u22ef";menu.setAttribute("aria-label","Opcoes da pasta "+f.name);
    menu.onclick=e=>{e.preventDefault();e.stopPropagation();showFolderMenu(menu,[
      ["Nova conversa",()=>{showView("chat");newSession();draftFolder=f.id;}],
      ["Renomear pasta",()=>{const name=prompt("Nome da pasta",f.name);if(name) void folderAction({action:"rename",id:f.id,name});}],
      ["Excluir pasta",()=>{if(confirm("Excluir a pasta e manter as conversas?")) void folderAction({action:"delete",id:f.id});}]
    ]);};head.append(menu);
    group.open=!closedFolders.has(f.id);group.ontoggle=()=>{if(group.open)closedFolders.delete(f.id);else closedFolders.add(f.id);};
    groups.set(f.id,group);sessionList.append(group);
  }
  if (state.sessions.length === 0) {
    const hint = document.createElement("p");
    hint.className = "empty-hint";
    hint.textContent = "Nenhuma conversa ainda. Crie a primeira.";
    sessionList.appendChild(hint);
    return;
  }
  for (const s of state.sessions) {
    const item = document.createElement("div");
    item.className = "session-item" + (s.id === state.currentId ? " is-active" : "");
    const title = document.createElement("button");
    title.type = "button";
    title.className = "session-title";
    title.textContent = s.title;
    title.title = s.title;
    item.appendChild(title);
    if (awaitingAnswer.has(s.id)) {
      const badge = document.createElement("span");
      badge.className = "question-pending";
      badge.textContent = "Responder";
      item.appendChild(badge);
    }

    item.addEventListener("click", () => void openSession(s.id));
    const move=document.createElement("button");move.className="session-folder";move.textContent="\u22ef";move.setAttribute("aria-label","Opcoes da conversa");
    move.onclick=e=>{e.stopPropagation();showFolderMenu(move,[
      ["Renomear conversa",()=>void renameSession(s)],
      ["Apagar conversa",()=>void deleteSession(s.id)],
      ...folders.map(f=>["Mover para "+f.name,()=>void folderAction({action:"move",sessionId:s.id,id:f.id})] as [string,()=>void]),
      ["Sem pasta",()=>void folderAction({action:"move",sessionId:s.id,id:""})]
    ]);};if(folders.length)item.append(move);
    (groups.get(sessionFolders[s.id])??sessionList).appendChild(item);
  }
}

let draftFolder: string | null = null;
let planning = false;
let navigation = 0;
function draftKey(): string {
  return "text:" + (state.currentId ?? (planning ? "plan" : "new"));
}

function restoreComposer(): void {
  input.value = recall(draftKey());
  input.dispatchEvent(new Event("input"));
  remember("active", state.currentId ?? (planning ? "plan" : "new"));
}

const normalPlaceholder = input.placeholder;
function setPlanning(active: boolean): void {
  planning = active;
  input.placeholder = active ? "O que você quer planejar?" : normalPlaceholder;
}

async function openSession(id: string, restore = false): Promise<void> {
  attachments=[];renderAttachments();
  const ticket = ++navigation;
  if (!restore) showView("chat");
  setPlanning(false);
  state.currentId = id;
  showVoiceSession(id);
  restoreComposer();
  draftModel = null;
  renderModelSelect();
  renderSessionList();
  const s = state.sessions.find((x) => x.id === id);
  chatTitle.textContent = s?.title ?? "Conversa";
  await loadSession(id);
  if (ticket !== navigation) return;
  renderStrip();
  if (!restore) input.focus();
}

/** Lazy (estilo ChatGPT): o canvas limpa e a sessão nasce na 1ª mensagem —
 *  é assim que "@agente ..." cria a conversa JÁ com o agente executor. */
function newSession(plan = false): void {
  draftFolder=null;attachments=[];renderAttachments();
  navigation++;
  setPlanning(plan);
  state.currentId = null;
  showVoiceSession(null);
  restoreComposer();
  draftModel = null;
  renderModelSelect();
  renderSessionList();
  chatTitle.textContent = plan ? "Novo plano" : "Nova conversa";
  clearCanvas();
  if (plan) {
    const hint = messagesEl.querySelector(".empty-hint");
    if (hint) hint.textContent = "Descreva sua ideia e o que já decidiu. O agente Plan fará perguntas para definir os detalhes antes de montar o plano.";
  }
  renderStrip();
  input.focus();
}

async function renameSession(session: SessionSummary): Promise<void> {
  const title = window.prompt("Nome da conversa", session.title)?.trim();
  if (!title || title === session.title) return;
  try {
    await apiSend("PATCH", "/api/sessions/" + session.id, { title });
    const current = state.sessions.find(s => s.id === session.id);
    if (current) current.title = title;
    if (state.currentId === session.id) chatTitle.textContent = title;
    renderSessionList();
  } catch {
    toast("Não foi possível renomear a conversa.");
  }
}

async function deleteSession(id: string): Promise<void> {
  if (!window.confirm("Apagar esta conversa definitivamente?")) return;
  try {
    await apiSend("DELETE", `/api/sessions/${id}`);
  } catch {
    toast("Não foi possível apagar a conversa.");
    return;
  }
  clearDrafts(id);
  forgetSession(id);
  indicatePending(id, false);
  state.sessions = state.sessions.filter((s) => s.id !== id);
  if (state.currentId === id) {
    state.currentId = null;
    showVoiceSession(null);
    if (state.sessions.length > 0) {
      const first = state.sessions[0];
      if (first) await openSession(first.id);
    } else {
      newSession();
    }
  }
  renderSessionList();
}

// ---------- modelos ----------

let draftModel: ModelDefault | null = null;
let modelRetryTimer: number | null = null;

async function loadModels(retry = 0): Promise<void> {
  try {
    const r = await apiGet<{ models: ModelInfo[]; default: ModelDefault | null }>("/api/models");
    state.models = r.models ?? [];
    state.defaultModel = r.default;
  } catch {
    state.models = [];
  }
  renderModelSelect();
  // QA F9: após cadastro/ativação de provider o motor re-materializa os
  // models (~20-35s) e a lista chega vazia — re-sonda com espaçamento.
  if (state.models.length === 0 && retry < 3) {
    if (modelRetryTimer !== null) window.clearTimeout(modelRetryTimer);
    const delays = [5000, 15000, 30000];
    modelRetryTimer = window.setTimeout(() => void loadModels(retry + 1), delays[retry] ?? 30000);
  }
}

function renderModelSelect(): void {
  modelSelect.innerHTML = "";
  const byProvider = new Map<string, ModelInfo[]>();
  for (const m of state.models) {
    const arr = byProvider.get(m.providerID) ?? [];
    arr.push(m);
    byProvider.set(m.providerID, arr);
  }
  for (const [pid, list] of byProvider) {
    const og = document.createElement("optgroup");
    og.label = pid;
    for (const m of list) {
      const opt = document.createElement("option");
      opt.value = `${m.providerID}/${m.id}`;
      opt.textContent = m.name ?? m.id;
      og.appendChild(opt);
    }
    modelSelect.appendChild(og);
  }
  const d = state.sessions.find(s => s.id === state.currentId)?.model ?? draftModel ?? state.defaultModel;
  if (d?.id && d.providerID) modelSelect.value = `${d.providerID}/${d.id}`;
}

modelSelect.addEventListener("change", () => {
  const v = modelSelect.value;
  const idx = v.indexOf("/");
  if (idx < 0) return;
  const providerID = v.slice(0, idx);
  const id = v.slice(idx + 1);
  const sid = currentSession();
  if (!sid) {
    draftModel = { id, providerID };
    return;
  }
  modelSelect.disabled = true;
  void saveModel(sid, { id, providerID })
    .catch(() => {
      toast("Não foi possível trocar o modelo.");
      renderModelSelect();
    })
    .finally(() => { modelSelect.disabled = false; });
});

async function saveModel(sid: string, model: ModelDefault): Promise<void> {
  await apiSend("POST", `/api/sessions/${sid}/model`, model);
  const session = state.sessions.find(s => s.id === sid);
  if (session) session.model = model;
}

// ---------- composer ----------

let attachments: any[]=[];
function renderAttachments() {
 const box=qs("#attachments")!;box.replaceChildren();
 for(const a of attachments) {const b=document.createElement("button");b.textContent=a.name+" \u00d7";b.onclick=()=>{attachments=attachments.filter(x=>x!==a);renderAttachments();};box.append(b);}
}
qs("#attach-file")!.onclick=()=>qs<HTMLInputElement>("#file-picker")!.click();
qs<HTMLInputElement>("#file-picker")!.onchange=async e=>{
 const picker=e.target as HTMLInputElement;
 for(const file of Array.from(picker.files??[])) {
  if(file.size>10000000){toast("Limite de 10 MB por arquivo");continue;}
  try {const data=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(",")[1]);r.onerror=reject;r.readAsDataURL(file);});
   attachments.push(await apiSend("POST","/api/uploads",{name:file.name,data}));renderAttachments();
  }catch(e){toast(String(e));}
 }picker.value="";
};
let sending = false;
async function sendMessage(): Promise<void> {
  const raw = [input.value.trim(), ...attachments.map(a=>`${a.image?"!":""}[${a.name.replace(/[\[\]]/g,"_")}](${a.url})\nArquivo local para leitura: ${a.path.replace(/^workspace\//,"")}`)].filter(Boolean).join("\n\n");
  if (!raw || sending || modelSelect.disabled) return;
  const selected = draftModel;
  const selectedFolder=draftFolder;
  const ticket = navigation;
  if (!formZone.hidden) {
    toast("Envie as respostas no formulário acima.");
    return;
  }

  // @menção de agente (F10.1): "@plan responda…" — casa com id ou nome.
  // Conversa nova → cria a sessão JÁ com o agente (executor da conversa).
  // Sessão aberta → anexa o agente à mensagem (contexto do turno).
  let text = raw;
  let agent: string | null = planning ? "plan" : null;
  const m = /^@([a-zA-Z][\w-]*)(?:\s+|$)/.exec(raw);
  if (m && (!planning || m[1]?.toLowerCase() === "plan")) {
    const hit = state.agents.find(
      (a) => a.id.toLowerCase() === m[1]?.toLowerCase() || a.name.toLowerCase() === m[1]?.toLowerCase(),
    );
    if (hit || m[1]?.toLowerCase() === "plan") {
      agent = hit?.id ?? "plan";
      text = raw.slice(m[0].length);
    }
  }
  if (!text) {
    toast("@agente exige uma mensagem depois da menção");
    return;
  }
  const source = draftKey();
  sending = true;
  remember(source, "");
  modelSelect.disabled = true;
  input.value = "";
  input.style.height = "auto";
  appendUserMessage(agent ? `@${agent} ${text}` : text);
  try {
    // Sessão lazy: o frontend sempre resolve a sessão ANTES do chat — com
    // sessionId null o controller cairia no lastSessionId (??) e a mensagem
    // iria parar na conversa anterior (bug achado no teste LAZYOK).
    let sid = state.currentId;
    if (!sid) {
      const created = await apiSend<{ session: SessionSummary }>(
        "POST",
        "/api/sessions",
        agent ? { agent } : {},
      );
      sid = created.session.id;
      if(selectedFolder) await folderAction({action:"move",sessionId:sid,id:selectedFolder});
      state.sessions = [created.session, ...state.sessions.filter(s => s.id !== sid)];
      if (ticket === navigation) {
        state.currentId = sid;
        showVoiceSession(sid);
        remember("active", sid);
        remember(source, "");
        remember(draftKey(), input.value);
        bindSession(sid);
        chatTitle.textContent = agent === "plan" ? "Planejamento" : created.session.title;
        setPlanning(false);
      }
      renderSessionList();
      if (selected) {
        await saveModel(sid, selected);
        if (ticket === navigation) draftModel = null;
      }
    }
    await apiSend("POST", "/api/chat", {
      sessionId: sid,
      text,
      agent: agent ?? undefined,
    });
    attachments=[];renderAttachments();
  } catch (err) {
    if (ticket === navigation) {
      input.value = [raw, input.value].filter(Boolean).join("\n");
      input.dispatchEvent(new Event("input"));
      draftModel = null;
      renderModelSelect();
      if (state.currentId) await loadSession(state.currentId);
      else if(!navigation && state.sessions.length) await openSession(state.sessions[0].id,true);
      else newSession(planning);
    } else {
      remember(source, [raw, recall(source)].filter(Boolean).join("\n"));
    }
    toast(err instanceof Error ? err.message : String(err));
  } finally {
    sending = false;
    modelSelect.disabled = false;
  }
}

input.addEventListener("keydown", (e) => {
  // dropdown de @menção aberto (registrado antes de initMention) → Enter completa
  if (e.key === "Enter" && !e.shiftKey && !mentionCtl.isOpen()) {
    e.preventDefault();
    void sendMessage();
  }
});

input.addEventListener("input", () => {
  remember(draftKey(), input.value);
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight + 2, 200)}px`;
});

qs("#composer-send")?.addEventListener("click", () => void sendMessage());

// ---------- views / sidebar / artefatos ----------

const LABELS: Record<string, string> = {
  chat: "Conversas",
  providers: "Providers",
  skills: "Skills",
  mcps: "MCPs",
  agents: "Agentes",
  config: "Config",
};

function showView(name: string): void {
  const chatView = qs("#view-chat");
  const panelView = qs("#view-panel");
  if (!chatView || !panelView) return;
  for (const btn of qsa("[data-view]")) {
    const active = btn.getAttribute("data-view") === name;
    btn.classList.toggle("is-active", active);
    if (active) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  }
  if (name === "chat") {
    chatView.hidden = false;
    panelView.hidden = true;
    chatTitle.textContent = state.sessions.find(s => s.id === state.currentId)?.title ?? (planning ? "Novo plano" : "Nova conversa");
  } else {
    chatView.hidden = true;
    panelView.hidden = false;
    const title = qs("#panel-title");
    if (title) title.textContent = LABELS[name] ?? name;
    renderPanel(name);
  }
  document.body.classList.remove("sidebar-open");
}

function renderPanel(name: string): void {
  const previous = qs("#panel-body");
  if (!previous) return;
  // Respostas atrasadas de outro painel não substituem a tela atual.
  const body = previous.cloneNode(false) as HTMLElement;
  previous.replaceWith(body);
  switch (name) {
    case "providers":
      void renderProvidersPanel(body, toast);
      break;
    case "skills":
      void renderSkillsPanel(body, toast);
      break;
    case "mcps":
      void renderMcpsPanel(body, toast);
      break;
    case "agents":
      void renderAgentsPanel(body, toast, agents => { state.agents = agents; }, id => {
        showView("chat");
        newSession();
        const prefix = /^@([a-zA-Z][\w-]*)(?:\s+|$)/.exec(input.value);
        const partial = /^@[\w-]+$/.test(input.value) && ("@" + id).startsWith(input.value.toLowerCase());
        const text = prefix && (partial || state.agents.some(a => a.id === prefix[1]))
          ? input.value.slice(prefix[0].length) : input.value;
        input.value = "@" + id + " " + text;
        input.dispatchEvent(new Event("input"));
        input.focus();
      });
      break;
    case "config":
      void renderConfigPanel(body, toast);
      break;
    default:
      body.innerHTML = "";
  }
}

for (const btn of qsa("[data-view]")) {
  btn.addEventListener("click", () => showView(btn.getAttribute("data-view") ?? "chat"));
}
for (const btn of qsa("[data-goto]")) {
  btn.addEventListener("click", () => showView(btn.getAttribute("data-goto") ?? "chat"));
}
qs("#sidebar-toggle")?.addEventListener("click", () => document.body.classList.toggle("sidebar-open"));
qs("#sidebar-close")?.addEventListener("click", () => document.body.classList.remove("sidebar-open"));
qs("#new-session")?.addEventListener("click", () => {
  showView("chat");
  newSession();
});
qs("#new-plan")?.addEventListener("click", () => {
  showView("chat");
  newSession(true);
});
qs("#artifact-close")?.addEventListener("click", closeArtifact);

// ---------- health ----------

let lastEngineState = "";

async function refreshHealth(): Promise<void> {
  try {
    const r = await apiGet<ConfigServiceHealth & { engine: { state: string; managed: boolean }; audio?: AudioStatus; companion?: { state: string; error?: string | null }; voice?: VoiceStatus }>("/api/health");
    updateAudioStatus(r.audio);
    updateConfigServiceStatus(r);
    updateVoiceStatus(r.voice);
    updateCompanionState(r.companion?.error ?? r.companion?.state ?? "indisponível");
    const boot = qs("#boot-status");
    if (boot) boot.textContent = r.engine.state === "ready" ? "motor pronto" : r.engine.state;
    statusChip.textContent = `motor: ${r.engine.state}`;
    statusChip.dataset.state = r.engine.state;
    // motor ficou ready e os agentes ainda não carregaram → re-checada
    if (r.engine.state === "ready" && lastEngineState !== "ready" ) {
      await Promise.all([loadAgents(), loadModels(), loadSessions()]);
      if (state.currentId) await loadSession(state.currentId);
      else if(!navigation && state.sessions.length) await openSession(state.sessions[0].id,true);
    }
    lastEngineState = r.engine.state;
  } catch {
    lastEngineState = "offline";
    updateAudioStatus();
    updateConfigServiceStatus({ companion: undefined, voice: undefined });
    updateVoiceStatus();
    updateCompanionState("offline");
    const boot = qs("#boot-status");
    if (boot) boot.textContent = "app offline";
    statusChip.textContent = "app offline";
    statusChip.dataset.state = "offline";
  }
}

// ---------- @menção + tokens ao vivo + stats ----------

let mentionCtl: { isOpen: () => boolean } = { isOpen: () => false };

const statsStrip = qs("#stats-strip") as HTMLElement;
const statsPop = qs("#stats-pop") as HTMLElement;
let liveTimer: number | null = null;
let statsOpen = false;

function fmtMs(ms: number): string {
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m${Math.round(s % 60)}s`;
}

function fmtK(n: number): string {
  return n < 10_000 ? n.toLocaleString("pt-BR") : `${(n / 1000).toFixed(1).replace(".", ",")}k`;
}

/** Strip sempre visível no header (F11 — spec TUI: o footer do prompt mostra
 *  tokens da sessão; aqui o strip mostra pedidos/tempo/totais + célula ao
 *  vivo durante o turno). Clique abre o popover de detalhes. Sem piscar:
 *  posição fixa, tabular-nums, texto trocado no lugar. */
function renderStrip(): void {
  const st = getSessionStats();
  const isBusy = document.body.classList.contains("is-busy");
  const lt = getLiveTokens();
  const live = isBusy && lt !== null && (lt.output > 0 || lt.rate > 0.5);
  const parts: string[] = [`${st.turns} ped`];
  if (st.totalMs > 0) parts.push(fmtMs(st.totalMs));
  if (st.tokens) parts.push(`${fmtK(st.tokens.output + st.tokens.reasoning)} tok`);
  if (live && lt) {
    parts.push(`▲${lt.output.toLocaleString("pt-BR")}${lt.rate > 0.5 ? ` (+${lt.rate.toFixed(1)}/s)` : ""}`);
  }
  if (st.skillsTotal.length > 0) {
    parts.push(`${st.skillsTotal.length} skill${st.skillsTotal.length > 1 ? "s" : ""}`);
  }
  const text = parts.join(" · ");
  if (statsStrip.textContent !== text) statsStrip.textContent = text;
  statsStrip.dataset.mode = live ? "live" : "idle";
}

function renderStats(): void {
  const st = getSessionStats();
  statsPop.innerHTML = "";
  const head = document.createElement("div");
  head.className = "stats-pop-head";
  const ht = document.createElement("span");
  ht.textContent = "Estatísticas da conversa";
  head.appendChild(ht);

  const grid = document.createElement("dl");
  grid.className = "stats-grid";
  const row = (label: string, value: string, sub?: string): void => {
    const wrap = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    wrap.appendChild(dt);
    wrap.appendChild(dd);
    if (sub) {
      const sm = document.createElement("small");
      sm.textContent = sub;
      wrap.appendChild(sm);
    }
    grid.appendChild(wrap);
  };
  const avg = st.turns > 0 ? st.totalMs / st.turns : 0;
  row("Pedidos", String(st.turns), st.turns === 1 ? "1 turno" : undefined);
  row("Tempo de geração", fmtMs(st.totalMs), st.turns > 0 ? `média ${fmtMs(avg)}` : undefined);
  row("TTFT (última)", st.lastTTFT !== null ? fmtMs(st.lastTTFT) : "—");
  if (st.tokens) {
    row(
      "Tokens gerados",
      String(st.tokens.output + st.tokens.reasoning),
      `saída ${st.tokens.output} + raciocínio ${st.tokens.reasoning}`,
    );
    row("Entrada / cache read", `${st.tokens.input.toLocaleString("pt-BR")} / ${st.tokens.cacheRead.toLocaleString("pt-BR")}`);
  }
  statsPop.appendChild(head);
  statsPop.appendChild(grid);

  const sk = document.createElement("div");
  sk.className = "stats-skills";
  const skTitle = document.createElement("span");
  skTitle.className = "stats-skills-title";
  skTitle.textContent = "Skills";
  sk.appendChild(skTitle);
  const totalRow = document.createElement("div");
  totalRow.className = "stats-skills-row";
  if (st.skillsTotal.length === 0) {
    totalRow.textContent = "nenhuma usada nesta conversa";
  } else {
    for (const s of st.skillsTotal) {
      const chip = document.createElement("span");
      chip.className = "tool-chip skill-chip";
      chip.dataset.status = "done";
      chip.textContent = `${s.name} ×${s.count}`;
      totalRow.appendChild(chip);
    }
  }
  sk.appendChild(totalRow);
  const curRow = document.createElement("div");
  curRow.className = "stats-skills-row";
  const curLabel = document.createElement("span");
  curLabel.className = "stats-cur-label";
  curLabel.textContent = "nesta chamada:";
  curRow.appendChild(curLabel);
  if (st.skillsCurrent.length === 0) {
    const dash = document.createElement("span");
    dash.textContent = "—";
    curRow.appendChild(dash);
  } else {
    for (const name of st.skillsCurrent) {
      const chip = document.createElement("span");
      chip.className = "tool-chip skill-chip";
      chip.dataset.status = "running";
      chip.textContent = name;
      curRow.appendChild(chip);
    }
  }
  sk.appendChild(curRow);
  statsPop.appendChild(sk);
}

function setStatsOpen(open: boolean): void {
  statsOpen = open;
  statsPop.hidden = !open;
  if (open) renderStats();
}

statsStrip?.addEventListener("click", (e) => {
  e.stopPropagation();
  setStatsOpen(!statsOpen);
});
document.addEventListener("click", (e) => {
  if (!statsOpen) return;
  const t = e.target as Node;
  if (statsPop.contains(t) || statsStrip?.contains(t)) return;
  setStatsOpen(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (statsOpen) setStatsOpen(false);
    document.body.classList.remove("sidebar-open");
  }
});

function startLive(): void {
  if (liveTimer !== null) return;
  liveTimer = window.setInterval(() => {
    renderStrip();
    if (statsOpen) renderStats();
  }, 400);
}

// ---------- toast ----------

function toast(msg: string): void {
  document.querySelector(".toast")?.remove();
  const t = document.createElement("div");
  t.className = "toast";
  t.setAttribute("role", "status");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 4500);
}

// ---------- init ----------

window.addEventListener("visium:models-changed", () => void loadModels());

initChatView(messagesEl, permZone, formZone, {
  onPendingQuestions: indicatePending,
  onStatsChange: () => {
    renderStrip();
    if (statsOpen) renderStats();
  },
  onBusyChange: (b) => {
    document.body.classList.toggle("is-busy", b);
    if (b) startLive();
    else if (liveTimer !== null) {
      window.clearInterval(liveTimer);
      liveTimer = null;
    }
    renderStrip();
    if (statsOpen) renderStats();
  },
  onSessionRenamed: (id, title) => {
    const s = state.sessions.find((x) => x.id === id);
    if (s) {
      s.title = title;
      renderSessionList();
      if (id === state.currentId) chatTitle.textContent = title;
    }
  },
  onSessionCreated: () => {
    void loadSessions();
  },
});

connectEvents((evt) => {
  if (evt.type === "voice.status") {
    updateVoiceStatus(evt.data as unknown as VoiceStatus);
    updateConfigServiceStatus({ voice: evt.data as ConfigServiceHealth["voice"] });
    return;
  }
  if (evt.type === "session.execution.started" && typeof evt.data?.sessionID === "string") clearCompanionText(evt.data.sessionID);
  if (evt.type === "companion.update") {
    const d = evt.data ?? {};
    if (typeof d.sessionId === "string" && typeof d.text === "string") updateCompanionText(d.sessionId, d.text);
    return;
  }
  handleEvent(evt);
});

async function init(): Promise<void> {
  // @menção: registrado DEPOIS do keydown do composer (ordem dos listeners
  // garante que Enter primeiro vê o dropdown e não envia). Se a lista
  // estiver vazia (cold start), cada detect dispara uma recarga.
  mentionCtl = initMention(input, () => {
    if (state.agents.length === 0) void loadAgents();
    return state.agents;
  });
  await Promise.all([loadSessions(), loadModels(), loadAgents()]);
  await applySkin();
  refreshHealth();
  renderStrip();
  window.setInterval(refreshHealth, 1000);
  try {
    const cfg = await apiGet<{ visium: { lastSessionId: string | null } }>("/api/config");
    if (navigation) return;
    const active = recall("active");
    if (active === "plan" || active === "new") {
      newSession(active === "plan");
      return;
    }
    const last = state.sessions.some(s => s.id === active) ? active : cfg.visium.lastSessionId;
    if (last && state.sessions.some((s) => s.id === last)) await openSession(last, true);
    else if (state.sessions.length > 0) {
      const first = state.sessions[0];
      if (first) await openSession(first.id, true);
    }
  } catch {
    // sem última conversa: sidebar limpa
  }
}

void init();
