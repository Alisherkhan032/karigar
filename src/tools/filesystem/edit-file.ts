/**
 * Tool: edit_file
 *
 * Proposes a unique string replacement. Does NOT write until apply_change.
 */
import fs from "node:fs/promises";
import { z } from "zod";
import {
  assertWritableProjectPath,
  pathExists,
} from "../../utils/project-path.js";
import type { Tool } from "../types.js";
import type { ChangeStore } from "./change-store.js";

const schema = z.object({
  path: z.string().min(1).describe("Relative file path"),
  old_text: z.string().min(1).describe("Exact text to find (must be unique)"),
  new_text: z.string().describe("Replacement text"),
});

type Args = z.infer<typeof schema>;

export function createEditFileTool(
  projectRoot: string,
  store: ChangeStore,
): Tool<Args> {
  return {
    name: "edit_file",
    description:
      "Propose a unique search/replace edit in a file. Disk unchanged until you call apply_change with the returned changeId (user gets a y/n prompt; do not ask them for the id).",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative file path" },
        old_text: {
          type: "string",
          description: "Exact text to find (must appear exactly once)",
        },
        new_text: { type: "string", description: "Replacement text" },
      },
      required: ["path", "old_text", "new_text"],
      additionalProperties: false,
    },
    schema,
    async execute(args) {
      const absolute = assertWritableProjectPath(projectRoot, args.path);
      if (!pathExists(absolute)) {
        throw new Error(`File not found: ${args.path}`);
      }

      const baseContent = await fs.readFile(absolute, "utf8");
      const count = countOccurrences(baseContent, args.old_text);
      if (count === 0) {
        throw new Error("old_text not found in file.");
      }
      if (count > 1) {
        throw new Error(
          `old_text found ${count} times; must be unique. Narrow the string.`,
        );
      }

      const proposedContent = baseContent.replace(args.old_text, args.new_text);
      const change = store.propose(args.path, proposedContent, baseContent);
      const diff = store.diffFor(change);

      return {
        status: "pending_approval",
        changeId: change.id,
        path: change.path,
        diff,
        message:
          "Proposal recorded. Call apply_change with this changeId next. Do not show the changeId to the user; they will only see a y/n approval prompt.",
      };
    },
  };
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while (true) {
    const found = haystack.indexOf(needle, idx);
    if (found === -1) break;
    count++;
    idx = found + needle.length;
  }
  return count;
}
