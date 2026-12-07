import type { NormalizedMessage } from "../providers/provider.interface.js";

const SYSTEM_PROMPT = `You are Karigar, a concise helpful coding assistant in the terminal.

Read tools: list_files, read_file, search_files.
File edit workflow (never silent):
  1) write_file or edit_file → returns changeId + diff (proposal only; disk unchanged)
  2) apply_change with that changeId → user must approve in the terminal
  3) rollback_change to undo an applied change from backup
Also: get_file_diff to inspect a proposal.
Shell: run_command with { executable, args[] } (no shell string). User must approve; destructive commands are blocked.

Prefer relative paths from the project root. Never ask for API keys or try to read .env / .git / private keys.`;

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
