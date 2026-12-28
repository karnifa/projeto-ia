// Visium — painel Skills (F6): lista do motor + toggle das drop-in.
// Toggle move a pasta (skills/ <-> skills-disabled/) + reload; globais
// (embutidas / ~/.agents) entram com badge "global" (somente leitura).
import { apiGet, apiSend } from "../api.ts";
import type { Toast } from "./providers.ts";

interface SkillInfo {
  id: string;
  name: string;
  description: string;
  path: string;
  source: "workspace" | "global";
  toggleable: boolean;
  folder: string | null;
  enabled: boolean;
}

export async function renderSkillsPanel(body: HTMLElement, toast: Toast, expectedFolder?: string, retry = 0): Promise<void> {
  body.innerHTML = '<p class="empty-hint">carregando skills…</p>';
  let data: { skills: SkillInfo[] };
  try {
    data = await apiGet<{ skills: SkillInfo[] }>("/api/skills");
  } catch (err) {
    body.innerHTML = "";
    const p = document.createElement("p");
    p.className = "panel-error";
    p.textContent = err instanceof Error ? err.message : String(err);
    body.appendChild(p);
    return;
  }
  if (expectedFolder && !data.skills.some(s => s.enabled && s.folder === expectedFolder) && retry < 4) {
    window.setTimeout(() => {
      if (body.isConnected) void renderSkillsPanel(body, toast, expectedFolder, retry + 1);
    }, 2500 * (retry + 1));
  }
  body.innerHTML = "";

  const hint = document.createElement("p");
  hint.className = "panel-note";
  hint.textContent =
    "Drop-in: crie workspace/.opencode/skills/<nome>/SKILL.md e ela aparece aqui. " +
    "Desativar move a pasta para skills-disabled/ e recarrega o motor.";
  body.appendChild(hint);

  const list = document.createElement("div");
  list.className = "panel-list";
  for (const s of data.skills) {
    const card = document.createElement("div");
    card.className = "panel-card";

    const head = document.createElement("div");
    head.className = "panel-card-head";
    const name = document.createElement("span");
    name.className = "panel-card-name";
    name.textContent = s.name;
    const badge = document.createElement("span");
    badge.className = "provider-badge" + (s.source === "workspace" ? " is-ws" : "");
    badge.textContent = s.source === "workspace" ? "workspace" : "global";
    head.appendChild(name);
    head.appendChild(badge);
    card.appendChild(head);

    const desc = document.createElement("p");
    desc.className = "panel-card-desc";
    desc.textContent = s.description;
    card.appendChild(desc);

    const meta = document.createElement("div");
    meta.className = "panel-card-meta";
    meta.textContent = s.path;
    card.appendChild(meta);

    if (s.toggleable) {
      const row = document.createElement("div");
      row.className = "panel-card-actions";
      const btn = document.createElement("button");
      btn.className = "panel-btn panel-btn--small";
      btn.type = "button";
      btn.textContent = s.enabled ? "Desativar" : "Reativar";
      btn.addEventListener("click", () => {
        btn.disabled = true;
        void apiSend("POST", `/api/skills/${encodeURIComponent(s.folder ?? s.name)}/toggle`, { enabled: !s.enabled })
          .then(() => {
            toast(`Skill ${s.enabled ? "desativada" : "reativada"}: ${s.name}`);
            void renderSkillsPanel(body, toast, s.enabled ? undefined : s.folder ?? s.name);
          })
          .catch((err) => {
            toast(err instanceof Error ? err.message : String(err));
            btn.disabled = false;
          });
      });
      row.appendChild(btn);
      card.appendChild(row);
    }
    list.appendChild(card);
  }
  body.appendChild(list);
}