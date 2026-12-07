import fs from "node:fs";
import path from "node:path";
import { canonicalProjectRoot } from "../utils/project-path.js";

export interface Evidence {
  claim: string;
  evidence: string;
  confidence: "high" | "medium" | "low";
}

export interface TechStackInfo {
  name: string | null;
  languages: Evidence[];
  frameworks: Evidence[];
  packageManagers: Evidence[];
  importantDependencies: string[];
  scripts: Record<string, string>;
  configFiles: string[];
}

function exists(root: string, rel: string): boolean {
  return fs.existsSync(path.join(root, rel));
}

function readJson(root: string, rel: string): Record<string, unknown> | null {
  try {
    const raw = fs.readFileSync(path.join(root, rel), "utf8");
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function hasConfig(root: string, prefix: string): string | null {
  try {
    const entries = fs.readdirSync(root);
    const hit = entries.find(
      (e) => e === prefix || e.startsWith(`${prefix}.`),
    );
    return hit ?? null;
  } catch {
    return null;
  }
}

/** Detect languages / frameworks / package managers from config files only. */
export function detectTechStack(projectRoot: string): TechStackInfo {
  const root = canonicalProjectRoot(projectRoot);
  const languages: Evidence[] = [];
  const frameworks: Evidence[] = [];
  const packageManagers: Evidence[] = [];
  const importantDependencies: string[] = [];
  let scripts: Record<string, string> = {};
  const configFiles: string[] = [];
  let name: string | null = null;

  const pkg = readJson(root, "package.json");
  if (pkg) {
    configFiles.push("package.json");
    if (typeof pkg.name === "string") name = pkg.name;

    languages.push({
      claim: "JavaScript/TypeScript ecosystem",
      evidence: "package.json",
      confidence: "high",
    });

    if (exists(root, "package-lock.json")) {
      packageManagers.push({
        claim: "npm",
        evidence: "package-lock.json",
        confidence: "high",
      });
      configFiles.push("package-lock.json");
    } else if (exists(root, "pnpm-lock.yaml")) {
      packageManagers.push({
        claim: "pnpm",
        evidence: "pnpm-lock.yaml",
        confidence: "high",
      });
      configFiles.push("pnpm-lock.yaml");
    } else if (exists(root, "yarn.lock")) {
      packageManagers.push({
        claim: "yarn",
        evidence: "yarn.lock",
        confidence: "high",
      });
      configFiles.push("yarn.lock");
    } else if (exists(root, "bun.lockb") || exists(root, "bun.lock")) {
      packageManagers.push({
        claim: "bun",
        evidence: "bun.lock(b)",
        confidence: "high",
      });
    } else {
      packageManagers.push({
        claim: "npm (inferred)",
        evidence: "package.json without lockfile",
        confidence: "low",
      });
    }

    if (exists(root, "tsconfig.json")) {
      languages.push({
        claim: "TypeScript",
        evidence: "tsconfig.json",
        confidence: "high",
      });
      configFiles.push("tsconfig.json");
    }

    const deps = {
      ...(typeof pkg.dependencies === "object" && pkg.dependencies
        ? (pkg.dependencies as Record<string, string>)
        : {}),
      ...(typeof pkg.devDependencies === "object" && pkg.devDependencies
        ? (pkg.devDependencies as Record<string, string>)
        : {}),
    };

    const interesting = [
      "react",
      "react-dom",
      "next",
      "vue",
      "nuxt",
      "svelte",
      "express",
      "fastify",
      "hono",
      "nestjs",
      "@nestjs/core",
      "vite",
      "webpack",
      "typescript",
      "commander",
      "zod",
      "openai",
    ];
    for (const key of interesting) {
      if (deps[key]) importantDependencies.push(`${key}@${deps[key]}`);
    }

    if (deps.next) {
      frameworks.push({
        claim: "Next.js",
        evidence: `package.json dependency next@${deps.next}`,
        confidence: "high",
      });
    }
    if (deps.react && !deps.next) {
      frameworks.push({
        claim: "React",
        evidence: `package.json dependency react@${deps.react}`,
        confidence: "high",
      });
    }
    if (deps.vue) {
      frameworks.push({
        claim: "Vue",
        evidence: `package.json dependency vue@${deps.vue}`,
        confidence: "high",
      });
    }
    if (deps.vite || hasConfig(root, "vite.config")) {
      const cfg = hasConfig(root, "vite.config");
      frameworks.push({
        claim: "Vite",
        evidence: deps.vite
          ? `dependency vite@${deps.vite}`
          : `config ${cfg}`,
        confidence: "high",
      });
      if (cfg) configFiles.push(cfg);
    }
    const nextCfg = hasConfig(root, "next.config");
    if (nextCfg) {
      configFiles.push(nextCfg);
      if (!deps.next) {
        frameworks.push({
          claim: "Next.js",
          evidence: nextCfg,
          confidence: "medium",
        });
      }
    }

    if (typeof pkg.scripts === "object" && pkg.scripts) {
      scripts = Object.fromEntries(
        Object.entries(pkg.scripts as Record<string, unknown>)
          .filter(([, v]) => typeof v === "string")
          .map(([k, v]) => [k, v as string]),
      );
    }
  }

  if (exists(root, "pyproject.toml") || exists(root, "requirements.txt")) {
    languages.push({
      claim: "Python",
      evidence: exists(root, "pyproject.toml")
        ? "pyproject.toml"
        : "requirements.txt",
      confidence: "high",
    });
    if (exists(root, "pyproject.toml")) configFiles.push("pyproject.toml");
    if (exists(root, "requirements.txt")) configFiles.push("requirements.txt");
  }

  if (exists(root, "go.mod")) {
    languages.push({
      claim: "Go",
      evidence: "go.mod",
      confidence: "high",
    });
    configFiles.push("go.mod");
  }

  if (exists(root, "Cargo.toml")) {
    languages.push({
      claim: "Rust",
      evidence: "Cargo.toml",
      confidence: "high",
    });
    configFiles.push("Cargo.toml");
  }

  return {
    name,
    languages,
    frameworks,
    packageManagers,
    importantDependencies,
    scripts,
    configFiles: [...new Set(configFiles)],
  };
}
