#!/usr/bin/env node
/**
 * Karigar entry — wires CLI commands. Business logic lives under core/providers/tools.
 */
import { Command } from "commander";
import { registerChatCommand } from "./commands/chat.js";
import { loadDotEnv } from "./utils/env.js";

loadDotEnv();

const program = new Command();

program
  .name("karigar")
  .description("Lightweight AI coding CLI")
  .version("0.1.0");

registerChatCommand(program);

await program.parseAsync(process.argv);
