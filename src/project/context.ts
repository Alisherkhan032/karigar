import fs from "node:fs";
import path from "node:path";
import { isSecretBasename } from "../utils/project-path.js";
import { detectTechStack, type TechStackInfo } from "./tech-stack.js";
import { buildProjectTree, type TreeResult } from "./tree.js";

export interface ProjectContext {
  root: string;
  discoveredAt: string;
  name: string | null;
  tree: TreeResult;
  tech: TechStackInfo;
  readmeExcerpt: string | null;
  summaryText: string;
}

const MAX_README_CHARS = 4_000;
const MAX_SUMMARY_CHARS = 12_000;

/**
 * Collects a bounded snapshot of project understanding.
 * Does not walk every source file.
 */
export function buildProjectContext(projectRoot: string): ProjectContext {
  const tech = detectTechStack(projectRoot);
  const tree = buildProjectTree(projectRoot, {
    maxDepth: 4,
    maxEntries: 200,
  });
  const readmeExcerpt = readReadmeExcerpt(projectRoot);

  const ctx: ProjectContext = {
    root: tree.root,
    discoveredAt: new Date().toISOString(),
    name: tech.name,
    tree,
    tech,
    readmeExcerpt,
    summaryText: "",
  };
  ctx.summaryText = formatContextSummary(ctx).slice(0, MAX_SUMMARY_CHARS);
  return ctx;
}

/** Mutable cache shared across a chat session (scan once, refresh on demand). */
export class ProjectContextCache {
  private cached: ProjectContext | null = null;

  constructor(private readonly projectRoot: string) {}

  getProjectRoot(): string {
    return this.projectRoot;
  }

  get(): ProjectContext {
    if (!this.cached) {
      this.cached = buildProjectContext(this.projectRoot);
    }
    return this.cached;
  }

  refresh(): ProjectContext {
    this.cached = buildProjectContext(this.projectRoot);
    return this.cached;
  }
}

export function formatContextSummary(ctx: ProjectContext): string {
  const lines: string[] = [
    `Project root: ${ctx.root}`,
    `Name: ${ctx.name ?? "(unknown)"}`,
    "",
    "Languages:",
    ...evidenceLines(ctx.tech.languages),
    "",
    "Frameworks:",
    ...evidenceLines(ctx.tech.frameworks),
    "",
    "Package managers:",
    ...evidenceLines(ctx.tech.packageManagers),
    "",
    `Important dependencies: ${ctx.tech.importantDependencies.join(", ") || "(none listed)"}`,
    `Config files: ${ctx.tech.configFiles.join(", ") || "(none)"}`,
    "",
    "Scripts:",
    ...Object.entries(ctx.tech.scripts).map(([k, v]) => `  - ${k}: ${v}`),
    "",
    "Directory tree:",
    ctx.tree.tree,
  ];

  if (ctx.tree.truncated) {
    lines.push(`(tree truncated at ${ctx.tree.entryCount} entries)`);
  }

  if (ctx.readmeExcerpt) {
    lines.push("", "README excerpt:", ctx.readmeExcerpt);
  }

  return lines.join("\n");
}

function evidenceLines(
  items: { claim: string; evidence: string; confidence: string }[],
): string[] {
  if (items.length === 0) return ["  (none detected)"];
  return items.map(
    (e) => `  - ${e.claim} [${e.confidence}] (${e.evidence})`,
  );
}

function readReadmeExcerpt(projectRoot: string): string | null {
  const candidates = ["README.md", "README.MD", "Readme.md", "README"];
  for (const name of candidates) {
    if (isSecretBasename(name)) continue;
    const full = path.join(projectRoot, name);
    try {
      const st = fs.statSync(full);
      if (!st.isFile() || st.size > 200_000) continue;
      const text = fs.readFileSync(full, "utf8");
      return text.length > MAX_README_CHARS
        ? `${text.slice(0, MAX_README_CHARS)}\n…(truncated)…`
        : text;
    } catch {
      continue;
    }
  }
  return null;
}
