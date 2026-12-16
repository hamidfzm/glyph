/**
 * A CSS `url()` that carries `svg` as an image. Plugin icons are drawn through
 * it as a mask, so their markup is never parsed into the page: an SVG loaded
 * as an image runs no script and fetches nothing.
 */
export function svgMaskUrl(svg: string): string {
  // encodeURIComponent throws on a lone surrogate, which would take the window down mid-render.
  const wellFormed = svg.replace(/\p{Surrogate}/gu, "");
  return `url("data:image/svg+xml,${encodeURIComponent(wellFormed)}")`;
}
