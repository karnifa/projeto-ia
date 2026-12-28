// Visium — painel MCPs (F6): listar/conectar/desconectar/remover +
// adicionar (remote URL ou local command). Rota PUT /api/mcp-servers/{nome}
// com {type:"remote",url} ou {type:"local",command:[...]} (spike F0).
import { apiGet, apiSend } from "../api.ts";
import type { Toast } from "./providers.ts";

interface McpServer {
  name: string;
  title?: string;
  status?: { status?: string };
  integrationID?: string;
}

export async function renderMcpsPanel(body: HTMLElement, toast: Toast): Promise<void> {
  body.innerHTML = '<p class="empty-hint">carregando MCPs…</p>';
  let data: { servers: McpServer[] };
  try {
    data = await apiGet<{ servers: McpServer[] }>("/api/mcp-servers");
  } catch (err) {
    body.innerHTML = "";
    const p = document.createElement("p");
    p.className = "panel-error";
    p.textContent = err instanceof Error ? err.message : String(err);
    body.appendChild(p);
    return;
  }
  body.innerHTML = "";

  // ---------- adicionar ----------
  const form = document.createElement("form");
  form.className = "provider-form";
  form.innerHTML = `
    <div class="form-row"><label class="form-label" for="mcp-name">Nome</label>
      <input id="mcp-name" type="text" placeholder="meu-mcp" required></div>
    <div class="form-row"><label class="form-label" for="mcp-type">Tipo</label>
      <select id="mcp-type">
        <option value="remote">remote (URL)</option>
        <option value="local">local (comando)</option>
      </select></div>
    <div class="form-row" id="mcp-url-row"><label class="form-label" for="mcp-url">URL</label>
      <input id="mcp-url" type="url" pattern="https?://.+" required placeholder="http://127.0.0.1:3333/mcp"></div>
    <div class="form-row" id="mcp-cmd-row" hidden><label class="form-label" for="mcp-cmd">Comando (argv, vírgula)</label>
      <input id="mcp-cmd" type="text" disabled required placeholder="npx, -y, meu-mcp-server"></div>
    <button class="panel-btn" type="submit">Adicionar MCP</button>`;
  const typeSel = form.querySelector("#mcp-type") as HTMLSelectElement;
  typeSel.addEventListener("change", () => {
    form.querySelector<HTMLInputElement>("#mcp-url")!.disabled = typeSel.value !== "remote";
    form.querySelector<HTMLInputElement>("#mcp-cmd")!.disabled = typeSel.value !== "local";
    (form.querySelector("#mcp-url-row") as HTMLElement).hidden = typeSel.value !== "remote";
    (form.querySelector("#mcp-cmd-row") as HTMLElement).hidden = typeSel.value !== "local";
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = (form.querySelector("#mcp-name") as HTMLInputElement).value.trim();
    const type = typeSel.value;
    if (!name || data.servers.some(s => s.name === name)) {
      toast("Escolha um nome novo para este MCP.");
      return;
    }
    const cfg =
      type === "remote"
        ? { type, url: (form.querySelector("#mcp-url") as HTMLInputElement).value.trim() }
        : {
            type,
            command: (form.querySelector("#mcp-cmd") as HTMLInputElement).value
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          };
    if (cfg.command && !cfg.command.length) {
      toast("Informe o comando do servidor.");
      return;
    }
    void apiSend("PUT", `/api/mcp-servers/${encodeURIComponent(name)}`, cfg)
      .then(() => {
        toast(`MCP adicionado: ${name}`);
        void renderMcpsPanel(body, toast);
      })
      .catch((err) => toast(err instanceof Error ? err.message : String(err)));
  });
  body.appendChild(form);

  // ---------- lista ----------
  const list = document.createElement("div");
  list.className = "panel-list";
  for (const s of data.servers) {
    const card = document.createElement("div");
    card.className = "panel-card";

    const head = document.createElement("div");
    head.className = "panel-card-head";
    const name = document.createElement("span");
    name.className = "panel-card-name";
    name.textContent = s.title || s.name;
    const st = s.status?.status ?? "desconhecido";
    const badge = document.createElement("span");
    badge.className = "provider-badge mcp-badge";
    badge.dataset.status = st;
    badge.textContent = st;
    head.appendChild(name);
    head.appendChild(badge);
    card.appendChild(head);

    const meta = document.createElement("div");
    meta.className = "panel-card-meta";
    meta.textContent = s.name;
    card.appendChild(meta);

    const row = document.createElement("div");
    row.className = "panel-card-actions";
    const mk = (label: string, fn: () => Promise<void>): void => {
      const b = document.createElement("button");
      b.className = "panel-btn panel-btn--small";
      b.type = "button";
      b.textContent = label;
      b.addEventListener("click", () => {
        if (label === "Remover" && !window.confirm("Remover o MCP " + s.name + "?")) return;
        b.disabled = true;
        fn()
          .then(() => void renderMcpsPanel(body, toast))
          .catch((err) => {
            toast(err instanceof Error ? err.message : String(err));
            b.disabled = false;
          });
      });
      row.appendChild(b);
    };
    const enc = encodeURIComponent(s.name);
    if (st === "connected") {
      mk("Desconectar", () => apiSend("POST", `/api/mcp-servers/${enc}/disconnect`));
    } else {
      mk("Conectar", () => apiSend("POST", `/api/mcp-servers/${enc}/connect`));
    }
    mk("Remover", () => apiSend("DELETE", `/api/mcp-servers/${enc}`));
    card.appendChild(row);
    list.appendChild(card);
  }
  body.appendChild(list);
}