import OpenAI from "openai";
import { ErrorCode } from "../errors/codes.js";
import { KarigarError } from "../errors/karigar-error.js";
import { sanitizeErrorMessage } from "../errors/sanitize.js";

/** Classify OpenAI SDK / network failures into KarigarError. */
export function mapProviderError(err: unknown): KarigarError {
  if (KarigarError.is(err)) return err;

  if (err instanceof OpenAI.APIUserAbortError) {
    return new KarigarError({
      code: ErrorCode.CANCELLED,
      message: "Provider request cancelled",
      cause: err,
    });
  }

  if (err instanceof OpenAI.APIConnectionTimeoutError) {
    return new KarigarError({
      code: ErrorCode.TIMEOUT,
      message: "Provider request timed out",
      retryable: true,
      cause: err,
    });
  }

  if (err instanceof OpenAI.APIConnectionError) {
    return new KarigarError({
      code: ErrorCode.NETWORK,
      message: "Network error talking to the provider",
      retryable: true,
      cause: err,
    });
  }

  if (err instanceof OpenAI.AuthenticationError) {
    return new KarigarError({
      code: ErrorCode.AUTH_ERROR,
      message: "Authentication failed (check OPENROUTER_API_KEY)",
      httpStatus: 401,
      cause: err,
    });
  }

  if (err instanceof OpenAI.PermissionDeniedError) {
    return new KarigarError({
      code: ErrorCode.AUTH_ERROR,
      message: "Permission denied by the provider",
      httpStatus: 403,
      cause: err,
    });
  }

  if (err instanceof OpenAI.RateLimitError) {
    return new KarigarError({
      code: ErrorCode.RATE_LIMIT,
      message: "Provider rate limit exceeded",
      retryable: true,
      httpStatus: 429,
      retryAfterMs: parseRetryAfterMs(err.headers),
      cause: err,
    });
  }

  if (err instanceof OpenAI.APIError) {
    const status = err.status;
    if (status === 401 || status === 403) {
      return new KarigarError({
        code: ErrorCode.AUTH_ERROR,
        message: sanitizeErrorMessage(err.message || "Authentication failed"),
        httpStatus: status,
        cause: err,
      });
    }
    if (status === 429) {
      return new KarigarError({
        code: ErrorCode.RATE_LIMIT,
        message: "Provider rate limit exceeded",
        retryable: true,
        httpStatus: 429,
        retryAfterMs: parseRetryAfterMs(err.headers),
        cause: err,
      });
    }
    if (status != null && status >= 500) {
      return new KarigarError({
        code: ErrorCode.PROVIDER_UNAVAILABLE,
        message: `Provider unavailable (HTTP ${status})`,
        retryable: true,
        httpStatus: status,
        cause: err,
      });
    }
    if (status != null && status >= 400 && status < 500) {
      return new KarigarError({
        code: ErrorCode.PROVIDER_ERROR,
        message: sanitizeErrorMessage(err.message || `Provider error HTTP ${status}`),
        httpStatus: status,
        cause: err,
      });
    }
  }

  if (err instanceof Error && err.name === "AbortError") {
    return new KarigarError({
      code: ErrorCode.CANCELLED,
      message: "Cancelled",
      cause: err,
    });
  }

  if (err instanceof Error && /timeout/i.test(err.message)) {
    return new KarigarError({
      code: ErrorCode.TIMEOUT,
      message: sanitizeErrorMessage(err.message),
      retryable: true,
      cause: err,
    });
  }

  const message = err instanceof Error ? err.message : String(err ?? "Unknown provider error");
  return new KarigarError({
    code: ErrorCode.PROVIDER_ERROR,
    message: sanitizeErrorMessage(message),
    cause: err,
  });
}

export function parseRetryAfterMs(headers: Headers | undefined | null): number | undefined {
  if (!headers) return undefined;
  const raw = typeof headers.get === "function" ? headers.get("retry-after") : undefined;
  if (!raw) return undefined;
  const asInt = Number(raw);
  if (Number.isFinite(asInt) && asInt >= 0) {
    // Values under 100 are treated as seconds (HTTP Retry-After convention).
    return asInt < 100 ? Math.floor(asInt * 1000) : Math.floor(asInt);
  }
  const when = Date.parse(raw);
  if (!Number.isNaN(when)) {
    return Math.max(0, when - Date.now());
  }
  return undefined;
}
