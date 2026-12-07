import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { executeToolCall } from "../src/core/tool-executor.js";
import { createDefaultRegistry } from "../src/tools/create-default-registry.js";
import type { SessionToolContext } from "../src/tools/session-context.js";
import {
  assertNotSecretFile,
  assertWritableProjectPath,
  resolveProjectPath,
} from "../src/utils/project-path.js";
import { unifiedDiff } from "../src/utils/diff.js";
import {
  assertAllowedExecutable,
  assertNotDestructive,
} from "../src/tools/shell/policy.js";
import { projectStateDir } from "../src/utils/karigar-home.js";

let root: string;
let approveYes: SessionToolContext;
let approveNo: SessionToolContext;

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-d4-"));
  await fs.mkdir(path.join(root, "src"));
  await fs.writeFile(path.join(root, "src", "a.ts"), "const x = 1;\n");
  await fs.writeFile(path.join(root, ".env"), "SECRET=1\n");
  await fs.mkdir(path.join(root, ".git"));
  await fs.writeFile(path.join(root, ".git", "config"), "x\n");

  approveYes = { approve: async () => true, toolTimeoutMs: 5_000 };
  approveNo = { approve: async () => false, toolTimeoutMs: 5_000 };
});

after(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("Day4 path security", () => {
  it("rejects path traversal", () => {
    assert.throws(() => resolveProjectPath(root, "../outside"), /escapes/);
  });

  it("rejects symlink escape", async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-out-"));
    const link = path.join(root, "escape-link");
    try {
      await fs.symlink(outside, link);
      assert.throws(() => resolveProjectPath(root, "escape-link"), /escapes|Symlink/);
    } finally {
      await fs.rm(link, { force: true });
      await fs.rm(outside, { recursive: true, force: true });
    }
  });

  it("blocks .env and .git writes", () => {
    assert.throws(() => assertNotSecretFile(path.join(root, ".env")), /not allowed/);
    assert.throws(
      () => assertWritableProjectPath(root, ".git/config"),
      /not allowed|\.git/,
    );
  });
});

describe("Day4 file propose/apply/rollback", () => {
  it("write_file does not touch disk until apply", async () => {
    const { registry } = createDefaultRegistry(root, approveYes);
    const target = path.join(root, "src", "new.ts");

    const propose = await executeToolCall(registry, {
      id: "1",
      name: "write_file",
      arguments: JSON.stringify({
        path: "src/new.ts",
        content: "export const n = 1;\n",
      }),
    });
    assert.equal(propose.ok, true);
    await assert.rejects(fs.access(target));

    const body = JSON.parse(propose.content) as {
      changeId: string;
      diff: string;
      status: string;
    };
    assert.equal(body.status, "pending_approval");
    assert.match(body.diff, /\+/);

    const applied = await executeToolCall(registry, {
      id: "2",
      name: "apply_change",
      arguments: JSON.stringify({ changeId: body.changeId }),
    });
    assert.equal(applied.ok, true);
    const written = await fs.readFile(target, "utf8");
    assert.equal(written, "export const n = 1;\n");

    // backup lives under ~/.karigar, not inside the target project
    await fs.access(
      path.join(projectStateDir(root), "backups", body.changeId, "meta.json"),
    );
    await assert.rejects(fs.access(path.join(root, ".karigar")));
  });

  it("rejects apply when user says no", async () => {
    const { registry } = createDefaultRegistry(root, approveNo);
    const propose = await executeToolCall(registry, {
      id: "1",
      name: "write_file",
      arguments: JSON.stringify({
        path: "src/rejected.ts",
        content: "nope\n",
      }),
    });
    const { changeId } = JSON.parse(propose.content) as { changeId: string };
    const applied = await executeToolCall(registry, {
      id: "2",
      name: "apply_change",
      arguments: JSON.stringify({ changeId }),
    });
    assert.equal(applied.ok, true);
    const body = JSON.parse(applied.content) as { status: string };
    assert.equal(body.status, "rejected");
    await assert.rejects(fs.access(path.join(root, "src", "rejected.ts")));
  });

  it("edit_file + rollback restores backup", async () => {
    const { registry } = createDefaultRegistry(root, approveYes);
    const propose = await executeToolCall(registry, {
      id: "1",
      name: "edit_file",
      arguments: JSON.stringify({
        path: "src/a.ts",
        old_text: "const x = 1;",
        new_text: "const x = 2;",
      }),
    });
    assert.equal(propose.ok, true);
    const { changeId } = JSON.parse(propose.content) as { changeId: string };

    const applied = await executeToolCall(registry, {
      id: "2",
      name: "apply_change",
      arguments: JSON.stringify({ changeId }),
    });
    assert.equal(applied.ok, true);
    assert.equal(await fs.readFile(path.join(root, "src", "a.ts"), "utf8"), "const x = 2;\n");

    const rolled = await executeToolCall(registry, {
      id: "3",
      name: "rollback_change",
      arguments: JSON.stringify({ changeId }),
    });
    assert.equal(rolled.ok, true);
    assert.equal(await fs.readFile(path.join(root, "src", "a.ts"), "utf8"), "const x = 1;\n");
  });

  it("refuses apply if file changed under us", async () => {
    const { registry } = createDefaultRegistry(root, approveYes);
    await fs.writeFile(path.join(root, "src", "race.ts"), "v1\n");
    const propose = await executeToolCall(registry, {
      id: "1",
      name: "write_file",
      arguments: JSON.stringify({
        path: "src/race.ts",
        content: "v2\n",
      }),
    });
    const { changeId } = JSON.parse(propose.content) as { changeId: string };
    await fs.writeFile(path.join(root, "src", "race.ts"), "user-edit\n");

    const applied = await executeToolCall(registry, {
      id: "2",
      name: "apply_change",
      arguments: JSON.stringify({ changeId }),
    });
    assert.equal(applied.ok, false);
    assert.match(applied.content, /changed on disk|unrelated/i);
    assert.equal(
      await fs.readFile(path.join(root, "src", "race.ts"), "utf8"),
      "user-edit\n",
    );
  });

  it("get_file_diff returns unified diff", async () => {
    const { registry } = createDefaultRegistry(root, approveYes);
    const propose = await executeToolCall(registry, {
      id: "1",
      name: "write_file",
      arguments: JSON.stringify({
        path: "src/diffme.ts",
        content: "hello\n",
      }),
    });
    const { changeId } = JSON.parse(propose.content) as { changeId: string };
    const diffResult = await executeToolCall(registry, {
      id: "2",
      name: "get_file_diff",
      arguments: JSON.stringify({ changeId }),
    });
    assert.equal(diffResult.ok, true);
    const body = JSON.parse(diffResult.content) as { diff: string };
    assert.match(body.diff, /hello/);
  });

  it("unifiedDiff helper marks changes", () => {
    const d = unifiedDiff("a\n", "b\n", "f.ts");
    assert.match(d, /--- a\/f.ts/);
    assert.match(d, /-a/);
    assert.match(d, /\+b/);
  });
});

describe("Day4 run_command", () => {
  it("runs an allowlisted command after approval", async () => {
    const { registry } = createDefaultRegistry(root, approveYes);
    const result = await executeToolCall(registry, {
      id: "1",
      name: "run_command",
      arguments: JSON.stringify({
        executable: "node",
        args: ["-e", "process.stdout.write('ok')"],
      }),
    });
    assert.equal(result.ok, true);
    const body = JSON.parse(result.content) as {
      status: string;
      exitCode: number;
      stdout: string;
    };
    assert.equal(body.status, "completed");
    assert.equal(body.exitCode, 0);
    assert.equal(body.stdout, "ok");
  });

  it("rejects command when user says no", async () => {
    const { registry } = createDefaultRegistry(root, approveNo);
    const result = await executeToolCall(registry, {
      id: "1",
      name: "run_command",
      arguments: JSON.stringify({ executable: "pwd", args: [] }),
    });
    assert.equal(result.ok, true);
    const body = JSON.parse(result.content) as { status: string };
    assert.equal(body.status, "rejected");
  });

  it("denies unknown executables", () => {
    assert.throws(() => assertAllowedExecutable("curl"), /allowlist/);
  });

  it("blocks destructive patterns", () => {
    assert.throws(
      () => assertNotDestructive("rm", ["-rf", "/"]),
      /destructive|blocked/i,
    );
  });

  it("times out long commands", async () => {
    const ctx: SessionToolContext = {
      approve: async () => true,
      toolTimeoutMs: 100,
    };
    const { registry } = createDefaultRegistry(root, ctx);
    const result = await executeToolCall(registry, {
      id: "1",
      name: "run_command",
      arguments: JSON.stringify({
        executable: "node",
        args: ["-e", "while(true){}"],
      }),
    }, { timeoutMs: 5_000 });
    assert.equal(result.ok, true);
    const body = JSON.parse(result.content) as { timedOut: boolean };
    assert.equal(body.timedOut, true);
  });

  it("honours cancellation", async () => {
    const ac = new AbortController();
    const ctx: SessionToolContext = {
      approve: async () => true,
      toolTimeoutMs: 10_000,
      signal: ac.signal,
    };
    const { registry } = createDefaultRegistry(root, ctx);
    const pending = executeToolCall(registry, {
      id: "1",
      name: "run_command",
      arguments: JSON.stringify({
        executable: "node",
        args: ["-e", "setTimeout(()=>{}, 5000)"],
      }),
    });
    setTimeout(() => ac.abort(), 50);
    const result = await pending;
    assert.equal(result.ok, true);
    const body = JSON.parse(result.content) as { cancelled: boolean };
    assert.equal(body.cancelled, true);
  });

  it("caps huge stdout", async () => {
    const { registry } = createDefaultRegistry(root, approveYes);
    const result = await executeToolCall(registry, {
      id: "1",
      name: "run_command",
      arguments: JSON.stringify({
        executable: "node",
        args: [
          "-e",
          "process.stdout.write(Buffer.alloc(300000, 65))",
        ],
      }),
    });
    assert.equal(result.ok, true);
    const body = JSON.parse(result.content) as {
      truncated: boolean;
      stdout: string;
    };
    assert.equal(body.truncated, true);
    assert.ok(body.stdout.length <= 200_000);
  });
});
