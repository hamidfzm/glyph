// The richest representation an output carries wins; anything past
// `text/plain` we don't handle yet (Plotly, Vega, Jupyter widgets) gets null.
const PREFERENCE = [
  "image/png",
  "image/jpeg",
  "image/svg+xml",
  "text/html",
  "text/markdown",
  "text/plain",
] as const;

export type RenderedMime = (typeof PREFERENCE)[number];

export function pickRichest(data: Record<string, string>): RenderedMime | null {
  return PREFERENCE.find((mime) => mime in data) ?? null;
}
