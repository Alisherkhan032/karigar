import { KarigarError } from "../errors/karigar-error.js";

export interface RetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs?: number;
  /** Overall deadline for the whole retry loop (optional). */
  timeoutMs?: number;
  signal?: AbortSignal;
  shouldRetry?: (err: unknown, attempt: number) => boolean;
  onRetry?: (info: { attempt: number; delayMs: number; error: unknown }) => void;
  /** Injected for tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
}

/**
 * Exponential backoff with full jitter. Honors KarigarError.retryAfterMs.
 * Does not nest; callers should invoke once at the outermost retry boundary.
 */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts);
  const baseDelayMs = Math.max(0, options.baseDelayMs);
  const maxDelayMs = options.maxDelayMs ?? 30_000;
  const sleep = options.sleep ?? sleepMs;
  const random = options.random ?? Math.random;
  const started = Date.now();

  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (options.signal?.aborted) {
      throw new KarigarError({
        code: "CANCELLED",
        message: "Cancelled",
      });
    }
    if (options.timeoutMs && options.timeoutMs > 0 && Date.now() - started >= options.timeoutMs) {
      throw new KarigarError({
        code: "TIMEOUT",
        message: `Retry budget exhausted after ${options.timeoutMs}ms`,
        retryable: false,
        cause: lastError,
      });
    }

    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      const retryable = options.shouldRetry?.(err, attempt) ?? defaultShouldRetry(err);
      const isLast = attempt >= maxAttempts;
      if (!retryable || isLast) throw err;

      const retryAfter = KarigarError.is(err) && err.retryAfterMs != null ? err.retryAfterMs : null;
      const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jittered = Math.floor(random() * (exp + 1));
      const delayMs = retryAfter != null ? Math.max(retryAfter, jittered) : jittered;

      options.onRetry?.({ attempt, delayMs, error: err });
      await sleep(delayMs, options.signal);
    }
  }

  throw lastError;
}

function defaultShouldRetry(err: unknown): boolean {
  return KarigarError.is(err) && err.retryable;
}

function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new KarigarError({ code: "CANCELLED", message: "Cancelled" }));
      return;
    }
    const timer = setTimeout(resolve, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new KarigarError({ code: "CANCELLED", message: "Cancelled" }));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
