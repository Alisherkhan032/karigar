import type { NormalizedToolCall } from "../providers/provider.interface.js";
import type { ToolRegistry } from "../tools/registry.js";

export interface ToolExecutionResult {
  toolCallId: string;
  name: string;
  ok: boolean;
  /** JSON-serializable payload (or error message). */
  content: string;
}

/**
 * Provider-independent executor. Never throws — failures become ok: false.
 *
 * executeToolCall() flow:
 *   Step 1 — Look up the tool in the registry
 *   Step 2 — Parse the model's argument JSON
 *   Step 3 — Validate args with the tool's Zod schema
 *   Step 4 — Run the tool handler
 *   Step 5 — Return a structured result (success or error)
 */
export async function executeToolCall(
  registry: ToolRegistry,
  call: NormalizedToolCall,
): Promise<ToolExecutionResult> {
  // Step 1 — Look up the tool in the registry
  const tool = registry.get(call.name);
  if (!tool) {
    return {
      toolCallId: call.id,
      name: call.name,
      ok: false,
      content: JSON.stringify({ error: `Unknown tool: ${call.name}` }),
    };
  }

  // Step 2 — Parse the model's argument JSON
  let raw: unknown;
  try {
    raw = call.arguments.trim() === "" ? {} : JSON.parse(call.arguments);
  } catch {
    return {
      toolCallId: call.id,
      name: call.name,
      ok: false,
      content: JSON.stringify({
        error: "Invalid JSON in tool arguments",
        arguments: call.arguments,
      }),
    };
  }

  // Step 3 — Validate args with the tool's Zod schema
  const parsed = tool.schema.safeParse(raw);
  if (!parsed.success) {
    return {
      toolCallId: call.id,
      name: call.name,
      ok: false,
      content: JSON.stringify({
        error: "Invalid tool arguments",
        details: parsed.error.flatten(),
      }),
    };
  }

  // Step 4 — Run the tool handler
  // Step 5 — Return a structured result (success or error)
  try {
    const result = await tool.execute(parsed.data);
    return {
      toolCallId: call.id,
      name: call.name,
      ok: true,
      content: JSON.stringify(result),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      toolCallId: call.id,
      name: call.name,
      ok: false,
      content: JSON.stringify({ error: message }),
    };
  }
}

/** Run many tool calls in order (one assistant tool_calls array). */
export async function executeToolCalls(
  registry: ToolRegistry,
  calls: NormalizedToolCall[],
): Promise<ToolExecutionResult[]> {
  const results: ToolExecutionResult[] = [];
  for (const call of calls) {
    results.push(await executeToolCall(registry, call));
  }
  return results;
}
