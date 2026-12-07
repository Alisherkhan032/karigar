import type { z } from "zod";
import type { NormalizedToolDefinition } from "../providers/provider.interface.js";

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
