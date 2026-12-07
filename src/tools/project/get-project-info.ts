/**
 * Tool: get_project_info
 * Returns cached tech-stack / project metadata (no full rescan unless empty).
 */
import { z } from "zod";
import type { ProjectContextCache } from "../../project/context.js";
import type { Tool } from "../types.js";

const schema = z.object({});

type Args = z.infer<typeof schema>;

export function createGetProjectInfoTool(
  cache: ProjectContextCache,
): Tool<Args> {
  return {
    name: "get_project_info",
    description:
      "Return detected project name, languages, frameworks, package manager, scripts, and config files from the cached project context.",
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    schema,
    execute() {
      const ctx = cache.get();
      return {
        root: ctx.root,
        name: ctx.name,
        discoveredAt: ctx.discoveredAt,
        languages: ctx.tech.languages,
        frameworks: ctx.tech.frameworks,
        packageManagers: ctx.tech.packageManagers,
        importantDependencies: ctx.tech.importantDependencies,
        scripts: ctx.tech.scripts,
        configFiles: ctx.tech.configFiles,
      };
    },
  };
}
