import fs from "node:fs";
import path from "node:path";

/**
 * Minimal .gitignore matcher (no extra deps).
 * Supports: blank/# comments, trailing /, leading /, * and ** (simplified), negation !.
 */
export class GitIgnore {
  private readonly rules: { negate: boolean; dirOnly: boolean; regex: RegExp }[] = [];

  static load(projectRoot: string): GitIgnore {
    const gi = new GitIgnore();
    const file = path.join(projectRoot, ".gitignore");
    try {
      const text = fs.readFileSync(file, "utf8");
      for (const line of text.split(/\r?\n/)) {
        gi.addLine(line);
      }
    } catch {
      // no .gitignore
    }
    return gi;
  }

  addLine(raw: string): void {
    let line = raw.trim();
    if (!line || line.startsWith("#")) return;

    let negate = false;
    if (line.startsWith("!")) {
      negate = true;
      line = line.slice(1);
    }

    let dirOnly = false;
    if (line.endsWith("/")) {
      dirOnly = true;
      line = line.slice(0, -1);
    }

    // Escape regex specials except * and /
    let pattern = "";
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === undefined) continue;
      if (ch === "*" && line[i + 1] === "*") {
        pattern += ".*";
        i++;
      } else if (ch === "*") {
        pattern += "[^/]*";
      } else if (ch === "?") {
        pattern += "[^/]";
      } else if ("./\\^$+{}()|[]".includes(ch)) {
        pattern += `\\${ch}`;
      } else {
        pattern += ch;
      }
    }

    // If pattern has no slash, match in any directory
    const anchored = line.includes("/");
    const body = anchored ? pattern.replace(/^\//, "") : `(?:.*/)?${pattern}`;

    const regex = new RegExp(`^${body}${dirOnly ? "(?:/.*)?$" : "$"}`);
    this.rules.push({ negate, dirOnly, regex });
  }

  /** `relPath` uses `/` separators, no leading slash. */
  ignores(relPath: string, isDirectory: boolean): boolean {
    const normalized = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
    let ignored = false;
    for (const rule of this.rules) {
      if (rule.dirOnly && !isDirectory) {
        // still match "dir/" against path "dir" or "dir/..."
        if (!rule.regex.test(normalized) && !rule.regex.test(`${normalized}/`)) {
          continue;
        }
      } else if (!rule.regex.test(normalized)) {
        continue;
      }
      ignored = !rule.negate;
    }
    return ignored;
  }
}
