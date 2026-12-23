// Shared DOM helpers for reading the live canvas board during exports. The
// HTML, document, and PDF exporters all measure the same world element, strip
// the same editor chrome, and need the same fixes for state that lives in DOM
// properties rather than attributes.

import { APP_ONLY_PART } from "@/lib/appOnlyParts";
import {
  dropLocalPaths,
  embedImage,
  type ImageReference,
  imageReferences,
  isAssetUrl,
} from "@/lib/export/localAssets";

export const BOARD_PADDING = 48;

const CHROME_SELECTOR = `.glyph-canvas-connector, .glyph-canvas-resize, .glyph-canvas-node-editor, .glyph-canvas-edge-label-editor, .glyph-canvas-edge-hit, .glyph-canvas-temp-edge, ${APP_ONLY_PART}`;

/** Remove what must never appear in an export: editor chrome, and the parts of
 *  a plugin's block that only work in the app (a live map, which leaves its
 *  still drawing), with the source every plugin block carries. A media file's
 *  print name stays: unlike the document exports, these write no name of
 *  their own in its place. */
export function removeChrome(clone: Element): void {
  for (const el of clone.querySelectorAll(CHROME_SELECTOR)) el.remove();
  // A block's source rides along for the passes that redraw it. A file needs
  // none of it, and a map's holds properties its drawing never shows.
  for (const block of clone.querySelectorAll("[data-fenced-source]")) {
    block.removeAttribute("data-fenced-source");
  }
}

export interface Board {
  world: HTMLElement;
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export function measureBoard(): Board | null {
  const world = document.querySelector<HTMLElement>(".glyph-canvas-world");
  if (!world) return null;
  const boxes = world.querySelectorAll<HTMLElement>(".glyph-canvas-node, .glyph-canvas-group");
  if (boxes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of boxes) {
    minX = Math.min(minX, el.offsetLeft);
    minY = Math.min(minY, el.offsetTop);
    maxX = Math.max(maxX, el.offsetLeft + el.offsetWidth);
    maxY = Math.max(maxY, el.offsetTop + el.offsetHeight);
  }
  return {
    world,
    minX,
    minY,
    width: maxX - minX + BOARD_PADDING * 2,
    height: maxY - minY + BOARD_PADDING * 2,
  };
}

/**
 * Copy live checkbox state onto a clone's attributes, and disable the clones.
 * React drives the `checked` DOM property, but serialization (cloneNode,
 * innerHTML) reads the attribute, which goes stale after the first toggle.
 * Exported checkboxes are also inert — a static page can't write the toggle
 * back to the .canvas file, so an editable-looking box would lie.
 */
export function syncCheckboxes(live: Element, clone: Element): void {
  const liveBoxes = live.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
  const cloneBoxes = clone.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
  liveBoxes.forEach((box, i) => {
    const target = cloneBoxes[i];
    /* v8 ignore start -- defensive: the clone mirrors the live tree, so the lists always pair up */
    if (!target) return;
    /* v8 ignore stop */
    if (box.checked) target.setAttribute("checked", "");
    else target.removeAttribute("checked");
    target.setAttribute("disabled", "");
  });
}

// Everything local, Tauri's `asset.localhost` URLs included, gets embedded;
// a remote image stays a link.
function isPortable({ url }: ImageReference): boolean {
  if (/^data:/i.test(url)) return true;
  return /^https?:/i.test(url) && !isAssetUrl(url);
}

/** Replace local image sources with data URIs so the export stands alone, and
 *  leave no other trace of where the local files are. */
export async function inlineImages(root: HTMLElement): Promise<void> {
  const local = imageReferences(root).filter((image) => image.url && !isPortable(image));
  await Promise.all(
    local.map(async (image) => {
      const embedded = await embedImage(image);
      // Unreadable image: drop it rather than embedding a broken reference.
      if (!embedded && image.el.matches("img")) image.el.remove();
    }),
  );
  dropLocalPaths(root);
}
