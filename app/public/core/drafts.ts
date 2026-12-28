// Rascunhos pertencem à aba e à conversa, inclusive antes da criação da sessão.
const memory = new Map<string, string>();

export function recall(key: string): string {
  try {
    return sessionStorage.getItem("visium:" + key) ?? memory.get(key) ?? "";
  } catch {
    return memory.get(key) ?? "";
  }
}

export function remember(key: string, value: string): void {
  if (value) memory.set(key, value);
  else memory.delete(key);
  try {
    if (value) sessionStorage.setItem("visium:" + key, value);
    else sessionStorage.removeItem("visium:" + key);
  } catch {
    // Se o navegador bloquear armazenamento, a troca de conversa ainda funciona.
  }
}

export function clearDrafts(sid: string): void {
  remember("text:" + sid, "");
  remember("forms:" + sid, "");
}
