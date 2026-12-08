import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import OpenAI from "openai";
import { z } from "zod";
import { runAgentLoop } from "../src/core/agent-loop.js";
import { createConversation } from "../src/core/conversation.js";
import { executeToolCall } from "../src/core/tool-executor.js";
import { ErrorCode } from "../src/errors/codes.js";
import { KarigarError } from "../src/errors/karigar-error.js";
import { sanitizeErrorMessage } from "../src/errors/sanitize.js";
import { gitStatusForPath } from "../src/project/git-status.js";
import { mapProviderError, parseRetryAfterMs } from "../src/providers/map-provider-error.js";
import type { ChatResponse, LLMProvider } from "../src/providers/provider.interface.js";
import { createDefaultRegistry } from "../src/tools/create-default-registry.js";
import { ToolRegistry } from "../src/tools/registry.js";
import type { Tool } from "../src/tools/types.js";
import { withRetry } from "../src/utils/retry.js";

function textResponse(content: string): ChatResponse {
  return {
    message: { role: "assistant", content },
    finishReason: "stop",
  };
}

function toolResponse(calls: { id: string; name: string; arguments: string }[]): ChatResponse {
  return {
    message: { role: "assistant", content: null, toolCalls: calls },
    finishReason: "tool_calls",
  };
}

class ScriptProvider implements LLMProvider {
  constructor(private readonly script: Array<ChatResponse | (() => ChatResponse)>) {}
  async chat(): Promise<ChatResponse> {
    const next = this.script.shift();
    if (!next) throw new Error("no more responses");
    return typeof next === "function" ? next() : next;
  }
}

describe("Day6 sanitize + retry", () => {
  it("redacts API keys and env-like secrets", () => {
    const raw = "fail OPENROUTER_API_KEY=sk-or-v1-abcdefg12345678 bearer tokensecret";
    const clean = sanitizeErrorMessage(raw);
    assert.equal(clean.includes("sk-or"), false);
    assert.match(clean, /\[redacted\]/);
  });

  it("retries transient errors with backoff then succeeds", async () => {
    let attempts = 0;
    const delays: number[] = [];
    const result = await withRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new KarigarError({
            code: ErrorCode.RATE_LIMIT,
            message: "slow down",
            retryable: true,
            retryAfterMs: 5,
          });
        }
        return "ok";
      },
      {
        maxAttempts: 3,
        baseDelayMs: 10,
        sleep: async (ms) => {
          delays.push(ms);
        },
        random: () => 0,
      },
    );
    assert.equal(result, "ok");
    assert.equal(attempts, 3);
    assert.ok(delays.every((d) => d >= 5));
  });

  it("does not retry auth failures", async () => {
    let attempts = 0;
    await assert.rejects(
      () =>
        withRetry(
          async () => {
            attempts += 1;
            throw new KarigarError({
              code: ErrorCode.AUTH_ERROR,
              message: "bad key",
              retryable: false,
            });
          },
          { maxAttempts: 5, baseDelayMs: 1, sleep: async () => {} },
        ),
      (err: unknown) => KarigarError.is(err) && err.code === ErrorCode.AUTH_ERROR,
    );
    assert.equal(attempts, 1);
  });
});

describe("Day6 provider error mapping", () => {
  it("maps rate-limit 429 as retryable", () => {
    const headers = new Headers({ "retry-after": "2" });
    const err = mapProviderError(new OpenAI.RateLimitError(429, undefined, "rate", headers));
    assert.equal(err.code, ErrorCode.RATE_LIMIT);
    assert.equal(err.retryable, true);
    assert.equal(err.retryAfterMs, 2000);
  });

  it("maps timeout as retryable TIMEOUT", () => {
    const err = mapProviderError(new OpenAI.APIConnectionTimeoutError({ message: "timed out" }));
    assert.equal(err.code, ErrorCode.TIMEOUT);
    assert.equal(err.retryable, true);
  });

  it("parses Retry-After header seconds", () => {
    assert.equal(parseRetryAfterMs(new Headers({ "retry-after": "3" })), 3000);
  });
});

describe("Day6 tool structured errors", () => {
  it("returns TOOL_VALIDATION for invalid args", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "echo",
      description: "echo",
      parameters: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
      },
      schema: z.object({ text: z.string() }),
      execute: (args: { text: string }) => ({ echoed: args.text }),
    } satisfies Tool<{ text: string }>);

    const result = await executeToolCall(registry, {
      id: "1",
      name: "echo",
      arguments: JSON.stringify({ text: 1 }),
    });
    assert.equal(result.ok, false);
    const body = JSON.parse(result.content);
    assert.equal(body.success, false);
    assert.equal(body.error.code, ErrorCode.TOOL_VALIDATION);
  });

  it("maps missing file to FS_NOT_FOUND", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-d6-fs-"));
    try {
      const { registry } = createDefaultRegistry(root, {
        approve: async () => true,
      });
      const result = await executeToolCall(registry, {
        id: "1",
        name: "read_file",
        arguments: JSON.stringify({ path: "missing.ts" }),
      });
      assert.equal(result.ok, false);
      const body = JSON.parse(result.content);
      assert.equal(body.success, false);
      assert.equal(body.error.code, ErrorCode.FS_NOT_FOUND);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe("Day6 agent recovery + safety", () => {
  it("lets the LLM recover after a tool error", async () => {
    const registry = new ToolRegistry();
    let failOnce = true;
    registry.register({
      name: "flaky",
      description: "flaky",
      parameters: { type: "object", properties: {} },
      schema: z.object({}),
      execute: () => {
        if (failOnce) {
          failOnce = false;
          throw new Error("File not found: x");
        }
        return { ok: true };
      },
    } satisfies Tool<Record<string, never>>);

    const messages = createConversation();
    messages.push({ role: "user", content: "do it" });
    const provider = new ScriptProvider([
      toolResponse([{ id: "a", name: "flaky", arguments: "{}" }]),
      toolResponse([{ id: "b", name: "flaky", arguments: "{}" }]),
      textResponse("recovered"),
    ]);

    const result = await runAgentLoop(provider, "mock", messages, registry, {
      maxIterations: 5,
    });
    assert.equal(result.status, "completed");
    assert.ok(messages.some((m) => m.role === "tool" && m.content?.includes("FS_NOT_FOUND")));
    assert.ok(messages.some((m) => m.role === "assistant" && m.content === "recovered"));
  });

  it("stops at max iterations", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "echo",
      description: "echo",
      parameters: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
      },
      schema: z.object({ text: z.string() }),
      execute: (args: { text: string }) => ({ echoed: args.text }),
    } satisfies Tool<{ text: string }>);

    const forever = (): ChatResponse =>
      toolResponse([{ id: "x", name: "echo", arguments: JSON.stringify({ text: "loop" }) }]);
    const provider = new ScriptProvider([forever(), forever(), forever()]);
    const messages = createConversation();
    messages.push({ role: "user", content: "loop" });
    const result = await runAgentLoop(provider, "mock", messages, registry, {
      maxIterations: 2,
    });
    assert.equal(result.status, "max_iterations");
  });

  it("trips identical failure breaker", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "fail",
      description: "fail",
      parameters: { type: "object", properties: {} },
      schema: z.object({}),
      execute: () => {
        throw new Error("File not found: forever");
      },
    } satisfies Tool<Record<string, never>>);

    const call = { id: "x", name: "fail", arguments: "{}" };
    const provider = new ScriptProvider([
      toolResponse([{ ...call, id: "1" }]),
      toolResponse([{ ...call, id: "2" }]),
      toolResponse([{ ...call, id: "3" }]),
      textResponse("should not reach"),
    ]);
    const messages = createConversation();
    messages.push({ role: "user", content: "keep going" });
    const result = await runAgentLoop(provider, "mock", messages, registry, {
      maxIterations: 10,
      identicalFailureLimit: 3,
    });
    assert.equal(result.status, "unsafe_loop");
    assert.match((result as { error: string }).error, /Repeated identical tool failure/);
  });

  it("surfaces provider errors without crashing", async () => {
    const provider: LLMProvider = {
      async chat() {
        throw new KarigarError({
          code: ErrorCode.RATE_LIMIT,
          message: "rate limited",
          retryable: true,
        });
      },
    };
    const messages = createConversation();
    messages.push({ role: "user", content: "hi" });
    const result = await runAgentLoop(provider, "mock", messages, new ToolRegistry());
    assert.equal(result.status, "provider_error");
    assert.match((result as { error: string }).error, /RATE_LIMIT/);
  });
});

describe("Day6 apply reject + git preservation", () => {
  let root: string;

  before(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-d6-git-"));
    await fs.writeFile(path.join(root, "tracked.ts"), "const a = 1;\n");
    const init = spawnSync("git", ["init"], { cwd: root, encoding: "utf8" });
    assert.equal(init.status, 0);
    spawnSync("git", ["config", "user.email", "test@example.com"], {
      cwd: root,
    });
    spawnSync("git", ["config", "user.name", "Test"], { cwd: root });
    spawnSync("git", ["add", "tracked.ts"], { cwd: root });
    spawnSync("git", ["commit", "-m", "init"], { cwd: root });
  });

  after(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("rejects user modification (apply_change rejected)", async () => {
    const { registry } = createDefaultRegistry(root, {
      approve: async () => false,
    });
    const propose = await executeToolCall(registry, {
      id: "1",
      name: "write_file",
      arguments: JSON.stringify({
        path: "tracked.ts",
        content: "const a = 2;\n",
      }),
    });
    assert.equal(propose.ok, true);
    const changeId = JSON.parse(propose.content).changeId as string;
    const apply = await executeToolCall(registry, {
      id: "2",
      name: "apply_change",
      arguments: JSON.stringify({ changeId }),
    });
    assert.equal(apply.ok, true);
    const body = JSON.parse(apply.content);
    assert.equal(body.status, "rejected");
    const disk = await fs.readFile(path.join(root, "tracked.ts"), "utf8");
    assert.equal(disk, "const a = 1;\n");
  });

  it("warns on dirty path but preserves concurrent edits via conflict check", async () => {
    await fs.writeFile(path.join(root, "tracked.ts"), "const a = dirty;\n");
    const status = await gitStatusForPath(root, "tracked.ts");
    assert.equal(status.available, true);
    assert.equal(status.dirty, true);
    assert.ok(status.warning);

    const { registry } = createDefaultRegistry(root, {
      approve: async () => true,
    });
    const write = await executeToolCall(registry, {
      id: "w",
      name: "write_file",
      arguments: JSON.stringify({
        path: "tracked.ts",
        content: "const a = 9;\n",
      }),
    });
    assert.equal(write.ok, true);
    const changeId = JSON.parse(write.content).changeId as string;

    // Concurrent user edit after propose
    await fs.writeFile(path.join(root, "tracked.ts"), "const a = user;\n");
    const apply = await executeToolCall(registry, {
      id: "a",
      name: "apply_change",
      arguments: JSON.stringify({ changeId }),
    });
    assert.equal(apply.ok, false);
    const body = JSON.parse(apply.content);
    assert.equal(body.success, false);
    assert.equal(body.error.code, ErrorCode.FS_CONFLICT);
    const disk = await fs.readFile(path.join(root, "tracked.ts"), "utf8");
    assert.equal(disk, "const a = user;\n");
  });

  it("applies when base still matches and includes gitWarning when dirty", async () => {
    await fs.writeFile(path.join(root, "tracked.ts"), "const a = keep;\n");
    const { registry } = createDefaultRegistry(root, {
      approve: async () => true,
    });
    const write = await executeToolCall(registry, {
      id: "1",
      name: "write_file",
      arguments: JSON.stringify({
        path: "tracked.ts",
        content: "const a = applied;\n",
      }),
    });
    const changeId = JSON.parse(write.content).changeId as string;
    const apply = await executeToolCall(registry, {
      id: "2",
      name: "apply_change",
      arguments: JSON.stringify({ changeId }),
    });
    assert.equal(apply.ok, true);
    const body = JSON.parse(apply.content);
    assert.equal(body.status, "applied");
    assert.ok(body.gitWarning);
    const disk = await fs.readFile(path.join(root, "tracked.ts"), "utf8");
    assert.equal(disk, "const a = applied;\n");
  });
});

describe("Day6 build command failure", () => {
  it("returns completed result with non-zero exit (actionable to LLM)", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-d6-cmd-"));
    try {
      const { registry } = createDefaultRegistry(root, {
        approve: async () => true,
        toolTimeoutMs: 5_000,
      });
      const result = await executeToolCall(registry, {
        id: "1",
        name: "run_command",
        arguments: JSON.stringify({
          executable: "false",
          args: [],
        }),
      });
      assert.equal(result.ok, true);
      const body = JSON.parse(result.content);
      assert.equal(body.status, "completed");
      assert.notEqual(body.exitCode, 0);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
