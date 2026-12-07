import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { z } from "zod";
import { executeToolCall, executeToolCalls } from "../src/core/tool-executor.js";
import { ToolRegistry } from "../src/tools/registry.js";
import type { Tool } from "../src/tools/types.js";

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
  const boom: Tool<Record<string, never>> = {
    name: "boom",
    description: "throws",
    parameters: { type: "object", properties: {} },
    schema: z.object({}),
    execute: () => {
      throw new Error("boom failed");
    },
  };
  registry.register(echo);
  registry.register(boom);
  return registry;
}

describe("executeToolCall", () => {
  it("runs a valid tool", async () => {
    const result = await executeToolCall(makeRegistry(), {
      id: "1",
      name: "echo",
      arguments: JSON.stringify({ text: "hi" }),
    });
    assert.equal(result.ok, true);
    assert.equal(result.toolCallId, "1");
    assert.deepEqual(JSON.parse(result.content), { echoed: "hi" });
  });

  it("rejects unknown tool names", async () => {
    const result = await executeToolCall(makeRegistry(), {
      id: "2",
      name: "nope",
      arguments: "{}",
    });
    assert.equal(result.ok, false);
    assert.match(result.content, /Unknown tool/);
  });

  it("rejects invalid JSON arguments", async () => {
    const result = await executeToolCall(makeRegistry(), {
      id: "3",
      name: "echo",
      arguments: "{not-json",
    });
    assert.equal(result.ok, false);
    assert.match(result.content, /Invalid JSON/);
  });

  it("rejects Zod-invalid arguments", async () => {
    const result = await executeToolCall(makeRegistry(), {
      id: "4",
      name: "echo",
      arguments: JSON.stringify({ text: 123 }),
    });
    assert.equal(result.ok, false);
    assert.match(result.content, /Invalid tool arguments/);
  });

  it("captures execution failures", async () => {
    const result = await executeToolCall(makeRegistry(), {
      id: "5",
      name: "boom",
      arguments: "{}",
    });
    assert.equal(result.ok, false);
    assert.match(result.content, /boom failed/);
  });

  it("runs multiple tool calls in order", async () => {
    const results = await executeToolCalls(makeRegistry(), [
      { id: "a", name: "echo", arguments: JSON.stringify({ text: "one" }) },
      { id: "b", name: "nope", arguments: "{}" },
      { id: "c", name: "echo", arguments: JSON.stringify({ text: "two" }) },
    ]);
    assert.equal(results.length, 3);
    assert.equal(results[0]!.ok, true);
    assert.equal(results[1]!.ok, false);
    assert.equal(results[2]!.ok, true);
    assert.equal(results[0]!.toolCallId, "a");
    assert.equal(results[2]!.toolCallId, "c");
  });
});
