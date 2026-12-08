import type { SessionMode } from "../tools/session-context.js";
import type { ApproveFn } from "../tools/types.js";

/** Truthy env values: 1 / true / yes (case-insensitive). */
export function envFlag(name: string, fallback = false): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  return raw === "1" || raw === "true" || raw === "yes";
}

/**
 * Agent: auto-approve file applies; shell + rollback still prompt.
 * Plan: deny (mutating tools should be blocked earlier in the executor).
 */
export function wrapApprove(base: ApproveFn, getMode: () => SessionMode): ApproveFn {
  return async (req) => {
    const mode = getMode();
    if (mode === "plan") return false;
    if (req.kind === "apply_change") return true;
    return base(req);
  };
}

/** `/plan`, `/agent`, or bare `plan` / `agent`. */
export function parseModeCommand(line: string): SessionMode | null {
  const t = line.trim().toLowerCase();
  if (t === "/plan" || t === "plan") return "plan";
  if (t === "/agent" || t === "agent") return "agent";
  return null;
}
