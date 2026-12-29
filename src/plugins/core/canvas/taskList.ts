// The app's `toggleTaskAtLine` (src/lib/taskList.ts), which a core plugin cannot
// import; src/lib/taskList.test.ts pins the two together.

const TASK_LINE = /^(\s*[-*+]\s+)\[([ xX])\](\s)/;

/** `source` with the task on `line` (from 1) checked or unchecked, and every other byte as it was. */
export function toggleTaskAtLine(source: string, line: number): string {
  // Line endings land at the odd indexes, so joining restores each one.
  const parts = source.split(/(\r\n|\r|\n)/);
  const index = (line - 1) * 2;
  const original = parts[index];
  if (original === undefined) return source;
  // The app's line 1 starts after a leading BOM.
  const bom = original.startsWith("\uFEFF") ? "\uFEFF" : "";
  const toggled = original
    .slice(bom.length)
    .replace(TASK_LINE, (_, prefix: string, mark: string, trailing: string) =>
      mark === " " ? `${prefix}[x]${trailing}` : `${prefix}[ ]${trailing}`,
    );
  parts[index] = bom + toggled;
  return parts.join("");
}
