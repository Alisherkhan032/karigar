/**
 * Defense-in-depth for run_command — not an OS sandbox.
 */

/** Allowed executable basenames (no path separators). */
export const EXECUTABLE_ALLOWLIST = new Set([
  "git",
  "npm",
  "npx",
  "node",
  "tsc",
  "eslint",
  "ls",
  "pwd",
  "cat",
  "rg",
  "grep",
  "mkdir",
  "touch",
  "cp",
  "mv",
  "echo",
  "head",
  "tail",
  "wc",
  "find",
  "which",
  "uname",
  "true",
  "false",
  "test",
  "diff",
  "sed",
  "awk",
]);

const DESTRUCTIVE_PATTERNS: RegExp[] = [
  /\bsudo\b/i,
  /\bmkfs\b/i,
  /\bdd\b/i,
  /\bshutdown\b/i,
  /\breboot\b/i,
  /\brm\s+(-[a-zA-Z]*f[a-zA-Z]*\s+)?\/\b/,
  /\brm\s+-rf\s+[\/~]/,
  /\bgit\s+push\s+.*--force\b/i,
  /\bgit\s+push\s+-f\b/i,
  /\bcurl\b.*\|\s*(ba)?sh\b/i,
  /\bwipe\b/i,
  /\bformat\b/i,
  />\s*\/dev\/sd/i,
];

export function assertAllowedExecutable(executable: string): string {
  const base = executable.trim();
  if (!base) {
    throw new Error("executable is required.");
  }
  if (base.includes("/") || base.includes("\\")) {
    throw new Error(
      "Executable must be a bare command name (no path). Use the allowlist.",
    );
  }
  if (!EXECUTABLE_ALLOWLIST.has(base)) {
    throw new Error(
      `Executable "${base}" is not on the allowlist. Allowed: ${[...EXECUTABLE_ALLOWLIST].sort().join(", ")}`,
    );
  }
  return base;
}

/** Hard-deny dangerous argv combinations before any approval prompt. */
export function assertNotDestructive(
  executable: string,
  args: string[],
): void {
  const joined = [executable, ...args].join(" ");
  for (const re of DESTRUCTIVE_PATTERNS) {
    if (re.test(joined)) {
      throw new Error(
        `Command blocked as potentially destructive: ${joined}`,
      );
    }
  }

  // Extra: rm with recursive+force anywhere
  if (executable === "rm") {
    const flags = args.filter((a) => a.startsWith("-")).join("");
    if (flags.includes("r") && flags.includes("f")) {
      throw new Error("rm -rf is blocked by default.");
    }
  }
}
