import { ErrorCode } from "../errors/codes.js";
import { KarigarError } from "../errors/karigar-error.js";
import { stringifyToolError, toToolErrorPayload } from "../errors/tool-payload.js";
import type { NormalizedToolCall } from "../providers/provider.interface.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { SessionMode } from "../tools/session-context.js";

export interface ToolExecutionResult {
  toolCallId: string;
  name: string;
  ok: boolean;
  /** JSON-serializable payload (or structured error). */
  content: string;
}

export interface ExecuteToolCallsOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  /** When plan, mutating tools are rejected without running. */
  mode?: SessionMode;
}

/**
 * Tools that mutate state (or propose/apply mutations) must not run beside
 * other tools in the same wave.
 */
const MUTATING_TOOLS = new Set<string>([
  "write_file",
  "edit_file",
  "apply_change",
  "rollback_change",
  "run_command",
]);

/**
 * Provider-independent executor. Never throws — failures become ok: false.
 *
 * executeToolCall() flow:
 *   Step 1 — Look up the tool in the registry
 *   Step 2 — Parse the model's argument JSON
 *   Step 3 — Validate args with the tool's Zod schema
 *   Step 4 — Run the tool handler (optional timeout)
 *   Step 5 — Return a structured result (success or error)
 */
export async function executeToolCall(
  registry: ToolRegistry,
  call: NormalizedToolCall,
  options: ExecuteToolCallsOptions = {},
): Promise<ToolExecutionResult> {
  if (options.signal?.aborted) {
    return fail(call, ErrorCode.CANCELLED, "Cancelled");
  }

  if (options.mode === "plan" && MUTATING_TOOLS.has(call.name)) {
    return fail(
      call,
      ErrorCode.PLAN_MODE,
      "Plan mode: mutating tools are disabled. Switch to agent mode with /agent.",
    );
  }

  // Step 1 — Look up the tool in the registry
  const tool = registry.get(call.name);
  if (!tool) {
    return fail(call, ErrorCode.TOOL_UNKNOWN, `Unknown tool: ${call.name}`);
  }

  // Step 2 — Parse the model's argument JSON
  let raw: unknown;
  try {
    raw = call.arguments.trim() === "" ? {} : JSON.parse(call.arguments);
  } catch {
    return fail(call, ErrorCode.TOOL_VALIDATION, "Invalid JSON in tool arguments", {
      arguments: call.arguments,
    });
  }

  // Step 3 — Validate args with the tool's Zod schema
  const parsed = tool.schema.safeParse(raw);
  if (!parsed.success) {
    return fail(call, ErrorCode.TOOL_VALIDATION, "Invalid tool arguments", parsed.error.flatten());
  }

  // Step 4 — Run the tool handler
  // Step 5 — Return a structured result (success or error)
  try {
    const result = await withTimeout(
      Promise.resolve(tool.execute(parsed.data)),
      options.timeoutMs,
      options.signal,
    );
    return {
      toolCallId: call.id,
      name: call.name,
      ok: true,
      content: JSON.stringify(result),
    };
  } catch (err) {
    return {
      toolCallId: call.id,
      name: call.name,
      ok: false,
      content: JSON.stringify(toToolErrorPayload(err)),
    };
  }
}

/**
 * Run a batch of tool calls.
 * Independent (non-mutating) calls run concurrently via Promise.allSettled.
 * Mutating tools get their own serial wave so they never overlap others.
 * Result order matches the original `calls` order; IDs are preserved.
 */
export async function executeToolCalls(
  registry: ToolRegistry,
  calls: NormalizedToolCall[],
  options: ExecuteToolCallsOptions = {},
): Promise<ToolExecutionResult[]> {
  const results: ToolExecutionResult[] = new Array(calls.length);
  const waves = partitionIntoWaves(calls);

  for (const wave of waves) {
    if (options.signal?.aborted) {
      for (const { index, call } of wave) {
        if (!results[index]) {
          results[index] = fail(call, ErrorCode.CANCELLED, "Cancelled");
        }
      }
      continue;
    }

    // allSettled: one tool failure must not discard sibling results
    const settled = await Promise.allSettled(
      wave.map(async ({ index, call }) => {
        const result = await executeToolCall(registry, call, options);
        return { index, result };
      }),
    );

    for (let i = 0; i < settled.length; i++) {
      const item = settled[i];
      const waveItem = wave[i];
      if (!item || !waveItem) continue;
      const { index, call } = waveItem;
      if (item.status === "fulfilled") {
        results[index] = item.value.result;
      } else {
        results[index] = {
          toolCallId: call.id,
          name: call.name,
          ok: false,
          content: JSON.stringify(toToolErrorPayload(item.reason)),
        };
      }
    }
  }

  return results;
}

/** Whether two tool calls must not run at the same time. */
export function toolsConflict(a: NormalizedToolCall, b: NormalizedToolCall): boolean {
  if (a === b) return false;
  return MUTATING_TOOLS.has(a.name) || MUTATING_TOOLS.has(b.name);
}

/**
 * Greedy waves: each wave is a maximal prefix of remaining calls that
 * pairwise do not conflict (so reads run together; a mutate stands alone).
 */
export function partitionIntoWaves(
  calls: NormalizedToolCall[],
): { index: number; call: NormalizedToolCall }[][] {
  const remaining = calls.map((call, index) => ({ index, call }));
  const waves: { index: number; call: NormalizedToolCall }[][] = [];

  while (remaining.length > 0) {
    const wave: { index: number; call: NormalizedToolCall }[] = [];
    const nextRemaining: typeof remaining = [];

    for (const item of remaining) {
      const conflictsWithWave = wave.some((w) => toolsConflict(w.call, item.call));
      if (!conflictsWithWave) {
        wave.push(item);
      } else {
        nextRemaining.push(item);
      }
    }

    waves.push(wave);
    remaining.length = 0;
    remaining.push(...nextRemaining);
  }

  return waves;
}

function fail(
  call: NormalizedToolCall,
  code: (typeof ErrorCode)[keyof typeof ErrorCode],
  message: string,
  details?: unknown,
): ToolExecutionResult {
  return {
    toolCallId: call.id,
    name: call.name,
    ok: false,
    content: stringifyToolError(code, message, details),
  };
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number | undefined,
  signal?: AbortSignal,
): Promise<T> {
  if (!timeoutMs || timeoutMs <= 0) {
    return promise;
  }

  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new KarigarError({
          code: ErrorCode.TIMEOUT,
          message: `Tool timed out after ${timeoutMs}ms`,
        }),
      );
    }, timeoutMs);

    const onAbort = () => {
      clearTimeout(timer);
      reject(
        new KarigarError({
          code: ErrorCode.CANCELLED,
          message: "Cancelled",
        }),
      );
    };

    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        reject(
          new KarigarError({
            code: ErrorCode.CANCELLED,
            message: "Cancelled",
          }),
        );
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    promise.then(
      (value) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}
