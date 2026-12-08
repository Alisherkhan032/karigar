import { KarigarError } from "../errors/karigar-error.js";
import { errorCodeFromToolContent, formatKarigarError } from "../errors/tool-payload.js";
import type {
  ChatResponse,
  LLMProvider,
  NormalizedMessage,
  NormalizedToolCall,
} from "../providers/provider.interface.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { SessionMode } from "../tools/session-context.js";
import { addAssistantMessage, addToolResultMessage } from "./conversation.js";
import { executeToolCalls, type ToolExecutionResult } from "./tool-executor.js";

export interface AgentLoopOptions {
  /** Max LLM↔tool rounds per user turn. Default: 10. */
  maxIterations?: number;
  /** Per-tool timeout in ms. Default: 30_000. */
  toolTimeoutMs?: number;
  /**
   * Stop if the same tool+args+error.code fails this many times in a turn.
   * Default: 3.
   */
  identicalFailureLimit?: number;
  /** Session mode for plan-mode mutator blocking. Default: agent. */
  mode?: SessionMode;
  /** Abort between rounds / before tool batches. */
  signal?: AbortSignal;
  /**
   * Stream assistant text tokens.
   * Tool-call argument JSON never flows through this (provider only emits content).
   */
  onText?: (chunk: string) => void;
  /** Fired when a tool starts (for UI). */
  onToolStart?: (name: string) => void;
  /** Fired at the start of each LLM round (1-based). */
  onRound?: (iteration: number) => void;
}

export type AgentLoopResult =
  | { status: "completed"; iterations: number }
  | { status: "max_iterations"; iterations: number }
  | { status: "cancelled"; iterations: number }
  | { status: "unsafe_loop"; iterations: number; error: string }
  | { status: "provider_error"; iterations: number; error: string };

/**
 * Provider-independent agent loop.
 *
 * Tool failures are returned to the LLM (no auto-retry). Provider retries
 * live inside the provider. Identical repeated tool failures trip a breaker.
 */
export async function runAgentLoop(
  provider: LLMProvider,
  model: string,
  messages: NormalizedMessage[],
  registry: ToolRegistry,
  options: AgentLoopOptions = {},
): Promise<AgentLoopResult> {
  const maxIterations = options.maxIterations ?? 10;
  const toolTimeoutMs = options.toolTimeoutMs ?? 30_000;
  const identicalFailureLimit = options.identicalFailureLimit ?? 3;
  const tools = registry.definitions();
  const failureCounts = new Map<string, number>();

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    if (options.signal?.aborted) {
      return { status: "cancelled", iterations: iteration };
    }

    options.onRound?.(iteration);

    let response: ChatResponse;
    try {
      response = await provider.chat(
        { model, messages, tools, signal: options.signal },
        options.onText,
      );
    } catch (err) {
      if (options.signal?.aborted || isAbortError(err)) {
        return { status: "cancelled", iterations: iteration };
      }
      const error = formatProviderError(err);
      return { status: "provider_error", iterations: iteration, error };
    }

    addAssistantMessage(messages, response.message);

    const calls = response.message.toolCalls;
    if (!calls?.length) {
      return { status: "completed", iterations: iteration };
    }

    if (options.signal?.aborted) {
      return { status: "cancelled", iterations: iteration };
    }

    for (const call of calls) {
      options.onToolStart?.(call.name);
    }

    // Failures become structured results — LLM may recover; we do not auto-retry
    const results = await executeToolCalls(registry, calls, {
      timeoutMs: toolTimeoutMs,
      signal: options.signal,
      mode: options.mode ?? "agent",
    });

    for (const result of results) {
      addToolResultMessage(messages, result.toolCallId, result.content);
    }

    const loopError = checkIdenticalFailures(calls, results, failureCounts, identicalFailureLimit);
    if (loopError) {
      return {
        status: "unsafe_loop",
        iterations: iteration,
        error: loopError,
      };
    }

    if (options.signal?.aborted) {
      return { status: "cancelled", iterations: iteration };
    }
  }

  return { status: "max_iterations", iterations: maxIterations };
}

function formatProviderError(err: unknown): string {
  if (KarigarError.is(err)) return formatKarigarError(err);
  if (err instanceof Error) return err.message;
  return String(err);
}

function isAbortError(err: unknown): boolean {
  if (KarigarError.is(err) && err.code === "CANCELLED") return true;
  return err instanceof Error && err.name === "AbortError";
}

function checkIdenticalFailures(
  calls: NormalizedToolCall[],
  results: ToolExecutionResult[],
  failureCounts: Map<string, number>,
  limit: number,
): string | null {
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const call = calls[i];
    if (!result || !call) continue;
    if (result.ok) continue;
    const code = errorCodeFromToolContent(result.content) ?? "UNKNOWN";
    const key = `${call.name}\0${call.arguments}\0${code}`;
    const next = (failureCounts.get(key) ?? 0) + 1;
    failureCounts.set(key, next);
    if (next >= limit) {
      return `Repeated identical tool failure (${call.name} / ${code}) ${next} times; stopping to avoid an infinite loop.`;
    }
  }
  return null;
}
