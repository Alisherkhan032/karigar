/**
 * Tool: get_project_tree
 * Returns a directory tree (uses cache; optional depth/entries override rebuilds tree only).
 */
import { z } from "zod";
import type { ProjectContextCache } from "../../project/context.js";
import { buildProjectTree } from "../../project/tree.js";
import type { Tool } from "../types.js";

const schema = z.object({
  maxDepth: z.number().int().min(1).max(10).optional(),
  maxEntries: z.number().int().min(10).max(1000).optional(),
});

type Args = z.infer<typeof schema>;

export function createGetProjectTreeTool(
  cache: ProjectContextCache,
): Tool<Args> {
  return {
    name: "get_project_tree",
    description:
      "Return a readable project directory tree (respects .gitignore and excludes node_modules/dist/etc).",
    parameters: {
      type: "object",
      properties: {
        maxDepth: { type: "number", description: "Max directory depth (default 4)" },
        maxEntries: {
          type: "number",
          description: "Max entries to include (default 200)",
        },
      },
      additionalProperties: false,
    },
    schema,
    execute(args) {
      if (args.maxDepth || args.maxEntries) {
        const tree = buildProjectTree(cache.getProjectRoot(), {
          maxDepth: args.maxDepth,
          maxEntries: args.maxEntries,
        });
        return tree;
      }
      const ctx = cache.get();
      return ctx.tree;
    },
  };
}
