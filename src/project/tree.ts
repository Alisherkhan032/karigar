import fs from "node:fs";
import path from "node:path";
import {
  assertInsideRoot,
  assertSymlinkSafe,
  canonicalProjectRoot,
  EXCLUDED_DIR_NAMES,
  isSecretBasename,
} from "../utils/project-path.js";
import { GitIgnore } from "./gitignore.js";

export interface TreeOptions {
  maxDepth?: number;
  maxEntries?: number;
}

export interface TreeResult {
  root: string;
  tree: string;
  entryCount: number;
  truncated: boolean;
}

const DEFAULT_MAX_DEPTH = 4;
const DEFAULT_MAX_ENTRIES = 200;

/**
 * Build a readable directory tree under the project root.
 * Respects .gitignore, excludes generated dirs, skips unsafe symlinks.
 */
export function buildProjectTree(
  projectRoot: string,
  options: TreeOptions = {},
): TreeResult {
  const root = canonicalProjectRoot(projectRoot);
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const ignore = GitIgnore.load(root);

  const lines: string[] = [path.basename(root) + "/"];
  let entryCount = 0;
  let truncated = false;

  const walk = (dir: string, prefix: string, depth: number): void => {
    if (truncated || depth > maxDepth) return;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) {
        return a.isDirectory() ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });

    const visible = entries.filter((e) => {
      if (e.name === "." || e.name === "..") return false;
      if (EXCLUDED_DIR_NAMES.has(e.name)) return false;
      if (isSecretBasename(e.name)) return false;
      const rel = path.relative(root, path.join(dir, e.name)).replace(/\\/g, "/");
      const isDir = e.isDirectory() || e.isSymbolicLink();
      if (ignore.ignores(rel, e.isDirectory())) return false;
      // Also ignore if any parent path matches as dir
      if (ignore.ignores(rel, true) && e.isDirectory()) return false;
      return true;
    });

    visible.forEach((entry, index) => {
      if (truncated) return;
      if (entryCount >= maxEntries) {
        truncated = true;
        return;
      }

      const full = path.join(dir, entry.name);
      const isLast = index === visible.length - 1;
      const branch = isLast ? "└── " : "├── ";
      const nextPrefix = prefix + (isLast ? "    " : "│   ");

      let isDir = entry.isDirectory();
      let isLink = entry.isSymbolicLink();

      if (isLink) {
        try {
          assertSymlinkSafe(root, full);
          const real = fs.realpathSync(full);
          assertInsideRoot(root, real);
          isDir = fs.statSync(real).isDirectory();
        } catch {
          lines.push(`${prefix}${branch}${entry.name} -> (skipped unsafe symlink)`);
          entryCount++;
          return;
        }
      }

      entryCount++;
      lines.push(
        `${prefix}${branch}${entry.name}${isDir && !isLink ? "/" : ""}${isLink ? " @" : ""}`,
      );

      if (isDir && depth < maxDepth) {
        walk(full, nextPrefix, depth + 1);
      }
    });
  };

  walk(root, "", 1);

  return {
    root,
    tree: lines.join("\n"),
    entryCount,
    truncated,
  };
}
