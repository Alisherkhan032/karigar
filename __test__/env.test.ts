import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { envFileHint, packageRootIfCheckout } from "../src/utils/env.js";

describe("env paths", () => {
  it("hints at ~/.karigar/.env for installs", () => {
    assert.equal(envFileHint(), path.join(os.homedir(), ".karigar", ".env"));
  });

  it("detects package root when running from this checkout", () => {
    const root = packageRootIfCheckout();
    assert.ok(root);
    if (!root) return;
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
      name: string;
    };
    assert.equal(pkg.name, "karigar");
  });
});
