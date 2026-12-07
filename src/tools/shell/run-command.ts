/**
 * Tool: run_command
 *
 * Runs an allowlisted executable via spawn(shell: false) in the project cwd.
 * Always requires user approval. Not an OS sandbox.
 */
import { spawn } from "node:child_process";
import { z } from "zod";
import { canonicalProjectRoot } from "../../utils/project-path.js";
import type { SessionToolContext } from "../session-context.js";
import type { Tool } from "../types.js";
import { assertAllowedExecutable, assertNotDestructive } from "./policy.js";

const schema = z.object({
  executable: z
    .string()
    .min(1)
    .describe("Bare executable name (e.g. git, npm) — not a shell string"),
  args: z
    .array(z.string())
    .optional()
    .describe("Arguments array (never concatenated into a shell)"),
});

type Args = z.infer<typeof schema>;

const MAX_OUTPUT_BYTES = 200_000;
const DEFAULT_TIMEOUT_MS = 30_000;

export function createRunCommandTool(
  projectRoot: string,
  ctx: SessionToolContext,
): Tool<Args> {
  const root = canonicalProjectRoot(projectRoot);

  return {
    name: "run_command",
    description:
      "Run an allowlisted project command via spawn (no shell). Always asks for approval. Pass executable + args separately.",
    parameters: {
      type: "object",
      properties: {
        executable: {
          type: "string",
          description: "Bare executable name (e.g. git)",
        },
        args: {
          type: "array",
          items: { type: "string" },
          description: "Argument list",
        },
      },
      required: ["executable"],
      additionalProperties: false,
    },
    schema,
    async execute(args) {
      const executable = assertAllowedExecutable(args.executable);
      const argv = args.args ?? [];
      assertNotDestructive(executable, argv);

      const display = [executable, ...argv].join(" ");
      const ok = await ctx.approve({
        kind: "run_command",
        summary: `Run: ${display}?`,
        detail: `cwd=${root}`,
      });

      if (!ok) {
        return {
          status: "rejected",
          executable,
          args: argv,
          message: "User rejected the command.",
        };
      }

      const result = await spawnCaptured(executable, argv, {
        cwd: root,
        timeoutMs: ctx.toolTimeoutMs ?? DEFAULT_TIMEOUT_MS,
        signal: ctx.signal,
      });

      return {
        status: "completed",
        executable,
        args: argv,
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
        truncated: result.truncated,
        timedOut: result.timedOut,
        cancelled: result.cancelled,
      };
    },
  };
}

interface SpawnResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
  cancelled: boolean;
}

function spawnCaptured(
  executable: string,
  argv: string[],
  opts: { cwd: string; timeoutMs: number; signal?: AbortSignal },
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      resolve({
        exitCode: null,
        stdout: "",
        stderr: "",
        truncated: false,
        timedOut: false,
        cancelled: true,
      });
      return;
    }

    const child = spawn(executable, argv, {
      cwd: opts.cwd,
      shell: false,
      env: process.env,
    });

    let stdout = Buffer.alloc(0);
    let stderr = Buffer.alloc(0);
    let truncated = false;
    let timedOut = false;
    let cancelled = false;
    let settled = false;

    const finish = (result: SpawnResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };

    const onAbort = () => {
      cancelled = true;
      child.kill("SIGTERM");
    };

    opts.signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, opts.timeoutMs);

    const append = (which: "stdout" | "stderr", chunk: Buffer) => {
      const current = which === "stdout" ? stdout : stderr;
      if (current.length >= MAX_OUTPUT_BYTES) {
        truncated = true;
        return;
      }
      const room = MAX_OUTPUT_BYTES - current.length;
      const next = chunk.length > room ? chunk.subarray(0, room) : chunk;
      if (chunk.length > room) truncated = true;
      if (which === "stdout") stdout = Buffer.concat([stdout, next]);
      else stderr = Buffer.concat([stderr, next]);
    };

    child.stdout?.on("data", (c: Buffer) => append("stdout", c));
    child.stderr?.on("data", (c: Buffer) => append("stderr", c));

    child.on("error", (err) => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    child.on("close", (code) => {
      finish({
        exitCode: code,
        stdout: stdout.toString("utf8"),
        stderr: stderr.toString("utf8"),
        truncated,
        timedOut,
        cancelled,
      });
    });
  });
}
