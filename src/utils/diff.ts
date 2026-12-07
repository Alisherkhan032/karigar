/**
 * Minimal unified diff (no external deps).
 * Enough for LLM/user review of proposed file changes.
 */
export function unifiedDiff(
  oldText: string,
  newText: string,
  filePath: string,
): string {
  const oldLines = oldText.split("\n");
  const newLines = newText.split("\n");

  // Naive line LCS-free diff: emit full-file style hunk when small,
  // otherwise a simple Myers-lite via longest common prefix/suffix trim.
  let start = 0;
  while (
    start < oldLines.length &&
    start < newLines.length &&
    oldLines[start] === newLines[start]
  ) {
    start++;
  }

  let oldEnd = oldLines.length - 1;
  let newEnd = newLines.length - 1;
  while (
    oldEnd >= start &&
    newEnd >= start &&
    oldLines[oldEnd] === newLines[newEnd]
  ) {
    oldEnd--;
    newEnd--;
  }

  const header = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
  ];

  if (start > oldEnd && start > newEnd) {
    return [...header, "@@ (no changes) @@"].join("\n");
  }

  const oldCount = Math.max(0, oldEnd - start + 1);
  const newCount = Math.max(0, newEnd - start + 1);
  const hunk = [
    `@@ -${start + 1},${oldCount} +${start + 1},${newCount} @@`,
  ];

  for (let i = start; i <= oldEnd; i++) {
    hunk.push(`-${oldLines[i]}`);
  }
  for (let i = start; i <= newEnd; i++) {
    hunk.push(`+${newLines[i]}`);
  }

  return [...header, ...hunk].join("\n");
}
