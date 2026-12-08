import { Box, useApp, useInput, usePaste } from "ink";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { runAgentLoop } from "../core/agent-loop.js";
import { parseModeCommand } from "../core/auto-approve.js";
import { addUserMessage, popLastMessage, setSessionModePrompt } from "../core/conversation.js";
import type { BootstrappedSession } from "../core/session-bootstrap.js";
import type { SessionMode } from "../tools/session-context.js";
import {
  ApprovalPanel,
  Composer,
  Header,
  SlashMenu,
  StatusBar,
  TranscriptPane,
} from "./components.js";
import { deletePreviousWord, isDeleteWordChord } from "./input-edit.js";
import { expandPastePlaceholders, preparePasteInsertion } from "./paste.js";
import { filterSlashCommands } from "./slash-commands.js";
import { flattenTranscript, sliceViewport } from "./transcript.js";
import type { ApprovalState, UiMessage } from "./types.js";

interface Props {
  session: BootstrappedSession;
}

const HINTS = "↑↓ scroll · / commands · ctrl+c quit";
const SLASH_HINTS = "↑↓ select · enter run · esc clear";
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
      text: `${session.projectContext.name ?? "project"} · ${session.stackSummary}\nAgent mode: file edits auto-apply; shell and rollback ask y/n. /plan for plan-only.`,
    },
  ]);
  const [sessionMode, setSessionMode] = useState<SessionMode>(session.ctx.mode ?? "agent");
  const [input, setInput] = useState("");
  const [slashIndex, setSlashIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(`mode ${session.ctx.mode ?? "agent"} · ${READY}`);
  const [approval, setApproval] = useState<ApprovalState | null>(null);
  const [tools, setTools] = useState<string[]>([]);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  /** 0 = follow bottom; higher = scrolled up into older lines */
  const [scrollOffset, setScrollOffset] = useState(0);

  const slashItems = useMemo(() => filterSlashCommands(input), [input]);
  const slashOpen = !busy && !approval && slashItems.length > 0;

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
  /** Full text for compact paste placeholders, expanded on submit. */
  const pasteBlobsRef = useRef(new Map<string, string>());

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
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text: m.text + buf } : m)));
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

  const applyPaste = useCallback((pasted: string) => {
    if (busyRef.current || approvalRef.current) return;
    const { insertion } = preparePasteInsertion(pasted, pasteBlobsRef.current);
    if (!insertion) return;
    setInput((v) => v + insertion);
    setSlashIndex(0);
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

      const nextMode = parseModeCommand(trimmed);
      if (nextMode) {
        setInput("");
        setSlashIndex(0);
        s.ctx.mode = nextMode;
        setSessionMode(nextMode);
        setSessionModePrompt(s.messages, nextMode);
        append("status", `Switched to ${nextMode} mode`);
        setStatus(`mode ${nextMode} · ${READY}`);
        return;
      }

      const expanded = expandPastePlaceholders(trimmed, pasteBlobsRef.current).trim();
      if (!expanded) return;

      setInput("");
      setSlashIndex(0);
      setScrollOffset(0);
      scrollRef.current = 0;
      append("user", expanded);
      addUserMessage(s.messages, expanded);
      setBusy(true);
      setStatus(`mode ${s.ctx.mode ?? "agent"} · thinking…`);
      setTools([]);

      let assistantId = nextId();
      let startNewBubble = false;
      streamIdRef.current = assistantId;
      streamBufRef.current = "";
      setStreamingId(assistantId);
      setMessages((prev) => [...prev, { id: assistantId, role: "assistant", text: "" }]);

      const abort = new AbortController();
      abortRef.current = abort;
      s.ctx.signal = abort.signal;

      try {
        const result = await runAgentLoop(s.provider, s.model, s.messages, s.registry, {
          maxIterations: s.maxIterations,
          toolTimeoutMs: s.toolTimeoutMs,
          identicalFailureLimit: s.identicalFailureLimit,
          mode: s.ctx.mode ?? "agent",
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
              setMessages((prev) => [...prev, { id: assistantId, role: "assistant", text: "" }]);
            }
            pushChunk(assistantId, chunk);
          },
          onToolStart: (name) => {
            setTools((t) => [...t, name]);
            setStatus(`tool · ${name}`);
          },
        });

        flushStream();

        if (result.status === "max_iterations") {
          append("status", `Stopped after ${result.iterations} tool rounds — ask again if needed.`);
        } else if (result.status === "cancelled") {
          append("status", "Turn cancelled.");
        } else if (result.status === "unsafe_loop") {
          append("status", result.error);
        } else if (result.status === "provider_error") {
          popLastMessage(s.messages);
          append("status", result.error);
        }
        setStatus(`mode ${s.ctx.mode ?? "agent"} · ${READY}`);
      } catch (err) {
        flushStream();
        popLastMessage(s.messages);
        const message = err instanceof Error ? err.message : String(err);
        append("status", message);
        setStatus(`mode ${s.ctx.mode ?? "agent"} · ${READY}`);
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

    if (key.escape && !busyRef.current && input.startsWith("/")) {
      setInput("");
      setSlashIndex(0);
      return;
    }

    const slashActive = !busyRef.current && filterSlashCommands(input).length > 0;

    // Slash menu owns ↑↓; otherwise scroll the transcript
    if (key.pageUp) {
      scrollBy(Math.max(1, bodyLines - 2));
      return;
    }
    if (key.pageDown) {
      scrollBy(-Math.max(1, bodyLines - 2));
      return;
    }
    if (key.upArrow) {
      if (slashActive) {
        setSlashIndex((i) => Math.max(0, i - 1));
        return;
      }
      scrollBy(1);
      return;
    }
    if (key.downArrow) {
      if (slashActive) {
        const n = filterSlashCommands(input).length;
        setSlashIndex((i) => Math.min(n - 1, i + 1));
        return;
      }
      scrollBy(-1);
      return;
    }

    if (busyRef.current) return;

    if (key.return) {
      const items = filterSlashCommands(input);
      if (items.length > 0) {
        const pick = items[Math.min(slashIndex, items.length - 1)];
        if (pick) {
          void submit(pick.command);
          return;
        }
      }
      void submit(input);
      return;
    }

    // macOS Cmd+Delete (needs kitty keyboard for Cmd/super), Option+Delete, Ctrl+W
    if (isDeleteWordChord(inputKey, key)) {
      setInput((v) => deletePreviousWord(v));
      setSlashIndex(0);
      return;
    }

    // Ctrl+U → clear line (readline)
    if (key.ctrl && inputKey === "u") {
      setInput("");
      setSlashIndex(0);
      return;
    }

    if (key.backspace || key.delete) {
      setInput((v) => v.slice(0, -1));
      setSlashIndex(0);
      return;
    }

    // Legacy multi-char paste fallback (when bracketed paste isn't used)
    if (inputKey && !key.ctrl && !key.meta && inputKey.length > 1) {
      applyPaste(inputKey);
      return;
    }

    if (inputKey && !key.ctrl && !key.meta) {
      setInput((v) => v + inputKey);
      setSlashIndex(0);
    }
  });

  usePaste(
    (text) => {
      applyPaste(text);
    },
    { isActive: !busy && !approval },
  );

  useEffect(() => {
    session.ctx.interactiveApprove = async (request) =>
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
    <Box flexDirection="column" width="100%" height={rows} overflow="hidden" paddingX={1}>
      <Header session={session} mode={mode} sessionMode={sessionMode} />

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

      <Box flexDirection="column" height={DOCK} overflow="hidden" flexShrink={0} marginTop={1}>
        {approval ? (
          <ApprovalPanel approval={approval} width={cols} />
        ) : (
          <Box flexDirection="column" flexShrink={0}>
            {slashOpen ? (
              <SlashMenu
                items={slashItems}
                selected={Math.min(slashIndex, slashItems.length - 1)}
                currentMode={sessionMode}
                width={cols}
              />
            ) : null}
            <Composer value={input} busy={busy} sessionMode={sessionMode} width={cols} />
          </Box>
        )}
        <StatusBar
          text={status}
          hints={approval ? "y approve · n reject" : slashOpen ? SLASH_HINTS : HINTS}
        />
      </Box>
    </Box>
  );
}
