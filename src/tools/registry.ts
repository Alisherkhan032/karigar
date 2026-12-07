import type { NormalizedToolDefinition } from "../providers/provider.interface.js";
import type { Tool } from "./types.js";
import { toToolDefinition } from "./types.js";

/** Collects tools and exposes definitions / lookup for the executor. */
export class ToolRegistry {
  private readonly tools = new Map<string, Tool<any>>();

  /** Each tool keeps its own args type; the map stores them erased. */
  register(tool: Tool<any>): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool already registered: ${tool.name}`);
    }
    this.tools.set(tool.name, tool);
  }

  get(name: string): Tool<any> | undefined {
    return this.tools.get(name);
  }

  list(): Tool<any>[] {
    return [...this.tools.values()];
  }

  definitions(): NormalizedToolDefinition[] {
    return this.list().map(toToolDefinition);
  }
}
