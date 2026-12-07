import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { splitBlocks, tokenizeInline } from "../src/ui/markdown.js";
import { groupTurns } from "../src/ui/turns.js";
import type { UiMessage } from "../src/ui/types.js";

describe("markdown tokenizeInline", () => {
  it("parses bold, italic, and inline code", () => {
    const parts = tokenizeInline("see **bold** and *ital* plus `x = 1`");
    assert.deepEqual(
      parts.map((p) => [p.type, p.value]),
      [
        ["text", "see "],
        ["bold", "bold"],
        ["text", " and "],
        ["italic", "ital"],
        ["text", " plus "],
        ["code", "x = 1"],
      ],
    );
  });

  it("parses links as display text", () => {
    const parts = tokenizeInline("go [here](https://x.test)");
    assert.equal(parts[1]?.type, "link");
    assert.equal(parts[1]?.value, "here");
  });
});

describe("markdown splitBlocks", () => {
  it("splits fences, headings, and lists", () => {
    const md = [
      "## Title",
      "",
      "Hello **world**",
      "",
      "- one",
      "- two",
      "",
      "```ts",
      "const a = 1",
      "```",
    ].join("\n");
    const blocks = splitBlocks(md);
    assert.equal(blocks[0]?.type, "heading");
    assert.equal(blocks[1]?.type, "para");
    assert.equal(blocks[2]?.type, "list");
    assert.equal(blocks[3]?.type, "code");
    if (blocks[3]?.type === "code") {
      assert.equal(blocks[3].lang, "ts");
      assert.equal(blocks[3].code, "const a = 1");
    }
  });
});

describe("groupTurns", () => {
  it("splits on each user message", () => {
    const messages: UiMessage[] = [
      { id: "s", role: "system", text: "hi" },
      { id: "u1", role: "user", text: "q1" },
      { id: "a1", role: "assistant", text: "a1" },
      { id: "u2", role: "user", text: "q2" },
      { id: "a2", role: "assistant", text: "a2" },
    ];
    const turns = groupTurns(messages);
    assert.equal(turns.length, 2);
    assert.equal(turns[0]?.[0]?.role, "system");
    assert.equal(turns[0]?.[1]?.text, "q1");
    assert.equal(turns[1]?.[0]?.text, "q2");
  });
});
