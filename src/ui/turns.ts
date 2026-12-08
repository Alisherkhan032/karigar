import type { UiMessage } from "./types.js";

/** Messages from the last user message onward (or last system blurb if none). */
export function currentTurn(messages: UiMessage[]): UiMessage[] {
  let lastUser = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") {
      lastUser = i;
      break;
    }
  }
  if (lastUser < 0) {
    return messages.filter((m) => m.role === "system").slice(-1);
  }
  return messages.slice(lastUser);
}

/** One turn = user + following assistant/status until next user (system kept on first). */
export function groupTurns(messages: UiMessage[]): UiMessage[][] {
  if (messages.length === 0) return [];

  const userIdx: number[] = [];
  for (let i = 0; i < messages.length; i++) {
    if (messages[i]?.role === "user") userIdx.push(i);
  }

  if (userIdx.length === 0) {
    return [messages];
  }

  const turns: UiMessage[][] = [];
  for (let t = 0; t < userIdx.length; t++) {
    const start = userIdx[t];
    if (start === undefined) continue;
    const next = userIdx[t + 1];
    const end = next !== undefined ? next : messages.length;
    const chunk = messages.slice(start, end);
    if (t === 0 && start > 0) {
      turns.push([...messages.slice(0, start), ...chunk]);
    } else {
      turns.push(chunk);
    }
  }
  return turns;
}
