import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import {
  assertNotSecretFile,
  resolveProjectPath,
} from "../src/utils/project-path.js";

const root = path.join(process.cwd(), "tmp-project-root-test");

describe("resolveProjectPath", () => {
  it("resolves relative paths inside the root", () => {
    const resolved = resolveProjectPath(root, "src/index.ts");
    assert.equal(resolved, path.join(root, "src/index.ts"));
  });

  it("rejects absolute paths", () => {
    assert.throws(
      () => resolveProjectPath(root, "/etc/passwd"),
      /Absolute paths/,
    );
  });

  it("rejects path traversal outside the root", () => {
    assert.throws(
      () => resolveProjectPath(root, "../outside"),
      /escapes the project root/,
    );
  });

  it("rejects nested traversal", () => {
    assert.throws(
      () => resolveProjectPath(root, "src/../../outside"),
      /escapes the project root/,
    );
  });
});

describe("assertNotSecretFile", () => {
  it("blocks .env", () => {
    assert.throws(
      () => assertNotSecretFile(path.join(root, ".env")),
      /environment files/,
    );
  });
});
