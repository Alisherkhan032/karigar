import type { Command } from "commander";
import { runChatSession } from "../core/chat-session.js";

type ChatCliOptions = { root?: string; plain?: boolean };

async function runChat(options: ChatCliOptions): Promise<void> {
  await runChatSession({
    root: options.root,
    plain: options.plain,
  });
}

function addChatOptions(cmd: Command): Command {
  return cmd
    .option("-r, --root <path>", "Override auto-detected project root")
    .option("--plain", "Classic readline UI instead of TUI");
}

/** Register default `karigar` action and optional `karigar chat` alias. */
export function registerChatCommand(program: Command): void {
  addChatOptions(program)
    .description("Lightweight AI coding CLI — starts chat by default")
    .action(async (options: ChatCliOptions) => {
      await runChat(options);
    });

  addChatOptions(
    program
      .command("chat")
      .description("Interactive streaming chat (same as bare karigar)"),
  ).action(async (options: ChatCliOptions) => {
    await runChat(options);
  });
}
