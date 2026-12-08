/**
 * Tool: read_file
 *
 * What this tool call does:
 *   The LLM asks for a file's contents. We resolve the path under the project
 *   root (no ../ escape, no absolute paths), block .env* secrets, check the
 *   file exists and is not too large, then return UTF-8 text.
 *
 * Args: { path: string } — relative file path from the project root.
 */
import type { Stats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  assertNotSecretFile,
  canonicalProjectRoot,
  resolveProjectPath,
} from "../../utils/project-path.js";
import type { Tool } from "../types.js";

const schema = z.object({
  path: z.string().min(1).describe("File path relative to the project root"),
});

type Args = z.infer<typeof schema>;

const MAX_BYTES = 200_000;

export function createReadFileTool(projectRoot: string): Tool<Args> {
  return {
    name: "read_file",
    description: "Read a text file from the project. Path must be relative to the project root.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "File path relative to the project root",
        },
      },
      required: ["path"],
      additionalProperties: false,
    },
    schema,
    async execute(args) {
      const root = canonicalProjectRoot(projectRoot);
      const filePath = resolveProjectPath(root, args.path);
      assertNotSecretFile(filePath);

      let stat: Stats;
      try {
        stat = await fs.stat(filePath);
      } catch {
        throw new Error(`File not found: ${args.path}`);
      }

      if (!stat.isFile()) {
        throw new Error(`Not a file: ${args.path}`);
      }

      if (stat.size > MAX_BYTES) {
        throw new Error(`File too large (${stat.size} bytes); max is ${MAX_BYTES}.`);
      }

      const content = await fs.readFile(filePath, "utf8");
      return {
        path: path.relative(root, filePath),
        content,
      };
    },
  };
}
