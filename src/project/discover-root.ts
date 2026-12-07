import fs from "node:fs";
import path from "node:path";
import { canonicalProjectRoot } from "../utils/project-path.js";

/** Markers that indicate a project root (non-Git). */
export const PROJECT_MARKERS = [
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
] as const;

export interface DiscoverRootResult {
  root: string;
  source: "override" | "git" | "marker" | "cwd";
  marker?: string;
}

/**
 * Discover the project root.
 * Preference: explicit override → nearest .git → nearest project marker → cwd.
 */
export function discoverProjectRoot(
  startDir: string = process.cwd(),
  override?: string,
): DiscoverRootResult {
  if (override?.trim()) {
    const root = canonicalProjectRoot(path.resolve(override.trim()));
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      throw new Error(`Project root override is not a directory: ${override}`);
    }
    return { root, source: "override" };
  }

  const start = canonicalProjectRoot(startDir);
  let dir = start;
  let gitRoot: string | null = null;
  let markerRoot: { root: string; marker: string } | null = null;

  while (true) {
    const gitPath = path.join(dir, ".git");
    if (fs.existsSync(gitPath) && !gitRoot) {
      gitRoot = dir;
    }

    if (!markerRoot) {
      for (const marker of PROJECT_MARKERS) {
        if (fs.existsSync(path.join(dir, marker))) {
          markerRoot = { root: dir, marker };
          break;
        }
      }
    }

    // Prefer Git when found (keep walking only if we want nearest — stop at first git)
    if (gitRoot) {
      return { root: gitRoot, source: "git", marker: ".git" };
    }

    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  if (markerRoot) {
    return {
      root: markerRoot.root,
      source: "marker",
      marker: markerRoot.marker,
    };
  }

  return { root: start, source: "cwd" };
}
