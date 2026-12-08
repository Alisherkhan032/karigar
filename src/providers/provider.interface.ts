/** Provider-independent chat / tool-calling types. */

export interface NormalizedToolCall {
  id: string;
  name: string;
  /** Raw JSON object string from the model (validated later by Zod). */
  arguments: string;
}

export interface NormalizedMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  /** Present on assistant messages that request tools. */
  toolCalls?: NormalizedToolCall[];
  /** Present on tool-result messages. */
  toolCallId?: string;
}

/** JSON Schema fragment sent to the LLM for a tool. */
export interface NormalizedToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatRequest {
  model: string;
  messages: NormalizedMessage[];
  tools?: NormalizedToolDefinition[];
  /** Optional abort for the provider HTTP/stream call. */
  signal?: AbortSignal;
}

export type FinishReason = "stop" | "tool_calls" | "length" | "other";

/** Normalized assistant turn after a provider call. */
export interface ChatResponse {
  message: NormalizedMessage;
  finishReason: FinishReason;
}

/**
 * LLM backend. Streaming writes text tokens via `onText`;
 * tool-call payloads are only on the final `ChatResponse`.
 */
export interface LLMProvider {
  chat(request: ChatRequest, onText?: (chunk: string) => void): Promise<ChatResponse>;
}
