import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { unifiedDiff } from "../../utils/diff.js";
import { projectStateDir } from "../../utils/karigar-home.js";
import {
  assertWritableProjectPath,
  canonicalProjectRoot,
  pathExists,
} from "../../utils/project-path.js";

export type ChangeStatus = "pending" | "applied" | "rolled_back";

export interface PendingChange {
  id: string;
  /** Path relative to project root. */
  path: string;
  /** Absolute resolved path. */
  absolutePath: string;
  /** File contents when proposed (null = file did not exist). */
  baseContent: string | null;
  proposedContent: string;
  status: ChangeStatus;
  /** Content Karigar wrote on apply (for rollback safety checks). */
  appliedContent?: string;
  createdAt: string;
}

interface BackupMeta {
  changeId: string;
  path: string;
  existed: boolean;
  appliedAt: string;
}

export class ChangeStore {
  private readonly root: string;
  private readonly changes = new Map<string, PendingChange>();

  constructor(projectRoot: string) {
    this.root = canonicalProjectRoot(projectRoot);
  }

  get(id: string): PendingChange | undefined {
    return this.changes.get(id);
  }

  propose(
    relativePath: string,
    proposedContent: string,
    baseContent: string | null,
  ): PendingChange {
    const absolutePath = assertWritableProjectPath(this.root, relativePath);
    const rel = path.relative(this.root, absolutePath);
    const id = randomBytes(8).toString("hex");
    const change: PendingChange = {
      id,
      path: rel,
      absolutePath,
      baseContent,
      proposedContent,
      status: "pending",
      createdAt: new Date().toISOString(),
    };
    this.changes.set(id, change);
    return change;
  }

  diffFor(change: PendingChange): string {
    return unifiedDiff(
      change.baseContent ?? "",
      change.proposedContent,
      change.path,
    );
  }

  /**
   * Apply a pending change: base-content guard, backup, write.
   * Caller must already have user approval.
   */
  async apply(changeId: string): Promise<PendingChange> {
    const change = this.changes.get(changeId);
    if (!change) {
      throw new Error(`Unknown changeId: ${changeId}`);
    }
    if (change.status !== "pending") {
      throw new Error(
        `Change ${changeId} is ${change.status}, expected pending.`,
      );
    }

    // Re-validate path (symlink / protected) at apply time
    assertWritableProjectPath(this.root, change.path);

    const current = await readMaybe(change.absolutePath);
    if (current !== change.baseContent) {
      throw new Error(
        "File changed on disk since the proposal; refusing to overwrite unrelated edits. Re-propose the change.",
      );
    }

    await this.writeBackup(change);

    await fs.mkdir(path.dirname(change.absolutePath), { recursive: true });
    await fs.writeFile(change.absolutePath, change.proposedContent, "utf8");

    change.status = "applied";
    change.appliedContent = change.proposedContent;
    return change;
  }

  /**
   * Restore backup for an applied change if the file still matches
   * what Karigar wrote.
   */
  async rollback(changeId: string): Promise<PendingChange> {
    const change = this.changes.get(changeId);
    if (!change) {
      throw new Error(`Unknown changeId: ${changeId}`);
    }
    if (change.status !== "applied") {
      throw new Error(
        `Change ${changeId} is ${change.status}, expected applied.`,
      );
    }

    const current = await readMaybe(change.absolutePath);
    if (current !== (change.appliedContent ?? null)) {
      throw new Error(
        "File no longer matches Karigar's applied content; refusing rollback to avoid clobbering newer edits.",
      );
    }

    const meta = await this.readBackupMeta(changeId);
    if (!meta) {
      throw new Error(`No backup found for change ${changeId}.`);
    }

    if (!meta.existed) {
      await fs.rm(change.absolutePath, { force: true });
    } else {
      const backupContent = await fs.readFile(
        this.backupContentPath(changeId),
        "utf8",
      );
      await fs.mkdir(path.dirname(change.absolutePath), { recursive: true });
      await fs.writeFile(change.absolutePath, backupContent, "utf8");
    }

    change.status = "rolled_back";
    return change;
  }

  private backupDir(changeId: string): string {
    return path.join(projectStateDir(this.root), "backups", changeId);
  }

  private backupContentPath(changeId: string): string {
    return path.join(this.backupDir(changeId), "content");
  }

  private async writeBackup(change: PendingChange): Promise<void> {
    const dir = this.backupDir(change.id);
    await fs.mkdir(dir, { recursive: true });
    const meta: BackupMeta = {
      changeId: change.id,
      path: change.path,
      existed: change.baseContent !== null,
      appliedAt: new Date().toISOString(),
    };
    await fs.writeFile(
      path.join(dir, "meta.json"),
      JSON.stringify(meta, null, 2),
      "utf8",
    );
    if (change.baseContent !== null) {
      await fs.writeFile(this.backupContentPath(change.id), change.baseContent, "utf8");
    }
  }

  private async readBackupMeta(changeId: string): Promise<BackupMeta | null> {
    try {
      const raw = await fs.readFile(
        path.join(this.backupDir(changeId), "meta.json"),
        "utf8",
      );
      return JSON.parse(raw) as BackupMeta;
    } catch {
      return null;
    }
  }
}

async function readMaybe(absolutePath: string): Promise<string | null> {
  if (!pathExists(absolutePath)) return null;
  return fs.readFile(absolutePath, "utf8");
}
