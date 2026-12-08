/**
 * Tool: search_files
 *
 * What this tool call does:
 *   The LLM asks to find text in the project. We walk files under an optional
 *   subdirectory, skip excluded dirs and .env* files, scan each text file for
 *   the query, and return matching { path, line, text } (capped at MAX_MATCHES).
 *
 * Args: { query: string, path?: string } — search string + optional start dir.
 */
import type { Dirent, Stats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  assertNotSecretFile,
  canonicalProjectRoot,
  isExcludedDir,
  resolveProjectPath,
} from "../../utils/project-path.js";
import type { Tool } from "../types.js";

const schema = z.object({
  query: z.string().min(1).describe("Text to search for (case-sensitive)"),
  path: z.string().optional().describe("Subdirectory relative to the project root (default: .)"),
});

type Args = z.infer<typeof schema>;

interface Match {
  path: string;
  line: number;
  text: string;
}

const MAX_MATCHES = 50;
const MAX_FILE_BYTES = 100_000;

export function createSearchFilesTool(projectRoot: string): Tool<Args> {
  return {
    name: "search_files",
    description:
      "Search project files for a text query. Skips node_modules, .git, dist, and secret env files.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Text to search for (case-sensitive)",
        },
        path: {
          type: "string",
          description: "Subdirectory relative to the project root (default: .)",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
    schema,
    async execute(args) {
      const root = canonicalProjectRoot(projectRoot);
      const start = resolveProjectPath(root, args.path ?? ".");
      const matches: Match[] = [];
      await walk(start, root, args.query, matches);
      return {
        query: args.query,
        matchCount: matches.length,
        matches,
        truncated: matches.length >= MAX_MATCHES,
      };
    },
  };
}

async function walk(
  dir: string,
  projectRoot: string,
  query: string,
  matches: Match[],
): Promise<void> {
  if (matches.length >= MAX_MATCHES) return;

  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (matches.length >= MAX_MATCHES) return;

    if (entry.isDirectory()) {
      if (isExcludedDir(entry.name)) continue;
      await walk(path.join(dir, entry.name), projectRoot, query, matches);
      continue;
    }

    if (!entry.isFile()) continue;

    const full = path.join(dir, entry.name);
    try {
      assertNotSecretFile(full);
    } catch {
      continue;
    }

    let stat: Stats;
    try {
      stat = await fs.stat(full);
    } catch {
      continue;
    }
    if (stat.size > MAX_FILE_BYTES) continue;

    let text: string;
    try {
      text = await fs.readFile(full, "utf8");
    } catch {
      continue;
    }

    // Skip obvious binary
    if (text.includes("\0")) continue;

    const rel = path.relative(projectRoot, full);
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (matches.length >= MAX_MATCHES) return;
      const line = lines[i];
      if (line === undefined) continue;
      if (line.includes(query)) {
        matches.push({
          path: rel,
          line: i + 1,
          text: line.trimEnd().slice(0, 200),
        });
      }
    }
  }
}
