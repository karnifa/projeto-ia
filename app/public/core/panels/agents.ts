import { apiGet, apiSend } from "../api.ts";
import type { Toast } from "./providers.ts";

interface AgentInfo {
  id: string;
  name: string;
  description?: string;
  mode: string;
  instructions?: string;
}

const modes: Record<string, string> = {
  primary: "Principal", subagent: "Subagente", all: "Principal e subagente",
};

function button(text: string, action: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "panel-btn panel-btn--small";
  btn.textContent = text;
  btn.onclick = action;
  return btn;
}

export async function renderAgentsPanel(
  body: HTMLElement, toast: Toast, update: (agents: AgentInfo[]) => void, start: (id: string) => void,
): Promise<void> {
  body.innerHTML = '<p class="empty-hint">Carregando agentes…</p>';
  let agents: AgentInfo[];
  let canManage = false;
  try {
    const result = await apiGet<{ agents: AgentInfo[]; canManage?: boolean }>("/api/agents");
    agents = result.agents;
    canManage = !!result.canManage;
    update(agents);
  } catch {
    body.replaceChildren(button("Tentar carregar agentes novamente", () => void refresh()));
    return;
  }

  function refresh() { return renderAgentsPanel(body, toast, update, start); }
  body.innerHTML = `
    <div class="agent-toolbar">
      <p class="panel-note">Use @ no início da mensagem para escolher um agente.</p>
      <button type="button" class="panel-btn agent-primary" id="agent-new">+ Novo agente</button>
    </div>
    <form class="panel-card agent-form" hidden>
      <h3>Novo agente</h3>
      <div class="agent-fields">
        <label>Identificador
          <input name="id" required maxlength="64" pattern="[a-z][a-z0-9_\\-]*"
            title="Comece por uma letra minúscula. Use minúsculas, números, hífen ou _."
            placeholder="revisor" autocomplete="off" autocapitalize="off" spellcheck="false">
        </label>
        <label>Modo
          <select name="mode">
            <option value="primary">Principal</option>
            <option value="subagent">Subagente</option>
            <option value="all">Principal e subagente</option>
          </select>
        </label>
      </div>
      <small class="panel-note agent-help"></small>
      <label>Descrição
        <input name="description" required maxlength="500" placeholder="Revisa textos em português e explica as correções.">
      </label>
      <label>Instruções
        <textarea name="instructions" rows="6" required maxlength="32000"
          placeholder="Você é um revisor de textos. Preserve o tom do autor e entregue primeiro o texto revisado. Depois explique as alterações em tópicos."></textarea>
      </label>
      <p class="panel-error" role="alert" hidden></p>
      <div class="panel-card-actions">
        <button class="panel-btn agent-primary" type="submit">Criar agente</button>
        <button class="panel-btn" type="button" id="agent-cancel">Cancelar</button>
      </div>
    </form>
    <div class="panel-list"></div>`;

  const form = body.querySelector("form")!;
  const id = form.querySelector<HTMLInputElement>('[name="id"]')!;
  const mode = form.querySelector("select")!;
  const description = form.querySelector<HTMLInputElement>('[name="description"]')!;
  const instructions = form.querySelector("textarea")!;
  const alert = form.querySelector<HTMLElement>('[role="alert"]')!;
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const cancel = form.querySelector<HTMLButtonElement>("#agent-cancel")!;
  const create = body.querySelector<HTMLButtonElement>("#agent-new")!;
  const list = body.querySelector<HTMLElement>(".panel-list")!;
  if (!canManage) {
    create.disabled = true;
    body.querySelector(".agent-toolbar p")!.textContent =
      "Para cadastrar agentes, encerre o Visium quando sua conversa terminar e abra o Start-Visium.cmd novamente.";
  }
  function hint(): void {
    form.querySelector(".agent-help")!.textContent = "@" + (id.value || "revisor") + " · " +
      (mode.value === "subagent" ? "Executa tarefas delegadas por outro agente."
      : mode.value === "all" ? "Pode conduzir conversas e receber tarefas delegadas."
      : "Conduz a conversa desde a primeira mensagem.");
  }
  function edit(agent?: AgentInfo): void {
    id.readOnly = !!agent;
    id.value = agent?.id ?? "";
    mode.value = agent?.mode ?? "primary";
    description.value = agent?.description ?? "";
    instructions.value = agent?.instructions ?? "";
    form.querySelector("h3")!.textContent = agent ? "Editar @" + agent.id : "Novo agente";
    submit.textContent = agent ? "Salvar alterações" : "Criar agente";
    alert.hidden = true;
    form.hidden = false;
    create.hidden = true;
    list.hidden = true;
    hint();
    (agent ? description : id).focus();
  }
  create.onclick = () => edit();
  cancel.onclick = () => {
    form.hidden = true;
    create.hidden = false;
    list.hidden = false;
    create.focus();
  };
  mode.onchange = hint;
  id.oninput = hint;
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    alert.hidden = true;
    const label = submit.textContent;
    const values = Object.fromEntries(new FormData(form));
    const editing = id.readOnly;
    const controls = form.querySelectorAll<HTMLInputElement>("input, select, textarea, button");
    controls.forEach(c => c.disabled = true);
    submit.textContent = "Salvando…";
    try {
      await apiSend(editing ? "PUT" : "POST", "/api/agents" + (editing ? "/" + id.value : ""), values);
      toast("Agente @" + id.value + (editing ? " atualizado." : " criado."));
      await refresh();
    } catch (err) {
      alert.textContent = err instanceof Error ? err.message : "Não foi possível salvar o agente.";
      alert.hidden = false;
      controls.forEach(c => c.disabled = false);
      submit.textContent = label;
    }
  };

  for (const a of agents.sort((a,b) => Number(b.instructions !== undefined) - Number(a.instructions !== undefined))) {
    const custom = a.instructions !== undefined;
    const card = document.createElement("div");
    card.className = "panel-card";
    const head = document.createElement("div");
    head.className = "panel-card-head";
    const name = document.createElement("strong");
    name.className = "panel-card-name";
    name.textContent = custom ? "@" + a.id : a.name + " · @" + a.id;
    const badge = document.createElement("span");
    badge.className = "provider-badge" + (custom ? " is-ws" : "");
    badge.textContent = modes[a.mode] ?? a.mode;
    head.append(name, badge);
    const desc = document.createElement("p");
    desc.className = "panel-card-desc";
    desc.textContent = a.description ?? "";
    card.append(head, desc);
    if (custom) {
      const actions = document.createElement("div");
      actions.className = "panel-card-actions";
      if (a.mode !== "subagent") actions.append(button("Conversar", () => start(a.id)));
      const remove = button("Excluir", async () => {
        if (!window.confirm("Excluir @" + a.id + "? O histórico permanece, mas o agente deixará de estar disponível.")) return;
        remove.disabled = true;
        try {
          await apiSend("DELETE", "/api/agents/" + a.id);
          toast("Agente excluído.");
          await refresh();
        } catch (err) {
          toast(err instanceof Error ? err.message : "Falha ao excluir.");
          remove.disabled = false;
        }
      });
      actions.append(button("Editar", () => edit(a)), remove);
      card.append(actions);
    }
    list.append(card);
  }
}
