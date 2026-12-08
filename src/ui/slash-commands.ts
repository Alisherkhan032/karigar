export interface SlashCommand {
  id: "agent" | "plan";
  command: "/agent" | "/plan";
  title: string;
  description: string;
}

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  {
    id: "agent",
    command: "/agent",
    title: "Agent mode",
    description: "Write code — file edits auto-apply",
  },
  {
    id: "plan",
    command: "/plan",
    title: "Plan mode",
    description: "Plan only — no file or shell changes",
  },
] as const;

/** Commands matching a leading `/…` query; empty if input is not a slash command. */
export function filterSlashCommands(input: string): SlashCommand[] {
  if (!input.startsWith("/")) return [];
  const q = input.toLowerCase();
  return SLASH_COMMANDS.filter((c) => c.command.startsWith(q) || c.id.startsWith(q.slice(1)));
}
