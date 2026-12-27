import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { takeFocus } from "@/lib/takeFocus";

/**
 * Focus for a surface over the app: `target` takes it while `held`, and it goes
 * back when the surface closes or unmounts. A layout effect, so no key typed
 * once the surface shows reaches what is behind it, and a dialog opened by the
 * command that closed the palette finds focus already back in the document.
 * Returns the function that takes focus again, to go back to what has it by then.
 */
export function useHeldFocus(
  held: boolean,
  target: () => HTMLElement | null | undefined,
): () => void {
  const giveBack = useRef<(() => void) | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `target` reads refs, so any render's will do
  const take = useCallback(() => {
    giveBack.current = takeFocus(target());
  }, []);

  // Handed back here rather than in a cleanup, after which React returns focus
  // to a surface that is still mounted for its exit.
  useLayoutEffect(() => {
    giveBack.current?.();
    giveBack.current = null;
    if (held) take();
  }, [held, take]);

  // Not a layout cleanup: React mutes its own onFocus handlers while it removes
  // nodes, and the file tree follows a renamed row by them.
  useEffect(() => () => giveBack.current?.(), []);

  return take;
}
