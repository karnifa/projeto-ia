// Visium — painel Providers (F5): lista + cadastro + ativar (design §8.8).
// Cadastro: nome/URL/chave opcional/modelos manuais; o backend valida a URL
// (GET <url>/models), descobre ou aceita manuais e grava no config do motor.
import { apiGet, apiSend } from "../api.ts";

interface ProviderInfo {
  id: string;
  name: string;
  activation: string;
  models: string[];
}

interface ProvidersResponse {
  providers: ProviderInfo[];
  defaultModel: string | null;
}

export type Toast = (msg: string) => void;

/** Re-sona o painel até o pool de modelos re-materializar no motor
 *  (janela de ~20-35s após reload do config — QA F9). Review F10: não
 *  repinta se o usuário está digitando no formulário de cadastro. */
async function repollProviders(body: HTMLElement, toast: Toast, tries = 5): Promise<void> {
  for (let i = 0; i < tries; i++) {
    await new Promise((r) => setTimeout(r, 8000));
    if (!body.isConnected) return;
    const form = body.querySelector(".provider-form");
    const dirty = form
      ? [...form.querySelectorAll("input")].some((inp) => (inp as HTMLInputElement).value.trim() !== "")
      : false;
    if (dirty) continue; // usuário digitando — tenta de novo no próximo tick
    await renderProvidersPanel(body, toast, true);
    if (body.querySelectorAll(".provider-model-chip").length > 0) return;
  }
}

export async function renderProvidersPanel(body: HTMLElement, toast: Toast, quiet = false): Promise<void> {
  if (!quiet) body.innerHTML = '<p class="empty-hint">carregando providers…</p>';
  let data: ProvidersResponse;
  try {
    data = await apiGet<ProvidersResponse>("/api/providers");
  } catch (err) {
    body.innerHTML = "";
    const p = document.createElement("p");
    p.className = "panel-error";
    p.textContent = err instanceof Error ? err.message : String(err);
    body.appendChild(p);
    return;
  }
  const activeProvider = data.defaultModel?.split("/")[0] ?? null;
  body.innerHTML = "";

  // ---------- formulário de cadastro ----------
  const form = document.createElement("form");
  form.className = "provider-form";
  form.innerHTML = `
    <div class="form-row"><label class="form-label" for="pf-name">Nome</label>
      <input id="pf-name" type="text" placeholder="Meu LM Studio"></div>
    <div class="form-row"><label class="form-label" for="pf-url">URL do provider</label>
      <input id="pf-url" type="url" pattern="https?://.+" placeholder="http://127.0.0.1:1234/v1" required></div>
    <div class="form-row"><label class="form-label" for="pf-key">Chave (opcional)</label>
      <input id="pf-key" type="password" placeholder="sk-…" autocomplete="off"></div>
    <div class="form-row"><label class="form-label" for="pf-models">Modelos manuais (opcional, vírgula)</label>
      <input id="pf-models" type="text" placeholder="se a URL não expuser /models"></div>
    <button class="panel-btn" type="submit">Cadastrar provider</button>`;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = (document.getElementById("pf-name") as HTMLInputElement).value.trim();
    const url = (document.getElementById("pf-url") as HTMLInputElement).value.trim();
    const apiKey = (document.getElementById("pf-key") as HTMLInputElement).value.trim();
    const modelsRaw = (document.getElementById("pf-models") as HTMLInputElement).value.trim();
    const models = modelsRaw
      ? modelsRaw.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined;
    void apiSend<{ provider: { id: string; models: string[]; discovered: boolean } }>(
      "POST",
      "/api/providers",
      { name: name || undefined, url, apiKey: apiKey || undefined, models },
    )
      .then((r) => {
        toast(
          `provider ${r.provider.id} cadastrado (${r.provider.models.length} modelos` +
            (r.provider.discovered ? ", descobertos" : "") +
            ")",
        );
        window.dispatchEvent(new Event("visium:models-changed"));
        void renderProvidersPanel(body, toast);
        void repollProviders(body, toast);
      })
      .catch((err) => toast(err instanceof Error ? err.message : String(err)));
  });
  body.appendChild(form);

  // ---------- lista ----------
  const list = document.createElement("div");
  list.className = "provider-list";
  for (const p of data.providers) {
    const card = document.createElement("div");
    card.className = "provider-card" + (p.id === activeProvider ? " is-active" : "");

    const head = document.createElement("div");
    head.className = "provider-head";
    const title = document.createElement("span");
    title.className = "provider-name";
    title.textContent = p.name;
    const badge = document.createElement("span");
    badge.className = "provider-badge";
    badge.textContent = p.id === activeProvider ? "ativo" : p.activation;
    head.appendChild(title);
    head.appendChild(badge);

    const meta = document.createElement("div");
    meta.className = "provider-meta";
    meta.textContent = `${p.id} · ${p.models.length} modelos`;

    const models = document.createElement("div");
    models.className = "provider-models";
    for (const m of p.models.slice(0, 12)) {
      const chip = document.createElement("span");
      chip.className = "provider-model-chip";
      chip.textContent = m;
      models.appendChild(chip);
    }
    if (p.models.length > 12) {
      const more = document.createElement("span");
      more.className = "provider-model-chip";
      more.textContent = `+${p.models.length - 12}`;
      models.appendChild(more);
    }

    card.appendChild(head);
    card.appendChild(meta);
    card.appendChild(models);

    if (p.id !== activeProvider && p.models.length > 0) {
      const act = document.createElement("button");
      act.className = "panel-btn panel-btn--small";
      act.type = "button";
      act.textContent = "Ativar";
      act.addEventListener("click", () => {
        void apiSend("POST", `/api/providers/${encodeURIComponent(p.id)}/activate`)
          .then(() => {
            toast(`provider ativo: ${p.id}`);
            window.dispatchEvent(new Event("visium:models-changed"));
            void renderProvidersPanel(body, toast);
            void repollProviders(body, toast);
          })
          .catch((err) => toast(err instanceof Error ? err.message : String(err)));
      });
      card.appendChild(act);
    }
    list.appendChild(card);
  }
  body.appendChild(list);
}
