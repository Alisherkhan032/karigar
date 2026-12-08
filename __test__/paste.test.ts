import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clampComposerDisplay,
  countPasteLines,
  displayPasteInput,
  expandPastePlaceholders,
  formatPastePlaceholder,
  normalizePaste,
  preparePasteInsertion,
  shouldCompactPaste,
} from "../src/ui/paste.js";

describe("normalizePaste", () => {
  it("normalizes CRLF and CR to LF", () => {
    assert.equal(normalizePaste("a\r\nb\rc"), "a\nb\nc");
  });

  it("strips ANSI sequences", () => {
    assert.equal(normalizePaste("\u001b[31mred\u001b[0m"), "red");
  });
});

describe("shouldCompactPaste", () => {
  it("compacts when 3+ lines", () => {
    assert.equal(shouldCompactPaste("a\nb\nc"), true);
    assert.equal(shouldCompactPaste("a\nb"), false);
  });

  it("compacts when longer than 150 chars", () => {
    assert.equal(shouldCompactPaste("x".repeat(151)), true);
    assert.equal(shouldCompactPaste("x".repeat(150)), false);
  });
});

describe("preparePasteInsertion + expand", () => {
  it("inserts short paste as-is", () => {
    const blobs = new Map<string, string>();
    const { insertion, compacted } = preparePasteInsertion("hi there", blobs);
    assert.equal(compacted, false);
    assert.equal(insertion, "hi there");
    assert.equal(blobs.size, 0);
  });

  it("compacts large paste and expands on submit", () => {
    const blobs = new Map<string, string>();
    const body = "one\ntwo\nthree\nfour";
    const { insertion, compacted } = preparePasteInsertion(body, blobs, () => "ab12");
    assert.equal(compacted, true);
    assert.equal(insertion, formatPastePlaceholder(4, "ab12"));
    assert.equal(blobs.get("ab12"), body);

    const expanded = expandPastePlaceholders(`please review ${insertion}`, blobs);
    assert.equal(expanded, `please review ${body}`);
    assert.equal(blobs.size, 0);
  });

  it("leaves unknown placeholders alone", () => {
    const blobs = new Map<string, string>();
    const raw = "[Pasted ~2 lines #zzzz]";
    assert.equal(expandPastePlaceholders(raw, blobs), raw);
  });
});

describe("display helpers", () => {
  it("counts lines", () => {
    assert.equal(countPasteLines(""), 0);
    assert.equal(countPasteLines("a"), 1);
    assert.equal(countPasteLines("a\nb"), 2);
  });

  it("flattens newlines for composer display", () => {
    assert.equal(displayPasteInput("a\nb"), "a↵b");
  });

  it("clamps long composer text to the end with ellipsis", () => {
    assert.equal(clampComposerDisplay("hello", 10), "hello");
    assert.equal(clampComposerDisplay("abcdefghij", 5), "…ghij");
    assert.equal(clampComposerDisplay("a\nb\nc", 5), "a↵b↵c");
  });
});
