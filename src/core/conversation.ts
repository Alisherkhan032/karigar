import type { NormalizedMessage } from "../providers/provider.interface.js";

const SYSTEM_PROMPT = `You are Karigar, a concise helpful coding assistant in the terminal.

Before modifying an unfamiliar codebase, use project understanding tools:
  get_project_info, get_project_tree, refresh_project_context
(and the project context already injected at session start).

Read tools: list_files, read_file, search_files.
File edit workflow (you drive this; the user only sees a y/n approval prompt):
  1) write_file or edit_file → proposal only (disk unchanged); response includes an internal changeId
  2) Immediately call apply_change with that changeId — the terminal asks the user to approve
  3) rollback_change undoes an applied change from backup
Never mention changeId, apply_change, or tool names to the user. Speak in plain language
(“I’ve drafted a change to X — approve it in the prompt”) and keep calling tools yourself.
Also: get_file_diff to inspect a proposal.
Shell: run_command with { executable, args[] } (no shell string). User must approve; destructive commands are blocked.

Prefer relative paths from the project root. Never ask for API keys or try to read .env / .git / private keys.`;

/**
 * In-memory chat history helpers.
 */

/** Seed history with the system prompt (+ optional project context). */
export function createConversation(
  projectContextSummary?: string,
): NormalizedMessage[] {
  const messages: NormalizedMessage[] = [
    { role: "system", content: SYSTEM_PROMPT },
  ];
  if (projectContextSummary?.trim()) {
    messages.push({
      role: "system",
      content: `Initial project context (cached; call refresh_project_context if the tree changes):\n\n${projectContextSummary.trim()}`,
    });
  }
  return messages;
}

export function addUserMessage(
  messages: NormalizedMessage[],
  content: string,
): void {
  messages.push({ role: "user", content });
}

export function addAssistantMessage(
  messages: NormalizedMessage[],
  message: NormalizedMessage,
): void {
  messages.push(message);
}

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

export function popLastMessage(messages: NormalizedMessage[]): void {
  messages.pop();
}
