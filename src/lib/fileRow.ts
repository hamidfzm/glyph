/** The files sidebar's row for a path, in the tree or in a filtered list. */
export function findFileRow(container: HTMLElement | null, path: string) {
  return container?.querySelector<HTMLElement>(`[data-tree-path="${CSS.escape(path)}"]`);
}
