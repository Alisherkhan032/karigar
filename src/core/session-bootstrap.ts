import { type ProjectContext, ProjectContextCache } from "../project/context.js";
import { type DiscoverRootResult, discoverProjectRoot } from "../project/discover-root.js";
import { OpenRouterProvider } from "../providers/openrouter.provider.js";
import type { LLMProvider, NormalizedMessage } from "../providers/provider.interface.js";
import { createDefaultRegistry } from "../tools/create-default-registry.js";
import type { ToolRegistry } from "../tools/registry.js";
import type { SessionToolContext } from "../tools/session-context.js";
import type { ApproveFn } from "../tools/types.js";
import { requireEnv } from "../utils/env.js";
import { wrapApprove } from "./auto-approve.js";
import { createConversation } from "./conversation.js";

export interface ChatSessionOptions {
  root?: string;
  startDir?: string;
}

export interface BootstrappedSession {
  model: string;
  maxIterations: number;
  toolTimeoutMs: number;
  identicalFailureLimit: number;
  discovered: DiscoverRootResult;
  projectRoot: string;
  projectCache: ProjectContextCache;
  projectContext: ProjectContext;
  provider: LLMProvider;
  registry: ToolRegistry;
  messages: NormalizedMessage[];
  ctx: SessionToolContext;
  stackSummary: string;
}

export function bootstrapSession(
  options: ChatSessionOptions,
  approve: ApproveFn,
): BootstrappedSession {
  const model = requireEnv("MODEL");
  const maxIterations = readPositiveInt("AGENT_MAX_ITERATIONS", 10);
  const toolTimeoutMs = readPositiveInt("TOOL_TIMEOUT_MS", 30_000);
  const identicalFailureLimit = readPositiveInt("AGENT_IDENTICAL_FAILURE_LIMIT", 3);
  const providerMaxRetries = readPositiveInt("PROVIDER_MAX_RETRIES", 3);
  const providerRetryBaseMs = readPositiveInt("PROVIDER_RETRY_BASE_MS", 500);
  // Touch required env early
  requireEnv("OPENROUTER_API_KEY");
  const baseURL = requireEnv("OPENROUTER_BASE_URL");
  const apiKey = requireEnv("OPENROUTER_API_KEY");

  const discovered = discoverProjectRoot(options.startDir ?? process.cwd(), options.root);
  const projectRoot = discovered.root;

  const ctx: SessionToolContext = {
    mode: "agent",
    interactiveApprove: approve,
    approve: async () => false,
    toolTimeoutMs,
  };
  ctx.approve = wrapApprove(
    (req) => (ctx.interactiveApprove ?? approve)(req),
    () => ctx.mode ?? "agent",
  );

  const projectCache = new ProjectContextCache(projectRoot);
  const projectContext = projectCache.get();
  const provider: LLMProvider = new OpenRouterProvider(apiKey, baseURL, {
    maxRetries: providerMaxRetries,
    retryBaseDelayMs: providerRetryBaseMs,
  });
  const { registry } = createDefaultRegistry(projectRoot, ctx, projectCache);
  const messages = createConversation(projectContext.summaryText, {
    mode: ctx.mode,
  });

  return {
    model,
    maxIterations,
    toolTimeoutMs,
    identicalFailureLimit,
    discovered,
    projectRoot,
    projectCache,
    projectContext,
    provider,
    registry,
    messages,
    ctx,
    stackSummary: summarizeStack(projectContext),
  };
}

function summarizeStack(ctx: ProjectContext): string {
  const langs = ctx.tech.languages.map((l) => l.claim).join(", ") || "unknown";
  const fws = ctx.tech.frameworks.map((f) => f.claim).join(", ");
  const pms = ctx.tech.packageManagers.map((p) => p.claim).join(", ");
  return [langs, fws, pms].filter(Boolean).join(" · ");
}

function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
