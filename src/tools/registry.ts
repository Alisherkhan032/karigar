import type { NormalizedToolDefinition } from "../providers/provider.interface.js";
import type { Tool } from "./types.js";
import { toToolDefinition } from "./types.js";

/** Collects tools and exposes definitions / lookup for the executor. */
export class ToolRegistry {
  private readonly tools = new Map<string, Tool>();

  /** Each tool keeps its own args type; the map stores them erased. */
  register<TArgs>(tool: Tool<TArgs>): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool already registered: ${tool.name}`);
    }
    // Heterogeneous map: Zod validates args before execute runs.
    this.tools.set(tool.name, tool as unknown as Tool);
  }

  get(name: string): Tool | undefined {
    return this.tools.get(name);
  }

  list(): Tool[] {
    return [...this.tools.values()];
  }

  definitions(): NormalizedToolDefinition[] {
    return this.list().map(toToolDefinition);
  }
}
