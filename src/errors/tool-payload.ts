import type { ErrorCode } from "./codes.js";
import { fromUnknownError } from "./from-unknown.js";
import type { KarigarError } from "./karigar-error.js";
import { sanitizeErrorMessage } from "./sanitize.js";

export interface ToolErrorBody {
  code: ErrorCode;
  message: string;
  details?: unknown;
}

export interface ToolErrorPayload {
  success: false;
  error: ToolErrorBody;
}

export function toolErrorPayload(
  code: ErrorCode,
  message: string,
  details?: unknown,
): ToolErrorPayload {
  const error: ToolErrorBody = {
    code,
    message: sanitizeErrorMessage(message),
  };
  if (details !== undefined) error.details = details;
  return { success: false, error };
}

export function toToolErrorPayload(err: unknown): ToolErrorPayload {
  const mapped = fromUnknownError(err);
  return toolErrorPayload(mapped.code, mapped.message);
}

export function stringifyToolError(code: ErrorCode, message: string, details?: unknown): string {
  return JSON.stringify(toolErrorPayload(code, message, details));
}

export function errorCodeFromToolContent(content: string): string | null {
  try {
    const parsed = JSON.parse(content) as {
      success?: boolean;
      error?: { code?: string };
    };
    if (parsed?.error?.code) return parsed.error.code;
  } catch {
    /* ignore */
  }
  return null;
}

export function formatKarigarError(err: KarigarError): string {
  return `[${err.code}] ${err.message}`;
}
