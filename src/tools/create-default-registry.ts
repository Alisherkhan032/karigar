import { ProjectContextCache } from "../project/context.js";
import { createApplyChangeTool } from "./filesystem/apply-change.js";
import { ChangeStore } from "./filesystem/change-store.js";
import { createEditFileTool } from "./filesystem/edit-file.js";
import { createGetFileDiffTool } from "./filesystem/get-file-diff.js";
import { createListFilesTool } from "./filesystem/list-files.js";
import { createReadFileTool } from "./filesystem/read-file.js";
import { createRollbackChangeTool } from "./filesystem/rollback-change.js";
import { createSearchFilesTool } from "./filesystem/search-files.js";
import { createWriteFileTool } from "./filesystem/write-file.js";
import { createGetProjectInfoTool } from "./project/get-project-info.js";
import { createGetProjectTreeTool } from "./project/get-project-tree.js";
import { createRefreshProjectContextTool } from "./project/refresh-project-context.js";
import { ToolRegistry } from "./registry.js";
import type { SessionToolContext } from "./session-context.js";
import { createRunCommandTool } from "./shell/run-command.js";

/** Register Day 2–5 tools for the given project root. */
export function createDefaultRegistry(
  projectRoot: string,
  ctx: SessionToolContext,
  projectCache: ProjectContextCache = new ProjectContextCache(projectRoot),
): { registry: ToolRegistry; store: ChangeStore } {
  const store = new ChangeStore(projectRoot);
  const registry = new ToolRegistry();

  registry.register(createListFilesTool(projectRoot));
  registry.register(createReadFileTool(projectRoot));
  registry.register(createSearchFilesTool(projectRoot));

  registry.register(createWriteFileTool(projectRoot, store));
  registry.register(createEditFileTool(projectRoot, store));
  registry.register(createGetFileDiffTool(projectRoot, store));
  registry.register(createApplyChangeTool(store, (req) => ctx.approve(req), projectRoot));
  registry.register(createRollbackChangeTool(store, (req) => ctx.approve(req)));
  registry.register(createRunCommandTool(projectRoot, ctx));

  registry.register(createGetProjectInfoTool(projectCache));
  registry.register(createGetProjectTreeTool(projectCache));
  registry.register(createRefreshProjectContextTool(projectCache));

  return { registry, store };
}
