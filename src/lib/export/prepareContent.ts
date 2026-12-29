import type { TocEntry } from "@/hooks/useTableOfContents";
import { DOCUMENT_VIEW_CLASS, documentBody } from "@/lib/documentBody";
import { syncCheckboxes } from "./checkboxes";
import { dropLocalPaths, embedImage, imageReferences } from "./localAssets";
import { type PackagedMedia, packageExportMedia } from "./mediaAssets";
import {
  inlineCodeColors,
  preparePdfRichContent,
  rasterizeBlocks,
  undrawableBlocks,
} from "./preparePdfContent";
import { refuseRenderError } from "./refuseRenderError";
import { drawDiagrams, pairDiagrams, type RenderTheme } from "./themedDiagrams";
import { buildTocElement } from "./toc";

export interface PrepareOptions {
  entries: TocEntry[];
  includeToc: boolean;
  // PDF export needs extra work the vector walker can't do itself: inline the
  // rendered syntax-highlight colors onto code spans, rasterize math, and any
  // text block holding math or RTL text, to embedded images, and re-render
  // diagrams light as inline SVG so pdfmake embeds them as vectors.
  pdf?: boolean;
  // Themes to draw the Mermaid diagrams in. Empty, the default, keeps each one
  // as it is on screen.
  diagramThemes?: RenderTheme[];
  // Bytes of media a container-backed target (EPUB) may package. 0, the
  // default, degrades every media element to its poster plus name.
  mediaLimit?: number;
  // The HTML goes back into the app's own page, not into a file: an image that
  // could not be inlined keeps the local URL that still shows it there.
  inPage?: boolean;
}

export interface PreparedContent {
  // Cleaned inner HTML of the rendered body.
  html: string;
  // The wrapper class to reuse so bundled styles apply (markdown vs a plugin's view).
  bodyClass: "markdown-body" | typeof DOCUMENT_VIEW_CLASS;
  // Media files the caller must write into its container, keyed by the href
  // the rewritten elements now point at. Empty unless `mediaLimit` allowed it.
  media: PackagedMedia[];
}

// Elements that exist only for interactive use in the app and should never
// appear in an exported document. Every rendered `<button>` is a tool (copy
// code, heading anchor, note-embed "open source"), so the tag is stripped
// wholesale; raw markdown can't produce one (button is not in the sanitize
// allowlist), so this only removes our own affordances, never document content.
// `[data-export-ignore]` covers non-button opt-outs.
const STRIP_SELECTOR = "button, [data-export-ignore]";

/**
 * Clone the active document's rendered body (markdown or a plugin's view), strip
 * app-only UI, make task checkboxes non-interactive, inline images, and
 * optionally prepend a table of contents. Returns the cleaned inner HTML plus
 * its wrapper class, or `null` when no document is rendered.
 *
 * Reusing the live DOM (rather than re-parsing markdown) means rendered math,
 * highlighted code, GFM tables, alerts, diagrams, and notebook cells come
 * through exactly as the user sees them, but for a diagram `diagramThemes` draws
 * in another theme.
 */
export async function prepareContent({
  entries,
  includeToc,
  pdf = false,
  diagramThemes = [],
  mediaLimit = 0,
  inPage = false,
}: PrepareOptions): Promise<PreparedContent | null> {
  const body = documentBody();
  if (!body) return null;
  refuseRenderError(body);
  const bodyClass = body.classList.contains(DOCUMENT_VIEW_CLASS)
    ? DOCUMENT_VIEW_CLASS
    : "markdown-body";

  const clone = body.cloneNode(true) as HTMLElement;
  syncCheckboxes(body, clone);
  const diagrams = pairDiagrams(body, clone);
  if (pdf) {
    inlineCodeColors(body, clone);
    // Paired now, while live and clone still match; captured after the
    // math/diagram pass, since a captured block may hold nodes that pass swaps.
    const blocks = undrawableBlocks(body, clone);
    await preparePdfRichContent(body, clone);
    await rasterizeBlocks(blocks);
  }
  await drawDiagrams(diagrams, diagramThemes);
  for (const el of Array.from(clone.querySelectorAll(STRIP_SELECTOR))) {
    el.remove();
  }

  // Plugin blocks carry what the re-renders above need (the source, the theme
  // drawn) and click-to-zoom hooks; an exported file needs none of it.
  for (const block of Array.from(clone.querySelectorAll("[data-fenced-language]"))) {
    block.removeAttribute("data-fenced-language");
    block.removeAttribute("data-fenced-source");
    for (const el of Array.from(block.querySelectorAll("[data-drawn-theme]"))) {
      el.removeAttribute("data-drawn-theme");
    }
    for (const el of Array.from(block.querySelectorAll('[role="button"]'))) {
      // A labelled render stays a named image; a bare one loses the role.
      if (el.hasAttribute("aria-label")) el.setAttribute("role", "img");
      else el.removeAttribute("role");
      el.removeAttribute("tabindex");
      el.removeAttribute("title");
    }
  }

  // One that a pass above drew anew is not a copy of a live checkbox.
  for (const checkbox of clone.querySelectorAll('input[type="checkbox"]')) {
    checkbox.setAttribute("disabled", "");
  }

  // Ahead of the image pass: a media element that cannot be packaged degrades
  // to a poster <img>, which that pass then inlines like any other image.
  const media = await packageExportMedia(clone, mediaLimit);

  // External links should open in a new tab/window from the exported file.
  // The `a[href]` selector guarantees the attribute is present.
  for (const anchor of Array.from(clone.querySelectorAll("a[href]"))) {
    if (/^https?:/i.test(anchor.getAttribute("href")!)) {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
    }
  }

  // A remote image that cannot be read keeps its URL: the reader may still
  // resolve it. A relative one never resolved (an unsaved document) and stays
  // as written: fetched, it is the app's own page.
  const images = imageReferences(clone).filter(({ url }) => /^(https?|asset|blob):/i.test(url));
  await Promise.all(images.map(embedImage));
  if (!inPage) dropLocalPaths(clone);

  if (includeToc && entries.length > 0) {
    clone.insertBefore(buildTocElement(entries), clone.firstChild);
  }

  return { html: clone.innerHTML, bodyClass, media };
}
