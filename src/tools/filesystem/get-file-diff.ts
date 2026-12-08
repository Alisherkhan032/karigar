/**
 * Tool: get_file_diff
 *
 * Show a unified diff for a pending changeId, or for arbitrary path+content.
 */
import fs from "node:fs/promises";
import { z } from "zod";
import { unifiedDiff } from "../../utils/diff.js";
import { assertWritableProjectPath, pathExists } from "../../utils/project-path.js";
import type { Tool } from "../types.js";
import type { ChangeStore } from "./change-store.js";

const schema = z
  .object({
    changeId: z.string().optional().describe("Pending/applied change id"),
    path: z.string().optional().describe("Relative path (with content)"),
    content: z.string().optional().describe("Proposed content to diff against disk"),
  })
  .superRefine((val, ctx) => {
    if (val.changeId) return;
    if (val.path !== undefined && val.content !== undefined) return;
    ctx.addIssue({
      code: "custom",
      message: "Provide changeId, or both path and content.",
    });
  });

type Args = z.infer<typeof schema>;

export function createGetFileDiffTool(projectRoot: string, store: ChangeStore): Tool<Args> {
  return {
    name: "get_file_diff",
    description:
      "Return a unified diff for a pending changeId, or for path+content vs current disk.",
    parameters: {
      type: "object",
      properties: {
        changeId: { type: "string", description: "Pending change id" },
        path: { type: "string", description: "Relative path" },
        content: { type: "string", description: "Proposed content" },
      },
      additionalProperties: false,
    },
    schema,
    async execute(args) {
      if (args.changeId) {
        const change = store.get(args.changeId);
        if (!change) {
          throw new Error(`Unknown changeId: ${args.changeId}`);
        }
        return {
          changeId: change.id,
          path: change.path,
          status: change.status,
          diff: store.diffFor(change),
        };
      }

      const filePath = args.path;
      const content = args.content;
      if (filePath === undefined || content === undefined) {
        throw new Error("Provide changeId, or both path and content.");
      }
      const absolute = assertWritableProjectPath(projectRoot, filePath);
      const base = pathExists(absolute) ? await fs.readFile(absolute, "utf8") : "";
      return {
        path: filePath,
        diff: unifiedDiff(base, content, filePath),
      };
    },
  };
}
