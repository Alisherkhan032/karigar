import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { wrapApprove } from "../src/core/auto-approve.js";
import type { ApproveFn } from "../src/tools/types.js";

describe("wrapApprove", () => {
  it("passes through when autoEdits is off", async () => {
    const calls: string[] = [];
    const base: ApproveFn = async (req) => {
      calls.push(req.kind);
      return false;
    };
    const approve = wrapApprove(base, false);
    assert.equal(
      await approve({ kind: "apply_change", summary: "x" }),
      false,
    );
    assert.deepEqual(calls, ["apply_change"]);
  });

  it("auto-approves apply_change and rollback_change", async () => {
    const calls: string[] = [];
    const base: ApproveFn = async (req) => {
      calls.push(req.kind);
      return false;
    };
    const approve = wrapApprove(base, true);
    assert.equal(
      await approve({ kind: "apply_change", summary: "edit" }),
      true,
    );
    assert.equal(
      await approve({ kind: "rollback_change", summary: "undo" }),
      true,
    );
    assert.deepEqual(calls, []);
  });

  it("still asks for run_command when autoEdits is on", async () => {
    const base: ApproveFn = async (req) => {
      assert.equal(req.kind, "run_command");
      return true;
    };
    const approve = wrapApprove(base, true);
    assert.equal(
      await approve({ kind: "run_command", summary: "npm test" }),
      true,
    );
  });
});
