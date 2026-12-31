// Visium — contexto compartilhado (injetado pelo bootstrap no router).
import type { VisiumState } from "./state.ts";
import type { EngineService } from "../services/engine/engine.ts";
import type { AudioService } from "../services/audio/audio.ts";
import type { EventBridge } from "../services/engine/bridge.ts";

export interface AppContext {
  state: VisiumState;
  /** grava data/visium.json após mutar o state. */
  persist: () => void;
  engine: EngineService;
  audio: AudioService;
  bridge: EventBridge;
}
