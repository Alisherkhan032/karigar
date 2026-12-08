import type { NormalizedMessage } from "../providers/provider.interface.js";
import type { SessionMode } from "../tools/session-context.js";

const SYSTEM_PROMPT_BASE = `You are Karigar, a concise helpful coding assistant in the terminal.

Before modifying an unfamiliar codebase, use project understanding tools:
  get_project_info, get_project_tree, refresh_project_context
(and the project context already injected at session start).

Read tools: list_files, read_file, search_files.
File edit workflow (you drive this):
  1) write_file or edit_file → proposal only (disk unchanged); response includes an internal changeId
  2) Immediately call apply_change with that changeId
  3) rollback_change undoes an applied change from backup
Never mention changeId, apply_change, or tool names to the user. Speak in plain language and keep calling tools yourself.
Also: get_file_diff to inspect a proposal.
Shell: run_command with { executable, args[] } (no shell string). Destructive commands are blocked.

Prefer relative paths from the project root. Never ask for API keys or try to read .env / .git / private keys.`;

const MODE_MARKER = "[karigar:session-mode]";

const AGENT_MODE_HINT = `${MODE_MARKER}
Session mode: agent.
File applies are auto-approved — after proposing, call apply_change immediately; do not ask the user to approve edits.
Shell commands (run_command) and rollback_change still need the user's y/n in the terminal.
The user can type /plan to switch to plan-only mode (no code changes).`;

const PLAN_MODE_HINT = `${MODE_MARKER}
Session mode: plan.
Do not call mutating tools (write_file, edit_file, apply_change, rollback_change, run_command).
Produce a concrete plan only. The user switches to agent mode with /agent when they want you to implement.`;

/**
 * In-memory chat history helpers.
 */

/** Seed history with the system prompt (+ optional project context). */
export function createConversation(
  projectContextSummary?: string,
  options: { mode?: SessionMode } = {},
): NormalizedMessage[] {
  const mode = options.mode ?? "agent";
  const messages: NormalizedMessage[] = [
    { role: "system", content: SYSTEM_PROMPT_BASE },
    { role: "system", content: modeHint(mode) },
  ];
  if (projectContextSummary?.trim()) {
    messages.push({
      role: "system",
      content: `Initial project context (cached; call refresh_project_context if the tree changes):\n\n${projectContextSummary.trim()}`,
    });
  }
  return messages;
}

/** Update or insert the session-mode system message after a /plan or /agent switch. */
export function setSessionModePrompt(messages: NormalizedMessage[], mode: SessionMode): void {
  const content = modeHint(mode);
  const idx = messages.findIndex(
    (m) => m.role === "system" && (m.content?.startsWith(MODE_MARKER) ?? false),
  );
  if (idx >= 0) {
    messages[idx] = { role: "system", content };
    return;
  }
  messages.splice(1, 0, { role: "system", content });
}

function modeHint(mode: SessionMode): string {
  return mode === "plan" ? PLAN_MODE_HINT : AGENT_MODE_HINT;
}

export function addUserMessage(messages: NormalizedMessage[], content: string): void {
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
