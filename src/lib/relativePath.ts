import { isCanvasFile } from "@/lib/canvasExtensions";
import { isMarkdownFile } from "@/lib/markdownExtensions";
import { isPathInside } from "@/lib/paths";

// Resolving relative file references (markdown links, image sources, canvas
// file nodes) against the directory of the document that contains them, and
// constraining the result to the opened workspace folder. resolveWorkspacePath
// is the one entry point that pairs resolution with the root clamp, so link,
// image, and canvas resolution stay byte-for-byte consistent.

// Resolve a relative `target` against the directory of `docPath`, collapsing
// `.` and `..` segments. `docPath` is an absolute file path; the result keeps
// its separator style (Windows backslash vs. POSIX forward slash) and any
// leading prefix (drive, `\\?\` verbatim prefix, or UNC root), so it round-trips
// with the document's own path. A trailing `#heading` on the target is
// dropped. `..` never climbs above the volume (see volumeSegments); escapes
// past the workspace are caught separately by isPathInside.
export function normalizeRelativePath(docPath: string, target: string): string {
  const cleanTarget = target.split("#")[0];
  // An absolute Unix path starts with one slash, and a backslash in it is part of a name.
  const isUnix = /^\/(?!\/)/.test(docPath);
  const sep = !isUnix && docPath.includes("\\") ? "\\" : "/";
  // Preserve the leading separator run verbatim (POSIX `/`, UNC/verbatim `\\`)
  // so it isn't collapsed away when we rejoin the segments.
  const lead = isUnix ? "/" : (docPath.match(/^[/\\]+/)?.[0] ?? "");
  // An unsaved document's path is only its name, which stands in for its folder.
  const dir = docPath.replace(isUnix ? /\/[^/]*$/ : /[/\\][^/\\]*$/, "").slice(lead.length);
  const folders = dir.split(isUnix ? "/" : /[/\\]/);
  const segments = [...folders, ...cleanTarget.split(/[/\\]/)].filter(
    (seg) => seg !== "" && seg !== ".",
  );
  const floor = volumeSegments(lead, segments);
  const out: string[] = [];
  for (const seg of segments) {
    if (seg !== "..") out.push(seg);
    else if (out.length > floor) out.pop();
  }
  return lead + out.join(sep);
}

// How many leading segments name the volume: a drive (`C:`), a verbatim prefix
// (`?\C:` or `?\UNC\server\share`), or a UNC server and share. `..` stops there:
// climbing past `\\?\C:` would turn a relative image into a request to a network
// host, which Windows answers with the user's credentials.
function volumeSegments(lead: string, segments: string[]): number {
  if (lead.length < 2) return /^[a-zA-Z]:$/.test(segments[0]) ? 1 : 0;
  if (segments[0] !== "?") return 2;
  return segments[1]?.toUpperCase() === "UNC" ? 4 : 2;
}

// Resolve a relative `target` against `docPath`'s directory and clamp it to the
// opened workspace `root`. Returns the absolute in-workspace path, or null when
// `root` is set and the target escapes it. With no `root` (single-file mode),
// resolution is unconstrained. This is the single resolve+clamp entry point for
// markdown links and images; callers handle the no-`docPath` case themselves.
export function resolveWorkspacePath(
  docPath: string,
  target: string,
  root: string | undefined,
): string | null {
  const resolved = normalizeRelativePath(docPath, target);
  if (root && !isPathInside(resolved, root)) return null;
  return resolved;
}

// The workspace root that clamps `docPath`'s references. A document opened from
// outside the workspace (a loose file in a workspace window) is not clamped to it.
export function clampRootFor(
  docPath: string | undefined,
  root: string | undefined,
): string | undefined {
  if (!docPath || !root || !isPathInside(docPath, root)) return undefined;
  return root;
}

// One percent-encoded character: its first byte says how many follow.
const UTF8_CHARACTER =
  /%[0-7][\da-f]|%[cd][\da-f]%[89ab][\da-f]|%e[\da-f](?:%[89ab][\da-f]){2}|%f[0-7](?:%[89ab][\da-f]){3}/gi;

// Undo micromark's percent-encoding on a link destination (a file path or a
// heading id), one UTF-8 character at a time. A malformed sequence (`#%E0`, the
// `%of` in `50%off%20sale.png`) passes through verbatim instead of throwing, and
// costs the rest of the name nothing: a link is document content, never a reason
// to crash.
export function decodeHref(href: string): string {
  return href.replace(UTF8_CHARACTER, (char) => {
    try {
      return decodeURIComponent(char);
    } catch {
      return char;
    }
  });
}

// Whether an `href` is a relative local path (and therefore a candidate for
// in-workspace resolution) rather than an external URL, an in-document anchor,
// or an already-absolute path.
export function isRelativeLocalHref(href: string): boolean {
  if (!href) return false;
  if (href.startsWith("#")) return false;
  if (href.startsWith("//")) return false; // protocol-relative URL
  if (href.startsWith("/") || href.startsWith("\\")) return false; // POSIX / UNC absolute
  // A URL scheme (`http:`, `mailto:`, `data:`) or a Windows drive (`C:\`).
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)) return false;
  return true;
}

// A relative link Glyph opens in the workspace rather than the browser: a local
// path (not a URL or anchor) pointing at a markdown or canvas document. The
// trailing `#heading` (if any) is ignored when classifying the target.
export function isOpenableRelativeHref(href: string | undefined): href is string {
  if (!href || !isRelativeLocalHref(href)) return false;
  const target = href.split("#")[0];
  return isMarkdownFile(target) || isCanvasFile(target);
}
