/**
 * Tool: apply_change
 *
 * Applies a pending proposal after explicit user approval.
 */
import { z } from "zod";
import { gitStatusForPath } from "../../project/git-status.js";
import type { ApproveFn, Tool } from "../types.js";
import type { ChangeStore } from "./change-store.js";

const schema = z.object({
  changeId: z.string().min(1).describe("Id returned by write_file or edit_file"),
});

type Args = z.infer<typeof schema>;

export function createApplyChangeTool(
  store: ChangeStore,
  approve: ApproveFn,
  projectRoot: string,
): Tool<Args> {
  return {
    name: "apply_change",
    description:
      "Apply a pending file proposal. Pass the changeId from write_file/edit_file; the user only answers y/n in the terminal — never ask them for the id.",
    parameters: {
      type: "object",
      properties: {
        changeId: {
          type: "string",
          description:
            "Internal id from write_file/edit_file (keep private; user never types this)",
        },
      },
      required: ["changeId"],
      additionalProperties: false,
    },
    schema,
    async execute(args) {
      const change = store.get(args.changeId);
      if (!change) {
        throw new Error(`Unknown changeId: ${args.changeId}`);
      }
      if (change.status !== "pending") {
        throw new Error(`Change is ${change.status}, not pending.`);
      }

      const git = await gitStatusForPath(projectRoot, change.path);
      const diff = store.diffFor(change);
      const detail = git.warning ? `${git.warning}\n\n${diff}` : diff;

      const ok = await approve({
        kind: "apply_change",
        summary: `Apply change to ${change.path}?`,
        detail,
      });

      if (!ok) {
        return {
          status: "rejected",
          changeId: change.id,
          path: change.path,
          message: "User rejected the file change.",
          ...(git.warning ? { gitWarning: git.warning } : {}),
        };
      }

      const applied = await store.apply(args.changeId);
      return {
        status: "applied",
        changeId: applied.id,
        path: applied.path,
        message: "Change applied. Use rollback_change to undo.",
        ...(git.warning ? { gitWarning: git.warning } : {}),
      };
    },
  };
}
