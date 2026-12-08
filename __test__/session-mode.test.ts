import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { wrapApprove } from "../src/core/auto-approve.js";
import { createConversation, setSessionModePrompt } from "../src/core/conversation.js";
import { executeToolCall } from "../src/core/tool-executor.js";
import { ErrorCode } from "../src/errors/codes.js";
import { createDefaultRegistry } from "../src/tools/create-default-registry.js";
import type { SessionMode } from "../src/tools/session-context.js";

describe("session mode prompts", () => {
  it("seeds an agent mode system message by default", () => {
    const messages = createConversation();
    assert.ok(
      messages.some((m) => m.role === "system" && m.content?.includes("Session mode: agent")),
    );
  });

  it("setSessionModePrompt switches the mode hint", () => {
    const messages = createConversation(undefined, { mode: "agent" });
    setSessionModePrompt(messages, "plan");
    const modeMsg = messages.find(
      (m) => m.role === "system" && m.content?.startsWith("[karigar:session-mode]"),
    );
    assert.ok(modeMsg?.content?.includes("Session mode: plan"));
    assert.equal(
      messages.filter((m) => m.role === "system" && m.content?.startsWith("[karigar:session-mode]"))
        .length,
      1,
    );
  });
});

describe("plan mode blocks mutators", () => {
  let root: string;

  before(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-mode-"));
    await fs.writeFile(path.join(root, "a.ts"), "const x = 1;\n");
  });

  after(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("rejects write_file / apply_change / run_command with PLAN_MODE", async () => {
    const { registry } = createDefaultRegistry(root, {
      mode: "plan",
      approve: async () => true,
    });

    for (const call of [
      {
        id: "1",
        name: "write_file",
        arguments: JSON.stringify({ path: "b.ts", content: "y\n" }),
      },
      {
        id: "2",
        name: "apply_change",
        arguments: JSON.stringify({ changeId: "nope" }),
      },
      {
        id: "3",
        name: "run_command",
        arguments: JSON.stringify({ executable: "true" }),
      },
    ]) {
      const result = await executeToolCall(registry, call, { mode: "plan" });
      assert.equal(result.ok, false);
      const body = JSON.parse(result.content);
      assert.equal(body.error.code, ErrorCode.PLAN_MODE);
    }

    const disk = await fs.readFile(path.join(root, "a.ts"), "utf8");
    assert.equal(disk, "const x = 1;\n");
    await assert.rejects(() => fs.access(path.join(root, "b.ts")));
  });
});

describe("agent mode auto-applies file changes", () => {
  let root: string;

  before(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-agent-"));
    await fs.writeFile(path.join(root, "a.ts"), "const x = 1;\n");
  });

  after(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("apply_change does not call interactive approve", async () => {
    const mode: SessionMode = "agent";
    let interactiveCalls = 0;
    const interactive = async () => {
      interactiveCalls += 1;
      return false;
    };
    const approve = wrapApprove(interactive, () => mode);
    const { registry } = createDefaultRegistry(root, {
      mode: "agent",
      approve,
      interactiveApprove: interactive,
    });

    const propose = await executeToolCall(registry, {
      id: "1",
      name: "write_file",
      arguments: JSON.stringify({
        path: "a.ts",
        content: "const x = 2;\n",
      }),
    });
    assert.equal(propose.ok, true);
    const changeId = JSON.parse(propose.content).changeId as string;

    const apply = await executeToolCall(
      registry,
      {
        id: "2",
        name: "apply_change",
        arguments: JSON.stringify({ changeId }),
      },
      { mode: "agent" },
    );
    assert.equal(apply.ok, true);
    assert.equal(JSON.parse(apply.content).status, "applied");
    assert.equal(interactiveCalls, 0);
    const disk = await fs.readFile(path.join(root, "a.ts"), "utf8");
    assert.equal(disk, "const x = 2;\n");
  });

  it("run_command still prompts", async () => {
    let interactiveCalls = 0;
    const interactive = async () => {
      interactiveCalls += 1;
      return false;
    };
    const approve = wrapApprove(interactive, () => "agent");
    const { registry } = createDefaultRegistry(root, {
      mode: "agent",
      approve,
      interactiveApprove: interactive,
    });

    const result = await executeToolCall(
      registry,
      {
        id: "1",
        name: "run_command",
        arguments: JSON.stringify({ executable: "true" }),
      },
      { mode: "agent" },
    );
    assert.equal(result.ok, true);
    assert.equal(JSON.parse(result.content).status, "rejected");
    assert.equal(interactiveCalls, 1);
  });
});
