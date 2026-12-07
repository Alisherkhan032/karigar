import type { ApproveFn } from "./types.js";

/**
 * Mutable session context closed over by Day 4 tools.
 * chat-session updates signal / timeout each agent turn.
 */
export interface SessionToolContext {
  approve: ApproveFn;
  signal?: AbortSignal;
  toolTimeoutMs?: number;
}
