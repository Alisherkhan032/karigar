import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deletePreviousWord, isDeleteWordChord } from "../src/ui/input-edit.js";

describe("deletePreviousWord", () => {
  it("removes the last word", () => {
    assert.equal(deletePreviousWord("hello world"), "hello ");
  });

  it("trims trailing spaces then removes the word", () => {
    assert.equal(deletePreviousWord("hello world  "), "hello ");
  });

  it("clears a single word", () => {
    assert.equal(deletePreviousWord("hello"), "");
  });

  it("returns empty for empty input", () => {
    assert.equal(deletePreviousWord(""), "");
  });
});

describe("isDeleteWordChord", () => {
  const none = {
    meta: false,
    super: false,
    ctrl: false,
    backspace: false,
    delete: false,
  };

  it("matches Cmd+Delete via super", () => {
    assert.equal(isDeleteWordChord("", { ...none, super: true, delete: true }), true);
  });

  it("matches Option+Backspace via meta", () => {
    assert.equal(isDeleteWordChord("", { ...none, meta: true, backspace: true }), true);
  });

  it("matches Ctrl+W", () => {
    assert.equal(isDeleteWordChord("w", { ...none, ctrl: true }), true);
    assert.equal(isDeleteWordChord("\x17", none), true);
  });

  it("ignores plain backspace", () => {
    assert.equal(isDeleteWordChord("", { ...none, backspace: true }), false);
  });
});
