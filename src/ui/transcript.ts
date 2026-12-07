import type { UiMessage } from "./types.js";
import { theme } from "./theme.js";

export type TranscriptLine = {
  text: string;
  color: string;
  bold?: boolean;
};

/** Soft-wrap a string to terminal columns (no Ink wrap — keeps scroll math exact). */
export function wrapText(text: string, width: number): string[] {
  const w = Math.max(8, width);
  if (text.length === 0) return [""];
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    if (paragraph.length === 0) {
      out.push("");
      continue;
    }
    let rest = paragraph;
    while (rest.length > w) {
      let breakAt = rest.lastIndexOf(" ", w);
      if (breakAt < w / 2) breakAt = w;
      out.push(rest.slice(0, breakAt));
      rest = rest.slice(breakAt).replace(/^\s+/, "");
    }
    out.push(rest);
  }
  return out;
}

function stripMd(src: string): string {
  return src
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/```\w*\n?/g, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/^\s*\d+\.\s+/gm, "• ");
}

/** Flatten the full chat into fixed rows for a scrollable viewport. */
export function flattenTranscript(
  messages: UiMessage[],
  opts: {
    width: number;
    streamingId?: string | null;
    tools?: string[];
  },
): TranscriptLine[] {
  const width = opts.width;
  const lines: TranscriptLine[] = [];

  for (const message of messages) {
    lines.push(...messageToLines(message, width, opts.streamingId === message.id));
    lines.push({ text: "", color: theme.faint });
  }

  for (const tool of (opts.tools ?? []).slice(-5)) {
    lines.push({ text: `▸ ${tool}`, color: theme.tool });
  }

  // Drop trailing blank
  while (lines.length > 0 && lines[lines.length - 1]?.text === "") {
    lines.pop();
  }
  return lines;
}

function messageToLines(
  message: UiMessage,
  width: number,
  streaming: boolean,
): TranscriptLine[] {
  if (message.role === "status") {
    return wrapText(`⚠ ${message.text}`, width).map((text) => ({
      text,
      color: theme.danger,
    }));
  }

  if (message.role === "system") {
    return wrapText(message.text, width).map((text) => ({
      text,
      color: theme.muted,
    }));
  }

  const isUser = message.role === "user";
  const label = isUser ? "› you" : "karigar";
  const labelColor = isUser ? theme.user : theme.brand;
  const bodyColor = isUser ? theme.user : theme.assistant;
  const raw = message.text || (isUser ? "" : "…");
  const plain = stripMd(raw);
  const body = wrapText(plain, width).map((text, i, arr) => ({
    text: streaming && i === arr.length - 1 ? `${text}█` : text,
    color: bodyColor,
  }));

  return [{ text: label, color: labelColor, bold: true }, ...body];
}

/**
 * Slice a window of lines.
 * scrollOffset 0 = pinned to bottom (latest).
 * Higher offset = scrolled up into history.
 */
export function sliceViewport(
  lines: TranscriptLine[],
  maxLines: number,
  scrollOffset: number,
): {
  visible: TranscriptLine[];
  offset: number;
  maxOffset: number;
  older: number;
  newer: number;
} {
  const height = Math.max(1, maxLines);
  const maxOffset = Math.max(0, lines.length - height);
  const offset = Math.min(Math.max(0, scrollOffset), maxOffset);
  const end = lines.length - offset;
  const start = Math.max(0, end - height);
  return {
    visible: lines.slice(start, end),
    offset,
    maxOffset,
    older: start,
    newer: offset,
  };
}
