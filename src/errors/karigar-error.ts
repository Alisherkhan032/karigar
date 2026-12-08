import type { ErrorCode } from "./codes.js";
import { sanitizeErrorMessage } from "./sanitize.js";

export interface KarigarErrorOptions {
  code: ErrorCode;
  message: string;
  retryable?: boolean;
  cause?: unknown;
  httpStatus?: number;
  retryAfterMs?: number;
}

export class KarigarError extends Error {
  readonly code: ErrorCode;
  readonly retryable: boolean;
  readonly httpStatus?: number;
  readonly retryAfterMs?: number;
  override readonly cause?: unknown;

  constructor(options: KarigarErrorOptions) {
    super(sanitizeErrorMessage(options.message));
    this.name = "KarigarError";
    this.code = options.code;
    this.retryable = options.retryable ?? false;
    this.httpStatus = options.httpStatus;
    this.retryAfterMs = options.retryAfterMs;
    this.cause = options.cause;
  }

  static is(err: unknown): err is KarigarError {
    return err instanceof KarigarError;
  }
}
