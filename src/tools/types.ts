import type { z } from "zod";
import type { NormalizedToolDefinition } from "../providers/provider.interface.js";

/** Ask the user before applying a mutating action. */
export type ApproveFn = (request: {
  kind: "apply_change" | "rollback_change" | "run_command";
  summary: string;
  detail?: string;
}) => Promise<boolean>;

/** One callable tool: schema for the LLM + Zod + handler. */
export interface Tool<TArgs = unknown> {
  name: string;
  description: string;
  /** JSON Schema `parameters` object for the provider. */
  parameters: Record<string, unknown>;
  schema: z.ZodType<TArgs>;
  execute: (args: TArgs) => Promise<unknown> | unknown;
}

export function toToolDefinition(tool: Tool): NormalizedToolDefinition {
  return {
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  };
}
