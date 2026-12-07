import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deletePreviousWord } from "../src/ui/input-edit.js";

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
