import OpenAI from "openai";
import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "openai/resources/chat/completions";
import { ErrorCode } from "../errors/codes.js";
import { KarigarError } from "../errors/karigar-error.js";
import { logError } from "../errors/log.js";
import { withRetry } from "../utils/retry.js";
import { mapProviderError } from "./map-provider-error.js";
import type {
  ChatRequest,
  ChatResponse,
  FinishReason,
  LLMProvider,
  NormalizedMessage,
  NormalizedToolCall,
} from "./provider.interface.js";

export interface OpenRouterProviderOptions {
  maxRetries?: number;
  retryBaseDelayMs?: number;
  requestTimeoutMs?: number;
}

/**
 * OpenRouter via the OpenAI SDK — all OpenAI-shaped conversion stays here.
 *
 * Retries are bounded here only (not in the agent loop).
 */
export class OpenRouterProvider implements LLMProvider {
  private readonly client: OpenAI;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly requestTimeoutMs: number;

  constructor(apiKey: string, baseURL: string, options: OpenRouterProviderOptions = {}) {
    this.client = new OpenAI({ apiKey, baseURL });
    this.maxRetries = options.maxRetries ?? 3;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 500;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 60_000;
  }

  async chat(request: ChatRequest, onText?: (chunk: string) => void): Promise<ChatResponse> {
    return withRetry(() => this.chatOnce(request, onText), {
      maxAttempts: this.maxRetries,
      baseDelayMs: this.retryBaseDelayMs,
      signal: request.signal,
      shouldRetry: (err) => KarigarError.is(err) && err.retryable,
      onRetry: ({ attempt, delayMs, error }) => {
        const code = KarigarError.is(error) ? error.code : "PROVIDER_ERROR";
        logError("provider-retry", error, {
          attempt,
          delayMs,
          code,
        });
      },
    });
  }

  private async chatOnce(
    request: ChatRequest,
    onText?: (chunk: string) => void,
  ): Promise<ChatResponse> {
    const signal = combineSignals(
      request.signal,
      this.requestTimeoutMs > 0 ? AbortSignal.timeout(this.requestTimeoutMs) : undefined,
    );

    try {
      const stream = await this.client.chat.completions.create(
        {
          model: request.model,
          messages: request.messages.map(toOpenAIMessage),
          tools: request.tools?.map(toOpenAITool),
          stream: true,
        },
        signal ? { signal } : undefined,
      );

      let content = "";
      const toolAcc = new Map<number, { id: string; name: string; arguments: string }>();
      let finishReason: FinishReason = "other";
      let sawChunk = false;

      for await (const chunk of stream) {
        if (signal?.aborted) {
          throw new KarigarError({
            code: ErrorCode.CANCELLED,
            message: "Cancelled",
          });
        }
        sawChunk = true;
        const choice = chunk.choices[0];
        if (!choice) continue;

        const delta = choice.delta;

        if (delta.content) {
          content += delta.content;
          onText?.(delta.content);
        }

        if (delta.tool_calls) {
          for (const part of delta.tool_calls) {
            const current = toolAcc.get(part.index) ?? {
              id: "",
              name: "",
              arguments: "",
            };
            if (part.id) current.id = part.id;
            if (part.function?.name) current.name += part.function.name;
            if (part.function?.arguments) {
              current.arguments += part.function.arguments;
            }
            toolAcc.set(part.index, current);
          }
        }

        if (choice.finish_reason) {
          finishReason = mapFinishReason(choice.finish_reason);
        }
      }

      if (!sawChunk) {
        throw new KarigarError({
          code: ErrorCode.PROVIDER_BAD_RESPONSE,
          message: "Provider returned an empty stream",
        });
      }

      const toolCalls: NormalizedToolCall[] = [...toolAcc.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, t]) => ({
          id: t.id,
          name: t.name,
          arguments: t.arguments,
        }));

      if (toolCalls.length > 0 && finishReason === "other") {
        finishReason = "tool_calls";
      }

      const message: NormalizedMessage = {
        role: "assistant",
        content: content.length > 0 ? content : null,
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
      };

      return { message, finishReason };
    } catch (err) {
      throw mapProviderError(err);
    }
  }
}

function combineSignals(a?: AbortSignal, b?: AbortSignal): AbortSignal | undefined {
  if (!a && !b) return undefined;
  if (a && !b) return a;
  if (b && !a) return b;
  if (!a || !b) return undefined;
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([a, b]);
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (a?.aborted || b?.aborted) {
    controller.abort();
    return controller.signal;
  }
  a?.addEventListener("abort", onAbort, { once: true });
  b?.addEventListener("abort", onAbort, { once: true });
  return controller.signal;
}

function toOpenAITool(tool: NonNullable<ChatRequest["tools"]>[number]): ChatCompletionTool {
  return {
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  };
}

function toOpenAIMessage(msg: NormalizedMessage): ChatCompletionMessageParam {
  if (msg.role === "tool") {
    return {
      role: "tool",
      tool_call_id: msg.toolCallId ?? "",
      content: msg.content ?? "",
    };
  }

  if (msg.role === "assistant" && msg.toolCalls?.length) {
    return {
      role: "assistant",
      content: msg.content,
      tool_calls: msg.toolCalls.map((tc) => ({
        id: tc.id,
        type: "function" as const,
        function: {
          name: tc.name,
          arguments: tc.arguments,
        },
      })),
    };
  }

  return {
    role: msg.role,
    content: msg.content ?? "",
  };
}

function mapFinishReason(reason: string): FinishReason {
  if (reason === "stop") return "stop";
  if (reason === "tool_calls") return "tool_calls";
  if (reason === "length") return "length";
  return "other";
}
