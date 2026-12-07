import type { ApproveFn } from "../tools/types.js";

/** Truthy env values: 1 / true / yes (case-insensitive). */
export function envFlag(name: string, fallback = false): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  return raw === "1" || raw === "true" || raw === "yes";
}

/**
 * When autoEdits is on, file apply/rollback skip the interactive gate.
 * Shell (`run_command`) still goes through `base`.
 */
export function wrapApprove(base: ApproveFn, autoEdits: boolean): ApproveFn {
  if (!autoEdits) return base;
  return async (req) => {
    if (req.kind === "apply_change" || req.kind === "rollback_change") {
      return true;
    }
    return base(req);
  };
}
