import fs from "node:fs";
import path from "node:path";

/** Directories never traversed by list/search tools. */
export const EXCLUDED_DIR_NAMES = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  ".turbo",
  ".cache",
]);

/** Basenames blocked from read/search (secrets). */
const BLOCKED_BASENAMES = new Set([".env", ".env.local", ".env.production"]);

/**
 * Resolve `userPath` under `projectRoot`. Rejects absolute paths and `..`
 * escapes that leave the project.
 */
export function resolveProjectPath(
  projectRoot: string,
  userPath: string = ".",
): string {
  const root = path.resolve(projectRoot);
  const trimmed = userPath.trim() || ".";

  if (path.isAbsolute(trimmed)) {
    throw new Error("Absolute paths are not allowed; use a path inside the project.");
  }

  const resolved = path.resolve(root, trimmed);
  const rel = path.relative(root, resolved);

  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Path escapes the project root.");
  }

  return resolved;
}

export function assertNotSecretFile(resolvedPath: string): void {
  const base = path.basename(resolvedPath);
  if (BLOCKED_BASENAMES.has(base) || /^\.env\./.test(base)) {
    throw new Error("Access to environment files is not allowed.");
  }
}

export function isExcludedDir(name: string): boolean {
  return EXCLUDED_DIR_NAMES.has(name);
}

export function pathExists(p: string): boolean {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}
