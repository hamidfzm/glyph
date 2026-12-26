import { useEffect, useState } from "react";

const SHOW_DELAY_MS = 500;
/** Moving on to another button this soon after a tooltip closed shows its tooltip at once. */
const NEIGHBOR_WINDOW_MS = 300;

export interface TooltipTarget {
  button: HTMLElement;
  /** Shown without its delay, so without its fade too. */
  instant: boolean;
}

/**
 * The button whose tooltip should show, or null. A button takes part by
 * carrying `data-tip`. It is hovered for a moment with a mouse or a pen, or
 * reached with the keyboard; pressing anything puts the tooltip away.
 */
export function useTooltipTarget(): TooltipTarget | null {
  const [target, setTarget] = useState<TooltipTarget | null>(null);

  useEffect(() => {
    let hovered: Element | null = null;
    let timer = 0;
    let shown: HTMLElement | null = null;
    let shownTip: string | undefined;
    let hiddenAt = Number.NEGATIVE_INFINITY;

    // A button that is gone, or says something else now, takes its tooltip with it.
    const observer = new MutationObserver(() => {
      if (!shown?.isConnected || shown.dataset.tip !== shownTip) hide();
    });

    const hide = () => {
      window.clearTimeout(timer);
      observer.disconnect();
      if (shown) hiddenAt = performance.now();
      shown = null;
      setTarget(null);
    };
    const show = (button: HTMLElement, instant: boolean) => {
      shown = button;
      shownTip = button.dataset.tip;
      setTarget({ button, instant });
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        attributeFilter: ["data-tip"],
      });
    };
    const tipOf = (event: Event) =>
      (event.target as Element).closest?.<HTMLElement>("[data-tip]") ?? null;

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const button = tipOf(event);
      if (button === hovered) return;
      hovered = button;
      hide();
      if (!button) return;
      const instant = performance.now() - hiddenAt < NEIGHBOR_WINDOW_MS;
      timer = window.setTimeout(() => show(button, instant), instant ? 0 : SHOW_DELAY_MS);
    };
    // The pointer left the window, which nothing else is entered for.
    const onPointerOut = (event: PointerEvent) => {
      if (event.relatedTarget) return;
      hovered = null;
      hide();
    };
    const onFocusIn = (event: FocusEvent) => {
      hide();
      const button = tipOf(event);
      if (button?.matches(":focus-visible")) show(button, true);
    };

    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    document.addEventListener("pointerover", onPointerOver, options);
    document.addEventListener("pointerout", onPointerOut, options);
    document.addEventListener("focusin", onFocusIn, options);
    for (const type of ["focusout", "pointerdown", "keydown", "scroll"]) {
      document.addEventListener(type, hide, options);
    }
    window.addEventListener("resize", hide, options);
    return () => {
      hide();
      listeners.abort();
    };
  }, []);

  return target;
}
