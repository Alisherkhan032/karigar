import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { z } from "zod";
import { runAgentLoop } from "../src/core/agent-loop.js";
import { createConversation } from "../src/core/conversation.js";
import type {
  ChatRequest,
  ChatResponse,
  LLMProvider,
  NormalizedMessage,
} from "../src/providers/provider.interface.js";
import { ToolRegistry } from "../src/tools/registry.js";
import type { Tool } from "../src/tools/types.js";
import {
  executeToolCalls,
  partitionIntoWaves,
  toolsConflict,
} from "../src/core/tool-executor.js";

/** Scripted mock provider — shifts one response per chat() call. */
class MockProvider implements LLMProvider {
  constructor(private readonly script: ChatResponse[]) {}

  async chat(
    _request: ChatRequest,
    onText?: (chunk: string) => void,
  ): Promise<ChatResponse> {
    const next = this.script.shift();
    if (!next) {
      throw new Error("MockProvider: no more scripted responses");
    }
    if (next.message.content && onText) {
      onText(next.message.content);
    }
    return next;
  }
}

class FailingProvider implements LLMProvider {
  async chat(): Promise<ChatResponse> {
    throw new Error("provider down");
  }
}

function textResponse(content: string): ChatResponse {
  return {
    message: { role: "assistant", content },
    finishReason: "stop",
  };
}

function toolResponse(
  calls: { id: string; name: string; arguments: string }[],
  content: string | null = null,
): ChatResponse {
  return {
    message: {
      role: "assistant",
      content,
      toolCalls: calls,
    },
    finishReason: "tool_calls",
  };
}

function makeRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  const echo: Tool<{ text: string }> = {
    name: "echo",
    description: "echo",
    parameters: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
    },
    schema: z.object({ text: z.string() }),
    execute: (args) => ({ echoed: args.text }),
  };
  const fail: Tool<Record<string, never>> = {
    name: "fail",
    description: "always fails",
    parameters: { type: "object", properties: {} },
    schema: z.object({}),
    execute: () => {
      throw new Error("tool exploded");
    },
  };
  const slow: Tool<Record<string, never>> = {
    name: "slow",
    description: "slow",
    parameters: { type: "object", properties: {} },
    schema: z.object({}),
    execute: () =>
      new Promise((resolve) => {
        setTimeout(() => resolve({ done: true }), 500);
      }),
  };
  registry.register(echo);
  registry.register(fail);
  registry.register(slow);
  return registry;
}

function roles(messages: NormalizedMessage[]): string[] {
  return messages.map((m) => m.role);
}

describe("runAgentLoop", () => {
  it("returns a simple response without tool calls", async () => {
    const messages = createConversation();
    messages.push({ role: "user", content: "hi" });
    const provider = new MockProvider([textResponse("hello")]);

    const result = await runAgentLoop(
      provider,
      "mock",
      messages,
      makeRegistry(),
    );

    assert.equal(result.status, "completed");
    assert.equal(result.iterations, 1);
    assert.deepEqual(roles(messages), ["system", "user", "assistant"]);
    assert.equal(messages.at(-1)?.content, "hello");
  });

  it("handles one tool call then a final answer", async () => {
    const messages = createConversation();
    messages.push({ role: "user", content: "echo please" });
    const provider = new MockProvider([
      toolResponse([
        {
          id: "c1",
          name: "echo",
          arguments: JSON.stringify({ text: "x" }),
        },
      ]),
      textResponse("done"),
    ]);

    const result = await runAgentLoop(
      provider,
      "mock",
      messages,
      makeRegistry(),
    );

    assert.equal(result.status, "completed");
    assert.equal(result.iterations, 2);
    assert.deepEqual(roles(messages), [
      "system",
      "user",
      "assistant",
      "tool",
      "assistant",
    ]);
    assert.equal(messages[3]?.toolCallId, "c1");
    assert.match(messages[3]?.content ?? "", /echoed/);
  });

  it("handles multiple tool calls in one batch", async () => {
    const messages = createConversation();
    messages.push({ role: "user", content: "multi" });
    const provider = new MockProvider([
      toolResponse([
        {
          id: "a",
          name: "echo",
          arguments: JSON.stringify({ text: "1" }),
        },
        {
          id: "b",
          name: "echo",
          arguments: JSON.stringify({ text: "2" }),
        },
      ]),
      textResponse("both done"),
    ]);

    const result = await runAgentLoop(
      provider,
      "mock",
      messages,
      makeRegistry(),
    );

    assert.equal(result.status, "completed");
    const toolMsgs = messages.filter((m) => m.role === "tool");
    assert.equal(toolMsgs.length, 2);
    assert.equal(toolMsgs[0]?.toolCallId, "a");
    assert.equal(toolMsgs[1]?.toolCallId, "b");
  });

  it("handles successive tool-calling rounds", async () => {
    const messages = createConversation();
    messages.push({ role: "user", content: "rounds" });
    const provider = new MockProvider([
      toolResponse([
        {
          id: "r1",
          name: "echo",
          arguments: JSON.stringify({ text: "one" }),
        },
      ]),
      toolResponse([
        {
          id: "r2",
          name: "echo",
          arguments: JSON.stringify({ text: "two" }),
        },
      ]),
      textResponse("finished"),
    ]);

    const result = await runAgentLoop(
      provider,
      "mock",
      messages,
      makeRegistry(),
    );

    assert.equal(result.status, "completed");
    assert.equal(result.iterations, 3);
    assert.deepEqual(roles(messages), [
      "system",
      "user",
      "assistant",
      "tool",
      "assistant",
      "tool",
      "assistant",
    ]);
  });

  it("returns tool failure to the LLM and continues", async () => {
    const messages = createConversation();
    messages.push({ role: "user", content: "fail then recover" });
    const provider = new MockProvider([
      toolResponse([{ id: "f1", name: "fail", arguments: "{}" }]),
      textResponse("recovered"),
    ]);

    const result = await runAgentLoop(
      provider,
      "mock",
      messages,
      makeRegistry(),
    );

    assert.equal(result.status, "completed");
    assert.match(messages[3]?.content ?? "", /tool exploded/);
    assert.equal(messages.at(-1)?.content, "recovered");
  });

  it("handles unknown tools as structured errors", async () => {
    const messages = createConversation();
    messages.push({ role: "user", content: "unknown" });
    const provider = new MockProvider([
      toolResponse([{ id: "u1", name: "nope", arguments: "{}" }]),
      textResponse("ok"),
    ]);

    const result = await runAgentLoop(
      provider,
      "mock",
      messages,
      makeRegistry(),
    );

    assert.equal(result.status, "completed");
    assert.match(messages[3]?.content ?? "", /Unknown tool/);
  });

  it("stops at maximum iterations", async () => {
    const messages = createConversation();
    messages.push({ role: "user", content: "loop" });
    const forever: ChatResponse = toolResponse([
      {
        id: "x",
        name: "echo",
        arguments: JSON.stringify({ text: "again" }),
      },
    ]);
    const provider = new MockProvider([forever, forever, forever, forever]);

    const result = await runAgentLoop(
      provider,
      "mock",
      messages,
      makeRegistry(),
      { maxIterations: 2 },
    );

    assert.equal(result.status, "max_iterations");
    assert.equal(result.iterations, 2);
    // user + 2*(assistant+tool) after system
    assert.equal(messages.filter((m) => m.role === "assistant").length, 2);
    assert.equal(messages.filter((m) => m.role === "tool").length, 2);
  });

  it("handles provider failure without crashing", async () => {
    const messages = createConversation();
    messages.push({ role: "user", content: "boom" });

    const result = await runAgentLoop(
      new FailingProvider(),
      "mock",
      messages,
      makeRegistry(),
    );

    assert.equal(result.status, "provider_error");
    if (result.status === "provider_error") {
      assert.match(result.error, /provider down/);
    }
    assert.deepEqual(roles(messages), ["system", "user"]);
  });

  it("honours cancellation via AbortSignal", async () => {
    const messages = createConversation();
    messages.push({ role: "user", content: "cancel" });
    const ac = new AbortController();
    ac.abort();

    const result = await runAgentLoop(
      new MockProvider([textResponse("nope")]),
      "mock",
      messages,
      makeRegistry(),
      { signal: ac.signal },
    );

    assert.equal(result.status, "cancelled");
  });

  it("preserves correct conversation history ordering", async () => {
    const messages = createConversation();
    messages.push({ role: "user", content: "order" });
    const provider = new MockProvider([
      toolResponse([
        {
          id: "t1",
          name: "echo",
          arguments: JSON.stringify({ text: "a" }),
        },
        {
          id: "t2",
          name: "echo",
          arguments: JSON.stringify({ text: "b" }),
        },
      ]),
      textResponse("final"),
    ]);

    await runAgentLoop(provider, "mock", messages, makeRegistry());

    assert.deepEqual(
      messages.map((m) => ({
        role: m.role,
        id: m.toolCallId ?? m.toolCalls?.[0]?.id,
      })),
      [
        { role: "system", id: undefined },
        { role: "user", id: undefined },
        { role: "assistant", id: "t1" },
        { role: "tool", id: "t1" },
        { role: "tool", id: "t2" },
        { role: "assistant", id: undefined },
      ],
    );
  });
});

describe("executeToolCalls concurrency", () => {
  it("runs multiple independent calls and keeps ID order", async () => {
    const registry = makeRegistry();
    const started: string[] = [];
    const parallel: Tool<{ text: string }> = {
      name: "mark",
      description: "mark",
      parameters: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
      },
      schema: z.object({ text: z.string() }),
      execute: async (args) => {
        started.push(`start:${args.text}`);
        await new Promise((r) => setTimeout(r, 30));
        started.push(`end:${args.text}`);
        return { text: args.text };
      },
    };
    registry.register(parallel);

    const results = await executeToolCalls(registry, [
      {
        id: "1",
        name: "mark",
        arguments: JSON.stringify({ text: "a" }),
      },
      {
        id: "2",
        name: "mark",
        arguments: JSON.stringify({ text: "b" }),
      },
    ]);

    assert.equal(results[0]!.toolCallId, "1");
    assert.equal(results[1]!.toolCallId, "2");
    assert.equal(results[0]!.ok, true);
    assert.equal(results[1]!.ok, true);
    // Overlap: both starts before both ends
    const firstEnd = started.findIndex((s) => s.startsWith("end:"));
    const startsBeforeEnd = started
      .slice(0, firstEnd)
      .filter((s) => s.startsWith("start:"));
    assert.ok(startsBeforeEnd.length >= 2);
  });

  it("one failure does not discard sibling results", async () => {
    const results = await executeToolCalls(makeRegistry(), [
      {
        id: "ok",
        name: "echo",
        arguments: JSON.stringify({ text: "yes" }),
      },
      { id: "bad", name: "fail", arguments: "{}" },
    ]);
    assert.equal(results[0]!.ok, true);
    assert.equal(results[1]!.ok, false);
    assert.equal(results[0]!.toolCallId, "ok");
    assert.equal(results[1]!.toolCallId, "bad");
  });

  it("enforces tool timeout", async () => {
    const results = await executeToolCalls(
      makeRegistry(),
      [{ id: "s", name: "slow", arguments: "{}" }],
      { timeoutMs: 20 },
    );
    assert.equal(results[0]!.ok, false);
    assert.match(results[0]!.content, /timed out/);
  });
});

describe("conflict partitioning", () => {
  it("treats current Day-3 tools as non-conflicting", () => {
    const a = { id: "1", name: "echo", arguments: "{}" };
    const b = { id: "2", name: "fail", arguments: "{}" };
    assert.equal(toolsConflict(a, b), false);
    const waves = partitionIntoWaves([a, b]);
    assert.equal(waves.length, 1);
    assert.equal(waves[0]!.length, 2);
  });
});
