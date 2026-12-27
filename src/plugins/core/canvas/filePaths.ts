export function basename(path: string): string {
  return path.replace(/^.*[/\\]/s, "");
}

/**
 * The file a card at `canvasPath` refers to, relative to the workspace root, or
 * null when it (or the canvas) is not in the open workspace.
 */
export function workspaceFile(
  file: string,
  canvasPath: string,
  root: string | null,
): string | null {
  if (root === null) return null;
  const isInside = canvasPath.startsWith(`${root}/`) || canvasPath.startsWith(`${root}\\`);
  if (!isInside) return null;
  const folders = canvasPath.slice(root.length).split(/[/\\]/).slice(0, -1);
  const segments: string[] = [];
  for (const segment of [...folders, ...file.split("#")[0].split(/[/\\]/)]) {
    if (segment === "" || segment === ".") continue;
    if (segment !== "..") segments.push(segment);
    else if (segments.pop() === undefined) return null;
  }
  const found = segments.join("/");
  // The app reads a leading `a:` as a drive and refuses the path.
  return found === "" || /^[a-z]:/i.test(found) ? null : found;
}
