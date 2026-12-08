/** Delete from cursor-at-end back through the previous word (readline Ctrl+W). */
export function deletePreviousWord(value: string): string {
  const trimmedEnd = value.replace(/\s+$/, "");
  if (trimmedEnd.length === 0) return "";
  const withoutWord = trimmedEnd.replace(/\S+$/, "");
  return withoutWord;
}

/** Word-delete chord: Cmd/Option+Delete/Backspace, or Ctrl+W. */
export function isDeleteWordChord(
  inputKey: string,
  key: {
    meta: boolean;
    super: boolean;
    ctrl: boolean;
    backspace: boolean;
    delete: boolean;
  },
): boolean {
  if (key.ctrl && (inputKey === "w" || inputKey === "\x17")) return true;
  if (inputKey === "\x17") return true;
  // Option+Delete often arrives as ESC+DEL / ESC+BS
  if (inputKey === "\x1b\x7f" || inputKey === "\x1b\b") return true;
  // Cmd (super, kitty protocol) or Option/Meta + Delete/Backspace
  if ((key.meta || key.super) && (key.backspace || key.delete)) return true;
  return false;
}
