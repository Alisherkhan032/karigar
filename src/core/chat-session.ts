import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { OpenRouterProvider } from "../providers/openrouter.provider.js";
import type { LLMProvider } from "../providers/provider.interface.js";
import { createDefaultRegistry } from "../tools/create-default-registry.js";
import type { ToolRegistry } from "../tools/registry.js";
import { requireEnv } from "../utils/env.js";
import {
  addAssistantMessage,
  addToolResultMessage,
  addUserMessage,
  createConversation,
  popLastMessage,
} from "./conversation.js";
import { executeToolCalls } from "./tool-executor.js";

/** Cap tool→model round-trips per user message (not autonomous planning). */
const MAX_TOOL_ROUNDS = 5;

/**
 * Interactive terminal chat.
 *
 * runChatSession() flow:
 *   Step 1 — Load env, build provider + tool registry + history
 *   Step 2 — Read a line from the user
 *   Step 3 — Append user message and run an assistant turn
 *   Step 4 — On failure, roll back the user message and keep chatting
 *
 * runAssistantTurn() flow (per user message):
 *   Step A — Ask the provider (stream text to the terminal)
 *   Step B — Append the assistant message to history
 *   Step C — If no tool calls, done
 *   Step D — Execute tools and append tool results
 *   Step E — Loop back to Step A (until final reply or max rounds)
 */
export async function runChatSession(
  projectRoot: string = process.cwd(),
): Promise<void> {
  // Step 1 — Load env, build provider + tool registry + history
  const apiKey = requireEnv("OPENROUTER_API_KEY");
  const baseURL = requireEnv("OPENROUTER_BASE_URL");
  const model = requireEnv("MODEL");

  const provider: LLMProvider = new OpenRouterProvider(apiKey, baseURL);
  const registry = createDefaultRegistry(projectRoot);
  const messages = createConversation();
  const rl = createInterface({ input, output });

  console.log(`Karigar chat (${model}). Type "exit" to quit.\n`);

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

      // Step 3 — Append user message and run an assistant turn
      addUserMessage(messages, line);
      process.stdout.write("Karigar> ");

      try {
        await runAssistantTurn(provider, model, messages, registry);
      } catch (err) {
        // Step 4 — On failure, roll back the user message and keep chatting
        popLastMessage(messages);
        const message = err instanceof Error ? err.message : String(err);
        console.error(`\nError: ${message}`);
      }
    }
  } finally {
    rl.close();
  }
}

async function runAssistantTurn(
  provider: LLMProvider,
  model: string,
  messages: ReturnType<typeof createConversation>,
  registry: ToolRegistry,
): Promise<void> {
  const tools = registry.definitions();

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    if (round > 0) {
      process.stdout.write("Karigar> ");
    }

    // Step A — Ask the provider (stream text to the terminal)
    const response = await provider.chat(
      { model, messages, tools },
      (chunk) => process.stdout.write(chunk),
    );
    process.stdout.write("\n");

    // Step B — Append the assistant message to history
    addAssistantMessage(messages, response.message);

    // Step C — If no tool calls, done
    const calls = response.message.toolCalls;
    if (!calls?.length) {
      return;
    }

    for (const call of calls) {
      console.log(`  ↳ tool ${call.name}`);
    }

    // Step D — Execute tools and append tool results
    const results = await executeToolCalls(registry, calls);
    for (const result of results) {
      addToolResultMessage(messages, result.toolCallId, result.content);
    }
    // Step E — loop continues → back to Step A
  }

  console.error(
    "\nStopped after too many tool rounds; ask again if you need more.",
  );
}
