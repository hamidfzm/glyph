import { rasterizeSvgsInHtml } from "./rasterize";

/** Builds a PDF of an HTML fragment, and throws when the engine refuses it. */
type Draw = (html: string) => Promise<unknown>;
type Repair = (html: string) => Promise<string>;

const SVGS = 'svg, img[src^="data:image/svg"]';
const PICTURES = "svg, img";

/**
 * Replace each of the `suspects` the engine refuses when it is drawn alone,
 * since its error does not say which one that was: an SVG by a bitmap, and
 * what still fails, such as a truncated picture, by its description.
 */
async function repairRefused(draw: Draw, html: string, suspects: string): Promise<string> {
  const isDrawn = (fragment: string) =>
    draw(fragment).then(
      () => true,
      () => false,
    );
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const el of Array.from(doc.body.querySelectorAll(suspects))) {
    const isPartOfSvg = el.parentElement?.closest("svg");
    if (isPartOfSvg || (await isDrawn(el.outerHTML))) continue;
    const bitmap = await rasterizeSvgsInHtml(el.outerHTML);
    if (bitmap && (await isDrawn(bitmap))) el.outerHTML = bitmap;
    else el.replaceWith(el.getAttribute("alt") ?? "");
  }
  return doc.body.innerHTML;
}

/**
 * Run `build`, and again on repaired HTML when the engine throws, so neither
 * one exotic diagram nor one damaged picture sinks the whole export. Trying
 * every picture is slow, so an error that names no image tries the SVGs only.
 * As a last resort every SVG becomes a bitmap.
 */
export async function buildWithRepairs(
  draw: Draw,
  build: (repair: Repair) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  try {
    return await build(async (html) => html);
  } catch (error) {
    const suspects = String(error).includes("Invalid image") ? PICTURES : SVGS;
    try {
      return await build((html) => repairRefused(draw, html, suspects));
    } catch {
      return build(async (html) => repairRefused(draw, await rasterizeSvgsInHtml(html), PICTURES));
    }
  }
}
