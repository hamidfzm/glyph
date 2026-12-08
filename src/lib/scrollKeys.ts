/** Pixels an arrow key scrolls, as browsers do. */
const LINE_PX = 40;

/** Share of the visible height a Page key or Space scrolls, so a line or two stays in sight. */
const PAGE_SHARE = 0.9;

type ScrollRegion = Pick<HTMLElement, "scrollTop" | "clientHeight" | "scrollHeight">;

/** Where `key` scrolls `region` to, or null for a key that scrolls nothing. */
export function scrollTopAfterKey(key: string, region: ScrollRegion): number | null {
  const { scrollTop, clientHeight, scrollHeight } = region;
  switch (key) {
    case "ArrowUp":
      return scrollTop - LINE_PX;
    case "ArrowDown":
      return scrollTop + LINE_PX;
    case "PageUp":
      return scrollTop - clientHeight * PAGE_SHARE;
    case "PageDown":
    case " ":
      return scrollTop + clientHeight * PAGE_SHARE;
    case "Home":
      return 0;
    case "End":
      return scrollHeight;
    default:
      return null;
  }
}
