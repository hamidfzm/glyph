import type { NotebookOutput } from "./types";

/** Stable, unique keys for cells without relying on the array index. */
export function makeCellKeyer() {
  const seen = new Map<string, number>();
  return (type: string): string => {
    const ordinal = seen.get(type) ?? 0;
    seen.set(type, ordinal + 1);
    return `${type}#${ordinal}`;
  };
}

function outputBase(output: NotebookOutput): string {
  if (output.kind === "stream") return `stream:${output.name}`;
  if (output.kind === "error") return `error:${output.ename}`;
  return `data:${Object.keys(output.data).sort().join(",")}`;
}

/**
 * A key for an output from its content plus an occurrence counter, so repeated
 * identical outputs (two stdout streams) still get distinct keys.
 */
export function makeOutputKeyer() {
  const seen = new Map<string, number>();
  return (output: NotebookOutput): string => {
    const base = outputBase(output);
    const ordinal = seen.get(base) ?? 0;
    seen.set(base, ordinal + 1);
    return `${base}#${ordinal}`;
  };
}

export function promptLabel(prefix: string, count: number | null): string {
  return `${prefix} [${count ?? " "}]:`;
}
