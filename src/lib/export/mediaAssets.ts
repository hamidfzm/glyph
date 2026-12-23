import { mediaLabel, mediaMimeType } from "@/lib/mediaExtensions";
import { basename } from "@/lib/paths";
import { isAssetUrl, isUnfetchable, readLocalFile } from "./localAssets";

/** A media file carried inside an export container (currently EPUB only). */
export interface PackagedMedia {
  /** Entry path inside the container. */
  zipPath: string;
  /** The same path as a URL, which is what the element and manifest reference. */
  href: string;
  bytes: Uint8Array;
  mediaType: string;
}

// Exports never inline media as a data URI and never write files beside the
// export target, so a player only survives where the container can hold the
// bytes. Everywhere else the element degrades to its poster frame plus the file
// name, which is what DOCX, PDF, and plain HTML can represent.

/** The playable local source: the element's own, else its first source child.
 *  Beside a loose file a path arrives before its `src`, which waits for the
 *  backend's answer, so only one that has both counts. */
function localSource(el: Element): { path: string; url: string } | null {
  const playable = "[data-media-path][src]";
  const holder = el.matches(playable) ? el : el.querySelector(`source${playable}`);
  const path = holder?.getAttribute("data-media-path");
  const url = holder?.getAttribute("src");
  return path && url ? { path, url } : null;
}

// The poster and the name are separate paragraphs on purpose: the PDF walker
// only embeds an image when it is a paragraph's sole child.
function fallbackNodes(el: Element, doc: Document): Element[] {
  const local = localSource(el)?.path;
  const remote =
    el.getAttribute("src") ?? el.querySelector("source")?.getAttribute("src") ?? undefined;
  const source = local ?? remote ?? "";
  const label = mediaLabel(local, remote);
  // Nothing to name: drop the element rather than emit an empty paragraph.
  if (!label) return [];
  const nodes: Element[] = [];

  const poster = el.getAttribute("poster");
  if (poster) {
    const frame = doc.createElement("p");
    frame.className = "markdown-media-fallback";
    const img = doc.createElement("img");
    img.setAttribute("src", poster);
    // The alt names the file even when the label is a long remote URL.
    img.setAttribute("alt", basename(source) || label);
    frame.appendChild(img);
    nodes.push(frame);
  }

  // Named, never linked. The export does not carry the file, so a local name
  // would only resolve if the reader put the media back beside the document,
  // and a document-supplied href in a file opened outside the app is a sink
  // worth not having at all. A remote source keeps its full URL as the label,
  // which a reader can still copy. The name is emphasised so it reads as a
  // stand-in rather than as prose: the DOCX and PDF walkers both carry <em>,
  // and neither keeps the class that styles it in HTML and EPUB.
  const line = doc.createElement("p");
  line.className = "markdown-media-fallback";
  const name = doc.createElement("em");
  name.textContent = label;
  line.appendChild(name);
  nodes.push(line);
  return nodes;
}

// Read a local media file, refusing anything over `budget` before its body is
// touched: a large recording must not be pulled into memory only to be
// discarded. A read that throws (an unreachable network share, a file the
// backend refuses) is a fallback, never an aborted export.
async function readUnderBudget(url: string, budget: number): Promise<Uint8Array | null> {
  try {
    const bytes = isUnfetchable(url)
      ? await readLocalFile(url, budget)
      : await fetchUnderBudget(url, budget);
    // The file may have grown since its size was judged.
    return bytes && bytes.byteLength <= budget ? bytes : null;
  } catch {
    return null;
  }
}

async function fetchUnderBudget(url: string, budget: number): Promise<Uint8Array | null> {
  const res = await fetch(url);
  if (!res.ok) return null;
  // No declared length means no way to refuse before buffering, and the asset
  // protocol always declares one, so treat its absence as too big to read.
  const declared = res.headers.get("content-length");
  if (declared === null || Number(declared) > budget) return null;
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Rewrite every media element in `clone` for export. `limit` is both the
 * per-file ceiling and the whole container's budget (0 disables embedding):
 * a book of several near-limit recordings would be assembled in memory and
 * shipped over IPC as one array, so the total has to be bounded too. Files that
 * fit are packaged and their elements rewritten to the in-container href;
 * everything else, remote sources included, degrades to poster plus name. The
 * local posters are left for the image pass, and the paths for `dropLocalPaths`.
 */
export async function packageExportMedia(
  clone: HTMLElement,
  limit: number,
): Promise<PackagedMedia[]> {
  const doc = clone.ownerDocument;
  const packaged: PackagedMedia[] = [];
  // Two elements can play the same file; package the bytes once.
  const byPath = new Map<string, PackagedMedia>();
  let budget = limit;

  for (const el of Array.from(clone.querySelectorAll("video, audio"))) {
    const file = await packageOne(el, Math.min(limit, budget), byPath);
    if (!file) {
      el.replaceWith(...fallbackNodes(el, doc));
      continue;
    }
    if (!packaged.includes(file)) {
      packaged.push(file);
      budget -= file.bytes.byteLength;
    }
    el.setAttribute("src", file.href);
    // A remote poster would have the reader contact its host on opening the book.
    if (!isAssetUrl(el.getAttribute("poster") ?? "")) el.removeAttribute("poster");
    // Child sources would still point at asset: URLs the container cannot
    // resolve, and the packaged file is the one the reader should play.
    for (const source of Array.from(el.querySelectorAll("source"))) source.remove();
  }

  // Every <source> still standing is an orphan, since a packaged element had
  // its children removed and a fallen-back one was replaced whole. It renders
  // nothing, but its asset: URL would carry an absolute local path into output.
  for (const el of Array.from(clone.querySelectorAll("source"))) el.remove();
  return packaged;
}

/** Package one element's file, reusing an earlier copy of the same path. */
async function packageOne(
  el: Element,
  budget: number,
  byPath: Map<string, PackagedMedia>,
): Promise<PackagedMedia | null> {
  if (budget <= 0) return null;
  const source = localSource(el);
  if (!source) return null;
  const seen = byPath.get(source.path);
  if (seen) return seen;
  const mediaType = mediaMimeType(source.path);
  if (!mediaType) return null;
  const bytes = await readUnderBudget(source.url, budget);
  if (!bytes) return null;

  const name = basename(source.path);
  const zipPath = `media/${byPath.size}-${name}`;
  // Spaces and `#` are ordinary in file names and would truncate or invalidate
  // the reference, so the URL form is encoded while the entry keeps the name.
  const file = {
    zipPath,
    href: `media/${byPath.size}-${encodeURIComponent(name)}`,
    bytes,
    mediaType,
  };
  byPath.set(source.path, file);
  return file;
}
