import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterSlashCommands } from "../src/ui/slash-commands.js";

describe("filterSlashCommands", () => {
  it("returns nothing until input starts with /", () => {
    assert.deepEqual(filterSlashCommands(""), []);
    assert.deepEqual(filterSlashCommands("plan"), []);
  });

  it("lists both commands for bare /", () => {
    const items = filterSlashCommands("/");
    assert.equal(items.length, 2);
    assert.deepEqual(
      items.map((i) => i.command),
      ["/agent", "/plan"],
    );
  });

  it("filters by prefix", () => {
    assert.deepEqual(
      filterSlashCommands("/p").map((i) => i.command),
      ["/plan"],
    );
    assert.deepEqual(
      filterSlashCommands("/ag").map((i) => i.command),
      ["/agent"],
    );
  });
});
