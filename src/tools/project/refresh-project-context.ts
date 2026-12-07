/**
 * Tool: refresh_project_context
 * Rescans the project and updates the session cache.
 */
import { z } from "zod";
import type { ProjectContextCache } from "../../project/context.js";
import type { Tool } from "../types.js";

const schema = z.object({});

type Args = z.infer<typeof schema>;

export function createRefreshProjectContextTool(
  cache: ProjectContextCache,
): Tool<Args> {
  return {
    name: "refresh_project_context",
    description:
      "Rescan the project root and refresh cached tree/tech-stack context. Use after large structural changes.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    schema,
    execute() {
      const ctx = cache.refresh();
      return {
        status: "refreshed",
        root: ctx.root,
        discoveredAt: ctx.discoveredAt,
        name: ctx.name,
        treeEntries: ctx.tree.entryCount,
        treeTruncated: ctx.tree.truncated,
        summaryPreview: ctx.summaryText.slice(0, 1500),
      };
    },
  };
}
