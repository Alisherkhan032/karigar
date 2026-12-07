/**
 * Tool: rollback_change
 *
 * Restores Karigar's backup for an applied change after approval.
 */
import { z } from "zod";
import type { ApproveFn, Tool } from "../types.js";
import type { ChangeStore } from "./change-store.js";

const schema = z.object({
  changeId: z.string().min(1).describe("Id of an applied change"),
});

type Args = z.infer<typeof schema>;

export function createRollbackChangeTool(
  store: ChangeStore,
  approve: ApproveFn,
): Tool<Args> {
  return {
    name: "rollback_change",
    description:
      "Roll back an applied Karigar file change using its backup (requires approval).",
    parameters: {
      type: "object",
      properties: {
        changeId: {
          type: "string",
          description: "Id of an applied change",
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
      if (change.status !== "applied") {
        throw new Error(`Change is ${change.status}, expected applied.`);
      }

      const ok = await approve({
        kind: "rollback_change",
        summary: `Rollback change to ${change.path}?`,
        detail: `changeId=${change.id}`,
      });

      if (!ok) {
        return {
          status: "rejected",
          changeId: change.id,
          path: change.path,
          message: "User rejected the rollback.",
        };
      }

      const rolled = await store.rollback(args.changeId);
      return {
        status: "rolled_back",
        changeId: rolled.id,
        path: rolled.path,
        message: "Change rolled back from backup.",
      };
    },
  };
}
