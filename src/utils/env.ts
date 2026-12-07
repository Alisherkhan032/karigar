import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";

/** Karigar package root (folder with package.json), whether running from src/ or dist/. */
function packageRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // src/utils or dist/utils → ../..
  return path.resolve(here, "../..");
}

/**
 * Load env for the CLI:
 * 1) Karigar's own `.env` (so `karigar` works from any cwd)
 * 2) cwd `.env` overrides (optional per-project settings)
 */
export function loadDotEnv(): void {
  const pkgEnv = path.join(packageRoot(), ".env");
  if (fs.existsSync(pkgEnv)) {
    loadEnv({ path: pkgEnv, quiet: true });
  }
  const cwdEnv = path.join(process.cwd(), ".env");
  if (cwdEnv !== pkgEnv && fs.existsSync(cwdEnv)) {
    loadEnv({ path: cwdEnv, quiet: true, override: true });
  }
}

/** Fail fast if a required env var is missing or blank. */
export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(
      `Missing ${name}. Set it in ${path.join(packageRoot(), ".env")} (copy from .env.example).`,
    );
    process.exit(1);
  }
  return value;
}
