import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { karigarHome } from "./karigar-home.js";

/** Default env path for binary / global installs. */
export function envFileHint(): string {
  return path.join(karigarHome(), ".env");
}

/**
 * Package root when running from a karigar git checkout (src/ or dist/).
 * Null inside a compiled binary or any non-checkout layout.
 */
export function packageRootIfCheckout(): string | null {
  let dir: string;
  try {
    dir = path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return null;
  }

  for (let i = 0; i < 5; i++) {
    const pkgPath = path.join(dir, "package.json");
    if (fs.existsSync(pkgPath)) {
      try {
        const raw = fs.readFileSync(pkgPath, "utf8");
        const name = (JSON.parse(raw) as { name?: string }).name;
        if (name === "karigar") return dir;
      } catch {
        return null;
      }
      return null;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * Load env for the CLI:
 * 1) ~/.karigar/.env (binary / global installs)
 * 2) checkout package `.env` overrides when developing from source
 * 3) cwd `.env` overrides (optional per-project settings)
 */
export function loadDotEnv(): void {
  const homeEnv = envFileHint();
  if (fs.existsSync(homeEnv)) {
    loadEnv({ path: homeEnv, quiet: true });
  }

  const pkgRoot = packageRootIfCheckout();
  if (pkgRoot) {
    const pkgEnv = path.join(pkgRoot, ".env");
    if (fs.existsSync(pkgEnv) && pkgEnv !== homeEnv) {
      loadEnv({ path: pkgEnv, quiet: true, override: true });
    }
  }

  const cwdEnv = path.join(process.cwd(), ".env");
  if (cwdEnv !== homeEnv && (!pkgRoot || cwdEnv !== path.join(pkgRoot, ".env"))) {
    if (fs.existsSync(cwdEnv)) {
      loadEnv({ path: cwdEnv, quiet: true, override: true });
    }
  }
}

/** Fail fast if a required env var is missing or blank. */
export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(
      `Missing ${name}. Set it in ${envFileHint()} (copy from .env.example).`,
    );
    process.exit(1);
  }
  return value;
}
