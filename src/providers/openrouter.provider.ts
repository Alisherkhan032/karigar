import OpenAI from "openai";
import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "openai/resources/chat/completions";
import type {
  ChatRequest,
  ChatResponse,
  FinishReason,
  LLMProvider,
  NormalizedMessage,
  NormalizedToolCall,
} from "./provider.interface.js";

/**
 * OpenRouter via the OpenAI SDK — all OpenAI-shaped conversion stays here.
 *
 * chat() flow:
 *   Step 1 — Convert our messages/tools to OpenAI shapes
 *   Step 2 — Start a streamed completion against OpenRouter
 *   Step 3 — Stream text chunks to the caller (terminal)
 *   Step 4 — Accumulate tool-call fragments from the stream
 *   Step 5 — Normalize into ChatResponse for the rest of Karigar
 */
export class OpenRouterProvider implements LLMProvider {
  private readonly client: OpenAI;

  constructor(apiKey: string, baseURL: string) {
    // Step 0 — Point the OpenAI SDK at OpenRouter
    this.client = new OpenAI({ apiKey, baseURL });
  }

  async chat(
    request: ChatRequest,
    onText?: (chunk: string) => void,
  ): Promise<ChatResponse> {
    // Step 1 — Convert our messages/tools to OpenAI shapes
    // Step 2 — Start a streamed completion against OpenRouter
    const stream = await this.client.chat.completions.create({
      model: request.model,
      messages: request.messages.map(toOpenAIMessage),
      tools: request.tools?.map(toOpenAITool),
      stream: true,
    });

    let content = "";
    const toolAcc = new Map<
      number,
      { id: string; name: string; arguments: string }
    >();
    let finishReason: FinishReason = "other";

    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      if (!choice) continue;

      const delta = choice.delta;

      // Step 3 — Stream text chunks to the caller (terminal)
      if (delta.content) {
        content += delta.content;
        onText?.(delta.content);
      }

      // Step 4 — Accumulate tool-call fragments from the stream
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

    // Step 5 — Normalize into ChatResponse for the rest of Karigar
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
  }
}

/** Helper for Step 1 — tool definition → OpenAI tool. */
function toOpenAITool(
  tool: NonNullable<ChatRequest["tools"]>[number],
): ChatCompletionTool {
  return {
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  };
}

/** Helper for Step 1 — normalized message → OpenAI message. */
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
