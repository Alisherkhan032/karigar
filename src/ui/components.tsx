import { Box, Text } from "ink";
import Spinner from "ink-spinner";
import type React from "react";
import type { BootstrappedSession } from "../core/session-bootstrap.js";
import { clampComposerDisplay } from "./paste.js";
import { theme } from "./theme.js";
import { flattenTranscript, sliceViewport, type TranscriptLine } from "./transcript.js";
import type { ApprovalState, UiMessage } from "./types.js";

export function Header({
  session,
  mode,
  sessionMode,
}: {
  session: BootstrappedSession;
  mode: "ready" | "busy" | "approve";
  sessionMode: "plan" | "agent";
}): React.ReactElement {
  const badge = mode === "busy" ? "working" : mode === "approve" ? "approve" : "ready";
  const badgeColor = mode === "busy" ? theme.accent : mode === "approve" ? theme.warn : theme.user;
  const modeBg = sessionMode === "plan" ? theme.warn : theme.accent;

  return (
    <Box justifyContent="space-between" flexShrink={0} height={1}>
      <Text>
        <Text bold color={theme.brand}>
          ◆ Karigar
        </Text>
        <Text color={theme.faint}> </Text>
        <Text bold color={theme.onAccent} backgroundColor={modeBg}>
          {` ${sessionMode.toUpperCase()} `}
        </Text>
        <Text color={theme.faint}> · </Text>
        <Text color={theme.muted}>{session.projectContext.name ?? "project"}</Text>
      </Text>
      <Text>
        <Text color={theme.faint}>{shortModel(session.model)}</Text>
        <Text color={theme.faint}> </Text>
        <Text bold color={badgeColor}>
          ● {badge}
        </Text>
      </Text>
    </Box>
  );
}

/**
 * Fixed-height scrollable transcript.
 * Exactly `maxLines` rows — never overflows (prevents Ink paint merging).
 * scrollOffset 0 = follow latest; higher = scrolled into older history.
 */
export function TranscriptPane({
  messages,
  streamingId,
  tools,
  maxLines,
  width,
  scrollOffset,
}: {
  messages: UiMessage[];
  streamingId: string | null;
  tools: string[];
  maxLines: number;
  width: number;
  scrollOffset: number;
}): React.ReactElement {
  const contentHeight = Math.max(1, maxLines - 1);

  const all = flattenTranscript(messages, {
    width: Math.max(20, width - 4),
    streamingId,
    tools,
  });
  const { visible, older, newer } = sliceViewport(all, contentHeight, scrollOffset);
  const rows = padLines(visible, contentHeight);
  const hasScroll = older > 0 || newer > 0;

  return (
    <Box flexDirection="column" height={maxLines} overflow="hidden" flexShrink={0}>
      <Text color={theme.faint}>
        {hasScroll
          ? `${older > 0 ? `↑ ${older} older` : "         "}   ${newer > 0 ? `${newer} newer ↓` : ""}`
          : " "}
      </Text>
      {rows.map((line, i) => (
        <Text key={i} color={line.color} bold={line.bold}>
          {line.text.length === 0 ? " " : line.text}
        </Text>
      ))}
    </Box>
  );
}

function padLines(lines: TranscriptLine[], height: number): TranscriptLine[] {
  const rows = lines.slice(0, height);
  while (rows.length < height) {
    rows.push({ text: "", color: theme.faint });
  }
  return rows;
}

export function Composer({
  value,
  busy,
  sessionMode,
  width,
}: {
  value: string;
  busy: boolean;
  sessionMode: "plan" | "agent";
  /** Terminal columns — used to keep the value inside the box. */
  width: number;
}): React.ReactElement {
  const modeBg = sessionMode === "plan" ? theme.warn : theme.accent;
  // border(2) + paddingX(2) + " mode "(len+2) + " ❯ "(3) + cursor(1)
  const prefix = sessionMode.length + 2 + 3 + 1;
  const maxValueChars = Math.max(8, width - 6 - prefix);
  const shown = clampComposerDisplay(value, maxValueChars);

  return (
    <Box
      borderStyle="round"
      borderColor={busy ? theme.faint : theme.borderFocus}
      paddingX={1}
      flexShrink={0}
      height={3}
      width={Math.max(20, width - 2)}
      overflow="hidden"
    >
      {busy ? (
        <Text wrap="truncate">
          <Text bold color={theme.onAccent} backgroundColor={modeBg}>
            {` ${sessionMode} `}
          </Text>
          <Text color={theme.faint}> </Text>
          <Text color={theme.accent}>
            <Spinner type="dots" />
          </Text>
          <Text color={theme.muted}> crafting… </Text>
          <Text color={theme.faint}>esc cancel · ↑↓ scroll</Text>
        </Text>
      ) : (
        <Text wrap="truncate">
          <Text bold color={theme.onAccent} backgroundColor={modeBg}>
            {` ${sessionMode} `}
          </Text>
          <Text bold color={theme.brand}>
            {" ❯ "}
          </Text>
          <Text color={theme.assistant}>{shown}</Text>
          <Text color={theme.brand}>█</Text>
        </Text>
      )}
    </Box>
  );
}

/** Slash command picker — fixed 4 rows so the dock layout stays stable. */
export function SlashMenu({
  items,
  selected,
  currentMode,
  width,
}: {
  items: { command: string; title: string; description: string; id: string }[];
  selected: number;
  currentMode: "plan" | "agent";
  width: number;
}): React.ReactElement {
  const col = Math.max(24, width - 6);
  const rows = items.slice(0, 2);
  while (rows.length < 2) {
    rows.push({
      command: "",
      title: " ",
      description: " ",
      id: `pad-${rows.length}`,
    });
  }

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={theme.border}
      paddingX={1}
      height={4}
      overflow="hidden"
      flexShrink={0}
    >
      {rows.map((item, i) => {
        if (!item.command) {
          return (
            <Text key={item.id} color={theme.faint}>
              {" "}
            </Text>
          );
        }
        const active = i === selected;
        const isCurrent = item.id === currentMode;
        const line = clampLine(
          `${item.command}  ${item.description}${isCurrent ? "  · current" : ""}`,
          col,
        );
        return (
          <Text
            key={item.id}
            color={active ? theme.brand : theme.muted}
            bold={active}
            backgroundColor={active ? theme.panel : undefined}
          >
            {active ? `› ${line}` : `  ${line}`}
          </Text>
        );
      })}
    </Box>
  );
}

/** Fixed-height approval dock — never grows with diffs (that was blowing the layout). */
export function ApprovalPanel({
  approval,
  width,
}: {
  approval: ApprovalState;
  width: number;
}): React.ReactElement {
  const col = Math.max(24, width - 6);
  const summary = clampLine(approval.summary, col);
  const preview = (approval.detail ?? "")
    .split("\n")
    .map((l) => clampLine(l, col))
    .filter((l) => l.trim().length > 0)
    .slice(0, 3);
  while (preview.length < 3) preview.push(" ");

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={theme.borderApprove}
      paddingX={1}
      height={7}
      overflow="hidden"
      flexShrink={0}
    >
      <Text bold color={theme.warn}>
        needs your OK — press y or n
      </Text>
      <Text color={theme.assistant}>{summary}</Text>
      {preview.map((line, i) => (
        <Text key={i} color={theme.muted}>
          {line}
        </Text>
      ))}
      <Text>
        <Text backgroundColor={theme.user} color="#1a1a1a" bold>
          {" y "}
        </Text>
        <Text color={theme.muted}> approve </Text>
        <Text backgroundColor={theme.danger} color="#1a1a1a" bold>
          {" n "}
        </Text>
        <Text color={theme.muted}> reject</Text>
      </Text>
    </Box>
  );
}

function clampLine(text: string, width: number): string {
  const t = text.replace(/\t/g, " ");
  if (t.length <= width) return t.length === 0 ? " " : t;
  return `${t.slice(0, Math.max(1, width - 1))}…`;
}

export function StatusBar({ text, hints }: { text: string; hints: string }): React.ReactElement {
  return (
    <Box justifyContent="space-between" flexShrink={0} height={1}>
      <Text color={theme.muted}>{text}</Text>
      <Text color={theme.faint}>{hints}</Text>
    </Box>
  );
}

function shortModel(model: string): string {
  const slash = model.lastIndexOf("/");
  return slash >= 0 ? model.slice(slash + 1) : model;
}
