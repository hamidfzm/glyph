// The address of each link card on the board, for the exports: what the page
// shows of it is text, and text read back off a page is no address to trust.
const addresses = new WeakMap<Element, string>();

export function setLinkAddress(card: Element, url: string | undefined): void {
  if (url) addresses.set(card, url);
  else addresses.delete(card);
}

/** A link to the address of the link card in `live`, a box on screen. */
export function exportedLink(live: Element): HTMLAnchorElement | null {
  const card = live.querySelector(".glyph-canvas-node-link");
  const url = card && addresses.get(card);
  if (!url) return null;
  const link = document.createElement("a");
  link.href = url;
  link.append(url);
  return link;
}
