import { ErrorCode } from "./codes.js";
import { KarigarError } from "./karigar-error.js";
import { sanitizeErrorMessage } from "./sanitize.js";

/** Map thrown values (Node errno, known messages, KarigarError) into KarigarError. */
export function fromUnknownError(err: unknown): KarigarError {
  if (KarigarError.is(err)) return err;

  if (err && typeof err === "object" && "code" in err) {
    const nodeCode = String((err as { code?: unknown }).code);
    if (nodeCode === "ENOENT") {
      return new KarigarError({
        code: ErrorCode.FS_NOT_FOUND,
        message: messageOf(err) || "The requested file does not exist.",
        cause: err,
      });
    }
    if (nodeCode === "EACCES" || nodeCode === "EPERM") {
      return new KarigarError({
        code: ErrorCode.FS_PERMISSION,
        message: messageOf(err) || "Permission denied.",
        cause: err,
      });
    }
  }

  const message = messageOf(err);

  if (/timed out|timeout/i.test(message)) {
    return new KarigarError({
      code: ErrorCode.TIMEOUT,
      message,
      retryable: false,
      cause: err,
    });
  }
  if (/^cancelled$/i.test(message)) {
    return new KarigarError({
      code: ErrorCode.CANCELLED,
      message: "Cancelled",
      cause: err,
    });
  }
  if (/file not found|does not exist|ENOENT/i.test(message)) {
    return new KarigarError({
      code: ErrorCode.FS_NOT_FOUND,
      message: sanitizeErrorMessage(message),
      cause: err,
    });
  }
  if (/permission denied|EACCES|EPERM|not allowed/i.test(message)) {
    return new KarigarError({
      code: ErrorCode.FS_PERMISSION,
      message: sanitizeErrorMessage(message),
      cause: err,
    });
  }
  if (/changed on disk|refusing to overwrite|refusing rollback/i.test(message)) {
    return new KarigarError({
      code: ErrorCode.FS_CONFLICT,
      message: sanitizeErrorMessage(message),
      cause: err,
    });
  }
  if (/user rejected/i.test(message)) {
    return new KarigarError({
      code: ErrorCode.APPROVAL_REJECTED,
      message: sanitizeErrorMessage(message),
      cause: err,
    });
  }

  return new KarigarError({
    code: ErrorCode.INTERNAL,
    message: sanitizeErrorMessage(message || "Internal error"),
    cause: err,
  });
}

function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
