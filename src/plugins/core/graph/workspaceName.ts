/** The folder a workspace root ends in, on either path style; "" without a workspace. */
export function workspaceName(root: string | null): string {
  if (!root) return "";
  const segments = root.split(/[\\/]/).filter(Boolean);
  return segments.at(-1) ?? root;
}
