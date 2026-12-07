import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { canonicalProjectRoot } from "./project-path.js";

/** Karigar's global data directory (not inside target projects). */
export function karigarHome(): string {
  return path.join(os.homedir(), ".karigar");
}

/** Per-project state dir under ~/.karigar, keyed by hash of the canonical root. */
export function projectStateDir(projectRoot: string): string {
  const root = canonicalProjectRoot(projectRoot);
  const hash = createHash("sha256").update(root).digest("hex").slice(0, 16);
  return path.join(karigarHome(), "projects", hash);
}
