import { recall, remember } from "./drafts.ts";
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
  time?: { created?: number; completed?: number; firstToken?: number; streamed?: number };
  tokens?: { input?: number; output?: number; reasoning?: number; cache?: { read?: number } };
  payload?: { skills?: Array<{ id?: string }> };
  /** assistant: */
  agent?: string;
  model?: { id?: string };
  /** type "skill" (motor 2.5.0 — comprovado ao vivo): */
  skill?: string;
  name?: string;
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
  footerEl: HTMLElement;
  reasoningBox: HTMLElement;
  reasoningBody: HTMLElement;
  text: string;
  reasoning: string;
  dirty: boolean;
  lastTool?: string;
}

/** Metadados por mensagem assistant ao vivo (footer + tps, spec do TUI
 *  footer.rs): um step por entrada; tps = Σ(out+reasoning) ÷ Σ(streamed−firstToken). */
interface MsgStepMeta {
  firstTokenAt?: number;
  endedAt?: number;
  output: number;
  reasoning: number;
}
interface MsgMeta {
  started: number;
  agent?: string;
  model?: string;
  steps: MsgStepMeta[];
}

export interface ChatViewHooks {
  onPendingQuestions?: (sid: string, active: boolean) => void;
  onStatsChange?: () => void;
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

// ---------- uso/tokens/skills (stats da sessão) ----------

let sessionMsgs: EngineMessage[] = [];
interface UsageSnap {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  at: number;
}
let usage: UsageSnap | null = null;
let turnBase = { output: 0, reasoning: 0 };
let turnChars = 0;
let turnT0 = 0;
const turnSkills = new Set<string>();

// F11: ao vivo — contagem/rate e footer por mensagem
const msgMeta = new Map<string, MsgMeta>();
/** chars→tokens do step atual (o motor só reporta usage no fim do step —
 *  captura SSE 2.5.0). Calibrado por step concluído (EWMA); default 3.4. */
let charPerTok = 3.4;
let stepChars = 0;
let stepFirstTokenAt = 0;
let lastLiveTotal = 0;

/** Skills: tool lê/roda …skills/<nome>/SKILL.md → skill em uso. */
const SKILL_RE = /[\\/]skills[\\/]([^\\/]+)[\\/]SKILL\.md/i;

function skillFromPath(p: string): string | null {
  const m = SKILL_RE.exec(p);
  return m ? (m[1] ?? null) : null;
}

/** Recarrega só o dado bruto das mensagens (stats) no fim do turno. */
async function syncSessionMsgs(sid: string): Promise<void> {
  if (sid !== currentSessionId) return;
  try {
    const r = await apiGet<{ messages: EngineMessage[] }>(`/api/sessions/${sid}/messages`);
    if (sid !== currentSessionId) return;
    sessionMsgs = r.messages ?? [];
    hooks.onStatsChange?.();
  } catch {
    // mantém o que tinha
  }
}

async function loadSessionUsage(sid: string): Promise<void> {
  try {
    const r = await apiGet<{
      session?: { tokens?: { input?: number; output?: number; reasoning?: number; cache?: { read?: number } } };
    }>(`/api/sessions/${sid}`);
    if (sid !== currentSessionId) return;
    const t = r.session?.tokens;
    if (t) {
      usage = {
        input: t.input ?? 0,
        output: t.output ?? 0,
        reasoning: t.reasoning ?? 0,
        cacheRead: t.cache?.read ?? 0,
        at: Date.now(),
      };
      hooks.onStatsChange?.();
    }
  } catch {
    // sessão ainda sem uso registrado
  }
}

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
  // sessão preguiçosa recém-nascida: zera o dado da sessão anterior senão o
  // strip mistura stats velhas com a célula ao vivo do turno novo
  sessionMsgs = [];
  usage = null;
  turnBase = { output: 0, reasoning: 0 };
  msgMeta.clear();
}

/** Canvas vazio (Nova conversa lazy — a sessão nasce na 1ª mensagem,
 *  carrying o @agente da menção se houver). */
export function clearCanvas(): void {
  resetSession();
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

function resetSession(): void {
  setBusy(false);
  sessionMsgs = [];
  if (permZone) permZone.hidden = true;
  if (formZone) {
    formZone.hidden = true;
    formZone.replaceChildren();
  }
  streams.clear();
  chips.clear();
  msgMeta.clear();
  usage = null;
  turnChars = 0;
  turnT0 = 0;
  stepChars = 0;
  stepFirstTokenAt = 0;
  lastLiveTotal = 0;
  charPerTok = 3.4;
  turnSkills.clear();
}

let loadVersion = 0;
export async function loadSession(sessionId: string): Promise<void> {
  const version = ++loadVersion;
  if (sessionId !== currentSessionId) {
    resetSession();
    messagesEl?.replaceChildren();
  }
  currentSessionId = sessionId;
  if (!messagesEl) return;
  let msgs: EngineMessage[] = [];
  try {
    const r = await apiGet<{ messages: EngineMessage[] }>(`/api/sessions/${sessionId}/messages`);
    msgs = r.messages ?? [];
  } catch {
    if (sessionId === currentSessionId && version === loadVersion) {
      messagesEl.textContent = "Não foi possível abrir a conversa. Selecione-a novamente para tentar de novo.";
    }
    return;
  }
  if (sessionId !== currentSessionId || version !== loadVersion) return;
  messagesEl.replaceChildren();
  streams.clear();
  chips.clear();
  sessionMsgs = msgs;
  hooks.onStatsChange?.();
  void loadSessionUsage(sessionId);
  if (msgs.length === 0) {
    const hint = el("div", "empty-hint");
    hint.textContent = "Conversa nova. Mande a primeira mensagem.";
    messagesEl.appendChild(hint);
  }
  // motor devolve mensagens mais-recentes-primeiro → cronológico.
  // Acumulação por turno (spec TUI footer.rs): user reinicia; cada assistant
  // soma um step; tps = Σ(out+reasoning) ÷ Σ(streamed−firstToken); duração =
  // prompt → completed da mensagem.
  let turnSteps: MsgStepMeta[] = [];
  let lastUserCreated: number | undefined;
  let turnSkillNames: string[] = [];
  for (const m of [...msgs].reverse()) {
    if (m.type === "user") {
      turnSteps = [];
      turnSkillNames = (m.payload?.skills ?? []).map((s) => s.id).filter((x): x is string => !!x);
      lastUserCreated = m.time?.created;
      appendUserMessage(m.text ?? "");
    } else if (m.type === "skill") {
      const name = m.name ?? m.skill ?? "";
      if (name && !turnSkillNames.includes(name)) turnSkillNames.push(name);
      appendSkillNotice(m);
    } else if (m.type === "assistant") {
      turnSteps.push({
        firstTokenAt: m.time?.firstToken,
        endedAt: m.time?.streamed ?? m.time?.completed,
        output: m.tokens?.output ?? 0,
        reasoning: m.tokens?.reasoning ?? 0,
      });
      const durMs = m.time?.completed && lastUserCreated ? Math.max(0, m.time.completed - lastUserCreated) : 0;
      appendAssistantMessage(m, {
        tps: turnTps(turnSteps, lastUserCreated),
        durMs,
        skills: turnSkillNames,
      });
    }
  }
  messagesEl.scrollTop = messagesEl.scrollHeight;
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

/** Footer de um turno do histórico: tps/duração acumulados + skills do turno. */
interface TurnFootCtx {
  tps: number | null;
  durMs: number;
  skills: string[];
}

function appendAssistantMessage(m: EngineMessage, foot: TurnFootCtx): void {
  if (!messagesEl) return;
  const wrap = el("div", "message message--visium");
  messagesEl.appendChild(wrap);
  let msgTok = 0;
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
      // shape provado ao vivo (F10.2): name direto na part (não em call)
      const state = (part.state ?? {}) as Record<string, unknown>;
      const input = (state.input ?? {}) as Record<string, unknown>;
      const call = (part.call ?? undefined) as { name?: string } | undefined;
      const name = (part.name as string) ?? call?.name ?? "tool";
      const status = state.status === "completed" ? "done"
        : state.status === "failed" ? "error"
        : (state.status as string) ?? "done";
      const chip = el("span", "tool-chip");
      chip.dataset.status = status;
      const reason = (state.error as { message?: string } | undefined)?.message;
      chip.textContent = reason === "The user declined this tool call" ? name + " · recusado" : name;
      if (reason) chip.title = reason;
      wrap.appendChild(chip);
      if (name === "write" && status === "done") detectArtifact(wrap, name, JSON.stringify(input));
      const sk = skillFromPath(String(input.path ?? input.file ?? ""));
      if (sk) {
        const schip = el("span", "tool-chip skill-chip");
        schip.dataset.status = status;
        schip.textContent = `skill: ${sk}`;
        wrap.appendChild(schip);
        if (!foot.skills.includes(sk)) foot.skills.push(sk);
      }
      // question respondido: Q&A no transcript (spec TUI question.rs —
      // state.metadata.answers: [[respostaPorPergunta]])
      if (name === "question") {
        const meta = (state.metadata ?? {}) as { answers?: unknown };
        const answers = Array.isArray(meta.answers) ? (meta.answers as Array<Array<string>>) : [];
        if (answers.length > 0) {
          const questions = (((input.questions ?? []) as Array<{ question?: string }>) ?? [])
            .map((q) => q.question ?? "")
            .filter((q) => q !== "");
          const block = el("div", "qa-block");
          const title = el("div", "qa-title");
          title.textContent = "Perguntas";
          block.appendChild(title);
          questions.forEach((q, i) => {
            const ans = (answers[i] ?? []).filter(Boolean).join(", ") || "(sem resposta)";
            const row = el("div", "qa-row");
            const qq = el("div", "qa-q");
            qq.textContent = q;
            const aa = el("div", "qa-a");
            aa.textContent = ans;
            row.appendChild(qq);
            row.appendChild(aa);
            block.appendChild(row);
          });
          wrap.appendChild(block);
        }
      }
    }
  }
  // footer (spec TUI footer.rs): agent · model · duração · tok/s · tokens
  msgTok = m.tokens ? (m.tokens.output ?? 0) + (m.tokens.reasoning ?? 0) : 0;
  if (msgTok > 0 || foot.durMs > 0 || foot.tps !== null) {
    const items: string[] = [];
    if (m.agent) items.push(titlecase(m.agent));
    if (m.model?.id) items.push(m.model.id);
    if (foot.durMs > 0) items.push(`${(foot.durMs / 1000).toFixed(1)}s`);
    if (foot.tps !== null) items.push(`${foot.tps.toFixed(1)} tok/s`);
    if (msgTok > 0) items.push(`${msgTok.toLocaleString("pt-BR")} tok`);
    const footEl = el("div", "msg-foot");
    const line = el("span");
    line.textContent = items.join(" · ");
    footEl.appendChild(line);
    for (const sk of foot.skills) {
      const schip = el("span", "tool-chip skill-chip");
      schip.dataset.status = "done";
      schip.textContent = `skill: ${sk}`;
      footEl.appendChild(schip);
    }
    wrap.appendChild(footEl);
  }
}

/** Aviso inline de skill no transcript (spec TUI skill.rs: `→ Skill <nome>`;
 *  mensagem type "skill" do stream — comprovado ao vivo via /api/skill+activate). */
function appendSkillNotice(m: EngineMessage): void {
  if (!messagesEl) return;
  const row = el("div", "msg-skill-notice");
  const icon = el("span", "msg-skill-icon");
  icon.textContent = "→";
  const txt = el("span");
  txt.textContent = `Skill ${m.name ?? m.skill ?? ""}`;
  row.appendChild(icon);
  row.appendChild(txt);
  messagesEl.appendChild(row);
}

function titlecase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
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
  const footerEl = el("div", "msg-foot");
  footerEl.hidden = true;
  wrap.appendChild(reasoningBox);
  wrap.appendChild(activityEl);
  wrap.appendChild(bodyEl);
  wrap.appendChild(footerEl);
  messagesEl?.appendChild(wrap);
  const s: StreamBuf = {
    bodyEl,
    activityEl,
    footerEl,
    reasoningBox,
    reasoningBody,
    text: "",
    reasoning: "",
    dirty: false,
  };
  streams.set(mid, s);
  // skills já sinalizadas no turno (anexo/inbox antes do 1º evento de texto)
  for (const sk of turnSkills) addSkillChip(s, sk);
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
  // sessionID no topo do evento. Exceção comprovada (captura SSE 2.5.0):
  // `form.created` traz o id só aninhado em data.form.sessionID — sem o
  // fallback, o gate abaixo descartava o evento e o card do tool `question`
  // nunca aparecia ao vivo (bug reportado pelo autor).
  const sid =
    (d.sessionID as string) ??
    ((d.form as Record<string, unknown> | undefined)?.sessionID as string) ??
    ((d.permission as Record<string, unknown> | undefined)?.sessionID as string) ??
    undefined;
  const mid = (d.assistantMessageID as string) ?? "";

  if (evt.type === "bridge.connected" || evt.type === "bridge.resync") {
    if (currentSessionId) void loadSession(currentSessionId);
    return;
  }
  if (sid && (evt.type === "form.created" || evt.type === "permission.asked")) refreshAfterTurn.add(sid);
  if (sid && evt.type === "form.created") hooks.onPendingQuestions?.(sid, true);
  const ended = ["session.execution.succeeded", "session.execution.failed", "session.execution.interrupted"].includes(evt.type);
  if (sid && (evt.type === "form.replied" || evt.type === "form.cancelled" || ended)) {
    hooks.onPendingQuestions?.(sid, false);
  }
  if (sid && ended && sid !== currentSessionId) refreshAfterTurn.delete(sid);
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
      void syncSessionMsgs(sid);
      // novo turno: baseline de uso + relógio + skills + footers zeram
      turnT0 = Date.now();
      turnChars = 0;
      stepChars = 0;
      stepFirstTokenAt = 0;
      lastLiveTotal = 0;
      msgMeta.clear();
      turnSkills.clear();
      turnBase = usage ? { output: usage.output, reasoning: usage.reasoning } : { output: 0, reasoning: 0 };
      break;
    case "session.execution.succeeded":
    case "session.execution.failed":
    case "session.execution.interrupted":
      setBusy(false);
      if (refreshAfterTurn.delete(sid)) {
        void loadSession(sid);
        break;
      }
      // fim do turno: sincroniza o histórico bruto (stats: pedidos, TTFT,
      // tempo, skills do histórico) sem re-renderizar o que já está vivo.
      // (o motor 2.5.0 emite execution.succeeded; session.idle não apareceu
      // na captura SSE — fica nos dois casos por segurança)
      if (currentSessionId) void syncSessionMsgs(currentSessionId);
      break;
    case "session.idle":
      setBusy(false);
      if (currentSessionId) void syncSessionMsgs(currentSessionId);
      break;
    case "session.text.started":
      ensureStream(mid);
      break;
    case "session.text.delta": {
      const s = ensureStream(mid);
      s.text += (d.delta as string) ?? "";
      turnChars += ((d.delta as string) ?? "").length;
      stepChars += ((d.delta as string) ?? "").length;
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
      // texto de reasoning também gera tokens — conta na estimativa ao vivo
      // (antes só text.delta contava: subcontava ~44% em turnos com raciocínio)
      turnChars += ((d.delta as string) ?? "").length;
      stepChars += ((d.delta as string) ?? "").length;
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
      const argsText = (d.text as string) ?? "";
      detectArtifact(s.activityEl, name, argsText);
      // skill em uso: tool lê …skills/<nome>/SKILL.md
      try {
        const args = JSON.parse(argsText) as { path?: string; file?: string };
        const sk = skillFromPath(String(args.path ?? args.file ?? ""));
        if (sk) addSkillChip(s, sk);
      } catch {
        // args não-JSON — ignorado
      }
      break;
    }
    // ---- steps (footer + rate ao vivo; spec TUI footer.rs) ----
    case "session.step.started":
      msgMeta.set(mid, {
        started: Date.now(),
        agent: (d.agent as string) ?? undefined,
        model: ((d.model as { id?: string } | undefined)?.id) ?? undefined,
        steps: [{}],
      });
      stepChars = 0;
      stepFirstTokenAt = 0;
      break;
    case "session.step.first-token": {
      const m = msgMeta.get(mid);
      const st = m?.steps[0];
      if (st && st.firstTokenAt === undefined) st.firstTokenAt = Date.now();
      stepFirstTokenAt = Date.now();
      break;
    }
    case "session.step.ended": {
      const m = msgMeta.get(mid);
      const tk = (d.tokens ?? {}) as { output?: number; reasoning?: number };
      if (m) {
        let st = m.steps[m.steps.length - 1];
        if (!st) {
          m.steps.push({});
          st = m.steps[m.steps.length - 1]!;
        }
        st.endedAt = Date.now();
        if (st.firstTokenAt === undefined) st.firstTokenAt = m.started;
        st.output = tk.output ?? 0;
        st.reasoning = tk.reasoning ?? 0;
      }
      // calibra chars→tokens deste step (o motor só reporta usage no fim)
      const stepTok = (tk.output ?? 0) + (tk.reasoning ?? 0);
      if (stepChars > 80 && stepTok > 20) {
        const r = stepChars / stepTok;
        charPerTok = Math.min(6, Math.max(1.8, charPerTok * 0.5 + r * 0.5));
      }
      stepFirstTokenAt = 0; // step fechou; rate vive até o próximo first-token
      renderMsgFooter(mid);
      break;
    }
    case "session.usage.updated": {
      const t = (d.tokens ?? {}) as {
        input?: number;
        output?: number;
        reasoning?: number;
        cache?: { read?: number };
      };
      usage = {
        input: t.input ?? 0,
        output: t.output ?? 0,
        reasoning: t.reasoning ?? 0,
        cacheRead: t.cache?.read ?? 0,
        at: Date.now(),
      };
      hooks.onStatsChange?.();
      turnChars = 0; // chars já estão contabilizados no usage
      stepChars = 0; // idem (a estimativa do step virou exata)
      break;
    }
    // ---- skills (sinal definitivo do motor 2.5.0) ----
    case "session.skill.activated": {
      const name = (d.name as string) ?? (d.id as string) ?? "";
      if (name) {
        turnSkills.add(name);
        const last = [...streams.values()].pop();
        if (last) addSkillChip(last, name);
      }
      break;
    }
    case "session.inbox.enqueued": {
      // anexo de skills no prompt (payload do item user enfileirado)
      const item = (d.item ?? {}) as { payload?: { skills?: Array<{ id?: string }> } };
      for (const sk of item.payload?.skills ?? []) if (sk.id) turnSkills.add(sk.id);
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

/** skill chip na atividade do turno (idempotente por stream). */
function addSkillChip(s: StreamBuf, sk: string): void {
  turnSkills.add(sk);
  if (s.activityEl.querySelector(`[data-skill="${CSS.escape(sk)}"]`)) return;
  const schip = el("span", "tool-chip skill-chip");
  schip.dataset.status = "running";
  schip.dataset.skill = sk;
  schip.textContent = `skill: ${sk}`;
  s.activityEl.appendChild(schip);
}

/** tps de um turno (spec TUI footer.rs `tokens_per_second`):
 *  Σ(output+reasoning) ÷ Σ(streamed − firstToken) dos steps completos. */
function turnTps(steps: MsgStepMeta[], fallbackStart?: number): number | null {
  let dur = 0;
  let out = 0;
  for (const st of steps) {
    const start = st.firstTokenAt ?? fallbackStart;
    if (start === undefined || st.endedAt === undefined) continue;
    dur += Math.max(0, st.endedAt - start);
    out += st.output + st.reasoning;
  }
  if (out <= 0 || dur <= 0) return null;
  return out / (dur / 1000);
}

/** Footer ao vivo de uma mensagem: atualizado a cada step.ended. */
function renderMsgFooter(mid: string): void {
  const s = streams.get(mid);
  const m = msgMeta.get(mid);
  if (!s || !m) return;
  let out = 0;
  for (const st of m.steps) out += st.output + st.reasoning;
  if (out <= 0) return;
  const items: string[] = [];
  if (m.agent) items.push(titlecase(m.agent));
  if (m.model) items.push(m.model);
  // duração do TURNO (prompt → agora), mesma base do footer do histórico
  // (turn_duration do TUI: prompt → completed), não do step
  if (turnT0) items.push(`${((Date.now() - turnT0) / 1000).toFixed(1)}s`);
  const tps = turnTps(m.steps, m.started);
  if (tps !== null) items.push(`${tps.toFixed(1)} tok/s`);
  items.push(`${out.toLocaleString("pt-BR")} tok`);
  s.footerEl.innerHTML = "";
  const line = el("span");
  line.textContent = items.join(" · ");
  s.footerEl.appendChild(line);
  for (const sk of turnSkills) {
    const schip = el("span", "tool-chip skill-chip");
    schip.dataset.status = "done";
    schip.textContent = `skill: ${sk}`;
    s.footerEl.appendChild(schip);
  }
  s.footerEl.hidden = false;
}

// ---------- detecção de artefatos (degrau 2) ----------

function detectArtifact(container: HTMLElement, toolName: string, argsText: string): void {
  if (toolName !== "write" || !argsText) return;
  try {
    const args = JSON.parse(argsText) as { path?: string; filePath?: string };
    // path relativo OU absoluto: casa o segmento "artifacts/" e o basename
    const p = (args.path ?? args.filePath ?? "").replace(/\\/g, "/");
    const idx = p.lastIndexOf("artifacts/");
    if (idx < 0) return;
    const fname = p.slice(idx + "artifacts/".length);
    if (!fname || fname.includes("/") || !fname.endsWith(".html")) return;
    if (container.querySelector(`[data-artifact="${CSS.escape(fname)}"]`)) return;
    const btn = el("button", "artifact-chip");
    btn.type = "button";
    btn.dataset.artifact = fname;
    btn.textContent = `artifacts/${fname} — abrir`;
    btn.addEventListener("click", () => openArtifact(fname));
    container.appendChild(btn);
  } catch {
    // args não-JSON — ignorado
  }
}

// ---------- zona de permissões ----------

async function refreshPermissions(sid: string): Promise<void> {
  if (!permZone) return;
  try {
    const r = await apiGet<{ permissions: PermissionRequest[] }>(`/api/sessions/${sid}/permissions`);
    if (sid !== currentSessionId) return;
    if (r.permissions?.length) refreshAfterTurn.add(sid);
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
        const buttons = btns.querySelectorAll("button");
        buttons.forEach(button => button.disabled = true);
        void apiSend("POST", `/api/sessions/${sid}/permissions/${p.id}/reply`, { decision }).then(
          () => { if (sid === currentSessionId) void refreshPermissions(sid); },
          () => {
            buttons.forEach(button => button.disabled = false);
            title.textContent = "Erro ao responder. Tente novamente · " + p.action;
          },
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
  /** shape real do motor 2.5.0 (tool question → form): */
  title?: string;
  description?: string;
  type?: string;
  options?: Array<{ value?: string; label?: string; description?: string }>;
  custom?: boolean;
  required?: boolean;
}

interface FormInfo {
  id: string;
  title?: string;
  fields?: FormField[];
  metadata?: { kind?: string };
}

// Preserva escolhas durante reconexões e trocas de conversa nesta aba.
interface FieldDraft { text: string; selected: string[] }
type QuestionDrafts = Record<string, FieldDraft[]>;

function readDrafts(sid: string): QuestionDrafts {
  try { return JSON.parse(recall("forms:" + sid) || "{}") ?? {}; }
  catch { return {}; }
}

function saveDrafts(sid: string, drafts: QuestionDrafts): void {
  remember("forms:" + sid, Object.keys(drafts).length ? JSON.stringify(drafts) : "");
}

export function forgetSession(sid: string): void {
  pendingCards.delete(sid);
  refreshAfterTurn.delete(sid);
}

const refreshAfterTurn = new Set<string>();
const pendingCards = new Map<string, Map<string, HTMLElement>>();
let formRequest = 0;

async function refreshForms(sid: string, retry = 0): Promise<void> {
  if (!formZone || sid !== currentSessionId) return;
  const request = ++formRequest;
  try {
    const { forms } = await apiGet<{ forms: FormInfo[] }>(`/api/sessions/${sid}/forms`);
    if (request !== formRequest || sid !== currentSessionId) return;
    if (forms.length) refreshAfterTurn.add(sid);
    const drafts = readDrafts(sid);
    for (const id of Object.keys(drafts)) {
      if (!forms.some(f => f.id === id)) delete drafts[id];
    }
    saveDrafts(sid, drafts);
    const cards = pendingCards.get(sid) ?? new Map<string, HTMLElement>();
    for (const id of cards.keys()) {
      if (!forms.some(f => f.id === id)) cards.delete(id);
    }
    for (const form of forms) {
      if (!cards.has(form.id)) cards.set(form.id, buildForm(sid, form));
    }
    if (cards.size) pendingCards.set(sid, cards);
    else pendingCards.delete(sid);
    const nodes = [...cards.values()];
    if (nodes.length !== formZone.childElementCount || nodes.some((n,i) => n !== formZone!.children[i])) {
      formZone.replaceChildren(...nodes);
      formZone.scrollTop = 0;
    }
    formZone.hidden = !nodes.length;
    hooks.onPendingQuestions?.(sid, !!nodes.length);
    if (nodes.length && messagesEl) messagesEl.scrollTop = messagesEl.scrollHeight;
  } catch {
    // Uma perda temporária da conexão não deve apagar o rascunho.
    if (retry < 3) {
      window.setTimeout(() => {
        if (request === formRequest) void refreshForms(sid, retry + 1);
      }, 1500 * (retry + 1));
    }
  }
}

type Answer = string | string[] | boolean | number;

function buildForm(sid: string, f: FormInfo): HTMLElement {
  const card = el("form", "perm-card");
  const question = f.metadata?.kind === "question";
  const fields = (f.fields ?? []).filter(field => field.key || field.name);
  const heading = el("div", "perm-title");
  heading.textContent = question ? "Perguntas do agente" : f.title ?? "Formulário";
  card.append(heading);
  const saved = question ? readDrafts(sid)[f.id] : undefined;
  const rows = fields.map((field, i) => {
    const key = field.key ?? field.name!;
    const row = el("fieldset", "form-field");
    const legend = el("legend", "form-label");
    const title = field.title ?? field.label ?? key;
    legend.textContent = `${i+1}. ${title}`;
    row.append(legend);
    if (field.description) {
      const desc = el("div", "form-desc");
      desc.textContent = field.description;
      row.append(desc);
    }
    const multi = field.type === "multiselect";
    const options = field.options ?? [];
    const input = el("input", "form-custom");
    input.setAttribute("aria-label", title);
    const choices: HTMLInputElement[] = [];
    if (options.length) {
      const hint = el("small", "form-hint");
      hint.textContent = multi ? "Marque uma ou mais opções" : "Escolha uma opção";
      if (field.custom !== false) hint.textContent += multi ? " ou acrescente uma resposta." : " ou escreva sua resposta.";
      row.append(hint);
      const group = el("div", "form-opts");
      for (const o of options) {
        const label = el("label", "form-opt");
        const choice = el("input");
        choice.type = multi ? "checkbox" : "radio";
        choice.name = key;
        choice.value = o.value ?? o.label ?? "";
        if (!multi) choice.onchange = () => { input.value = ""; update(); };
        choices.push(choice);
        const main = el("span", "form-opt-main");
        main.textContent = (o.label ?? choice.value).replace(/\(Recommended\)$/i, "(Recomendado)");
        if (o.description) {
          const detail = el("span", "form-opt-desc");
          detail.textContent = o.description;
          main.append(detail);
        }
        label.append(choice, main);
        group.append(label);
      }
      row.append(group);
      if (field.custom !== false) {
        input.placeholder = "Outra resposta…";
        input.setAttribute("aria-label", "Outra resposta para " + title);
        if (!multi) input.oninput = () => {
          if (input.value.trim()) choices.forEach(c => c.checked = false);
        };
        row.append(input);
      }
    } else {
      if (field.type === "boolean") input.type = "checkbox";
      if (field.type === "number" || field.type === "integer") {
        input.type = "number";
        input.step = field.type === "number" ? "any" : "1";
      }
      row.append(input);
    }
    const previous = saved?.[i];
    if (previous) {
      if (row.contains(input)) input.value = previous.text;
      choices.forEach(c => c.checked = previous.selected.includes(c.value));
    }
    function draft(): FieldDraft {
      return { text: input.value, selected: choices.filter(c => c.checked).map(c => c.value) };
    }
    card.append(row);
    function value(): Answer | undefined {
      if (input.type === "checkbox") return input.checked;
      const values = choices.filter(c => c.checked).map(c => c.value);
      if (input.value.trim()) values.push(input.value.trim());
      if (!values.length) return undefined;
      if (multi) return [...new Set(values)];
      return input.type === "number" ? input.valueAsNumber : values[0];
    }
    return { key, row, value, draft, required: question || field.required, first: choices[0] ?? input };
  });

  const actions = el("div", "form-actions");
  const status = el("span");
  status.setAttribute("role", "status");
  const submit = el("button", "perm-btn perm-btn--once");
  submit.type = "submit";
  submit.textContent = "Enviar respostas";
  actions.append(status, submit);
  card.append(actions);
  function update(): void {
    const count = rows.filter(r => r.value() !== undefined).length;
    status.textContent = `${count} de ${rows.length} respondidas`;
    for (const r of rows) if (r.value() !== undefined) r.row.classList.remove("missing");
  }
  function persist(): void {
    update();
    if (!question) return;
    const drafts = readDrafts(sid);
    drafts[f.id] = rows.map(r => r.draft());
    saveDrafts(sid, drafts);
  }
  card.oninput = persist;
  card.onchange = persist;
  update();
  card.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const missing = rows.filter(r => r.required && r.value() === undefined);
    if (missing.length) {
      missing.forEach(r => r.row.classList.add("missing"));
      status.textContent = "Responda às perguntas destacadas.";
      missing[0]!.first.focus({ preventScroll: true });
      missing[0]!.row.scrollIntoView({ block: "center" });
      return;
    }
    const answer = Object.fromEntries(rows.map(r => [r.key, r.value()]));
    submit.disabled = true;
    rows.forEach(r => r.row.disabled = true);
    status.textContent = "Enviando…";
    try {
      await apiSend("POST", `/api/sessions/${sid}/forms/${f.id}/reply`, { answer });
      const drafts = readDrafts(sid);
      delete drafts[f.id];
      saveDrafts(sid, drafts);
      pendingCards.get(sid)?.delete(f.id);
      card.remove();
      if (formZone && !formZone.childElementCount) formZone.hidden = true;
      void refreshForms(sid);
    } catch {
      status.textContent = "Falha no envio. Tente novamente.";
      submit.disabled = false;
      rows.forEach(r => r.row.disabled = false);
    }
  };
  return card;
}

// ---------- stats da sessão (F10.2) ----------

export interface LiveTokens {
  output: number;
  rate: number;
  elapsed: number;
}

/** Tokens do turno ao vivo. O motor 2.5.0 só reporta usage no FIM de cada
 *  step (captura SSE comprovada), então: exato dos steps concluídos (usage −
 *  baseline) + estimativa do step corrente (chars ÷ charPerTok calibrado por
 *  step). Rate = estimativa ÷ tempo de streaming do step atual (first-token
 *  event) — mesma fórmula do footer TUI, aplicada ao vivo. Monotônico. */
export function getLiveTokens(): LiveTokens | null {
  if (!turnT0) return null;
  const past = usage
    ? Math.max(0, usage.output + usage.reasoning - turnBase.output - turnBase.reasoning)
    : 0;
  const est = stepFirstTokenAt > 0 ? stepChars / charPerTok : 0;
  let total = past + est;
  if (total < lastLiveTotal) total = lastLiveTotal; // clamp monotônico
  lastLiveTotal = total;
  let rate = 0;
  if (stepFirstTokenAt > 0) {
    const streamSecs = (Date.now() - stepFirstTokenAt) / 1000;
    if (streamSecs > 0.5) rate = Math.max(0, est / streamSecs);
  }
  return { output: Math.round(total), rate, elapsed: (Date.now() - turnT0) / 1000 };
}

export interface SessionStats {
  turns: number;
  totalMs: number;
  lastTTFT: number | null;
  tokens: { input: number; output: number; reasoning: number; cacheRead: number } | null;
  skillsTotal: Array<{ name: string; count: number }>;
  skillsCurrent: string[];
}

/** Stats da conversa: pedidos, tempo de geração, tokens (usage do motor
 *  vencendo a soma das mensagens) e skills (leituras de SKILL.md + menções
 *  no payload; "chamada atual" = turno ao vivo ou último do histórico). */
export function getSessionStats(): SessionStats {
  const ordered = [...sessionMsgs].reverse(); // oldest → newest
  let turns = 0;
  let totalMs = 0;
  let lastTTFT: number | null = null;
  const sums = { input: 0, output: 0, reasoning: 0, cacheRead: 0 };
  const skillCount = new Map<string, number>();
  const bump = (n: string): void => skillCount.set(n, (skillCount.get(n) ?? 0) + 1);

  let lastUserIdx = -1;
  for (let i = 0; i < ordered.length; i++) {
    if (ordered[i]?.type === "user") lastUserIdx = i;
  }
  const historyCurrent = new Set<string>();

  for (let i = 0; i < ordered.length; i++) {
    const m = ordered[i];
    if (!m) continue;
    if (m.type === "user") {
      turns++;
      historyCurrent.clear();
      for (const s of m.payload?.skills ?? []) {
        if (s.id) {
          historyCurrent.add(s.id);
          bump(s.id);
        }
      }
      continue;
    }
    // mensagem type "skill" do stream (ativação comprovada ao vivo)
    if (m.type === "skill") {
      const name = m.name ?? m.skill ?? "";
      if (name) {
        historyCurrent.add(name);
        bump(name);
      }
      continue;
    }
    if (m.type !== "assistant") continue;
    const t = m.time ?? {};
    if (t.created && t.completed) totalMs += t.completed - t.created;
    if (t.created && t.firstToken) lastTTFT = t.firstToken - t.created;
    const tk = m.tokens ?? {};
    sums.input += tk.input ?? 0;
    sums.output += tk.output ?? 0;
    sums.reasoning += tk.reasoning ?? 0;
    sums.cacheRead += tk.cache?.read ?? 0;
    for (const part of m.content ?? []) {
      if ((part.type as string) !== "tool") continue;
      const state = (part.state ?? {}) as Record<string, unknown>;
      const input = (state.input ?? {}) as Record<string, unknown>;
      const sk = skillFromPath(String(input.path ?? input.file ?? ""));
      if (!sk) continue;
      bump(sk);
      if (i > lastUserIdx) historyCurrent.add(sk);
    }
  }

  // turno ao vivo ainda não está no histórico: soma no total sem double-count
  // (loadSession limpa turnSkills e o histórico passa a carrying as skills)
  const totals = new Map(skillCount);
  for (const s of turnSkills) totals.set(s, (totals.get(s) ?? 0) + 1);
  const skillsCurrent = turnSkills.size > 0 ? [...turnSkills] : [...historyCurrent];
  const tokens = usage
    ? { input: usage.input, output: usage.output, reasoning: usage.reasoning, cacheRead: usage.cacheRead }
    : turns > 0
      ? sums
      : null;

  return {
    turns,
    totalMs,
    lastTTFT,
    tokens,
    skillsTotal: [...totals.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    skillsCurrent,
  };
}
