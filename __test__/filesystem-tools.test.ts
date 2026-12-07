import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { executeToolCall } from "../src/core/tool-executor.js";
import { createDefaultRegistry } from "../src/tools/create-default-registry.js";

let root: string;

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-fs-"));
  await fs.mkdir(path.join(root, "src"));
  await fs.mkdir(path.join(root, "node_modules", "pkg"), { recursive: true });
  await fs.mkdir(path.join(root, "dist"));
  await fs.writeFile(path.join(root, "src", "hello.ts"), " const greeting = 'hello-karigar';\n");
  await fs.writeFile(path.join(root, "README.md"), "Karigar day2\n");
  await fs.writeFile(path.join(root, ".env"), "OPENROUTER_API_KEY=secret\n");
  await fs.writeFile(
    path.join(root, "node_modules", "pkg", "index.js"),
    "secret-in-node-modules\n",
  );
  await fs.writeFile(path.join(root, "dist", "out.js"), "built\n");
});

after(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("filesystem tools", () => {
  it("list_files lists the project root and skips excluded dirs at top level", async () => {
    const registry = createDefaultRegistry(root, { approve: async () => true }).registry;
    const result = await executeToolCall(registry, {
      id: "1",
      name: "list_files",
      arguments: "{}",
    });
    assert.equal(result.ok, true);
    const body = JSON.parse(result.content) as {
      items: { name: string; type: string }[];
    };
    const names = body.items.map((i) => i.name);
    assert.ok(names.includes("src"));
    assert.ok(names.includes("README.md"));
    assert.ok(!names.includes("node_modules"));
    assert.ok(!names.includes("dist"));
  });

  it("list_files errors on missing directory", async () => {
    const registry = createDefaultRegistry(root, { approve: async () => true }).registry;
    const result = await executeToolCall(registry, {
      id: "2",
      name: "list_files",
      arguments: JSON.stringify({ path: "missing-dir" }),
    });
    assert.equal(result.ok, false);
    assert.match(result.content, /Cannot list directory|ENOENT/i);
  });

  it("read_file returns file contents", async () => {
    const registry = createDefaultRegistry(root, { approve: async () => true }).registry;
    const result = await executeToolCall(registry, {
      id: "3",
      name: "read_file",
      arguments: JSON.stringify({ path: "src/hello.ts" }),
    });
    assert.equal(result.ok, true);
    const body = JSON.parse(result.content) as { content: string };
    assert.match(body.content, /hello-karigar/);
  });

  it("read_file fails for missing files", async () => {
    const registry = createDefaultRegistry(root, { approve: async () => true }).registry;
    const result = await executeToolCall(registry, {
      id: "4",
      name: "read_file",
      arguments: JSON.stringify({ path: "nope.ts" }),
    });
    assert.equal(result.ok, false);
    assert.match(result.content, /File not found/);
  });

  it("read_file blocks .env", async () => {
    const registry = createDefaultRegistry(root, { approve: async () => true }).registry;
    const result = await executeToolCall(registry, {
      id: "5",
      name: "read_file",
      arguments: JSON.stringify({ path: ".env" }),
    });
    assert.equal(result.ok, false);
    assert.match(result.content, /environment|not allowed|escapes/i);
  });

  it("read_file blocks path traversal", async () => {
    const registry = createDefaultRegistry(root, { approve: async () => true }).registry;
    const result = await executeToolCall(registry, {
      id: "6",
      name: "read_file",
      arguments: JSON.stringify({ path: "../outside.txt" }),
    });
    assert.equal(result.ok, false);
    assert.match(result.content, /escapes the project root/);
  });

  it("search_files finds matching lines and skips excluded dirs", async () => {
    const registry = createDefaultRegistry(root, { approve: async () => true }).registry;
    const result = await executeToolCall(registry, {
      id: "7",
      name: "search_files",
      arguments: JSON.stringify({ query: "hello-karigar" }),
    });
    assert.equal(result.ok, true);
    const body = JSON.parse(result.content) as {
      matches: { path: string; line: number; text: string }[];
    };
    assert.ok(body.matches.some((m) => m.path === "src/hello.ts"));
    assert.ok(
      !body.matches.some((m) => m.path.includes("node_modules")),
    );
  });

  it("search_files does not return .env secrets", async () => {
    const registry = createDefaultRegistry(root, { approve: async () => true }).registry;
    const result = await executeToolCall(registry, {
      id: "8",
      name: "search_files",
      arguments: JSON.stringify({ query: "OPENROUTER_API_KEY" }),
    });
    assert.equal(result.ok, true);
    const body = JSON.parse(result.content) as {
      matches: { path: string }[];
    };
    assert.equal(body.matches.length, 0);
  });

  it("rejects invalid list_files args via Zod", async () => {
    const registry = createDefaultRegistry(root, { approve: async () => true }).registry;
    const result = await executeToolCall(registry, {
      id: "9",
      name: "list_files",
      arguments: JSON.stringify({ path: 42 }),
    });
    assert.equal(result.ok, false);
    assert.match(result.content, /Invalid tool arguments/);
  });
});
