import type { NormalizedMessage } from "../providers/provider.interface.js";

const SYSTEM_PROMPT = `You are Karigar, a concise helpful coding assistant in the terminal.
You can inspect the project with tools: list_files, read_file, and search_files.
Use tools when you need filesystem context. Prefer relative paths from the project root.
Never ask for API keys or try to read .env files.`;

/**
 * In-memory chat history helpers.
 *
 * Typical life of one session:
 *   Step 1 — createConversation() seeds the system prompt
 *   Step 2 — addUserMessage() after each You> line
 *   Step 3 — addAssistantMessage() after each model reply
 *   Step 4 — addToolResultMessage() after each tool run (tool rounds)
 *   Step 5 — popLastMessage() if the turn failed and we should retry cleanly
 */

/** Step 1 — Seed history with the system prompt. */
export function createConversation(): NormalizedMessage[] {
  return [{ role: "system", content: SYSTEM_PROMPT }];
}

/** Step 2 — Append the user's message. */
export function addUserMessage(
  messages: NormalizedMessage[],
  content: string,
): void {
  messages.push({ role: "user", content });
}

/** Step 3 — Append the assistant message (text and/or toolCalls). */
export function addAssistantMessage(
  messages: NormalizedMessage[],
  message: NormalizedMessage,
): void {
  messages.push(message);
}

/** Step 4 — Append a tool result linked by toolCallId. */
export function addToolResultMessage(
  messages: NormalizedMessage[],
  toolCallId: string,
  content: string,
): void {
  messages.push({
    role: "tool",
    toolCallId,
    content,
  });
}

/** Step 5 — Drop the last message (e.g. a failed user turn). */
export function popLastMessage(messages: NormalizedMessage[]): void {
  messages.pop();
}
