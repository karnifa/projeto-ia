// Visium — painel Agentes (F6): lista do motor (primary/subagent).
// Trocar o agente de uma conversa acontece pelo composer (agentes entram
// por menção no prompt); aqui é o inventário vivo do brain dedicado.
import { apiGet } from "../api.ts";

interface AgentInfo {
  id: string;
  name: string;
  description: string;
  mode: string;
  hidden: boolean;
}

export async function renderAgentsPanel(body: HTMLElement): Promise<void> {
  body.innerHTML = '<p class="empty-hint">carregando agentes…</p>';
  let data: { agents: AgentInfo[] };
  try {
    data = await apiGet<{ agents: AgentInfo[] }>("/api/agents");
  } catch (err) {
    body.innerHTML = "";
    const p = document.createElement("p");
    p.className = "panel-error";
    p.textContent = err instanceof Error ? err.message : String(err);
    body.appendChild(p);
    return;
  }
  body.innerHTML = "";

  const hint = document.createElement("p");
  hint.className = "panel-note";
  hint.textContent =
    "Como chamar: digite @<id> no composer (ex.: @explore investigue…). " +
    "Conversa nova → o agente passa a executar a conversa inteira; conversa aberta → o agente é " +
    "anexado à mensagem. Subagentes também são disparados pelo Build via task().";
  body.appendChild(hint);

  const list = document.createElement("div");
  list.className = "panel-list";
  for (const a of data.agents) {
    const card = document.createElement("div");
    card.className = "panel-card";

    const head = document.createElement("div");
    head.className = "panel-card-head";
    const name = document.createElement("span");
    name.className = "panel-card-name";
    name.textContent = a.name;
    const badge = document.createElement("span");
    badge.className = "provider-badge" + (a.mode === "primary" ? " is-ws" : "");
    badge.textContent = a.mode;
    head.appendChild(name);
    head.appendChild(badge);
    card.appendChild(head);

    const desc = document.createElement("p");
    desc.className = "panel-card-desc";
    desc.textContent = a.description;
    card.appendChild(desc);

    const meta = document.createElement("div");
    meta.className = "panel-card-meta";
    meta.textContent = a.id;
    card.appendChild(meta);

    list.appendChild(card);
  }
  body.appendChild(list);
}