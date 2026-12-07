/**
 * Tool: write_file
 *
 * Proposes creating/overwriting a file. Does NOT write to disk until
 * apply_change is approved.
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
  content: z.string().describe("Full new file contents"),
});

type Args = z.infer<typeof schema>;

export function createWriteFileTool(
  projectRoot: string,
  store: ChangeStore,
): Tool<Args> {
  return {
    name: "write_file",
    description:
      "Propose writing a full file (create or overwrite). Returns a changeId and diff; call apply_change to apply after user approval.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative file path" },
        content: { type: "string", description: "Full new file contents" },
      },
      required: ["path", "content"],
      additionalProperties: false,
    },
    schema,
    async execute(args) {
      const absolute = assertWritableProjectPath(projectRoot, args.path);
      let baseContent: string | null = null;
      if (pathExists(absolute)) {
        baseContent = await fs.readFile(absolute, "utf8");
      }

      const change = store.propose(args.path, args.content, baseContent);
      const diff = store.diffFor(change);

      return {
        status: "pending_approval",
        changeId: change.id,
        path: change.path,
        diff,
        message:
          "Proposal recorded. Call apply_change with this changeId after the user can approve.",
      };
    },
  };
}
