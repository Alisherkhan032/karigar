/**
 * Tool: list_files
 *
 * What this tool call does:
 *   The LLM asks to see what is in a folder. We resolve the path under the
 *   project root, read the directory entries, skip excluded dirs (node_modules,
 *   .git, dist, …) and .env* names, then return name/type/relative path for each.
 *
 * Args: { path?: string } — relative directory (default: project root).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  isExcludedDir,
  resolveProjectPath,
} from "../../utils/project-path.js";
import type { Tool } from "../types.js";

function isSecretBasename(name: string): boolean {
  return name === ".env" || name.startsWith(".env.");
}

const schema = z.object({
  path: z
    .string()
    .optional()
    .describe("Directory relative to the project root (default: .)"),
});

type Args = z.infer<typeof schema>;

export function createListFilesTool(projectRoot: string): Tool<Args> {
  return {
    name: "list_files",
    description:
      "List files and directories under a project path. Omit path to list the project root.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Directory relative to the project root (default: .)",
        },
      },
      additionalProperties: false,
    },
    schema,
    async execute(args) {
      const dir = resolveProjectPath(projectRoot, args.path ?? ".");
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`Cannot list directory: ${message}`);
      }

      const items = entries
        .filter(
          (e) =>
            !(e.isDirectory() && isExcludedDir(e.name)) &&
            !isSecretBasename(e.name),
        )
        .map((e) => ({
          name: e.name,
          type: e.isDirectory() ? "directory" : "file",
          path: path.relative(
            projectRoot,
            path.join(dir, e.name),
          ),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      return { path: path.relative(projectRoot, dir) || ".", items };
    },
  };
}
