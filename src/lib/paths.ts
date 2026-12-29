// Small cross-platform path helpers for the file tree. Paths come from the Rust
// directory reader using the host separator (`/` on Unix, `\` on Windows), so
// these accept either.

/** Directory portion of `path`, or `fallback` for a top-level entry. */
export function parentDir(path: string, fallback: string): string {
  const sep = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return sep > 0 ? path.slice(0, sep) : fallback;
}

/** Final path segment (file or folder name), with any directory prefix removed. */
export function basename(path: string): string {
  return path.replace(/^.*[/\\]/s, "");
}

/** Final non-empty segment, so a directory path keeps its name whether or not
 *  it ends in a separator (`/a/b` and `/a/b/` both give `b`). */
export function lastSegment(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** File name with its extension removed; a name without one is unchanged. A
 *  leading dot is part of the name, so `.gitignore` has no extension to drop.
 *  Mirrors `stem_of` in the Rust resolver, down to a trailing dot counting as
 *  an empty extension: a completion inserts what the index can resolve. */
export function stem(name: string): string {
  return name.replace(/(?!^)\.[^.]*$/, "");
}

/** `stem` of the file name in `path`, for callers holding a whole path. */
export function pathStem(path: string): string {
  return stem(basename(path));
}

// Two characters at least, so a drive letter is never read as a scheme.
const URI_SCHEME = /^[a-z][a-z\d+.-]+:\/\//i;

/** Human-readable file name from a plain path or a mobile picker URI. Only a
 *  URI is decoded: `file://` percent-encodes spaces, and SAF `content://` URIs
 *  also encode separators, so strip again after decoding. */
export function displayName(path: string): string {
  const last = basename(path);
  if (!URI_SCHEME.test(path)) return last;
  try {
    return decodeURIComponent(last).replace(/^.*[/\\:]/s, "");
  } catch {
    return last;
  }
}

/** `path` written relative to `root`, or just its file name when outside it. */
export function relativeToRoot(path: string, root: string): string {
  if (path.startsWith(`${root}/`) || path.startsWith(`${root}\\`)) {
    return path.slice(root.length + 1);
  }
  return basename(path);
}

/** The folders between `root` and the file at `path`, outermost first; none
 *  when the file sits in `root` or outside it. */
export function foldersInside(path: string, root: string): string[] {
  return relativeToRoot(path, root).split(/[\\/]/).slice(0, -1);
}

/** Name of the folder holding the file at `path` when that is outside `root`.
 *  None for a mobile picker URI, whose segments are not folder names, or for an
 *  unsaved document, which has no folder. */
export function folderOutside(path: string, root: string): string | null {
  if (URI_SCHEME.test(path) || isPathInside(path, root)) return null;
  return lastSegment(parentDir(path, "")) || null;
}

/** True when `candidate` is `base` itself or a descendant (file or folder) of it. */
export function isPathInside(candidate: string, base: string): boolean {
  return (
    candidate === base || candidate.startsWith(`${base}/`) || candidate.startsWith(`${base}\\`)
  );
}

/** Where `path` lands when `from` moves to `to`; a path outside `from` stays put. */
export function movedPath(path: string, from: string, to: string): string {
  return isPathInside(path, from) ? to + path.slice(from.length) : path;
}

/**
 * Call `remove` for every key that is `base` itself or inside it. Used to drop
 * cached directory listings / expanded entries when a folder is moved or
 * deleted. Kept as a synchronous helper so its branch is credited by coverage
 * (v8 doesn't credit branches that run after an `await`).
 */
export function pruneInside(
  keys: Iterable<string>,
  base: string,
  remove: (key: string) => void,
): void {
  for (const key of [...keys]) {
    if (isPathInside(key, base)) remove(key);
  }
}
