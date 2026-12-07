import type { Command } from "commander";
import { runChatSession } from "../core/chat-session.js";

/** Register the `chat` subcommand on the root program. */
export function registerChatCommand(program: Command): void {
  program
    .command("chat")
    .description("Interactive streaming chat via OpenRouter")
    .action(async () => {
      await runChatSession();
    });
}
