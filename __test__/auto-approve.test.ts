import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseModeCommand, wrapApprove } from "../src/core/auto-approve.js";
import type { SessionMode } from "../src/tools/session-context.js";
import type { ApproveFn } from "../src/tools/types.js";

describe("wrapApprove", () => {
  it("auto-approves apply_change in agent mode", async () => {
    const calls: string[] = [];
    const base: ApproveFn = async (req) => {
      calls.push(req.kind);
      return false;
    };
    const mode: SessionMode = "agent";
    const approve = wrapApprove(base, () => mode);
    assert.equal(await approve({ kind: "apply_change", summary: "edit" }), true);
    assert.deepEqual(calls, []);
  });

  it("still asks for run_command and rollback in agent mode", async () => {
    const calls: string[] = [];
    const base: ApproveFn = async (req) => {
      calls.push(req.kind);
      return true;
    };
    const approve = wrapApprove(base, () => "agent");
    assert.equal(await approve({ kind: "run_command", summary: "npm test" }), true);
    assert.equal(await approve({ kind: "rollback_change", summary: "undo" }), true);
    assert.deepEqual(calls, ["run_command", "rollback_change"]);
  });

  it("denies approvals in plan mode", async () => {
    const base: ApproveFn = async () => true;
    const approve = wrapApprove(base, () => "plan");
    assert.equal(await approve({ kind: "apply_change", summary: "x" }), false);
    assert.equal(await approve({ kind: "run_command", summary: "x" }), false);
  });
});

describe("parseModeCommand", () => {
  it("parses slash and bare commands", () => {
    assert.equal(parseModeCommand("/plan"), "plan");
    assert.equal(parseModeCommand("plan"), "plan");
    assert.equal(parseModeCommand("/agent"), "agent");
    assert.equal(parseModeCommand("agent"), "agent");
    assert.equal(parseModeCommand("hello"), null);
  });
});
