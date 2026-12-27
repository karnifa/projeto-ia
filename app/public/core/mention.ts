// Visium — @menção de agentes no composer (paridade com o opencode):
// digitar @ abre o dropdown filtrado; setas navegam, Enter/Tab completa,
// Esc fecha. O composer usa isOpen() para não enviar com Enter aberto.
export interface MentionAgent {
  id: string;
  name: string;
  mode?: string;
  description?: string;
}

export interface MentionCtl {
  isOpen: () => boolean;
}

export function initMention(input: HTMLTextAreaElement, getAgents: () => MentionAgent[]): MentionCtl {
  const host = input.closest(".composer") ?? input.parentElement;
  if (!host) return { isOpen: () => false };
  const dd = document.createElement("div");
  dd.className = "mention-dd";
  dd.setAttribute("role", "listbox");
  dd.setAttribute("aria-label", "Agentes");
  dd.hidden = true;
  host.appendChild(dd);

  let open = false;
  let items: MentionAgent[] = [];
  let sel = 0;
  let range = { start: 0, end: 0 };

  function close(): void {
    open = false;
    dd.hidden = true;
  }

  function detect(): void {
    const caret = input.selectionStart ?? 0;
    const before = input.value.slice(0, caret);
    const m = /(^|\s)@([\w-]*)$/.exec(before);
    if (!m) return close();
    const q = (m[2] ?? "").toLowerCase();
    range = { start: caret - (m[2] ?? "").length - 1, end: caret };
    const all = getAgents();
    // prefixo em id/nome (descrição solta demais: "executes" casava "@ex")
    const scored = all
      .map((a) => {
        const id = a.id.toLowerCase();
        const name = a.name.toLowerCase();
        let score = -1;
        if (id.startsWith(q)) score = 0;
        else if (name.startsWith(q)) score = 1;
        else if (!q) score = 2;
        return { a, score };
      })
      .filter((x) => x.score >= 0)
      .sort((x, y) => x.score - y.score)
      .slice(0, 8);
    items = scored.map((x) => x.a);
    if (items.length === 0) return close();
    sel = 0;
    render();
  }

  function render(): void {
    dd.innerHTML = "";
    items.forEach((a, i) => {
      const it = document.createElement("div");
      it.className = "mention-item" + (i === sel ? " is-sel" : "");
      it.setAttribute("role", "option");
      it.setAttribute("aria-selected", i === sel ? "true" : "false");
      const id = document.createElement("span");
      id.className = "mention-id";
      id.textContent = `@${a.id}`;
      const label = document.createElement("span");
      label.className = "mention-label";
      label.textContent = a.name;
      it.appendChild(id);
      it.appendChild(label);
      if (a.mode) {
        const mode = document.createElement("span");
        mode.className = "provider-badge mention-mode";
        mode.textContent = a.mode;
        it.appendChild(mode);
      }
      it.addEventListener("mousedown", (e) => {
        e.preventDefault(); // não perde o foco do textarea
        sel = i;
        pick();
      });
      it.addEventListener("mouseenter", () => {
        sel = i;
        paintSel();
      });
      dd.appendChild(it);
    });
    open = true;
    dd.hidden = false;
  }

  function paintSel(): void {
    [...dd.children].forEach((c, i) => {
      c.classList.toggle("is-sel", i === sel);
      c.setAttribute("aria-selected", i === sel ? "true" : "false");
    });
  }

  function pick(): void {
    const a = items[sel];
    if (!a) return close();
    const v = input.value;
    input.value = v.slice(0, range.start) + `@${a.id} ` + v.slice(range.end);
    const caret = range.start + a.id.length + 2;
    input.setSelectionRange(caret, caret);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    close();
    input.focus();
  }

  input.addEventListener("input", detect);
  input.addEventListener("keydown", (e) => {
    if (!open) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      sel = (sel + 1) % items.length;
      paintSel();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      sel = (sel - 1 + items.length) % items.length;
      paintSel();
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      pick();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  });

  return { isOpen: () => open };
}