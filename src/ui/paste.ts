/** OpenCode-style paste normalize / compact / expand for the single-line composer. */

const ANSI_RE = /\u001b\[[0-9;?]*[a-zA-Z]|\u001b\].*?(?:\u0007|\u001b\\)|\u001b./g;

/** Placeholder looks like: [Pasted ~12 lines #a3f2] */
const PASTE_PLACEHOLDER_SOURCE = String.raw`\[Pasted ~(\d+) lines #([a-z0-9]+)\]`;

export function normalizePaste(text: string): string {
  return text.replace(ANSI_RE, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export function countPasteLines(text: string): number {
  if (text.length === 0) return 0;
  return (text.match(/\n/g)?.length ?? 0) + 1;
}

/** OpenCode thresholds: ≥3 lines or >150 chars. */
export function shouldCompactPaste(text: string): boolean {
  return countPasteLines(text) >= 3 || text.length > 150;
}

export function formatPastePlaceholder(lineCount: number, id: string): string {
  return `[Pasted ~${lineCount} lines #${id}]`;
}

export function makePasteId(): string {
  return Math.random().toString(36).slice(2, 6);
}

/**
 * Decide what to put in the composer after a paste.
 * Large pastes become a placeholder; full text is stored in `blobs`.
 */
export function preparePasteInsertion(
  pasted: string,
  blobs: Map<string, string>,
  idFactory: () => string = makePasteId,
): { insertion: string; compacted: boolean } {
  const text = normalizePaste(pasted);
  if (!text) return { insertion: "", compacted: false };

  if (shouldCompactPaste(text)) {
    const id = idFactory();
    const placeholder = formatPastePlaceholder(countPasteLines(text), id);
    blobs.set(id, text);
    return { insertion: placeholder, compacted: true };
  }

  return { insertion: text, compacted: false };
}

/** Replace placeholders with stored paste bodies before sending to the model. */
export function expandPastePlaceholders(input: string, blobs: Map<string, string>): string {
  const re = new RegExp(PASTE_PLACEHOLDER_SOURCE, "g");
  return input.replace(re, (match, _n, id: string) => {
    const full = blobs.get(id);
    if (full == null) return match;
    blobs.delete(id);
    return full;
  });
}

/** Single-line preview for the composer (keeps dock height stable). */
export function displayPasteInput(value: string): string {
  return value.replace(/\n/g, "↵");
}

/**
 * Fit composer text to one line of `maxChars`.
 * Shows the end (where typing continues) with a leading ellipsis when truncated.
 */
export function clampComposerDisplay(value: string, maxChars: number): string {
  const flat = displayPasteInput(value);
  if (maxChars <= 0) return "";
  if (flat.length <= maxChars) return flat;
  if (maxChars === 1) return "…";
  return `…${flat.slice(-(maxChars - 1))}`;
}
