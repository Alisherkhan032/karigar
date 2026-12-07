import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { OpenRouterProvider } from "../providers/openrouter.provider.js";
import type { LLMProvider } from "../providers/provider.interface.js";
import { createDefaultRegistry } from "../tools/create-default-registry.js";
import type { SessionToolContext } from "../tools/session-context.js";
import type { ApproveFn } from "../tools/types.js";
import { requireEnv } from "../utils/env.js";
import { runAgentLoop } from "./agent-loop.js";
import {
  addUserMessage,
  createConversation,
  popLastMessage,
} from "./conversation.js";

/**
 * Interactive terminal chat.
 *
 * Step 1 — Load env, build provider + tool registry + history
 * Step 2 — Read a line from the user
 * Step 3 — Append user message and run the agent loop
 * Step 4 — On hard failure, roll back the user message and keep chatting
 */
export async function runChatSession(
  projectRoot: string = process.cwd(),
): Promise<void> {
  // Step 1 — Load env, build provider + tool registry + history
  const apiKey = requireEnv("OPENROUTER_API_KEY");
  const baseURL = requireEnv("OPENROUTER_BASE_URL");
  const model = requireEnv("MODEL");
  const maxIterations = readPositiveInt("AGENT_MAX_ITERATIONS", 10);
  const toolTimeoutMs = readPositiveInt("TOOL_TIMEOUT_MS", 30_000);

  const rl = createInterface({ input, output });
  const approve = createApproveFn(rl);

  const ctx: SessionToolContext = {
    approve,
    toolTimeoutMs,
  };

  const provider: LLMProvider = new OpenRouterProvider(apiKey, baseURL);
  const { registry } = createDefaultRegistry(projectRoot, ctx);
  const messages = createConversation();

  console.log(
    `Karigar chat (${model}). Type "exit" to quit. Ctrl+C cancels a turn.\nFile/shell changes always ask for y/N approval.\n`,
  );

  try {
    while (true) {
      // Step 2 — Read a line from the user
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

      // Step 3 — Append user message and run the agent loop
      addUserMessage(messages, line);
      process.stdout.write("Karigar> ");

      const abort = new AbortController();
      ctx.signal = abort.signal;
      const onSigInt = () => abort.abort();
      process.once("SIGINT", onSigInt);

      try {
        const result = await runAgentLoop(
          provider,
          model,
          messages,
          registry,
          {
            maxIterations,
            toolTimeoutMs,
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
          popLastMessage(messages);
          console.error(`\nError: ${result.error}`);
        }
      } catch (err) {
        // Step 4 — Unexpected throw: roll back user message
        popLastMessage(messages);
        const message = err instanceof Error ? err.message : String(err);
        console.error(`\nError: ${message}`);
      } finally {
        process.off("SIGINT", onSigInt);
        ctx.signal = undefined;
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

function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
