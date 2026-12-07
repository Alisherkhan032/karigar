import React from "react";
import { Box, Text } from "ink";
import { theme } from "./theme.js";

const CODE_BG = "#1A1F2B";
const CODE_FG = "#D4E5F7";
const INLINE_BG = "#2A3140";

/** Render markdown as Ink elements (headings, lists, code fences, emphasis). */
export function Markdown({
  text,
  color = theme.assistant,
}: {
  text: string;
  color?: string;
}): React.ReactElement {
  const blocks = splitBlocks(text);
  return (
    <Box flexDirection="column" gap={0}>
      {blocks.map((b, i) => (
        <Box key={i} marginBottom={b.type === "para" ? 0 : 0} flexDirection="column">
          <BlockView block={b} color={color} />
        </Box>
      ))}
    </Box>
  );
}

/** Stream-safe view: preserve newlines, no markdown (avoids fence thrash). */
export function PlainStream({
  text,
  color = theme.assistant,
  cursor,
}: {
  text: string;
  color?: string;
  cursor?: boolean;
}): React.ReactElement {
  const lines = text.length === 0 ? [""] : text.split("\n");
  return (
    <Box flexDirection="column">
      {lines.map((line, i) => (
        <Text key={i} color={color} wrap="wrap">
          {line.length === 0 ? " " : line}
          {cursor && i === lines.length - 1 ? (
            <Text color={theme.brand}>█</Text>
          ) : null}
        </Text>
      ))}
    </Box>
  );
}

type Block =
  | { type: "code"; lang: string; code: string }
  | { type: "heading"; level: number; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "quote"; text: string }
  | { type: "hr" }
  | { type: "para"; text: string };

function BlockView({
  block,
  color,
}: {
  block: Block;
  color: string;
}): React.ReactElement {
  switch (block.type) {
    case "code":
      return <CodeSnippet lang={block.lang} code={block.code} />;
    case "heading":
      return (
        <Box marginTop={1} marginBottom={0}>
          <Text bold color={theme.brand} wrap="wrap">
            {block.text}
          </Text>
        </Box>
      );
    case "list":
      return (
        <Box flexDirection="column" marginY={0}>
          {block.items.map((item, i) => (
            <Box key={i}>
              <Text color={theme.accent}>
                {block.ordered ? `${i + 1}. ` : "• "}
              </Text>
              <Box flexGrow={1}>
                <Inline text={item} color={color} />
              </Box>
            </Box>
          ))}
        </Box>
      );
    case "quote":
      return (
        <Box>
          <Text color={theme.faint}>│ </Text>
          <Inline text={block.text} color={theme.muted} />
        </Box>
      );
    case "hr":
      return <Text color={theme.faint}>────────</Text>;
    case "para":
      return (
        <Box marginBottom={1}>
          <Inline text={block.text} color={color} />
        </Box>
      );
  }
}

function CodeSnippet({
  lang,
  code,
}: {
  lang: string;
  code: string;
}): React.ReactElement {
  const lines = (code.replace(/\n$/, "") || " ").split("\n");
  const label = lang || "code";
  return (
    <Box
      flexDirection="column"
      marginY={1}
      borderStyle="single"
      borderColor={theme.tool}
      backgroundColor={CODE_BG}
      paddingX={1}
    >
      <Text bold color={theme.brand}>
        {`◀ ${label} `}
        <Text color={theme.faint}>{"─".repeat(Math.max(4, 24 - label.length))}</Text>
      </Text>
      {lines.map((line, i) => (
        <Text key={i} color={CODE_FG} wrap="truncate-end">
          <Text color={theme.faint}>{String(i + 1).padStart(2, " ")} │ </Text>
          {line.length === 0 ? " " : line}
        </Text>
      ))}
    </Box>
  );
}

function Inline({
  text,
  color,
}: {
  text: string;
  color: string;
}): React.ReactElement {
  const parts = tokenizeInline(text);
  return (
    <Text wrap="wrap">
      {parts.map((p, i) => {
        if (p.type === "text") {
          return (
            <Text key={i} color={color}>
              {p.value}
            </Text>
          );
        }
        if (p.type === "bold") {
          return (
            <Text key={i} bold color={color}>
              {p.value}
            </Text>
          );
        }
        if (p.type === "italic") {
          return (
            <Text key={i} italic color={color}>
              {p.value}
            </Text>
          );
        }
        if (p.type === "code") {
          return (
            <Text key={i} color={theme.tool} backgroundColor={INLINE_BG}>
              {` ${p.value} `}
            </Text>
          );
        }
        return (
          <Text key={i} color={theme.accent} underline>
            {p.value}
          </Text>
        );
      })}
    </Text>
  );
}

type InlinePart = {
  type: "text" | "bold" | "italic" | "code" | "link";
  value: string;
};

/** Split markdown into block-level chunks. */
export function splitBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";

    const fence = line.match(/^```(\w*)\s*$/);
    if (fence) {
      const lang = fence[1] ?? "";
      i += 1;
      const body: string[] = [];
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i] ?? "")) {
        body.push(lines[i] ?? "");
        i += 1;
      }
      // only consume closing fence if present (incomplete stream stays open)
      if (i < lines.length && /^\s*```\s*$/.test(lines[i] ?? "")) i += 1;
      blocks.push({ type: "code", lang, code: body.join("\n") });
      continue;
    }

    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      blocks.push({
        type: "heading",
        level: heading[1]!.length,
        text: heading[2]!.trim(),
      });
      i += 1;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const parts: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i] ?? "")) {
        parts.push((lines[i] ?? "").replace(/^\s*>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "quote", text: parts.join(" ") });
      continue;
    }

    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*([-*+]|\d+\.)\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    if (line.trim() === "") {
      i += 1;
      continue;
    }

    const parts: string[] = [];
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() !== "" &&
      !/^\s*```/.test(lines[i] ?? "") &&
      !/^(#{1,3})\s+/.test(lines[i] ?? "") &&
      !/^\s*([-*+]|\d+\.)\s+/.test(lines[i] ?? "") &&
      !/^\s*>\s?/.test(lines[i] ?? "") &&
      !/^\s*([-*_])\1{2,}\s*$/.test(lines[i] ?? "")
    ) {
      parts.push(lines[i] ?? "");
      i += 1;
    }
    blocks.push({ type: "para", text: parts.join(" ") });
  }

  return blocks.length > 0 ? blocks : [{ type: "para", text: "" }];
}

/** Inline lexer for **bold**, *italic*, `code`, [links](url). */
export function tokenizeInline(src: string): InlinePart[] {
  const parts: InlinePart[] = [];
  const re =
    /(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m.index > last) {
      parts.push({ type: "text", value: src.slice(last, m.index) });
    }
    const token = m[0]!;
    if (token.startsWith("**") || token.startsWith("__")) {
      parts.push({ type: "bold", value: token.slice(2, -2) });
    } else if (token.startsWith("`")) {
      parts.push({ type: "code", value: token.slice(1, -1) });
    } else if (token.startsWith("[")) {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      parts.push({ type: "link", value: link?.[1] ?? token });
    } else {
      parts.push({ type: "italic", value: token.slice(1, -1) });
    }
    last = m.index + token.length;
  }
  if (last < src.length) {
    parts.push({ type: "text", value: src.slice(last) });
  }
  return parts.length > 0 ? parts : [{ type: "text", value: src }];
}
