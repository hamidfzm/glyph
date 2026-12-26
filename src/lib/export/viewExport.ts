import { APP_ONLY_PART } from "@/lib/appOnlyParts";
import type {
  DocumentViewExports,
  DocumentViewPageFormat,
  DocumentViewSnapshot,
  ExportedBoard,
} from "@/lib/plugins/types";
import { refuseRenderError } from "./refuseRenderError";
import { DIAGRAM_THEMES, type DiagramPair, drawDiagrams, pairDiagrams } from "./themedDiagrams";

/** Remove what a plugin's block shows only in the app, and the source it carries. A media file's
 *  print name stays: unlike the document exports, these write no name of their own in its place. */
function removeAppOnlyParts(root: Element): void {
  for (const el of root.querySelectorAll(APP_ONLY_PART)) el.remove();
  for (const block of root.querySelectorAll("[data-fenced-source]")) {
    block.removeAttribute("data-fenced-source");
  }
}

/**
 * Copy live checkbox state onto a copy's attributes, and disable the copies.
 * React drives the `checked` DOM property, but serialization reads the
 * attribute, which goes stale after the first toggle. An exported page cannot
 * write a toggle back to the file, so an editable-looking box would lie.
 */
function syncCheckboxes(live: Element, copy: Element): void {
  const copies = copy.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
  live.querySelectorAll<HTMLInputElement>("input[type=checkbox]").forEach((box, i) => {
    copies[i].toggleAttribute("checked", box.checked);
    copies[i].setAttribute("disabled", "");
  });
}

/** The PDF has no widget for a checkbox and its font no glyph for one. */
function markCheckboxes(root: Element): void {
  for (const box of root.querySelectorAll("input[type=checkbox]")) {
    box.replaceWith(document.createTextNode(box.hasAttribute("checked") ? "[x]" : "[ ]"));
  }
}

/** Replace local image sources with data URIs so the export stands alone. */
async function inlineImages(root: Element): Promise<void> {
  const images = root.querySelectorAll("img");
  await Promise.all(
    Array.from(images).map(async (img) => {
      const src = img.getAttribute("src");
      // Already-portable sources stay; everything local, including Tauri's
      // `asset.localhost` protocol URLs, gets embedded.
      if (!src || /^data:/i.test(src)) return;
      if (/^https?:/i.test(src) && !/^https?:\/\/asset\.localhost\//i.test(src)) return;
      try {
        const blob = await (await fetch(src)).blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
        img.setAttribute("src", dataUrl);
      } catch {
        // Unreadable image: drop it rather than embedding a broken reference.
        img.remove();
      }
    }),
  );
}

function snapshot(live: HTMLElement): { view: DocumentViewSnapshot; diagrams: DiagramPair[] } {
  refuseRenderError(live);
  const copy = live.cloneNode(true) as HTMLElement;
  syncCheckboxes(live, copy);
  return { view: { live, copy }, diagrams: pairDiagrams(live, copy) };
}

// The plugin is asked before anything is awaited, in both functions below: the
// view can be edited while images and diagrams load, and `live` would then no
// longer match `copy`.

/** The markup of the page a view exports as, or null when it has nothing to export. */
export async function buildViewPage(
  exports: DocumentViewExports,
  live: HTMLElement,
  format: DocumentViewPageFormat,
): Promise<string | null> {
  const { view, diagrams } = snapshot(live);
  const page = exports.page(view, format);
  if (page === null) return null;
  if (!(page instanceof HTMLElement)) {
    throw new Error("a document view's page() must return an element or null");
  }
  if (live.contains(page)) {
    throw new Error("a document view's page() must return a copy, not the view on screen");
  }
  await drawDiagrams(diagrams, DIAGRAM_THEMES[format]);
  removeAppOnlyParts(page);
  await inlineImages(page);
  return page.outerHTML;
}

/** The board a view exports to PDF as, or null when it has nothing to export. */
export async function buildViewBoard(
  exports: DocumentViewExports,
  live: HTMLElement,
): Promise<ExportedBoard | null> {
  const board = exports.board(snapshot(live).view);
  if (board === null) return null;
  if (!Array.isArray(board?.boxes)) {
    throw new Error("a document view's board() must return a board or null");
  }
  const contents = board.boxes.flatMap(({ content }) => content ?? []);
  for (const content of contents) {
    markCheckboxes(content);
    removeAppOnlyParts(content);
  }
  await Promise.all(contents.map(inlineImages));
  return board;
}
