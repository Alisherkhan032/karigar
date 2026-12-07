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
  ".karigar",
]);

const BLOCKED_BASENAMES = new Set([
  ".env",
  ".env.local",
  ".env.production",
  ".env.development",
  "id_rsa",
  "id_ed25519",
  "id_ecdsa",
  "id_dsa",
]);

const BLOCKED_EXTENSIONS = new Set([".pem", ".key", ".p12", ".pfx"]);

/**
 * Resolve `userPath` under `projectRoot`. Rejects absolute paths and `..`
 * escapes that leave the project. When the path exists, rejects symlinks
 * whose realpath escapes the project root.
 */
export function resolveProjectPath(
  projectRoot: string,
  userPath: string = ".",
): string {
  // realpath root so macOS /var → /private/var does not look like an escape
  const root = canonicalProjectRoot(projectRoot);
  const trimmed = userPath.trim() || ".";

  if (path.isAbsolute(trimmed)) {
    throw new Error(
      "Absolute paths are not allowed; use a path inside the project.",
    );
  }

  const resolved = path.resolve(root, trimmed);
  assertInsideRoot(root, resolved);

  if (pathExists(resolved)) {
    assertSymlinkSafe(root, resolved);
  }

  return resolved;
}

/** Alias used by Day 4 write/shell tools (same rules). */
export function resolveSafeProjectPath(
  projectRoot: string,
  userPath: string = ".",
): string {
  return resolveProjectPath(projectRoot, userPath);
}

export function assertInsideRoot(root: string, resolved: string): void {
  const rel = path.relative(path.resolve(root), path.resolve(resolved));
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Path escapes the project root.");
  }
}

/** If `resolved` is a symlink (or under one), ensure realpath stays in root. */
export function assertSymlinkSafe(root: string, resolved: string): void {
  let real: string;
  try {
    real = fs.realpathSync(resolved);
  } catch {
    // Broken symlink — still inspect via lstat
    const st = fs.lstatSync(resolved);
    if (st.isSymbolicLink()) {
      throw new Error("Symlink could not be resolved safely.");
    }
    return;
  }
  assertInsideRoot(root, real);
}

export function assertNotSecretFile(resolvedPath: string): void {
  const base = path.basename(resolvedPath);
  const ext = path.extname(base).toLowerCase();

  if (
    BLOCKED_BASENAMES.has(base) ||
    /^\.env\./.test(base) ||
    BLOCKED_EXTENSIONS.has(ext)
  ) {
    throw new Error("Access to environment or private key files is not allowed.");
  }

  const parts = resolvedPath.split(path.sep);
  if (parts.includes(".git")) {
    throw new Error("Access to .git paths is not allowed.");
  }
}

export function assertWritableProjectPath(
  projectRoot: string,
  userPath: string,
): string {
  const resolved = resolveSafeProjectPath(projectRoot, userPath);
  assertNotSecretFile(resolved);

  const rel = path.relative(path.resolve(projectRoot), resolved);
  const first = rel.split(path.sep)[0];
  if (first === ".git" || first === ".karigar") {
    throw new Error(`Writes under ${first}/ are not allowed.`);
  }

  return resolved;
}

export function isExcludedDir(name: string): boolean {
  return EXCLUDED_DIR_NAMES.has(name);
}

export function isSecretBasename(name: string): boolean {
  return (
    BLOCKED_BASENAMES.has(name) ||
    name.startsWith(".env.") ||
    BLOCKED_EXTENSIONS.has(path.extname(name).toLowerCase())
  );
}

export function pathExists(p: string): boolean {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

export function canonicalProjectRoot(projectRoot: string): string {
  const resolved = path.resolve(projectRoot);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}
