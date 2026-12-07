import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import type { ApproveFn } from "../tools/types.js";
import { runAgentLoop } from "./agent-loop.js";
import {
  addUserMessage,
  popLastMessage,
} from "./conversation.js";
import {
  bootstrapSession,
  type ChatSessionOptions,
} from "./session-bootstrap.js";
import { runChatTui } from "../ui/run-tui.js";

export type { ChatSessionOptions };

/**
 * Default: Ink TUI. Pass `{ plain: true }` for classic readline chat.
 */
export async function runChatSession(
  options: ChatSessionOptions & { plain?: boolean } = {},
): Promise<void> {
  if (!options.plain) {
    await runChatTui(options);
    return;
  }
  await runPlainChatSession(options);
}

/** Classic terminal chat (no Ink). */
export async function runPlainChatSession(
  options: ChatSessionOptions = {},
): Promise<void> {
  const rl = createInterface({ input, output });
  const approve = createApproveFn(rl);
  const session = bootstrapSession(options, approve);

  console.log(
    `Karigar chat (${session.model}). Type "exit" to quit. Ctrl+C cancels a turn.`,
  );
  console.log(
    `Project root: ${session.projectRoot} (${session.discovered.source}${session.discovered.marker ? `: ${session.discovered.marker}` : ""})`,
  );
  console.log(
    `Detected: ${session.projectContext.name ?? "unnamed"} | ${session.stackSummary}\n`,
  );

  try {
    while (true) {
      let line: string;
      try {
        line = (await rl.question("You> ")).trim();
      } catch {
        break;
      }

      if (!line) continue;
      if (line.toLowerCase() === "exit" || line.toLowerCase() === "quit") {
        break;
      }

      addUserMessage(session.messages, line);
      process.stdout.write("Karigar> ");

      const abort = new AbortController();
      session.ctx.signal = abort.signal;
      const onSigInt = () => abort.abort();
      process.once("SIGINT", onSigInt);

      try {
        const result = await runAgentLoop(
          session.provider,
          session.model,
          session.messages,
          session.registry,
          {
            maxIterations: session.maxIterations,
            toolTimeoutMs: session.toolTimeoutMs,
            signal: abort.signal,
            onText: (chunk) => process.stdout.write(chunk),
            onToolStart: (name) => console.log(`\n  ↳ tool ${name}`),
          },
        );
        process.stdout.write("\n");

        if (result.status === "max_iterations") {
          console.error(
            `Stopped after ${result.iterations} tool rounds; ask again if you need more.`,
          );
        } else if (result.status === "cancelled") {
          console.error("\nCancelled.");
        } else if (result.status === "provider_error") {
          popLastMessage(session.messages);
          console.error(`\nError: ${result.error}`);
        }
      } catch (err) {
        popLastMessage(session.messages);
        const message = err instanceof Error ? err.message : String(err);
        console.error(`\nError: ${message}`);
      } finally {
        process.off("SIGINT", onSigInt);
        session.ctx.signal = undefined;
      }
    }
  } finally {
    rl.close();
  }
}

function createApproveFn(
  rl: ReturnType<typeof createInterface>,
): ApproveFn {
  return async (request) => {
    process.stdout.write("\n");
    if (request.detail) {
      const preview =
        request.detail.length > 2000
          ? `${request.detail.slice(0, 2000)}\n…(diff truncated)…\n`
          : request.detail;
      process.stdout.write(`${preview}\n`);
    }
    const answer = (await rl.question(`${request.summary} [y/N] `))
      .trim()
      .toLowerCase();
    return answer === "y" || answer === "yes";
  };
}
