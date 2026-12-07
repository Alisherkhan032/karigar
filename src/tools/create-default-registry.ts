import { createListFilesTool } from "./filesystem/list-files.js";
import { createReadFileTool } from "./filesystem/read-file.js";
import { createSearchFilesTool } from "./filesystem/search-files.js";
import { ToolRegistry } from "./registry.js";

/** Register Day 2 filesystem tools for the given project root. */
export function createDefaultRegistry(projectRoot: string): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(createListFilesTool(projectRoot));
  registry.register(createReadFileTool(projectRoot));
  registry.register(createSearchFilesTool(projectRoot));
  return registry;
}
