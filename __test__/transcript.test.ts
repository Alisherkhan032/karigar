import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  flattenTranscript,
  sliceViewport,
  wrapText,
} from "../src/ui/transcript.js";
import type { UiMessage } from "../src/ui/types.js";

describe("wrapText", () => {
  it("wraps long lines at width", () => {
    const lines = wrapText("abcdefghijklmnop", 8);
    assert.deepEqual(lines, ["abcdefgh", "ijklmnop"]);
  });

  it("preserves explicit newlines", () => {
    assert.deepEqual(wrapText("a\nb", 40), ["a", "b"]);
  });
});

describe("flattenTranscript + sliceViewport", () => {
  const messages: UiMessage[] = [
    { id: "u1", role: "user", text: "first" },
    { id: "a1", role: "assistant", text: "answer one" },
    { id: "u2", role: "user", text: "second" },
    { id: "a2", role: "assistant", text: "answer two" },
  ];

  it("includes every turn as labeled lines", () => {
    const lines = flattenTranscript(messages, { width: 40 });
    const texts = lines.map((l) => l.text);
    assert.ok(texts.includes("› you"));
    assert.ok(texts.includes("first"));
    assert.ok(texts.includes("second"));
    assert.ok(texts.includes("answer two"));
  });

  it("scrollOffset 0 shows the bottom of the transcript", () => {
    const lines = flattenTranscript(messages, { width: 40 });
    const { visible, newer } = sliceViewport(lines, 4, 0);
    assert.equal(newer, 0);
    assert.ok(visible.some((l) => l.text.includes("answer two") || l.text === "karigar"));
  });

  it("higher scrollOffset reveals older lines", () => {
    const lines = flattenTranscript(messages, { width: 40 });
    const bottom = sliceViewport(lines, 3, 0);
    const up = sliceViewport(lines, 3, bottom.maxOffset);
    assert.ok(up.older === 0);
    assert.ok(up.newer > 0);
    assert.ok(up.visible.some((l) => l.text === "first" || l.text === "› you"));
  });
});
