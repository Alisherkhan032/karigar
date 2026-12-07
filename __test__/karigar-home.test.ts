import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  karigarHome,
  projectStateDir,
} from "../src/utils/karigar-home.js";

describe("karigarHome / projectStateDir", () => {
  it("lives under the user home, not the project root", () => {
    const project = "/tmp/some-other-app";
    const home = karigarHome();
    const state = projectStateDir(project);
    assert.equal(home, path.join(os.homedir(), ".karigar"));
    assert.ok(state.startsWith(home));
    assert.ok(!state.startsWith(project));
  });

  it("isolates different project roots", () => {
    const a = projectStateDir("/tmp/app-a");
    const b = projectStateDir("/tmp/app-b");
    assert.notEqual(a, b);
  });
});
