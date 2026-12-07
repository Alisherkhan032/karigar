import assert from "node:assert/strict";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { executeToolCall } from "../src/core/tool-executor.js";
import { createConversation } from "../src/core/conversation.js";
import { discoverProjectRoot } from "../src/project/discover-root.js";
import {
  buildProjectContext,
  ProjectContextCache,
} from "../src/project/context.js";
import { detectTechStack } from "../src/project/tech-stack.js";
import { buildProjectTree } from "../src/project/tree.js";
import { createDefaultRegistry } from "../src/tools/create-default-registry.js";

let root: string;
let nested: string;

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-d5-"));
  await fs.mkdir(path.join(root, ".git")); // bare marker dir
  await fs.writeFile(
    path.join(root, "package.json"),
    JSON.stringify({
      name: "demo-app",
      scripts: { build: "tsc", test: "node --test" },
      dependencies: { react: "^18.0.0" },
      devDependencies: { typescript: "^5.0.0", vite: "^5.0.0" },
    }),
  );
  await fs.writeFile(
    path.join(root, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true } }),
  );
  await fs.writeFile(path.join(root, "vite.config.ts"), "export default {};\n");
  await fs.writeFile(path.join(root, "README.md"), "# Demo\n\nHello world.\n");
  await fs.writeFile(path.join(root, ".gitignore"), "secret-dir/\n*.log\n");
  await fs.mkdir(path.join(root, "src"));
  await fs.writeFile(path.join(root, "src", "index.ts"), "export {};\n");
  await fs.mkdir(path.join(root, "node_modules", "x"), { recursive: true });
  await fs.writeFile(path.join(root, "node_modules", "x", "index.js"), "1");
  await fs.mkdir(path.join(root, "secret-dir"));
  await fs.writeFile(path.join(root, "secret-dir", "hidden.txt"), "nope");
  await fs.writeFile(path.join(root, "noise.log"), "log");

  nested = path.join(root, "src", "deep");
  await fs.mkdir(nested, { recursive: true });
});

after(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("discoverProjectRoot", () => {
  it("finds git root from nested directory", () => {
    const result = discoverProjectRoot(nested);
    assert.equal(result.source, "git");
    assert.equal(result.root, fsSync.realpathSync(root));
  });

  it("uses cwd when no markers", async () => {
    const bare = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-bare-"));
    try {
      const result = discoverProjectRoot(bare);
      assert.equal(result.source, "cwd");
      assert.equal(result.root, fsSync.realpathSync(bare));
    } finally {
      await fs.rm(bare, { recursive: true, force: true });
    }
  });

  it("uses package.json marker when no git", async () => {
    const bare = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-pkg-"));
    try {
      await fs.writeFile(
        path.join(bare, "package.json"),
        JSON.stringify({ name: "x" }),
      );
      const sub = path.join(bare, "a", "b");
      await fs.mkdir(sub, { recursive: true });
      const result = discoverProjectRoot(sub);
      assert.equal(result.source, "marker");
      assert.equal(result.marker, "package.json");
      assert.equal(result.root, fsSync.realpathSync(bare));
    } finally {
      await fs.rm(bare, { recursive: true, force: true });
    }
  });

  it("honours explicit override", () => {
    const result = discoverProjectRoot(nested, root);
    assert.equal(result.source, "override");
    assert.equal(result.root, fsSync.realpathSync(root));
  });

  it("prefers git over nested package marker", async () => {
    // nested already under git root
    const result = discoverProjectRoot(nested);
    assert.equal(result.source, "git");
  });
});

describe("buildProjectTree", () => {
  it("excludes node_modules and respects gitignore", () => {
    const tree = buildProjectTree(root, { maxDepth: 5, maxEntries: 100 });
    assert.doesNotMatch(tree.tree, /node_modules/);
    assert.doesNotMatch(tree.tree, /secret-dir/);
    assert.doesNotMatch(tree.tree, /noise\.log/);
    assert.match(tree.tree, /src/);
    assert.match(tree.tree, /package\.json/);
  });

  it("respects maxEntries truncation", () => {
    const tree = buildProjectTree(root, { maxDepth: 5, maxEntries: 3 });
    assert.equal(tree.truncated, true);
    assert.ok(tree.entryCount <= 3);
  });

  it("skips unsafe symlinks", async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), "karigar-out-"));
    const link = path.join(root, "bad-link");
    try {
      await fs.symlink(outside, link);
      const tree = buildProjectTree(root, { maxDepth: 2, maxEntries: 100 });
      assert.match(tree.tree, /skipped unsafe symlink|bad-link/);
      assert.doesNotMatch(
        tree.tree,
        new RegExp(path.basename(outside).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
      );
    } finally {
      await fs.rm(link, { force: true });
      await fs.rm(outside, { recursive: true, force: true });
    }
  });
});

describe("detectTechStack", () => {
  it("detects TS/React/Vite with evidence", () => {
    const tech = detectTechStack(root);
    assert.equal(tech.name, "demo-app");
    assert.ok(tech.languages.some((l) => /TypeScript/i.test(l.claim)));
    assert.ok(tech.frameworks.some((f) => f.claim === "React"));
    assert.ok(tech.frameworks.some((f) => f.claim === "Vite"));
    assert.ok(tech.scripts.build);
    assert.ok(tech.configFiles.includes("package.json"));
  });
});

describe("ProjectContextCache", () => {
  it("caches until refresh", async () => {
    const cache = new ProjectContextCache(root);
    const first = cache.get();
    await fs.writeFile(path.join(root, "NEW.md"), "x");
    const second = cache.get();
    assert.equal(first.discoveredAt, second.discoveredAt);
    assert.doesNotMatch(second.tree.tree, /NEW\.md/);

    const refreshed = cache.refresh();
    assert.notEqual(refreshed.discoveredAt, first.discoveredAt);
    assert.match(refreshed.tree.tree, /NEW\.md/);
  });

  it("buildProjectContext includes readme and omits .env", async () => {
    await fs.writeFile(path.join(root, ".env"), "SECRET=1\n");
    const ctx = buildProjectContext(root);
    assert.match(ctx.summaryText, /Demo/);
    assert.doesNotMatch(ctx.summaryText, /SECRET=1/);
    assert.doesNotMatch(ctx.tree.tree, /\.env/);
  });
});

describe("project tools", () => {
  it("get_project_info / tree / refresh work via registry", async () => {
    const cache = new ProjectContextCache(root);
    const { registry } = createDefaultRegistry(
      root,
      { approve: async () => true },
      cache,
    );

    const info = await executeToolCall(registry, {
      id: "1",
      name: "get_project_info",
      arguments: "{}",
    });
    assert.equal(info.ok, true);
    assert.match(info.content, /demo-app/);

    const tree = await executeToolCall(registry, {
      id: "2",
      name: "get_project_tree",
      arguments: "{}",
    });
    assert.equal(tree.ok, true);
    assert.match(tree.content, /package\.json/);

    await fs.writeFile(path.join(root, "EXTRA.txt"), "e");
    const refreshed = await executeToolCall(registry, {
      id: "3",
      name: "refresh_project_context",
      arguments: "{}",
    });
    assert.equal(refreshed.ok, true);
    assert.match(cache.get().tree.tree, /EXTRA\.txt/);
  });

  it("createConversation injects project context as system message", () => {
    const messages = createConversation("Project root: /tmp/x");
    assert.equal(messages.length, 2);
    assert.equal(messages[0]?.role, "system");
    assert.equal(messages[1]?.role, "system");
    assert.match(messages[1]?.content ?? "", /Project root/);
  });
});
