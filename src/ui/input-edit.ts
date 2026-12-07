/** Delete from cursor-at-end back through the previous word (readline Ctrl+W). */
export function deletePreviousWord(value: string): string {
  const trimmedEnd = value.replace(/\s+$/, "");
  if (trimmedEnd.length === 0) return "";
  const withoutWord = trimmedEnd.replace(/\S+$/, "");
  return withoutWord;
}
