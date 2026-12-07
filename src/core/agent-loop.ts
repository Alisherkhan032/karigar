import type {
  LLMProvider,
  NormalizedMessage,
} from "../providers/provider.interface.js";
import type { ToolRegistry } from "../tools/registry.js";
import {
  addAssistantMessage,
  addToolResultMessage,
} from "./conversation.js";
import { executeToolCalls } from "./tool-executor.js";

export interface AgentLoopOptions {
  /** Max LLM↔tool rounds per user turn. Default: 10. */
  maxIterations?: number;
  /** Per-tool timeout in ms. Default: 30_000. */
  toolTimeoutMs?: number;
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
  | { status: "provider_error"; iterations: number; error: string };

/**
 * Provider-independent agent loop.
 *
 * Step 1 — Send history + tool defs to the provider (stream text via onText)
 * Step 2 — Append the assistant message
 * Step 3 — If no tool calls, done (final response)
 * Step 4 — Execute tool batch (concurrent when safe) and append results
 * Step 5 — Repeat until final reply, max iterations, cancel, or provider error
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
  const tools = registry.definitions();

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    if (options.signal?.aborted) {
      return { status: "cancelled", iterations: iteration };
    }

    options.onRound?.(iteration);

    let response;
    try {
      // Step 1 — Send history + tool defs; stream content tokens only
      response = await provider.chat(
        { model, messages, tools },
        options.onText,
      );
    } catch (err) {
      if (options.signal?.aborted || isAbortError(err)) {
        return { status: "cancelled", iterations: iteration };
      }
      const error = err instanceof Error ? err.message : String(err);
      return { status: "provider_error", iterations: iteration, error };
    }

    // Step 2 — Append the assistant message (text and/or toolCalls)
    addAssistantMessage(messages, response.message);

    // Step 3 — If no tool calls, done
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

    // Step 4 — Execute tools; failures become structured results (no auto-retry)
    const results = await executeToolCalls(registry, calls, {
      timeoutMs: toolTimeoutMs,
      signal: options.signal,
    });

    for (const result of results) {
      addToolResultMessage(messages, result.toolCallId, result.content);
    }

    if (options.signal?.aborted) {
      return { status: "cancelled", iterations: iteration };
    }
    // Step 5 — loop
  }

  return { status: "max_iterations", iterations: maxIterations };
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}
