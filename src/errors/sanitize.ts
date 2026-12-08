const SENSITIVE =
  /(api[_-]?key|authorization|bearer\s+\S+|OPENROUTER_[A-Z0-9_]+|sk-[a-zA-Z0-9_-]{8,}|password\s*=\s*\S+)/gi;

/** Strip secrets / env dumps before logging or showing to the user/LLM. */
export function sanitizeErrorMessage(message: string): string {
  return message.replace(SENSITIVE, "[redacted]");
}
