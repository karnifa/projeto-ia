// Visium — bridge SSE: UMA assinatura upstream (/api/event do motor)
// → fan-out para N abas do navegador (Visium's /api/events).
// Reconexão com backoff exponencial; ao reconectar, emite bridge.resync —
// o stream perde eventos durante a desconexão (spike F0, design §8.9.2),
// então o renderer recarrega as mensagens ao receber resync.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { EngineService } from "./engine.ts";

export interface BridgeEvent {
  type: string;
  data?: Record<string, unknown>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class EventBridge {
  private readonly engine: EngineService;
  private readonly subscribers = new Set<ServerResponse>();
  private running = false;
  private controller: AbortController | null = null;
  private engineListeners = new Set<(event: BridgeEvent) => void>();

  constructor(engine: EngineService) {
    this.engine = engine;
  }

  /** inicia o loop de assinatura upstream (idempotente). */
  begin(): void {
    if (this.running) return;
    this.running = true;
    void this.loop();
  }

  /** para o loop e derruba as abas. */
  stop(): void {
    this.running = false;
    this.controller?.abort();
    for (const res of this.subscribers) res.end();
    this.subscribers.clear();
  }

  subscriberCount(): number {
    return this.subscribers.size;
  }

  subscribeEngine(listener: (event: BridgeEvent) => void): () => void {
    this.engineListeners.add(listener);
    return () => this.engineListeners.delete(listener);
  }

  publishLocal(event: BridgeEvent): void { this.dispatch(event); }

  /** handler SSE das abas do navegador (Visium's /api/events). */
  handle(req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    });
    res.write("retry: 3000\n\n");
    this.subscribers.add(res);
    req.on("close", () => {
      this.subscribers.delete(res);
    });
  }

  private dispatch(evt: BridgeEvent): void {
    const payload = `data: ${JSON.stringify(evt)}\n\n`;
    for (const res of this.subscribers) {
      try {
        res.write(payload);
      } catch {
        this.subscribers.delete(res);
      }
    }
  }

  private async loop(): Promise<void> {
    let attempt = 0;
    while (this.running) {
      const auth = this.engine.auth();
      if (!auth) {
        await sleep(3000);
        continue;
      }
      this.controller = new AbortController();
      try {
        const pair = Buffer.from(`opencode:${auth.password}`).toString("base64");
        const res = await fetch(`${auth.url}/api/event`, {
          headers: { authorization: `Basic ${pair}`, accept: "text/event-stream" },
          signal: this.controller.signal,
        });
        if (!res.ok || !res.body) throw new Error(`event stream: HTTP ${res.status}`);
        if (attempt > 0) this.dispatch({ type: "bridge.resync" });
        else this.dispatch({ type: "bridge.connected" });
        attempt = 0;
        await this.consume(res.body);
        // stream terminou limpo → cai no reconnect
      } catch {
        // rede/abort → reconnect
      }
      if (!this.running) break;
      attempt++;
      this.dispatch({ type: "bridge.disconnected" });
      const backoff = Math.min(2000 * 2 ** Math.min(attempt - 1, 3), 15_000);
      await sleep(backoff);
    }
  }

  private async consume(body: ReadableStream<Uint8Array>): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data: ")) continue; // heartbeats (: ...) e linhas vazias
        try {
          const evt = JSON.parse(line.slice(6)) as BridgeEvent;
          for (const listener of this.engineListeners) { try { listener(evt); } catch (err) { console.error("[visium] listener SSE:", err); } }
          this.dispatch(evt);
        } catch {
          // linha incompleta — ignorada
        }
      }
    }
  }
}
