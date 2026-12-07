import { config as loadEnv } from "dotenv";

/** Load `.env` into `process.env` (no-op if already set). */
export function loadDotEnv(): void {
  loadEnv({ quiet: true });
}

/** Fail fast if a required env var is missing or blank. */
export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`Missing ${name}. Copy .env.example to .env and set it.`);
    process.exit(1);
  }
  return value;
}
