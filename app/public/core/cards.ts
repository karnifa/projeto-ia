// Visium — degrau 1 da escada rich (design §8.7): cerca ```visium vira
// iframe sandbox com os tokens da skin injetados. Degrau 2: artefatos
// (arquivos em workspace/artifacts) abrem em iframe cheio no painel.
import { apiGet } from "./api.ts";

export type Segment =
  | { kind: "markdown"; text: string }
  | { kind: "card"; html: string }
  | { kind: "open-card"; partial: string };

const FENCE_RE = /```visium\n([\s\S]*?)```/g;
const OPEN_RE = /```visium\n([\s\S]*)$/;

/** Divide o texto em segmentos markdown / cartão fechado / cartão abrindo. */
export function splitFences(src: string): Segment[] {
  const segs: Segment[] = [];
  FENCE_RE.lastIndex = 0;
  let rest = src;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = FENCE_RE.exec(rest)) !== null) {
    if (m.index > last) segs.push({ kind: "markdown", text: rest.slice(last, m.index) });
    segs.push({ kind: "card", html: m[1] ?? "" });
    last = m.index + m[0].length;
  }
  const tail = rest.slice(last);
  const open = OPEN_RE.exec(tail);
  if (open) {
    const before = tail.slice(0, open.index);
    if (before.trim()) segs.push({ kind: "markdown", text: before });
    segs.push({ kind: "open-card", partial: open[1] ?? "" });
    return segs;
  }
  if (tail.trim()) segs.push({ kind: "markdown", text: tail });
  return segs;
}

// ---------- tokens da skin (cache por skin ativa) ----------

let tokenCache: { id: string; css: string } | null = null;

export async function skinTokens(): Promise<string> {
  const cfg = await apiGet<{ visium: { activeSkin: string } }>("/api/config");
  const id = cfg.visium.activeSkin;
  if (tokenCache && tokenCache.id === id) return tokenCache.css;
  let css = "";
  try {
    const res = await fetch(`/api/skins/${encodeURIComponent(id)}/tokens`);
    css = res.ok ? await res.text() : "";
  } catch {
    css = "";
  }
  tokenCache = { id, css };
  return css;
}

/** Aplica a skin ativa no documento (link de tokens + data-skin). */
export async function applySkin(): Promise<string> {
  const cfg = await apiGet<{ visium: { activeSkin: string } }>("/api/config");
  const id = cfg.visium.activeSkin;
  document.body.dataset.skin = id;
  let link = document.getElementById("skin-css") as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.id = "skin-css";
    link.rel = "stylesheet";
    document.head.appendChild(link);
  }
  link.href = `/skins/${encodeURIComponent(id)}/tokens.css`;
  tokenCache = null; // força releitura nos cartões
  return id;
}

// ---------- montagem do cartão ----------

/** Monta um iframe sandbox com o HTML do cartão + tokens da skin. */
export async function mountCard(container: HTMLElement, html: string): Promise<HTMLIFrameElement> {
  const tokens = await skinTokens();
  const iframe = document.createElement("iframe");
  iframe.className = "rich-card";
  iframe.title = "Cartão rich";
  iframe.setAttribute("sandbox", "allow-scripts allow-popups");
  iframe.srcdoc = buildSrcdoc(html, tokens);
  container.appendChild(iframe);
  return iframe;
}

function buildSrcdoc(html: string, tokens: string): string {
  return [
    "<!doctype html><html><head><meta charset=\"utf-8\"><style>",
    tokens,
    ":root { color-scheme: dark; }",
    "* { box-sizing: border-box; }",
    "body { margin: 0; padding: 14px 16px;",
    "  font-family: var(--visium-font-ui, system-ui);",
    "  font-size: 14px; line-height: 1.5;",
    "  color: var(--visium-text, #e6e6ea);",
    "  background: var(--visium-card, #1e1e23); overflow-x: hidden; }",
    "</style></head><body>",
    html,
    "<script>",
    "(function(){",
    "  var post = function(){",
    "    parent.postMessage({ visiumCardHeight: document.documentElement.scrollHeight }, '*');",
    "  };",
    "  if (window.ResizeObserver) { new ResizeObserver(post).observe(document.body); }",
    "  window.addEventListener('load', post);",
    "  post();",
    "})();",
    "</script>",
    "</body></html>",
  ].join("\n");
}

/** Auto-resize dos cartões: listen global no parent (origem opaca = null). */
export function watchCardResize(): void {
  window.addEventListener("message", (e: MessageEvent) => {
    const data = e.data as { visiumCardHeight?: number } | null;
    if (!data || typeof data.visiumCardHeight !== "number") return;
    const frames = document.querySelectorAll("iframe.rich-card");
    frames.forEach((f) => {
      if (f.contentWindow === e.source) {
        f.style.height = `${data.visiumCardHeight + 2}px`;
      }
    });
  });
}

/** Abre um artefato (degrau 2) no painel overlay. */
export function openArtifact(name: string): void {
  const panel = document.querySelector<HTMLDialogElement>("#artifact-panel");
  const frame = document.querySelector<HTMLIFrameElement>("#artifact-frame");
  if (!panel || !frame) return;
  panel.querySelector(".artifact-title")!.textContent = name;
  const controller = new AbortController();
  const onMessage = (event: MessageEvent): void => {
    if (event.source === frame.contentWindow && event.data === "visium:close-artifact") panel.close();
  };
  window.addEventListener("message", onMessage, { signal: controller.signal });
  panel.onclose = () => {
    controller.abort();
    frame.removeAttribute("srcdoc");
    document.body.classList.remove("artifact-open");
  };
  panel.showModal();
  document.body.classList.add("artifact-open");
  const url = "/api/artifacts/" + encodeURIComponent(name);
  void fetch(url, { signal: controller.signal }).then(async response => {
    if (!response.ok) throw new Error("Falha ao abrir artefato");
    const html = await response.text();
    if (controller.signal.aborted) return;
    // O iframe isolado recebe as teclas enquanto um controle interno tem foco.
    frame.srcdoc = html + `<script>
      window.addEventListener("keydown", event => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          parent.postMessage("visium:close-artifact", "*");
        }
      });
    </script>`;
  }).catch(() => {
    if (!controller.signal.aborted) frame.srcdoc = "<p>Não foi possível abrir o artefato.</p>";
  });
}

export function closeArtifact(): void {
  document.querySelector<HTMLDialogElement>("#artifact-panel")?.close();
}
