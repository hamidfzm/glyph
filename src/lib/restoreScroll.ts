const USER_INPUT = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
// A position the content never grows to reach is given up on.
const GIVE_UP_MS = 3000;

/**
 * Scroll `scroller` to `top` as soon as `content` is tall enough to reach it: a
 * plugin's view is empty when the host mounts it. Gives up once anything else
 * scrolls or the user does anything, so a late layout never moves the page
 * under them.
 */
export function restoreScroll(scroller: HTMLElement, content: HTMLElement, top: number) {
  let observer: ResizeObserver | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let applied = 0;

  function stop() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    observer?.disconnect();
    for (const type of USER_INPUT) window.removeEventListener(type, stop, true);
  }

  function reachTop(): boolean {
    scroller.scrollTop = top;
    applied = scroller.scrollTop;
    // Scaled displays round the offset down by a fraction of a pixel.
    return applied >= top - 1;
  }

  const frame = requestAnimationFrame(() => {
    if (reachTop()) return;
    observer = new ResizeObserver(() => {
      if (scroller.scrollTop !== applied || reachTop()) stop();
    });
    observer.observe(content);
    for (const type of USER_INPUT) window.addEventListener(type, stop, { capture: true });
    timer = setTimeout(stop, GIVE_UP_MS);
  });

  return stop;
}
