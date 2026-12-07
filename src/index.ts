#!/usr/bin/env node

import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { Command } from "commander";
import { config as loadEnv } from "dotenv";
import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

loadEnv({ quiet: true });

/** Fail fast if a required env var is missing or blank. */
function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(
      `Missing ${name}. Copy .env.example to .env and set it.`,
    );
    process.exit(1);
  }
  return value;
}

// ---------------------------------------------------------------------------
// OpenRouter client + streaming
// ---------------------------------------------------------------------------

function createClient(apiKey: string, baseURL: string): OpenAI {
  return new OpenAI({ apiKey, baseURL });
}

/** Stream one assistant turn; returns the full text for history. */
async function streamReply(
  client: OpenAI,
  model: string,
  messages: ChatCompletionMessageParam[],
): Promise<string> {
  const stream = await client.chat.completions.create({
    model,
    messages,
    stream: true,
  });

  let full = "";
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta?.content;
    if (delta) {
      process.stdout.write(delta);
      full += delta;
    }
  }
  process.stdout.write("\n");
  return full;
}

// ---------------------------------------------------------------------------
// Interactive chat loop
// ---------------------------------------------------------------------------

async function runChat(): Promise<void> {
  const apiKey = requireEnv("OPENROUTER_API_KEY");
  const baseURL = requireEnv("OPENROUTER_BASE_URL");
  const model = requireEnv("MODEL");
  const client = createClient(apiKey, baseURL);

  // In-memory history; sent with every request so the model keeps context.
  const messages: ChatCompletionMessageParam[] = [
    {
      role: "system",
      content:
        "You are Karigar, a concise helpful coding assistant in the terminal.",
    },
  ];

  const rl = createInterface({ input, output });

  console.log(`Karigar chat (${model}). Type "exit" to quit.\n`);

  try {
    while (true) {
      let line: string;
      try {
        line = (await rl.question("You> ")).trim();
      } catch {
        // stdin closed (EOF / pipe ended) — leave cleanly
        break;
      }

      if (!line) continue;
      if (line.toLowerCase() === "exit" || line.toLowerCase() === "quit") {
        break;
      }

      messages.push({ role: "user", content: line });

      process.stdout.write("Karigar> ");
      try {
        const reply = await streamReply(client, model, messages);
        messages.push({ role: "assistant", content: reply });
      } catch (err) {
        // Keep the loop alive on API/network errors so the user can retry.
        messages.pop(); // drop the user turn that failed
        const message = err instanceof Error ? err.message : String(err);
        console.error(`\nError: ${message}`);
      }
    }
  } finally {
    rl.close();
  }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const program = new Command();

program
  .name("karigar")
  .description("Lightweight AI coding CLI")
  .version("0.1.0");

program
  .command("chat")
  .description("Interactive streaming chat via OpenRouter")
  .action(async () => {
    await runChat();
  });

await program.parseAsync(process.argv);
