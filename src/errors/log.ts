import { KarigarError } from "./karigar-error.js";
import { sanitizeErrorMessage } from "./sanitize.js";

/** Consistent stderr logging without leaking secrets. */
export function logError(context: string, err: unknown, extra?: Record<string, unknown>): void {
  const code = KarigarError.is(err) ? err.code : "INTERNAL";
  const message = sanitizeErrorMessage(err instanceof Error ? err.message : String(err));
  const suffix = extra ? ` ${JSON.stringify(extra)}` : "";
  console.error(`[karigar:${context}] ${code}: ${message}${suffix}`);
}
