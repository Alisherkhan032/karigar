import type { ApproveFn } from "./types.js";

export type SessionMode = "plan" | "agent";

/**
 * Mutable session context closed over by tools.
 * chat-session / TUI updates signal, mode, and interactiveApprove each session.
 */
export interface SessionToolContext {
  /** Default agent when omitted (tests). */
  mode?: SessionMode;
  /** Mode-aware gate (auto-apply in agent; deny if plan slips through). */
  approve: ApproveFn;
  /** Interactive y/n — set by plain/TUI; wrapApprove delegates critical kinds here. */
  interactiveApprove?: ApproveFn;
  signal?: AbortSignal;
  toolTimeoutMs?: number;
}
