// Lazy D2 renderer + render cache, shared by the on-screen renderer and the
// plugin's static (print and PDF) render. `@d2lang/d2`'s browser build
// inlines the multi-MB WASM and runs it in a blob-URL worker, so the dynamic
// import is fully self-contained and makes no network request: the diagram
// renders offline.

import type { D2 } from "@d2lang/d2";
import { RenderCache } from "./renderCache";

let d2Promise: Promise<D2> | null = null;

function loadD2(): Promise<D2> {
  if (!d2Promise) {
    d2Promise = import("@d2lang/d2").then((m) => new m.D2());
  }
  return d2Promise;
}

// D2's built-in theme ids: 0 = Neutral default (light), 200 = Dark Mauve (dark).
const LIGHT_THEME_ID = 0;
const DARK_THEME_ID = 200;

// Rendered+sanitized SVG keyed by `${theme}:${source}` so re-renders (scroll,
// tab switch, parent re-render, reopening an unchanged doc) skip the expensive
// WASM layout. Promises are cached (not strings) so concurrent renders of the
// same diagram share one compile; failures are evicted so they can be retried.
// LRU-bounded so a long session with many distinct diagrams cannot grow it
// without limit.
const cache = new RenderCache<Promise<string>>();

// The rendered SVG is untrusted (it derives from arbitrary D2 source) and is
// injected via innerHTML, so sanitize before it reaches the DOM. DOMPurify's
// default config already drops <script>, on* handlers, and javascript: URLs
// while keeping SVG elements, D2's Markdown and code blocks among them (plain
// SVG text since 0.3.0). An icon's `<image href>` survives as written, checked
// by nothing but the CSP's img-src. <foreignObject> is forbidden as the
// SVG-embedded-HTML XSS vector. A shape's `link` becomes an anchor that
// bypasses the link component's prompt and would navigate the webview itself,
// so anchors go too; the shape and its label stay. An animated icon emits
// <animateMotion>, which a static diagram has no use for.
// Only the diagram's own SVG is returned: nothing beside it belongs to the
// diagram.
// DOMPurify is imported on demand so it stays out of the startup bundle; a D2
// render already awaits the multi-MB compiler, so the extra import is noise.
async function sanitizeSvg(svg: string): Promise<string> {
  const { default: DOMPurify } = await import("dompurify");
  const fragment = DOMPurify.sanitize(svg, {
    FORBID_TAGS: ["foreignObject", "a", "animateMotion"],
    RETURN_DOM_FRAGMENT: true,
  });
  // DOMPurify returns null for markup it cannot parse.
  const root = fragment?.querySelector("svg");
  if (!root) throw new Error("no svg in rendered diagram");
  return root.outerHTML;
}

/** Compile and render a D2 source to sanitized SVG, served from cache when the
 *  same source has already been rendered for the same theme. */
export function renderD2(source: string, dark: boolean): Promise<string> {
  const key = `${dark ? "dark" : "light"}:${source}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const pending = (async () => {
    const d2 = await loadD2();
    // Only the root board is rendered, so the tween frames a document's
    // `animate-duration` asks for are never shown, yet building them can take
    // hundreds of MB and stall the page: turn them off. `animate-interval`
    // would only add a looping progress bar.
    const result = await d2.compile(source, {
      themeID: dark ? DARK_THEME_ID : LIGHT_THEME_ID,
      animateDuration: 0,
    });
    const svg = await d2.render(result.diagram, {
      ...result.renderOptions,
      noXMLTag: true,
      animateInterval: 0,
    });
    return sanitizeSvg(svg);
  })();
  // Don't cache a failed render, so a transient error can be retried. Evict
  // only the promise that actually failed: past the LRU bound the key may
  // have been evicted and re-inserted with a newer, healthy promise.
  pending.catch(() => {
    if (cache.peek(key) === pending) cache.delete(key);
  });
  cache.set(key, pending);
  return pending;
}
