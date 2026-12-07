import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, useApp, useInput } from "ink";
import type { BootstrappedSession } from "../core/session-bootstrap.js";
import { runAgentLoop } from "../core/agent-loop.js";
import {
  addUserMessage,
  popLastMessage,
} from "../core/conversation.js";
import {
  ApprovalPanel,
  Composer,
  Header,
  StatusBar,
  TranscriptPane,
} from "./components.js";
import { deletePreviousWord } from "./input-edit.js";
import { flattenTranscript, sliceViewport } from "./transcript.js";
import type { ApprovalState, UiMessage } from "./types.js";

interface Props {
  session: BootstrappedSession;
}

const HINTS = "↑↓/pgup scroll · ⌘⌫ clear · ctrl+c quit";
const READY = "ready";
const STREAM_FLUSH_MS = 80;
/** Fixed bottom dock (approval OR composer) so opening y/n never resizes the transcript. */
const DOCK = 8;
/** header(1) + gaps(2) + dock(8) */
const CHROME = 1 + 2 + DOCK;

let msgId = 0;
function nextId(): string {
  msgId += 1;
  return `m${msgId}`;
}

export function App({ session }: Props): React.ReactElement {
  const { exit } = useApp();
  const [rows, setRows] = useState(() => process.stdout.rows ?? 24);
  const [cols, setCols] = useState(() => process.stdout.columns ?? 80);

  useEffect(() => {
    const onResize = () => {
      setRows(process.stdout.rows ?? 24);
      setCols(process.stdout.columns ?? 80);
    };
    process.stdout.on("resize", onResize);
    return () => {
      process.stdout.off("resize", onResize);
    };
  }, []);

  const bodyLines = Math.max(6, rows - CHROME);

  const [messages, setMessages] = useState<UiMessage[]>([
    {
      id: nextId(),
      role: "system",
      text: `${session.projectContext.name ?? "project"} · ${session.stackSummary}\nEdits and shell need your approval. ↑↓ scrolls history.`,
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(READY);
  const [approval, setApproval] = useState<ApprovalState | null>(null);
  const [tools, setTools] = useState<string[]>([]);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  /** 0 = follow bottom; higher = scrolled up into older lines */
  const [scrollOffset, setScrollOffset] = useState(0);

  const sessionRef = useRef(session);
  sessionRef.current = session;
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  busyRef.current = busy;
  const approvalRef = useRef(approval);
  approvalRef.current = approval;
  const scrollRef = useRef(0);
  scrollRef.current = scrollOffset;

  const streamIdRef = useRef<string | null>(null);
  const streamBufRef = useRef("");
  const streamFlushRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const maxScroll = useMemo(() => {
    const lines = flattenTranscript(messages, {
      width: Math.max(20, cols - 4),
      streamingId,
      tools: busy ? tools : [],
    });
    const contentHeight = Math.max(1, bodyLines - 1);
    return sliceViewport(lines, contentHeight, 0).maxOffset;
  }, [messages, cols, streamingId, tools, busy, bodyLines]);

  const maxScrollRef = useRef(0);
  maxScrollRef.current = maxScroll;

  // Clamp offset if content shrinks
  useEffect(() => {
    if (scrollOffset > maxScroll) {
      setScrollOffset(maxScroll);
      scrollRef.current = maxScroll;
    }
  }, [maxScroll, scrollOffset]);

  const flushStream = useCallback(() => {
    streamFlushRef.current = null;
    const id = streamIdRef.current;
    const buf = streamBufRef.current;
    if (!id || !buf) return;
    streamBufRef.current = "";
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, text: m.text + buf } : m)),
    );
    // Follow stream only when pinned to bottom
    if (scrollRef.current === 0) setScrollOffset(0);
  }, []);

  const pushChunk = useCallback(
    (id: string, chunk: string) => {
      streamIdRef.current = id;
      streamBufRef.current += chunk;
      if (!streamFlushRef.current) {
        streamFlushRef.current = setTimeout(flushStream, STREAM_FLUSH_MS);
      }
    },
    [flushStream],
  );

  const append = useCallback((role: UiMessage["role"], text: string) => {
    const id = nextId();
    setMessages((prev) => [...prev, { id, role, text }]);
    return id;
  }, []);

  const scrollBy = useCallback((delta: number) => {
    setScrollOffset((o) => {
      const next = Math.min(maxScrollRef.current, Math.max(0, o + delta));
      scrollRef.current = next;
      return next;
    });
  }, []);

  const submit = useCallback(
    async (line: string) => {
      const s = sessionRef.current;
      if (busyRef.current || approvalRef.current) return;
      const trimmed = line.trim();
      if (!trimmed) return;
      if (trimmed === "exit" || trimmed === "quit") {
        exit();
        return;
      }

      setInput("");
      setScrollOffset(0);
      scrollRef.current = 0;
      append("user", trimmed);
      addUserMessage(s.messages, trimmed);
      setBusy(true);
      setStatus("thinking…");
      setTools([]);

      let assistantId = nextId();
      let startNewBubble = false;
      streamIdRef.current = assistantId;
      streamBufRef.current = "";
      setStreamingId(assistantId);
      setMessages((prev) => [
        ...prev,
        { id: assistantId, role: "assistant", text: "" },
      ]);

      const abort = new AbortController();
      abortRef.current = abort;
      s.ctx.signal = abort.signal;

      try {
        const result = await runAgentLoop(
          s.provider,
          s.model,
          s.messages,
          s.registry,
          {
            maxIterations: s.maxIterations,
            toolTimeoutMs: s.toolTimeoutMs,
            signal: abort.signal,
            onRound: (iteration) => {
              if (iteration === 1) return;
              flushStream();
              startNewBubble = true;
            },
            onText: (chunk) => {
              if (startNewBubble) {
                startNewBubble = false;
                assistantId = nextId();
                streamIdRef.current = assistantId;
                streamBufRef.current = "";
                setStreamingId(assistantId);
                setMessages((prev) => [
                  ...prev,
                  { id: assistantId, role: "assistant", text: "" },
                ]);
              }
              pushChunk(assistantId, chunk);
            },
            onToolStart: (name) => {
              setTools((t) => [...t, name]);
              setStatus(`tool · ${name}`);
            },
          },
        );

        flushStream();

        if (result.status === "max_iterations") {
          append(
            "status",
            `Stopped after ${result.iterations} tool rounds — ask again if needed.`,
          );
        } else if (result.status === "cancelled") {
          append("status", "Turn cancelled.");
        } else if (result.status === "provider_error") {
          popLastMessage(s.messages);
          append("status", result.error);
        }
        setStatus(READY);
      } catch (err) {
        flushStream();
        popLastMessage(s.messages);
        const message = err instanceof Error ? err.message : String(err);
        append("status", message);
        setStatus(READY);
      } finally {
        if (streamFlushRef.current) {
          clearTimeout(streamFlushRef.current);
          streamFlushRef.current = null;
        }
        flushStream();
        setTools([]);
        abortRef.current = null;
        s.ctx.signal = undefined;
        setStreamingId(null);
        setBusy(false);
      }
    },
    [append, exit, flushStream, pushChunk],
  );

  useInput((inputKey, key) => {
    if (approvalRef.current) {
      const answer = inputKey.toLowerCase();
      // Only y/n/esc — ignore scroll/typing so the dock stays calm
      if (answer === "y" || answer === "yes") {
        const a = approvalRef.current;
        approvalRef.current = null;
        setApproval(null);
        setStatus("approved");
        a.resolve(true);
      } else if (answer === "n" || answer === "no" || key.escape) {
        const a = approvalRef.current;
        approvalRef.current = null;
        setApproval(null);
        setStatus("rejected");
        a.resolve(false);
      }
      return;
    }

    if (key.ctrl && inputKey === "c") {
      exit();
      return;
    }

    if (key.escape && busyRef.current) {
      abortRef.current?.abort();
      setStatus("cancelling…");
      return;
    }

    // Scroll always available (even while busy / while typing)
    if (key.pageUp) {
      scrollBy(Math.max(1, bodyLines - 2));
      return;
    }
    if (key.pageDown) {
      scrollBy(-(Math.max(1, bodyLines - 2)));
      return;
    }
    if (key.upArrow) {
      scrollBy(1);
      return;
    }
    if (key.downArrow) {
      scrollBy(-1);
      return;
    }

    if (busyRef.current) return;

    if (key.return) {
      void submit(input);
      return;
    }

    if ((key.meta && key.backspace) || (key.ctrl && inputKey === "u")) {
      setInput("");
      return;
    }

    if ((key.ctrl && inputKey === "w") || inputKey === "\x17") {
      setInput((v) => deletePreviousWord(v));
      return;
    }

    if (key.backspace || key.delete) {
      setInput((v) => v.slice(0, -1));
      return;
    }

    if (inputKey && !key.ctrl && !key.meta) {
      setInput((v) => v + inputKey);
    }
  });

  useEffect(() => {
    session.ctx.approve = async (request) =>
      new Promise<boolean>((resolve) => {
        // Jump to bottom so the dock isn't competing with a scrolled view
        setScrollOffset(0);
        scrollRef.current = 0;
        setStatus("waiting for approval…");
        const state = {
          summary: request.summary,
          detail: request.detail,
          resolve,
        };
        approvalRef.current = state;
        setApproval(state);
      });
  }, [session]);

  const mode = approval ? "approve" : busy ? "busy" : "ready";

  return (
    <Box
      flexDirection="column"
      width="100%"
      height={rows}
      overflow="hidden"
      paddingX={1}
    >
      <Header session={session} mode={mode} />

      <Box flexShrink={0} marginTop={1}>
        <TranscriptPane
          messages={messages}
          streamingId={streamingId}
          tools={busy && !approval ? tools : []}
          maxLines={bodyLines}
          width={cols}
          scrollOffset={scrollOffset}
        />
      </Box>

      <Box
        flexDirection="column"
        height={DOCK}
        overflow="hidden"
        flexShrink={0}
        marginTop={1}
      >
        {approval ? (
          <ApprovalPanel approval={approval} width={cols} />
        ) : (
          <Composer value={input} busy={busy} />
        )}
        <StatusBar
          text={status}
          hints={approval ? "y approve · n reject" : HINTS}
        />
      </Box>
    </Box>
  );
}
