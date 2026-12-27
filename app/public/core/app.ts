// Visium — bootstrap do shell (F1): troca de views, status do app/motor,
// sidebar mobile e composer básico. TS servido com transpile on-the-fly.
// Convenção: só sintaxe apagável (sem enum/namespace/parameter properties).

function qs<T extends HTMLElement>(sel: string): T | null {
  return document.querySelector(sel) as T | null;
}

function qsa(sel: string): HTMLElement[] {
  return Array.from(document.querySelectorAll(sel));
}

const LABELS: Record<string, string> = {
  chat: "Conversas",
  providers: "Providers",
  skills: "Skills",
  mcps: "MCPs",
  agents: "Agentes",
  config: "Config",
};

// ---------- views ----------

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
    const title = qs("#chat-title");
    if (title) title.textContent = "Visium";
  } else {
    chatView.hidden = true;
    panelView.hidden = false;
    const title = qs("#panel-title");
    if (title) title.textContent = LABELS[name] ?? name;
  }
  closeSidebar();
}

// ---------- sidebar (mobile) ----------

function toggleSidebar(): void {
  document.body.classList.toggle("sidebar-open");
}

function closeSidebar(): void {
  document.body.classList.remove("sidebar-open");
}

// ---------- status app/motor ----------

interface HealthPayload {
  ok: boolean;
  skin?: string;
  engine?: { managed: boolean; url: string | null };
}

async function refreshHealth(): Promise<void> {
  const chip = qs("#engine-status");
  const boot = qs("#boot-status");
  try {
    const res = await fetch("/api/health");
    const data = (await res.json()) as HealthPayload;
    if (chip) chip.textContent = data.engine?.managed ? "motor: gerenciado" : "motor: sem gestão (F2)";
    if (boot) boot.textContent = data.ok ? `app ok · skin ${data.skin ?? "?"}` : "app sem resposta";
  } catch {
    if (chip) chip.textContent = "app offline";
    if (boot) boot.textContent = "app offline";
  }
}

// ---------- init ----------

const input = qs<HTMLTextAreaElement>("#composer-input");
if (input) {
  input.addEventListener("input", () => {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
  });
}

for (const btn of qsa("[data-view]")) {
  btn.addEventListener("click", () => showView(btn.getAttribute("data-view") ?? "chat"));
}
for (const btn of qsa("[data-goto]")) {
  btn.addEventListener("click", () => showView(btn.getAttribute("data-goto") ?? "chat"));
}

qs("#sidebar-toggle")?.addEventListener("click", toggleSidebar);
qs("#sidebar-close")?.addEventListener("click", closeSidebar);

qs("#new-session")?.addEventListener("click", () => {
  showView("chat");
  input?.focus();
});

refreshHealth();
window.setInterval(refreshHealth, 15_000);
