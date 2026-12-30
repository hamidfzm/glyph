import { convertFileSrc } from "@tauri-apps/api/core";
import { isPathInside } from "@/lib/paths";
import { decodeHref, resolveWorkspacePath } from "@/lib/relativePath";
import { mediaKey } from "@/lib/windowContext";

// Strip a Windows verbatim ("\\?\", or UNC "\\?\UNC\") path prefix, which a path
// the backend declined to respell still carries. It tells the OS to read the
// path literally, so the forward slashes we join with stop being valid
// separators and the asset server fails the read (HTTP 500).
function stripVerbatimPrefix(path: string): string {
  return path.replace(/^\\\\\?\\UNC\\/, "\\\\").replace(/^\\\\\?\\/, "");
}

// Turn an absolute filesystem path into a webview-loadable asset-protocol URL,
// stripping the Windows verbatim prefix first. Shared by markdown asset
// resolution and the standalone image viewer (image file tabs).
export function toAssetUrl(path: string): string {
  return convertFileSrc(stripVerbatimPrefix(path));
}

// Resolve a markdown asset reference (image `src`, media `src`/`poster`/
// `<source src>`) to something the webview can load, alongside the absolute
// path it came from. Remote and data URLs pass through untouched and have no
// local path; relative paths are resolved against the document's directory
// (with `../` support) and run through Tauri's asset protocol. When `root` is
// given (a folder workspace is open), a reference that resolves outside the
// opened folder is refused: `src` comes back undefined so the caller renders
// nothing rather than reaching a file outside the workspace. So is one that
// lands on a folder the document sits in (`..`, `#`): it is no file, and an
// export that names what it could not carry would name that folder.
export interface ResolvedAssetRef {
  src: string | undefined;
  /** Absolute filesystem path, for local references only. Exporters read it. */
  path: string | undefined;
}

const REMOTE_URL = /^(https?:|data:)/i;

export function resolveAssetRef(
  src: string | undefined,
  filePath: string | undefined,
  root?: string,
): ResolvedAssetRef {
  if (!src || REMOTE_URL.test(src) || !filePath) return { src, path: undefined };
  const resolved = resolveWorkspacePath(filePath, src, root);
  if (resolved === null || isPathInside(filePath, resolved)) {
    return { src: undefined, path: undefined };
  }
  return { src: toAssetUrl(resolved), path: resolved };
}

// `resolveAssetRef` for a reference written in Markdown or HTML, where a local
// file's name arrives percent-encoded (micromark encodes spaces and non-ASCII
// letters). Decoding runs before the clamp, so an encoded `../` cannot slip past
// it, and the `./` keeps a decoded name from reading as a remote URL.
// shortcut: a name holding `#` (`%23`) is still cut there, as links are.
export function resolveMarkdownAssetRef(
  src: string | undefined,
  filePath: string | undefined,
  root?: string,
): ResolvedAssetRef {
  if (!src || !filePath || REMOTE_URL.test(src)) return resolveAssetRef(src, filePath, root);
  return resolveAssetRef(`./${decodeHref(src)}`, filePath, root);
}

// The URL a <video>, <audio> or <source> plays a resolved reference from. On
// Linux the app opens a local file for a player only when its URL carries the
// key, so that a remote file cannot send the player to one
// (src-tauri/src/media_guard.rs). A remote URL never gets it.
export function mediaSrc({ src, path }: ResolvedAssetRef): string | undefined {
  const key = mediaKey();
  return src && path && key ? `${src}?key=${key}` : src;
}
