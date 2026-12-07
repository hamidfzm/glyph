// Diagrams bake a theme's colors into their SVG, so a clone of the screen is
// frozen in the app's theme. A Mermaid block is drawn again instead, off screen,
// by its own renderer, once per theme the exported file can show.

import { type BlockDraw, blockDraws } from "@/lib/plugins/blockDraws";
import { DisposerBag } from "@/lib/plugins/disposer";
import { PLUGIN_RENDER_TIMEOUT_MS } from "@/lib/plugins/staticRenderers";
import type { ExportFormat } from "./writeExport";

export type RenderTheme = "light" | "dark";

export interface DiagramPair {
  draw: BlockDraw;
  cloned: Element;
}

// A book is styled light, and no standard tells its CSS the reader app's theme.
export const DIAGRAM_THEMES: Record<ExportFormat, RenderTheme[]> = {
  html: ["light", "dark"],
  epub: ["light"],
  pdf: [],
  docx: [],
};

// Dark only on a screen, so paper gets the light rendering.
export const DIAGRAM_THEME_CSS = `
[data-render-theme="dark"] { display: none; }
@media screen {
  html.dark [data-render-theme="light"] { display: none; }
  html.dark [data-render-theme="dark"] { display: block; }
}`;

// A renderer that says which theme it drew in can be asked for another, by
// `data-render-theme` around it; every other block stays as it is on screen.
function drawnTheme(slot: Element): string | null | undefined {
  return slot.firstElementChild?.getAttribute("data-drawn-theme");
}

// Call it right after cloning: the live body may change while the export runs.
export function pairDiagrams(live: Element, clone: Element): DiagramPair[] {
  const cloned = clone.querySelectorAll("[data-fenced-language]");
  const pairs: DiagramPair[] = [];
  live.querySelectorAll("[data-fenced-language]").forEach((block, i) => {
    const slot = block.firstElementChild;
    if (!slot || !drawnTheme(slot)) return;
    const draw = blockDraws.get(slot);
    if (draw) pairs.push({ draw, cloned: cloned[i] });
  });
  return pairs;
}

/** Replace each paired clone's content with its renderings in `themes`. */
export async function drawDiagrams(pairs: DiagramPair[], themes: RenderTheme[]): Promise<void> {
  if (themes.length === 0) return;
  for (const { draw, cloned } of pairs) {
    const drawn = await Promise.all(themes.map((theme) => drawInTheme(draw, theme)));
    const renderings = drawn.filter((rendering) => rendering !== null);
    // The on-screen diagram in one theme beats a missing one.
    if (renderings.length === themes.length) cloned.replaceChildren(...renderings);
  }
}

async function drawInTheme(draw: BlockDraw, theme: RenderTheme): Promise<Node | null> {
  const wrapper = document.createElement("div");
  wrapper.setAttribute("data-render-theme", theme);
  const el = document.createElement("div");
  wrapper.append(el);
  const bag = new DisposerBag();
  try {
    draw(el, (cleanup) => bag.add(cleanup));
    await settled(el);
    // Copied before the cleanups run, which may empty what was drawn into.
    return drawnTheme(el) === theme ? wrapper.cloneNode(true) : null;
  } catch {
    return null;
  } finally {
    bag.dispose();
  }
}

function isBusy(el: Element): boolean {
  return el.getAttribute("aria-busy") === "true";
}

// Resolves once the renderer is done, or at the deadline.
function settled(el: Element): Promise<void> {
  if (!isBusy(el)) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      observer.disconnect();
      clearTimeout(timer);
      resolve();
    };
    const observer = new MutationObserver(() => {
      if (!isBusy(el)) finish();
    });
    observer.observe(el, { attributes: true, attributeFilter: ["aria-busy"] });
    const timer = setTimeout(finish, PLUGIN_RENDER_TIMEOUT_MS);
  });
}
