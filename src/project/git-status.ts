import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface GitPathStatus {
  available: boolean;
  /** True when the given relative path has uncommitted changes. */
  dirty: boolean;
  /** Porcelain lines for the path (empty if clean / unavailable). */
  lines: string[];
  warning?: string;
}

/**
 * Advisory git status for a single project-relative path.
 * Never throws — missing git / non-repo / timeout → available: false.
 */
export async function gitStatusForPath(
  projectRoot: string,
  relativePath: string,
  options: { timeoutMs?: number } = {},
): Promise<GitPathStatus> {
  const timeoutMs = options.timeoutMs ?? 2_000;
  if (!isGitRepo(projectRoot)) {
    return { available: false, dirty: false, lines: [] };
  }

  try {
    const { stdout, code } = await runGit(
      ["status", "--porcelain=v1", "--", relativePath],
      projectRoot,
      timeoutMs,
    );
    if (code !== 0) {
      return { available: false, dirty: false, lines: [] };
    }
    const lines = stdout
      .split("\n")
      .map((l) => l.trimEnd())
      .filter(Boolean);
    const dirty = lines.length > 0;
    return {
      available: true,
      dirty,
      lines,
      warning: dirty
        ? `Uncommitted git changes on ${relativePath} (Karigar will still refuse if the file content changed since the proposal).`
        : undefined,
    };
  } catch {
    return { available: false, dirty: false, lines: [] };
  }
}

function isGitRepo(projectRoot: string): boolean {
  return fs.existsSync(path.join(projectRoot, ".git"));
}

function runGit(
  args: string[],
  cwd: string,
  timeoutMs: number,
): Promise<{ stdout: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGTERM");
      reject(new Error("git status timed out"));
    }, timeoutMs);

    child.stdout?.on("data", (buf: Buffer) => {
      if (stdout.length < 8_000) stdout += buf.toString("utf8");
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ stdout, code });
    });
  });
}
