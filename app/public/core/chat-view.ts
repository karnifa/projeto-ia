// Visium — renderer do chat: histórico, streaming ao vivo (bridge SSE),
// raciocínio recolhido, atividade de tools, cartões rich. Design §8.7/§8.9.
// (Zonas de permissão/form e detecção de artefatos na 2ª metade do arquivo.)
import { apiGet, apiSend, type BridgeEvent } from "./api.ts";
import { renderMarkdown } from "./markdown.ts";
import { splitFences, mountCard, openArtifact, watchCardResize } from "./cards.ts";

interface EngineMessage {
  id: string;
  type: string;
  text?: string;
  content?: Array<Record<string, unknown>>;
}

interface PermissionRequest {
  id: string;
  sessionID: string;
  action: string;
  resources: string[];
  message?: string;
}

interface StreamBuf {
  bodyEl: HTMLElement;
  activityEl: HTMLElement;
  reasoningBox: HTMLElement;
  reasoningBody: HTMLElement;
  text: string;
  reasoning: string;
  dirty: boolean;
  lastTool?: string;
}

export interface ChatViewHooks {
  onBusyChange?: (busy: boolean) => void;
  onSessionRenamed?: (id: string, title: string) => void;
  onSessionCreated?: (id: string) => void;
}

let messagesEl: HTMLElement | null = null;
let permZone: HTMLElement | null = null;
let formZone: HTMLElement | null = null;
let hooks: ChatViewHooks = {};
let currentSessionId: string | null = null;
let busy = false;
const streams = new Map<string, StreamBuf>();
const chips = new Map<string, HTMLElement>();
let rafPending = false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

function scrollBottom(): void {
  if (!messagesEl) return;
  const gap = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight;
  if (gap < 200) messagesEl.scrollTop = messagesEl.scrollHeight;
}

function setBusy(b: boolean): void {
  if (busy === b) return;
  busy = b;
  hooks.onBusyChange?.(b);
}

export function initChatView(
  messages: HTMLElement,
  perm: HTMLElement,
  form: HTMLElement,
  h: ChatViewHooks,
): void {
  messagesEl = messages;
  permZone = perm;
  formZone = form;
  hooks = h;
  watchCardResize();
}

export function currentSession(): string | null {
  return currentSessionId;
}

/** (Re)binda o renderer a uma sessão sem recarregar o canvas — usado quando
 *  a sessão nasce preguiçosa na 1ª mensagem (events senão seriam dropados
 *  pelo filtro de currentSessionId). */
export function bindSession(id: string): void {
  currentSessionId = id;
  streams.clear();
  chips.clear();
}

/** Canvas vazio (Nova conversa lazy — a sessão nasce na 1ª mensagem,
 *  carrying o @agente da menção se houver). */
export function clearCanvas(): void {
  currentSessionId = null;
  streams.clear();
  chips.clear();
  if (!messagesEl) return;
  messagesEl.innerHTML = "";
  const hint = el("div", "empty-hint");
  hint.textContent = "Conversa nova. Mande a primeira mensagem.";
  messagesEl.appendChild(hint);
  if (permZone) permZone.hidden = true;
  if (formZone) formZone.hidden = true;
}

export async function loadSession(sessionId: string): Promise<void> {
  currentSessionId = sessionId;
  streams.clear();
  chips.clear();
  if (!messagesEl) return;
  messagesEl.innerHTML = "";
  let msgs: EngineMessage[] = [];
  try {
    const r = await apiGet<{ messages: EngineMessage[] }>(`/api/sessions/${sessionId}/messages`);
    msgs = r.messages ?? [];
  } catch {
    // motor fora: conversa vazia
  }
  if (msgs.length === 0) {
    const hint = el("div", "empty-hint");
    hint.textContent = "Conversa nova. Mande a primeira mensagem.";
    messagesEl.appendChild(hint);
  }
  // motor devolve mensagens mais-recentes-primeiro → cronológico
  for (const m of [...msgs].reverse()) {
    if (m.type === "user") appendUserMessage(m.text ?? "");
    else if (m.type === "assistant") appendAssistantMessage(m);
  }
  scrollBottom();
  void refreshPermissions(sessionId);
  void refreshForms(sessionId);
}

export function appendUserMessage(text: string): void {
  if (!messagesEl) return;
  messagesEl.querySelector(".empty-hint")?.remove();
  const wrap = el("div", "message message--user");
  const body = el("div", "message-body");
  body.innerHTML = renderMarkdown(text);
  wrap.appendChild(body);
  messagesEl.appendChild(wrap);
}

function appendAssistantMessage(m: EngineMessage): void {
  if (!messagesEl) return;
  const wrap = el("div", "message message--visium");
  messagesEl.appendChild(wrap);
  for (const part of m.content ?? []) {
    const type = part.type as string | undefined;
    if (type === "reasoning") {
      const det = el("details", "msg-reasoning");
      const sum = el("summary");
      sum.textContent = "raciocínio";
      const rb = el("div", "msg-reasoning-body");
      rb.textContent = (part.text as string) ?? "";
      det.appendChild(sum);
      det.appendChild(rb);
      wrap.appendChild(det);
    } else if (type === "text") {
      const body = el("div", "message-body");
      wrap.appendChild(body);
      renderSegments(body, (part.text as string) ?? "", true);
    } else if (type === "tool") {
      const call = (part.call ?? {}) as Record<string, unknown>;
      const state = (part.state ?? {}) as Record<string, unknown>;
      const name = (call.name as string) ?? "tool";
      const status = (state.status as string) ?? "done";
      const chip = el("span", "tool-chip");
      chip.dataset.status = status;
      chip.textContent = name;
      wrap.appendChild(chip);
    }
  }
}

function ensureStream(mid: string): StreamBuf {
  const existing = streams.get(mid);
  if (existing) return existing;
  const wrap = el("div", "message message--visium");
  const reasoningBox = el("details", "msg-reasoning");
  reasoningBox.hidden = true;
  const sum = el("summary");
  sum.textContent = "raciocínio";
  const reasoningBody = el("div", "msg-reasoning-body");
  reasoningBox.appendChild(sum);
  reasoningBox.appendChild(reasoningBody);
  const activityEl = el("div", "msg-activity");
  const bodyEl = el("div", "message-body");
  wrap.appendChild(reasoningBox);
  wrap.appendChild(activityEl);
  wrap.appendChild(bodyEl);
  messagesEl?.appendChild(wrap);
  const s: StreamBuf = {
    bodyEl,
    activityEl,
    reasoningBox,
    reasoningBody,
    text: "",
    reasoning: "",
    dirty: false,
  };
  streams.set(mid, s);
  scrollBottom();
  return s;
}

/** Renderiza segmentos (markdown + slots de cartão). final=true monta cards. */
function renderSegments(bodyEl: HTMLElement, text: string, final: boolean): void {
  const segs = splitFences(text);
  let html = "";
  const cards: string[] = [];
  for (const seg of segs) {
    if (seg.kind === "markdown") {
      html += renderMarkdown(seg.text);
    } else if (seg.kind === "card" && final) {
      html += `<div class="card-slot" data-card="${cards.length}"></div>`;
      cards.push(seg.html);
    } else {
      html +=
        '<div class="card-slot card-slot--pending"><span class="dots">' +
        "<span></span><span></span><span></span></span>montando cartão…</div>";
    }
  }
  bodyEl.innerHTML = html;
  if (final && cards.length > 0) {
    bodyEl.querySelectorAll(".card-slot").forEach((slot) => {
      const idx = Number((slot as HTMLElement).dataset.card ?? "-1");
      const cardHtml = cards[idx];
      if (cardHtml !== undefined) void mountCard(slot as HTMLElement, cardHtml);
    });
  }
}

function scheduleRender(s: StreamBuf): void {
  s.dirty = true;
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    streams.forEach((st) => {
      if (!st.dirty) return;
      st.dirty = false;
      renderSegments(st.bodyEl, st.text, false);
      scrollBottom();
    });
  });
}

// ---------- eventos (bridge → view) ----------

export function handleEvent(evt: BridgeEvent): void {
  const d = (evt.data ?? {}) as Record<string, unknown>;
  const sid = (d.sessionID as string) ?? undefined;
  const mid = (d.assistantMessageID as string) ?? "";

  if (evt.type === "bridge.connected" || evt.type === "bridge.resync") {
    if (currentSessionId) void loadSession(currentSessionId);
    return;
  }
  if (evt.type === "session.renamed") {
    hooks.onSessionRenamed?.(sid ?? "", (d.title as string) ?? "");
    return;
  }
  if (evt.type === "session.created") {
    hooks.onSessionCreated?.(sid ?? "");
    return;
  }
  if (!sid || sid !== currentSessionId) return;

  switch (evt.type) {
    case "session.execution.started":
      setBusy(true);
      break;
    case "session.execution.succeeded":
    case "session.execution.failed":
    case "session.execution.interrupted":
    case "session.idle":
      setBusy(false);
      break;
    case "session.text.started":
      ensureStream(mid);
      break;
    case "session.text.delta": {
      const s = ensureStream(mid);
      s.text += (d.delta as string) ?? "";
      scheduleRender(s);
      break;
    }
    case "session.text.ended": {
      const s = ensureStream(mid);
      if (!s.text) s.text = (d.text as string) ?? "";
      s.dirty = false;
      renderSegments(s.bodyEl, s.text, true);
      scrollBottom();
      break;
    }
    case "session.reasoning.started":
      ensureStream(mid);
      break;
    case "session.reasoning.delta": {
      const s = ensureStream(mid);
      s.reasoning += (d.delta as string) ?? "";
      s.reasoningBox.hidden = false;
      s.reasoningBody.textContent = s.reasoning;
      scrollBottom();
      break;
    }
    case "session.reasoning.ended": {
      const s = ensureStream(mid);
      if (d.text) s.reasoningBody.textContent = d.text as string;
      break;
    }
    case "session.tool.input.started":
    case "session.tool.called": {
      const s = ensureStream(mid);
      addChip(s, (d.id as string) ?? mid, (d.name as string) ?? "tool");
      break;
    }
    case "session.tool.input.ended": {
      const s = ensureStream(mid);
      // QA F9: o ended nem sempre carrega name — casa pelo callId do chip
      // (que guarda o nome) e cai no último tool do stream.
      const callId = (d.id as string) ?? "";
      const chipEl = callId ? chips.get(callId) : undefined;
      const name = (d.name as string) || chipEl?.textContent || s.lastTool || "";
      detectArtifact(s, name, (d.text as string) ?? "");
      break;
    }
    case "session.tool.success":
      setChipStatus((d.id as string) ?? "", "done");
      break;
    case "session.tool.failed":
      setChipStatus((d.id as string) ?? "", "error");
      break;
    case "permission.asked":
    case "session.permissions":
    case "permission.replied":
      void refreshPermissions(sid);
      break;
    case "form.created":
    case "form.replied":
    case "form.cancelled":
      void refreshForms(sid);
      break;
  }
}

// ---------- atividade de tools ----------

function addChip(s: StreamBuf, callId: string, name: string): void {
  s.lastTool = name;
  if (chips.has(callId)) return;
  const chip = el("span", "tool-chip");
  chip.dataset.status = "running";
  chip.textContent = name;
  s.activityEl.appendChild(chip);
  chips.set(callId, chip);
}

function setChipStatus(callId: string, status: string): void {
  const c = chips.get(callId);
  if (c) c.dataset.status = status;
}

// ---------- detecção de artefatos (degrau 2) ----------

function detectArtifact(s: StreamBuf, toolName: string, argsText: string): void {
  if (toolName !== "write" || !argsText) return;
  try {
    const args = JSON.parse(argsText) as { path?: string };
    // path relativo OU absoluto: casa o segmento "artifacts/" e o basename
    const p = (args.path ?? "").replace(/\\/g, "/");
    const idx = p.lastIndexOf("artifacts/");
    if (idx < 0) return;
    const fname = p.slice(idx + "artifacts/".length);
    if (!fname || fname.includes("/") || !fname.endsWith(".html")) return;
    if (s.activityEl.querySelector(`[data-artifact="${CSS.escape(fname)}"]`)) return;
    const btn = el("button", "artifact-chip");
    btn.type = "button";
    btn.dataset.artifact = fname;
    btn.textContent = `artifacts/${fname} — abrir`;
    btn.addEventListener("click", () => openArtifact(fname));
    s.activityEl.appendChild(btn);
  } catch {
    // args não-JSON — ignorado
  }
}

// ---------- zona de permissões ----------

async function refreshPermissions(sid: string): Promise<void> {
  if (!permZone) return;
  try {
    const r = await apiGet<{ permissions: PermissionRequest[] }>(`/api/sessions/${sid}/permissions`);
    renderPermCards(sid, r.permissions ?? []);
  } catch {
    // motor fora
  }
}

function renderPermCards(sid: string, list: PermissionRequest[]): void {
  if (!permZone) return;
  permZone.innerHTML = "";
  for (const p of list) {
    const card = el("div", "perm-card");
    const title = el("div", "perm-title");
    title.textContent = `Permissão · ${p.action}`;
    const res = el("div", "perm-resources");
    res.textContent = (p.resources ?? []).join(" · ");
    const btns = el("div", "perm-btns");
    const actions: Array<[string, string]> = [
      ["Aprovar", "once"],
      ["Sempre", "always"],
      ["Recusar", "reject"],
    ];
    for (const [label, decision] of actions) {
      const b = el("button", `perm-btn perm-btn--${decision}`);
      b.type = "button";
      b.textContent = label;
      b.addEventListener("click", () => {
        void apiSend("POST", `/api/sessions/${sid}/permissions/${p.id}/reply`, { decision }).then(
          () => refreshPermissions(sid),
          () => refreshPermissions(sid),
        );
      });
      btns.appendChild(b);
    }
    card.appendChild(title);
    card.appendChild(res);
    card.appendChild(btns);
    permZone.appendChild(card);
  }
  permZone.hidden = list.length === 0;
}

// ---------- zona de forms ----------

interface FormField {
  key?: string;
  name?: string;
  label?: string;
  type?: string;
}

interface FormInfo {
  id: string;
  title?: string;
  fields?: FormField[];
}

async function refreshForms(sid: string): Promise<void> {
  if (!formZone) return;
  try {
    const r = await apiGet<{ forms: FormInfo[] }>(`/api/sessions/${sid}/forms`);
    renderFormCards(sid, r.forms ?? []);
  } catch {
    // motor fora
  }
}

function renderFormCards(sid: string, list: FormInfo[]): void {
  if (!formZone) return;
  formZone.innerHTML = "";
  for (const f of list) {
    const card = el("div", "perm-card");
    const title = el("div", "perm-title");
    title.textContent = f.title ?? "Formulário";
    card.appendChild(title);
    for (const field of f.fields ?? []) {
      const key = field.key ?? field.name ?? "";
      if (!key) continue;
      const row = el("div", "form-row");
      const lab = el("label", "form-label");
      lab.textContent = field.label ?? key;
      lab.htmlFor = `frm-${f.id}-${key}`;
      row.appendChild(lab);
      const input = el("input");
      input.id = `frm-${f.id}-${key}`;
      input.type =
        field.type === "boolean" ? "checkbox" : field.type === "number" || field.type === "integer" ? "number" : "text";
      row.appendChild(input);
      card.appendChild(row);
    }
    const submit = el("button", "perm-btn perm-btn--once");
    submit.type = "button";
    submit.textContent = "Responder";
    submit.addEventListener("click", () => {
      const answer: Record<string, string | boolean | number> = {};
      card.querySelectorAll<HTMLInputElement>("input").forEach((inp) => {
        const key = inp.id.replace(`frm-${f.id}-`, "");
        if (inp.type === "checkbox") answer[key] = inp.checked;
        else if (inp.type === "number") answer[key] = Number(inp.value);
        else answer[key] = inp.value;
      });
      void apiSend("POST", `/api/sessions/${sid}/forms/${f.id}/reply`, { answer }).then(
        () => refreshForms(sid),
        () => refreshForms(sid),
      );
    });
    card.appendChild(submit);
    formZone.appendChild(card);
  }
  formZone.hidden = list.length === 0;
}
